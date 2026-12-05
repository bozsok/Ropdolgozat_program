const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config');

/**
 * imageStorage.js - Kvízképek fájlrendszeri mozgatása, másolása, ellenőrzése és takarítása
 * (Adatbázis-függőség nélkül: az aktív hivatkozásokat a hívó adattár adja át.)
 */

/**
 * Kérdéshez és ABCD opciókhoz tartozó képhivatkozások összegyűjtése (típushelyesen)
 * Támogatja a DB sort (options_json string) és a snapshot objektumot (options tömb) is.
 * @returns {{ paths: string[], parseError: boolean }}
 */
function extractQuestionImagePaths(questionObj) {
  const paths = [];
  let parseError = false;
  if (!questionObj || typeof questionObj !== 'object') {
    return { paths, parseError };
  }

  if (typeof questionObj.image_path === 'string' && questionObj.image_path.trim()) {
    paths.push(questionObj.image_path.trim());
  }

  let opts = null;
  if (Array.isArray(questionObj.options)) {
    opts = questionObj.options;
  } else if (typeof questionObj.options_json === 'string' && questionObj.options_json.trim()) {
    try {
      const parsed = JSON.parse(questionObj.options_json);
      if (Array.isArray(parsed)) opts = parsed;
    } catch {
      parseError = true;
    }
  }

  if (Array.isArray(opts)) {
    for (const opt of opts) {
      if (opt && typeof opt === 'object' && typeof opt.image_path === 'string' && opt.image_path.trim()) {
        paths.push(opt.image_path.trim());
      }
    }
  }

  return { paths, parseError };
}

/**
 * Pontos képútvonal-csere a megoldókulcsban (egyértékű string és többválasztós JSON tömb esetén is)
 * Szöveges opciók részsztringjeit nem módosítja.
 */
function remapCorrectAnswerImagePaths(correctAnswer, pathMap) {
  if (!correctAnswer || !pathMap || pathMap.size === 0) return correctAnswer;
  const raw = String(correctAnswer).trim();
  if (!raw) return correctAnswer;

  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        let changed = false;
        const mapped = parsed.map(item => {
          const s = String(item ?? '').trim();
          if (pathMap.has(s)) {
            changed = true;
            return pathMap.get(s);
          }
          return item;
        });
        return changed ? JSON.stringify(mapped) : correctAnswer;
      }
    } catch {
      // Nem JSON tömb -> sima szövegként kezeljük
    }
  }

  return pathMap.has(raw) ? pathMap.get(raw) : correctAnswer;
}

/**
 * Fájl SHA-256 tartalmi ujjlenyomatának kiszámítása névütközés-ellenőrzéshez
 */
function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * Helyi képfájl létezésének, típusának (rendes fájl) és olvashatóságának ellenőrzése
 */
function assertReadableLocalImageFile(fullPath, displayName) {
  let stat = null;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    throw Object.assign(
      new Error(`A csatolt képfájl (${displayName}) nem található a szerveren! Kérlek csatold újra a képet.`),
      { status: 400, code: 'MISSING_IMAGE_FILE' }
    );
  }
  if (!stat.isFile()) {
    throw Object.assign(
      new Error(`A csatolt képútvonal (${displayName}) nem érvényes fájl a szerveren!`),
      { status: 400, code: 'MISSING_IMAGE_FILE' }
    );
  }
  try {
    fs.accessSync(fullPath, fs.constants.R_OK);
  } catch {
    throw Object.assign(
      new Error(`A csatolt képfájl (${displayName}) nem olvasható a szerveren!`),
      { status: 500, code: 'IMAGE_READ_ERROR' }
    );
  }
}

/**
 * Hivatkozott helyi (temp, permanens kvízmappa vagy feltöltési gyökér) képfájlok meglétének
 * és olvashatóságának előellenőrzése mentés ELŐTT (K1 & K2 védelem).
 */
function validateLocalImagePathsExist(questions = []) {
  if (!Array.isArray(questions) || questions.length === 0) return;
  const tempDir = path.join(config.uploadsDir, 'quizzes', 'temp');

  for (const q of questions) {
    const { paths } = extractQuestionImagePaths(q);
    for (const relPath of paths) {
      if (relPath.startsWith('/uploads/quizzes/temp/')) {
        const fname = path.basename(relPath);
        assertReadableLocalImageFile(path.join(tempDir, fname), fname);
      } else if (/^\/uploads\/quizzes\/quiz-\d+\/[^/]+$/.test(relPath)) {
        const parts = relPath.split('/').filter(Boolean); // ['uploads', 'quizzes', 'quiz-123', 'kep.jpg']
        const quizFolder = parts[2];
        const fname = parts[3];
        assertReadableLocalImageFile(path.join(config.uploadsDir, 'quizzes', quizFolder, fname), fname);
      } else if (/^\/uploads\/[^/]+$/.test(relPath)) {
        const fname = path.basename(relPath);
        assertReadableLocalImageFile(path.join(config.uploadsDir, fname), fname);
      }
    }
  }
}

/**
 * Ideiglenes / feltöltési gyökér kép átmásolása a kvíz saját almappájába
 * SHA-256 tartalom-alapú névütközés-védelemmel (a régi kép bájtait soha nem írja felül!).
 */
function stageLocalImageForQuiz(quizId, relPath, stagedRemaps, createdFiles = null) {
  if (!relPath || typeof relPath !== 'string') return null;
  const trimmed = relPath.trim();
  const targetDir = path.join(config.uploadsDir, 'quizzes', `quiz-${quizId}`);
  const expectedPrefix = `/uploads/quizzes/quiz-${quizId}/`;
  const tempDir = path.join(config.uploadsDir, 'quizzes', 'temp');

  if (!trimmed || trimmed.startsWith(expectedPrefix)) return null;

  let sourceFullPath = null;
  if (trimmed.startsWith('/uploads/quizzes/temp/')) {
    sourceFullPath = path.join(tempDir, path.basename(trimmed));
  } else if (/^\/uploads\/[^/]+$/.test(trimmed)) {
    sourceFullPath = path.join(config.uploadsDir, path.basename(trimmed));
  } else {
    // Másik kvíz saját mappájára vagy külső URL-re mutató hivatkozást nem mozgatunk el
    return null;
  }

  if (stagedRemaps.has(trimmed)) {
    return stagedRemaps.get(trimmed).newRelativePath;
  }

  assertReadableLocalImageFile(sourceFullPath, path.basename(trimmed));

  fs.mkdirSync(targetDir, { recursive: true });
  const origName = path.basename(trimmed);
  let destName = origName;
  let newFilePath = path.join(targetDir, destName);

  if (fs.existsSync(newFilePath)) {
    const srcHash = computeFileSha256(sourceFullPath);
    const dstHash = computeFileSha256(newFilePath);
    if (srcHash !== dstHash) {
      // Azonos fájlnév, ELTÉRŐ tartalom -> új egyedi fájlnév, így a régi kép bájtait nem írjuk felül!
      const ext = path.extname(origName);
      const base = path.basename(origName, ext);
      destName = `${base}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
      newFilePath = path.join(targetDir, destName);
      fs.copyFileSync(sourceFullPath, newFilePath);
      if (Array.isArray(createdFiles)) createdFiles.push(newFilePath);
    }
  } else {
    fs.copyFileSync(sourceFullPath, newFilePath);
    if (Array.isArray(createdFiles)) createdFiles.push(newFilePath);
  }

  const newRelativePath = `${expectedPrefix}${destName}`;
  stagedRemaps.set(trimmed, { newRelativePath, sourceFullPath, sourceRelPath: trimmed });
  return newRelativePath;
}

/**
 * Sikertelen mentés / előkészítés során újonnan létrehozott célfájlok best-effort eltávolítása
 * (a meglévő képek és a forrás temp fájlok érintetlenek maradnak!).
 */
function unlinkCreatedFiles(createdFiles = []) {
  if (!Array.isArray(createdFiles)) return;
  for (const f of createdFiles) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  }
}

/**
 * Temp/gyökér képek előkészítése és átmásolása a kvíz végleges mappájába MÉG a DB tranzakció ELŐTT (K1 védelem).
 * Így I/O hiba esetén az adatbázis-tranzakció el sem indul, semmilyen félkész módosítás nem maradhat.
 */
function prepareQuestionsImagesForQuiz(quizId, questions = []) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return { preparedQuestions: questions, stagedRemaps: new Map(), createdFiles: [] };
  }

  const stagedRemaps = new Map();
  const createdFiles = [];

  try {
    const preparedQuestions = questions.map((q) => {
      const cloned = { ...q };
      const rowPathMap = new Map();

      if (cloned.image_path) {
        const mappedMain = stageLocalImageForQuiz(quizId, cloned.image_path, stagedRemaps, createdFiles);
        if (mappedMain && mappedMain !== cloned.image_path) {
          rowPathMap.set(String(cloned.image_path).trim(), mappedMain);
          cloned.image_path = mappedMain;
        }
      }

      let parsedOpts = null;
      const hadArrayOptions = Array.isArray(cloned.options);
      if (hadArrayOptions) {
        parsedOpts = cloned.options;
      } else if (typeof cloned.options_json === 'string' && cloned.options_json.trim()) {
        try {
          parsedOpts = JSON.parse(cloned.options_json);
        } catch (parseErr) {
          console.error('Figyelmeztetés: hibás options_json az előkészítésnél:', parseErr.message);
        }
      }

      if (Array.isArray(parsedOpts)) {
        let optsChanged = false;
        const mappedOpts = parsedOpts.map(opt => {
          if (opt && typeof opt === 'object' && typeof opt.image_path === 'string' && opt.image_path.trim()) {
            const oldOptImg = opt.image_path.trim();
            const mappedOpt = stageLocalImageForQuiz(quizId, oldOptImg, stagedRemaps, createdFiles);
            if (mappedOpt && mappedOpt !== oldOptImg) {
              rowPathMap.set(oldOptImg, mappedOpt);
              optsChanged = true;
              return { ...opt, image_path: mappedOpt };
            }
          }
          return opt;
        });
        if (optsChanged) {
          if (hadArrayOptions) {
            cloned.options = mappedOpts;
          } else {
            cloned.options_json = JSON.stringify(mappedOpts);
          }
        }
      }

      if (rowPathMap.size > 0 && cloned.correct_answer) {
        const remappedCorrect = remapCorrectAnswerImagePaths(cloned.correct_answer, rowPathMap);
        if (remappedCorrect !== cloned.correct_answer) {
          cloned.correct_answer = remappedCorrect;
        }
      }

      return cloned;
    });

    return { preparedQuestions, stagedRemaps, createdFiles };
  } catch (err) {
    // Ha az előkészítés félbeszakadt, a most létrehozott új fájlokat best-effort kitakarítjuk
    unlinkCreatedFiles(createdFiles);
    throw err;
  }
}

/**
 * Sikeres DB-commit után a már sehol nem hivatkozott temp/gyökér forrásfájlok törlése
 */
function removeUnreferencedSourceFiles(stagedRemaps, referencedPaths) {
  if (!stagedRemaps || stagedRemaps.size === 0) return;
  for (const info of stagedRemaps.values()) {
    if (info.sourceFullPath && fs.existsSync(info.sourceFullPath)) {
      if (!referencedPaths.has(info.sourceRelPath)) {
        try {
          fs.unlinkSync(info.sourceFullPath);
        } catch {}
      }
    }
  }
}

/**
 * A kvíz almappájában lévő, az aktív fájlnévlistán nem szereplő árva fájlok törlése
 */
function removeOrphanQuizFiles(quizId, activeFilenames) {
  const targetDir = path.join(config.uploadsDir, 'quizzes', `quiz-${quizId}`);
  if (!fs.existsSync(targetDir)) return;

  const files = fs.readdirSync(targetDir);
  for (const file of files) {
    if (!activeFilenames.has(file)) {
      try {
        fs.unlinkSync(path.join(targetDir, file));
      } catch (unlinkErr) {
        console.error(`Nem sikerült törölni az árva képet (${file}):`, unlinkErr);
      }
    }
  }
}

/**
 * Üres kvízkép-könyvtár eltávolítása
 */
function removeQuizDirIfEmpty(quizId) {
  const dir = path.join(config.uploadsDir, 'quizzes', `quiz-${quizId}`);
  if (!fs.existsSync(dir)) return;
  const remaining = fs.readdirSync(dir);
  if (remaining.length === 0) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Elavult, már nem hivatkozott ideiglenes képek törlése a quizzes/temp mappából
 */
function removeExpiredTempFiles(referencedTempFilenames, maxAgeHours = 24) {
  const tempDir = path.join(config.uploadsDir, 'quizzes', 'temp');
  if (!fs.existsSync(tempDir)) return;

  const now = Date.now();
  const maxAgeMs = maxAgeHours * 60 * 60 * 1000;
  const files = fs.readdirSync(tempDir);
  for (const file of files) {
    if (referencedTempFilenames.has(file)) continue; // Hivatkozott fájlt soha nem törlünk!
    const fullPath = path.join(tempDir, file);
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && (now - stat.mtimeMs >= maxAgeMs)) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Egyedi fájlhiba figyelmen kívül hagyása
    }
  }
}

/**
 * Kvízhez tartozó képfájlok átmásolása duplikáláskor az új kvíz almappájába
 * @returns {Map<string, string>} régi relatív útvonal -> új relatív útvonal
 */
function copyQuizImageFiles(originalQuizId, newQuizId) {
  const origDir = path.join(config.uploadsDir, 'quizzes', `quiz-${originalQuizId}`);
  const pathMap = new Map();
  if (!fs.existsSync(origDir)) return pathMap;

  const newDir = path.join(config.uploadsDir, 'quizzes', `quiz-${newQuizId}`);
  fs.mkdirSync(newDir, { recursive: true });

  const entries = fs.readdirSync(origDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile()) {
      fs.copyFileSync(path.join(origDir, entry.name), path.join(newDir, entry.name));
      pathMap.set(
        `/uploads/quizzes/quiz-${originalQuizId}/${entry.name}`,
        `/uploads/quizzes/quiz-${newQuizId}/${entry.name}`
      );
    }
  }

  return pathMap;
}

/**
 * Több forráskvízhez tartozó képfájlok átmásolása egyesítéskor az új kvíz almappájába (névütközés-mentesen)
 * @returns {Map<string, string>} régi relatív útvonal -> új relatív útvonal
 */
function copyMergedQuizImageFiles(sourceQuizIds, newQuizId) {
  const newDir = path.join(config.uploadsDir, 'quizzes', `quiz-${newQuizId}`);
  fs.mkdirSync(newDir, { recursive: true });

  const pathMap = new Map();
  for (const srcId of sourceQuizIds) {
    const origDir = path.join(config.uploadsDir, 'quizzes', `quiz-${srcId}`);
    if (fs.existsSync(origDir)) {
      const entries = fs.readdirSync(origDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile()) {
          const destName = `src_${srcId}_${entry.name}`;
          fs.copyFileSync(path.join(origDir, entry.name), path.join(newDir, destName));
          pathMap.set(
            `/uploads/quizzes/quiz-${srcId}/${entry.name}`,
            `/uploads/quizzes/quiz-${newQuizId}/${destName}`
          );
        }
      }
    }
  }

  return pathMap;
}

module.exports = {
  extractQuestionImagePaths,
  remapCorrectAnswerImagePaths,
  computeFileSha256,
  assertReadableLocalImageFile,
  validateLocalImagePathsExist,
  stageLocalImageForQuiz,
  unlinkCreatedFiles,
  prepareQuestionsImagesForQuiz,
  removeUnreferencedSourceFiles,
  removeOrphanQuizFiles,
  removeQuizDirIfEmpty,
  removeExpiredTempFiles,
  copyQuizImageFiles,
  copyMergedQuizImageFiles
};
