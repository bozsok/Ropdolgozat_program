/**
 * print-report.js - Nyomtatható A4 PDF értékelőlapok vezérlése (src/views/print-report.html)
 */

function getPrintSchoolYearLabel(startedAt) {
  let date = null;
  if (startedAt instanceof Date && !Number.isNaN(startedAt.getTime())) {
    date = startedAt;
  } else if (typeof startedAt === 'number' && Number.isFinite(startedAt)) {
    const parsed = new Date(startedAt);
    if (!Number.isNaN(parsed.getTime())) {
      date = parsed;
    }
  } else if (typeof startedAt === 'string') {
    const raw = startedAt.trim();
    const dateOnlyMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dateOnlyMatch) {
      const y = Number(dateOnlyMatch[1]);
      const mo = Number(dateOnlyMatch[2]);
      if (y && mo >= 1 && mo <= 12) {
        const startYear = mo >= 9 ? y : y - 1;
        return `${startYear}–${startYear + 1}. tanév`;
      }
    } else if (raw) {
      const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw)
        ? `${raw.replace(' ', 'T')}Z`
        : raw;
      const parsed = new Date(normalized);
      if (!Number.isNaN(parsed.getTime())) {
        date = parsed;
      }
    }
  }
  if (!date) date = new Date();

  let year;
  let month;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Budapest',
      year: 'numeric',
      month: '2-digit'
    }).formatToParts(date);
    year = Number(parts.find(p => p.type === 'year')?.value);
    month = Number(parts.find(p => p.type === 'month')?.value);
  } catch {
    year = date.getFullYear();
    month = date.getMonth() + 1;
  }
  if (!year || !month || month < 1 || month > 12) {
    year = date.getFullYear();
    month = date.getMonth() + 1;
  }
  const startYear = month >= 9 ? year : year - 1;
  return `${startYear}–${startYear + 1}. tanév`;
}

function formatPrintAnswer(raw) {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map(formatCode).join(' vagy ');
  } catch {}
  return formatCode(raw);
}

function renderPrintCorrectAnswer(q) {
  if (!q || !q.correct_answer) return '–';
  if (q.question_type === 'ABCD') {
    return renderAnswerDisplayHtml(q.correct_answer, q.options || []);
  }
  return formatPrintAnswer(q.correct_answer);
}

document.addEventListener('DOMContentLoaded', () => {
  const printBtn = document.getElementById('btn-print-report');
  if (printBtn) {
    printBtn.addEventListener('click', () => window.print());
  }

  const closeBtn = document.getElementById('btn-close-report');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => window.close());
  }

  (async function loadPrintReport() {
    const container = document.getElementById('print-pages-container');
    if (!container) return;

    const urlParams = new URLSearchParams(window.location.search);
    let sessionId = urlParams.get('sessionId');

    try {
      if (!sessionId) {
        // 1. Megpróbáljuk megkeresni az aktív dolgozatot, amelyben vannak diákok
        const sRes = await fetch('/api/admin/sessions/active');
        const active = sRes.ok ? await sRes.json() : [];
        const activeWithStudents = Array.isArray(active) ? active.find(s => s.participant_count > 0) : null;
        if (activeWithStudents) {
          sessionId = activeWithStudents.id;
        } else if (Array.isArray(active) && active.length > 0) {
          sessionId = active[0].id;
        } else {
          // 2. Ha nincs aktív dolgozat, az archívumból választjuk a legutóbbi kitöltött dolgozatot
          const allRes = await fetch('/api/admin/sessions');
          if (allRes.ok) {
            const all = await allRes.json();
            const withStudents = Array.isArray(all) ? (all.find(s => s.participant_count > 0) || all[0]) : null;
            if (withStudents) sessionId = withStudents.id;
          }
        }
      }

      if (!sessionId) {
        container.innerHTML = '<div class="print-status-msg print-status-error">Nem található aktív vagy megadott dolgozat!</div>';
        return;
      }

      const res = await fetch('/api/admin/sessions/' + sessionId + '/matrix');
      const data = await res.json();
      if (!res.ok) {
        container.innerHTML = '<div class="print-status-msg print-status-error">Hiba a dolgozat adatainak betöltésekor!</div>';
        return;
      }

      const { session, questions, participants, answers, totalMaxPoints } = data;
      const answerMap = new Map();
      answers.forEach(a => answerMap.set(a.participant_id + ':' + a.question_id, a));

      if (participants.length === 0) {
        container.innerHTML = '<div class="print-status-msg">Nincs diák ebben a dolgozatban.</div>';
        return;
      }

      container.innerHTML = '';
      const allOnePoint = questions.length > 0 && questions.every(q => Number(q.points) === 1);
      const schoolYearLabel = getPrintSchoolYearLabel(session.started_at);
      const formatPts = (v) => String(v === undefined || v === null ? 0 : v).replace('.', ',');
      participants.forEach(p => {
        const page = document.createElement('div');
        page.className = 'print-page';

        page.innerHTML = `
          <div class="print-header">
            <div class="print-header-left">
              <img src="/img/logo.png" alt="Okoskodó" class="print-header-logo">
              <div>
                <h2 class="print-title">${escapeHtml(session.quiz_title)}</h2>
                <div class="print-meta">Tantárgy: <strong>${escapeHtml(session.subject_name)}</strong> | Évfolyam: <strong>${escapeHtml(session.grade_level)}. évfolyam</strong> | <strong>${escapeHtml(schoolYearLabel)}</strong></div>
              </div>
            </div>
            <div class="print-header-right">
              <div class="print-student-name">${escapeHtml(p.student_name)}</div>
              <div class="print-meta">${p.pc_number ? escapeHtml(p.pc_number) + '. gép' : 'Diák'} | Dátum: <strong>${new Date().toLocaleDateString('hu-HU')}</strong></div>
            </div>
          </div>

          <div class="print-score-box">
            <div class="print-score-main">${escapeHtml(formatPts(p.total_points))} / ${escapeHtml(formatPts(totalMaxPoints))} pont (${escapeHtml(p.percentage)}%)</div>
            <div class="print-score-grade">Érdemjegy: ${escapeHtml(p.gradeText)}</div>
            ${allOnePoint ? '<div class="print-score-note">Minden helyes válasz 1 pontot, a hibás 0 pontot ér. Részpont (0,5 pont) adható.</div>' : ''}
          </div>

          <div class="print-questions-section">
            <h3 class="print-section-title">Kérdések és válaszok:</h3>
            ${questions.map((q, idx) => {
              const a = answerMap.get(p.id + ':' + q.id);
              const isCor = a && a.eval_status === 'CORRECT';
              const isPartial = a && a.eval_status === 'PARTIAL';
              const statusCls = isCor ? 'print-correct' : (isPartial ? 'print-partial' : 'print-wrong');
              const statusText = isCor ? '✓ Helyes' : (isPartial ? '◐ Részpontszám – tanári értékelés' : '✗ Hibás');
              const submittedHtml = a ? renderAnswerDisplayHtml(a.submitted_answer, q.options || []) : '–';
              const correctHtml = renderPrintCorrectAnswer(q);
              const ptsSuffix = allOnePoint ? '' : ` (${formatPts(q.points)}p)`;
              const earnedText = isPartial
                ? `${formatPts(a ? a.points_earned : 0)} / ${formatPts(q.points)} pont`
                : `${formatPts(a ? a.points_earned : 0)}p`;
              return `
                <div class="print-question-item">
                  <div class="print-q-title">${idx + 1}. ${formatCode(q.question_text)}${ptsSuffix}</div>
                  ${q.image_path ? `<div class="print-q-image"><img src="${escapeHtml(q.image_path)}" alt="Kérdés képe"></div>` : ''}
                  <div class="print-answer-row">
                    <span>Adott válasz:</span>
                    <strong>${submittedHtml}</strong>
                  </div>
                  <div class="print-status-row ${statusCls}">${statusText} (${earnedText})</div>
                  ${!isCor ? `<div class="print-answer-row print-correct-row"><span>Helyes válasz:</span> <strong>${correctHtml}</strong></div>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        `;

        container.appendChild(page);
      });
    } catch (err) {
      container.innerHTML = '<div class="print-status-msg print-status-error">Hiba történt az értékelőlapok betöltésekor: ' + escapeHtml(err.message) + '</div>';
    }
  })();
});
