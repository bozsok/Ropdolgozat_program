const config = require('../../config');

/**
 * grader.js - Válaszok automatikus kiértékelése és KRÉTA érdemjegy számítás
 */

/**
 * ABCD opció kanonikus szöveges/azonosító értékének kinyerése
 * (visszafelé kompatibilis: támogatja a sima string és a { text, image_path } objektum opciókat is)
 */
function getOptionValue(opt) {
  if (opt === null || opt === undefined) return '';
  if (typeof opt === 'object') {
    const txt = opt.text !== undefined && opt.text !== null ? String(opt.text).trim() : '';
    const img = opt.image_path !== undefined && opt.image_path !== null ? String(opt.image_path).trim() : '';
    return txt || img;
  }
  return String(opt).trim();
}

/**
 * Szöveges válasz tisztítása összehasonlításhoz:
 * Kisbetűsítés, felesleges szóközök és írásjelek egységesítése
 */
function normalizeText(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Válasz(ok) parszolása tömbbé (többválasztós JSON tömb vagy egyetlen string esetén is).
 * A2 védelem: ha a teljes nyers string pontosan megegyezik egy létező ABCD opcióval
 * (pl. szó szerinti '["x","y"]' Python-lista felirat), akkor 1 elemként tartjuk meg, nem bontjuk szét!
 */
function parseAnswerList(raw, options = []) {
  if (raw === null || raw === undefined) return [];
  const str = String(raw).trim();
  if (!str) return [];
  if (Array.isArray(options) && options.length > 0) {
    if (options.some(opt => getOptionValue(opt) === str)) {
      return [str];
    }
  }
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed.map(item => String(item ?? '').trim()).filter(Boolean);
      }
    } catch {
      // Nem érvényes JSON tömb -> sima szöveges válaszként kezeljük
    }
  }
  return [str];
}

/**
 * Eldönti, hogy egy kérdéshez több egyedi helyes ABCD válasz tartozik-e (A2: duplikált kulcsok deduplikálásával,
 * kizárólag a ténylegesen feloldható exact: opciókat számolva)
 */
function isMultipleChoiceCorrectAnswer(questionType, correctAnswer, options = []) {
  if (questionType !== 'ABCD') return false;
  const items = parseAnswerList(correctAnswer, options);
  if (items.length <= 1) return false;
  if (Array.isArray(options) && options.length > 0) {
    const uniqueExact = new Set(
      items
        .map(it => resolveAbcdCanonical(it, options))
        .filter(v => v && v.startsWith('exact:'))
    );
    return uniqueExact.size > 1;
  }
  return new Set(items).size > 1;
}

/**
 * ABCD opció normalizálása összehasonlításhoz (kétlépcsős, kis-/nagybetű-tudatos feloldás):
 * 1. Pontos, kis- és nagybetű-érzékeny egyezés a kérdés opcióival
 *    (pl. ha külön opcióként létezik "Alpha" és "ALPHA", azok NEM olvadnak össze!).
 * 2. Egyértelmű kisbetűs tartalék: csak akkor használjuk, ha pontosan 1 opció illik rá
 *    (nincs kis-/nagybetűs ütközés két külön opció között).
 * 3. Régi betűjeles (A-F) pozíció-feloldás: kizárólag akkor fut kompatibilitási tartalékként,
 *    ha az adott betű nem létezik önálló opcióértékként a kérdésben.
 */
function resolveAbcdCanonical(val, options = []) {
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  if (Array.isArray(options) && options.length > 0) {
    const exactValues = options.map(o => getOptionValue(o));

    // 1. Pontos (case-sensitive) egyezés egy opcióval
    const exactMatch = exactValues.find(v => v === trimmed);
    if (exactMatch !== undefined) {
      return `exact:${exactMatch}`;
    }

    // 2. Kisbetűs tartalék, de kizárólag akkor, ha pontosan 1 opcióra illik (ütközésmentes)
    const ciMatches = exactValues.filter(v => v.toLowerCase() === lower);
    if (ciMatches.length === 1) {
      return `exact:${ciMatches[0]}`;
    }
    if (ciMatches.length > 1) {
      // Kétértelmű kis-/nagybetűs egyezés (pl. Alpha és ALPHA mellett "alpha" érkezett)
      return `raw:${trimmed}`;
    }

    // 3. Régi betűjeles (A-F) pozíció-feloldás (csak ha nem önálló opció!)
    const letterMap = { 'a': 0, 'b': 1, 'c': 2, 'd': 3, 'e': 4, 'f': 5 };
    const idx = letterMap[lower];
    if (idx !== undefined && exactValues[idx]) {
      return `exact:${exactValues[idx]}`;
    }

    return `raw:${trimmed}`;
  }

  return lower;
}

/**
 * ABCD megoldókulcs feloldása megjelenítéshez/visszajelzéshez a kérdés eredeti (keverés előtti) opciólistáján.
 * Így kevert opciók mellett a régi betűjeles ('A'..'F') kulcs is pontosan a megfelelő opciót jelöli ki (A2 védelem).
 */
function resolveAbcdDisplayAnswer(questionType, rawCorrect, options = []) {
  if (questionType !== 'ABCD' || rawCorrect === null || rawCorrect === undefined) {
    return rawCorrect;
  }
  if (!Array.isArray(options) || options.length === 0) {
    return rawCorrect;
  }
  const items = parseAnswerList(rawCorrect, options);
  if (items.length === 0) return rawCorrect;

  const resolvedItems = items.map(item => {
    const canon = resolveAbcdCanonical(item, options);
    if (canon.startsWith('exact:')) return canon.slice(6);
    if (canon.startsWith('raw:')) return canon.slice(4);
    return item;
  });

  if (resolvedItems.length === 1) {
    return resolvedItems[0];
  }
  return JSON.stringify(resolvedItems);
}

/**
 * Válasz automatikus gépi kiértékelése
 * @param {string} questionType - 'ABCD' | 'TF' | 'SHORT'
 * @param {string} submittedAnswer - A diák által beküldött válasz
 * @param {string} correctAnswer - Az adatbázisban tárolt helyes válasz (szöveg vagy JSON)
 * @param {number} maxPoints - A kérdésre adható maximális pontszám (alapértelmezett: 1.0)
 * @returns {{ eval_status: 'CORRECT'|'PARTIAL'|'WRONG', points_earned: number, is_correct: number }}
 */
function evaluateAnswer(questionType, submittedAnswer, correctAnswer, maxPoints = 1.0, options = []) {
  const points = Number(maxPoints) || 1.0;
  const rawSubmitted = (submittedAnswer !== null && submittedAnswer !== undefined) ? String(submittedAnswer).trim() : '';
  const rawCorrect = (correctAnswer !== null && correctAnswer !== undefined) ? String(correctAnswer).trim() : '';

  if (!rawSubmitted) {
    return {
      eval_status: 'WRONG',
      points_earned: 0.0,
      is_correct: 0
    };
  }

  // 1. Feleletválasztós (ABCD) kiértékelése
  if (questionType === 'ABCD') {
    const acceptedAnswers = parseAnswerList(rawCorrect, options);
    const hasOptionsList = Array.isArray(options) && options.length > 0;

    // Több helyes válasz (többválasztós ABCD): SZIGORÚ (minden vagy semmi) halmazegyezés
    // A1: Többválasztós módban a beküldött JSON tömböt mindig listaként bontjuk fel, sorrendtől függetlenül!
    if (acceptedAnswers.length > 1) {
      const submittedAnswers = parseAnswerList(rawSubmitted);
      const resolvedAccepted = acceptedAnswers.map(ans => resolveAbcdCanonical(ans, options)).filter(Boolean);
      // A3: Ha van opciólista, de bármelyik megoldókulcs-elem nem oldható fel egyértelműen létező opcióra (raw:), nem adhat hamis találatot
      if (hasOptionsList && resolvedAccepted.some(v => !v.startsWith('exact:'))) {
        return { eval_status: 'WRONG', points_earned: 0.0, is_correct: 0 };
      }
      const acceptedSet = new Set(resolvedAccepted);
      const submittedSet = new Set(submittedAnswers.map(ans => resolveAbcdCanonical(ans, options)).filter(Boolean));

      const isMatch = acceptedSet.size > 0
        && submittedSet.size === acceptedSet.size
        && [...acceptedSet].every(ans => submittedSet.has(ans));

      return {
        eval_status: isMatch ? 'CORRECT' : 'WRONG',
        points_earned: isMatch ? points : 0.0,
        is_correct: isMatch ? 1 : 0
      };
    }

    // Egyetlen helyes válasz (hagyományos ABCD) – azonos, ütközésmentes feloldással
    const canonicalSubmitted = resolveAbcdCanonical(rawSubmitted, options);
    const isMatch = Boolean(canonicalSubmitted)
      && (!hasOptionsList || canonicalSubmitted.startsWith('exact:'))
      && acceptedAnswers.some(ans => {
        const canonicalCorrect = resolveAbcdCanonical(ans, options);
        if (hasOptionsList && !canonicalCorrect.startsWith('exact:')) return false;
        return canonicalCorrect === canonicalSubmitted;
      });

    return {
      eval_status: isMatch ? 'CORRECT' : 'WRONG',
      points_earned: isMatch ? points : 0.0,
      is_correct: isMatch ? 1 : 0
    };
  }

  // 2. Igaz / Hamis (TF) kiértékelése
  if (questionType === 'TF') {
    const normSub = normalizeText(rawSubmitted);
    const normCor = normalizeText(rawCorrect);

    // Különféle megadási formák egységesítése ('a' = igaz, 'b' = hamis is támogatva)
    const isTrue = val => ['igaz', 'true', 'i', 't', '1', 'a'].includes(val);
    const isFalse = val => ['hamis', 'false', 'h', 'f', '0', 'b'].includes(val);

    let isMatch = false;
    if (isTrue(normCor) && isTrue(normSub)) isMatch = true;
    else if (isFalse(normCor) && isFalse(normSub)) isMatch = true;
    else isMatch = (normSub === normCor);

    return {
      eval_status: isMatch ? 'CORRECT' : 'WRONG',
      points_earned: isMatch ? points : 0.0,
      is_correct: isMatch ? 1 : 0
    };
  }

  // 3. Rövid szöveges válasz (SHORT) kiértékelése
/**
 * Rövid válasz (SHORT) kis-/nagybetű- és írásjel-érzékenységének kiolvasása az options mezőből
 */
function isShortCaseSensitive(options) {
  if (!options) return false;
  if (typeof options === 'string') {
    try {
      const parsed = JSON.parse(options);
      return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.caseSensitive);
    } catch {
      return false;
    }
  }
  return Boolean(typeof options === 'object' && !Array.isArray(options) && options.caseSensitive);
}

/**
 * Szigorú normalizálás (SHORT caseSensitive=true): megtartja a kis-/nagybetűket és a mondatvégi írásjeleket,
 * csak a szélső és többszörös szóközöket normalizálja.
 */
function normalizeShortStrict(str) {
  if (str === null || str === undefined) return '';
  return String(str).trim().replace(/\s+/g, ' ');
}

/**
 * Megengedő normalizálás (SHORT alapértelmezett, caseSensitive=false):
 * kisbetűsít, szóközöket összevon, és a mondatvégi záró írásjeleket (., !, ?) is elnézi, ha marad tartalom.
 */
function normalizeShortLenient(str) {
  const base = normalizeText(str);
  if (!base) return '';
  const stripped = base.replace(/[.!?]+$/g, '').trim();
  return stripped || base;
}

  // 4. Rövid válasz (SHORT) – alapértelmezetten kisbetűs + záró írásjeltől független;
  // ha options.caseSensitive === true, szigorúan ellenőrzi a kis-/nagybetűket és a mondatvégi írásjeleket is!
  if (questionType === 'SHORT') {
    const strictMode = isShortCaseSensitive(options);
    const normFn = strictMode ? normalizeShortStrict : normalizeShortLenient;
    const normSub = normFn(rawSubmitted);

    // Lehetséges alternatívák feldolgozása (JSON tömb, vagy '|' illetve ';' elválasztott szöveg)
    let acceptedList = [];
    try {
      const parsed = JSON.parse(rawCorrect);
      if (Array.isArray(parsed)) {
        acceptedList = parsed.map(normFn);
      } else {
        acceptedList = [normFn(rawCorrect)];
      }
    } catch {
      if (rawCorrect.includes('|')) {
        acceptedList = rawCorrect.split('|').map(normFn);
      } else if (rawCorrect.includes(';')) {
        acceptedList = rawCorrect.split(';').map(normFn);
      } else {
        acceptedList = [normFn(rawCorrect)];
      }
    }

    const isMatch = acceptedList.some(acc => acc === normSub);

    return {
      eval_status: isMatch ? 'CORRECT' : 'WRONG',
      points_earned: isMatch ? points : 0.0,
      is_correct: isMatch ? 1 : 0
    };
  }

  // Ismeretlen kérdéstípus esetén alapértelmezett pontos szövegegyezés
  const isExact = normalizeText(rawSubmitted) === normalizeText(rawCorrect);
  return {
    eval_status: isExact ? 'CORRECT' : 'WRONG',
    points_earned: isExact ? points : 0.0,
    is_correct: isExact ? 1 : 0
  };
}

/**
 * Százalékos eredményből KRÉTA érdemjegy számítása
 * @param {number} percentage - Elért százalék (0 - 100)
 * @param {Object} thresholds - Ponthatárok pl. { 2: 30, 3: 55, 4: 75, 5: 90 }
 * @returns {number} 1 | 2 | 3 | 4 | 5
 */
function getDefaultGradeThresholds() {
  return { ...config.defaultGradeThresholds };
}

function parseGradeThresholds(raw) {
  if (!raw) return getDefaultGradeThresholds();
  if (typeof raw === 'object') return { ...getDefaultGradeThresholds(), ...raw };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...getDefaultGradeThresholds(), ...parsed };
    }
  } catch {}
  return getDefaultGradeThresholds();
}

function calculateGrade(percentage, thresholds = config.defaultGradeThresholds) {
  const pct = Math.round(Number(percentage) || 0);
  const defaults = config.defaultGradeThresholds;
  const t = thresholds || defaults;

  const t5 = Number(t[5] ?? t['5'] ?? defaults[5]);
  const t4 = Number(t[4] ?? t['4'] ?? defaults[4]);
  const t3 = Number(t[3] ?? t['3'] ?? defaults[3]);
  const t2 = Number(t[2] ?? t['2'] ?? defaults[2]);

  if (pct >= t5) return 5;
  if (pct >= t4) return 4;
  if (pct >= t3) return 3;
  if (pct >= t2) return 2;
  return 1;
}

/**
 * Szöveges érdemjegy megnevezés (MTA 12. kiadása szerinti kisbetűs magyar helyesírással)
 */
function getGradeText(grade) {
  switch (Number(grade)) {
    case 5: return '5 (jeles)';
    case 4: return '4 (jó)';
    case 3: return '3 (közepes)';
    case 2: return '2 (elégséges)';
    case 1: return '1 (elégtelen)';
    default: return '–';
  }
}

module.exports = {
  getOptionValue,
  parseAnswerList,
  isMultipleChoiceCorrectAnswer,
  resolveAbcdCanonical,
  resolveAbcdDisplayAnswer,
  normalizeText,
  evaluateAnswer,
  calculateGrade,
  getGradeText,
  getDefaultGradeThresholds,
  parseGradeThresholds
};

