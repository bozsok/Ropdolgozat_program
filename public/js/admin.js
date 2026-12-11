/**
 * admin.js - Tanári 1. Monitor kliensoldali logika (Zero-Build Vanilla ES6, 100% Offline)
 */

(function () {
  'use strict';

  // Állapot
  let socket = null;
  let currentSessionId = null;
  let pendingFinishSessionId = null;
  let activeSessionsList = [];
  let subjectsList = [];
  let quizzesList = [];
  let currentTab = 'tab-live';

  // DOM Elemek
  const loginModal = document.getElementById('login-modal');
  const inputPin = document.getElementById('input-pin');
  const btnLoginSubmit = document.getElementById('btn-login-submit');
  const btnLogout = document.getElementById('btn-logout');
  const adminLogoLink = document.getElementById('admin-logo-link');
  const headerMetaBox = document.getElementById('header-meta-box');
  const badgeNavBar = document.getElementById('badge-nav-bar');
  const adminMainContainer = document.getElementById('admin-main-container');

  const liveBadgesList = document.getElementById('live-badges-list');
  const navTabBtns = document.querySelectorAll('.nav-tab-btn');
  const tabContents = document.querySelectorAll('.admin-tab-content');
  const tabBtnLive = document.getElementById('tab-btn-live');

  // Mátrix elemek
  const noActiveSessionBox = document.getElementById('no-active-session-box');
  const activeSessionPanel = document.getElementById('active-session-panel');
  const sessionBadgeChannel = document.getElementById('session-badge-channel');
  const liveSessionTitle = document.getElementById('live-session-title');
  const liveSessionInfo = document.getElementById('live-session-info');
  const btnToggleKpi = document.getElementById('btn-toggle-kpi');
  const adminKpiGrid = document.getElementById('admin-kpi-grid');
  let isKpiVisible = localStorage.getItem('ropdolgozat_kpi_visible') === 'true';

  function applyKpiVisibility() {
    if (!adminKpiGrid) return;
    if (isKpiVisible) {
      adminKpiGrid.classList.add('is-visible');
      if (btnToggleKpi) {
        btnToggleKpi.classList.add('active');
        btnToggleKpi.title = 'KPI mutatók elrejtése';
      }
    } else {
      adminKpiGrid.classList.remove('is-visible');
      if (btnToggleKpi) {
        btnToggleKpi.classList.remove('active');
        btnToggleKpi.title = 'KPI mutatók megjelenítése';
      }
    }
  }

  if (btnToggleKpi) {
    btnToggleKpi.addEventListener('click', () => {
      isKpiVisible = !isKpiVisible;
      localStorage.setItem('ropdolgozat_kpi_visible', String(isKpiVisible));
      applyKpiVisibility();
    });
  }

  const btnFinishSession = document.getElementById('btn-finish-session');
  const btnAdminStartRace = document.getElementById('btn-admin-start-race');
  const badgeSessionFinished = document.getElementById('badge-session-finished');
  const matrixTable = document.getElementById('matrix-table');
  const matrixHeadRow = document.getElementById('matrix-head-row');
  const matrixBody = document.getElementById('matrix-body');

  const btnExportExcel = document.getElementById('btn-export-excel');
  const btnExportHtml = document.getElementById('btn-export-html');
  const btnExportZip = document.getElementById('btn-export-zip');
  const btnExportPrint = document.getElementById('btn-export-print');

  // Reports (Archívum) elemek
  const reportsCardsContainer = document.getElementById('reports-cards-container');
  const inputSearchReports = document.getElementById('input-search-reports');
  const selectFilterReportsClass = document.getElementById('select-filter-reports-class');
  const btnRefreshReports = document.getElementById('btn-refresh-reports');
  let allReports = [];

  function formatSessionMode(mode) {
    const modeMap = {
      'STUDENT_PACED': 'Diák-tempó',
      'OPEN_NAVIGATION': 'Szabad navigáció',
      'SPACE_RACE': 'Űrhajós csapatverseny',
      'TEACHER_PACED': 'Tanári léptetés'
    };
    return modeMap[mode] || mode || 'Diák-tempó';
  }

  // Start modal
  const modalStartSession = document.getElementById('modal-start-session');
  const btnOpenStartModal = document.getElementById('btn-open-start-modal');
  const btnOpenStartModalAlt = document.getElementById('btn-open-start-modal-alt');
  const startSubjectId = document.getElementById('start-subject-id');
  const startGradeLevel = document.getElementById('start-grade-level');
  const startClassChips = document.getElementById('start-class-chips');
  const startSelectedClasses = new Set();
  let cachedAdminClasses = [];
  const startQuizId = document.getElementById('start-quiz-id');
  const startMode = document.getElementById('start-mode');
  const startTimeLimit = document.getElementById('start-time-limit');
  const startShuffleQuestions = document.getElementById('start-shuffle-questions');
  const startShuffleOptions = document.getElementById('start-shuffle-options');
  const startShowFeedback = document.getElementById('start-show-feedback');
  const formStartSession = document.getElementById('form-start-session');

  // Teacher Paced (Tanári léptetés) vezérlősáv elemei
  const teacherPacedControls = document.getElementById('teacher-paced-controls');
  const btnTpPrev = document.getElementById('btn-tp-prev');
  const btnTpNext = document.getElementById('btn-tp-next');
  const tpQuestionSelect = document.getElementById('tp-question-select');
  const tpQuestionPreview = document.getElementById('tp-question-preview');
  const tpAnsweredCounter = document.getElementById('tp-answered-counter');
  let tpStepInFlight = false;

  // Tesztszerkesztő elemek
  const quizzesListContainer = document.getElementById('quizzes-list-container');
  const btnNewQuiz = document.getElementById('btn-new-quiz');
  const btnMergeQuizzes = document.getElementById('btn-merge-quizzes');
  const modalMergeQuizzes = document.getElementById('modal-merge-quizzes');
  const mergeQuizSource1 = document.getElementById('merge-quiz-source-1');
  const mergeQuizSource2 = document.getElementById('merge-quiz-source-2');
  const mergeQuizNewTitle = document.getElementById('merge-quiz-new-title');
  const mergeQuizTargetFolder = document.getElementById('merge-quiz-target-folder');
  const mergeQuizTimeLimit = document.getElementById('merge-quiz-time-limit');
  const mergeQuizSummaryBox = document.getElementById('merge-quiz-summary-box');
  const btnSubmitMergeQuizzes = document.getElementById('btn-submit-merge-quizzes');
  const btnNewFolder = document.getElementById('btn-new-folder');
  const btnImportQuizPdf = document.getElementById('btn-import-quiz-pdf');
  const modalImportQuizPdf = document.getElementById('modal-import-quiz-pdf');
  const importPdfSubjectId = document.getElementById('import-pdf-subject-id');
  const importPdfGrade = document.getElementById('import-pdf-grade');
  const quizPdfDropzone = document.getElementById('quiz-pdf-dropzone');
  const inputQuizPdfFile = document.getElementById('input-quiz-pdf-file');
  const quizPdfSelectedFileInfo = document.getElementById('quiz-pdf-selected-file-info');
  const quizPdfSelectedFileName = document.getElementById('quiz-pdf-selected-file-name');
  const quizPdfImportStatus = document.getElementById('quiz-pdf-import-status');
  const btnSubmitImportQuizPdf = document.getElementById('btn-submit-import-quiz-pdf');
  let selectedQuizPdfFile = null;
  const quizBreadcrumbsBar = document.getElementById('quiz-breadcrumbs-bar');
  const quizBreadcrumbsList = document.getElementById('quiz-breadcrumbs-list');
  const quizEditorCard = document.getElementById('quiz-editor-card');
  const btnCloseEditor = document.getElementById('btn-close-editor');
  const editQuizId = document.getElementById('edit-quiz-id');
  const editQuizFolderId = document.getElementById('edit-quiz-folder-id');
  const editSubjectId = document.getElementById('edit-subject-id');
  const editGradeLevel = document.getElementById('edit-grade-level');
  const editTimeLimit = document.getElementById('edit-time-limit');
  const editQuizTitle = document.getElementById('edit-quiz-title');
  const editorQuestionsList = document.getElementById('editor-questions-list');
  const btnAddQuestion = document.getElementById('btn-add-question');
  const btnSaveQuiz = document.getElementById('btn-save-quiz');

  // Mapparendszer állapotváltozói
  let currentFolderId = null;
  let currentBreadcrumbs = [];
  let pendingDeleteFolderId = null;

  // Névsor elemek
  const adminRosterClassList = document.getElementById('admin-roster-class-list');
  const rosterClassCountBadge = document.getElementById('roster-class-count-badge');
  const rosterStudentCountPill = document.getElementById('roster-student-count-pill');
  const btnToggleRosterMode = document.getElementById('btn-toggle-roster-mode');
  const btnToggleRosterModeText = document.getElementById('btn-toggle-roster-mode-text');
  const rosterColumnsView = document.getElementById('roster-columns-view');
  const rosterRawEditView = document.getElementById('roster-raw-edit-view');
  const rosterEditorBox = document.getElementById('roster-editor-box');
  const rosterClassTitle = document.getElementById('roster-class-title');
  const rosterNamesTextarea = document.getElementById('roster-names-textarea');
  const btnSaveRoster = document.getElementById('btn-save-roster');
  const btnNewClass = document.getElementById('btn-new-class');
  const btnDeleteClass = document.getElementById('btn-delete-class');
  let selectedRosterClass = null;
  let isRosterRawEditMode = false;

  // Modális jóváhagyások állapotváltozói (Calm Learner UX)
  let pendingDeleteParticipantId = null;
  let pendingSeatChangeParticipantId = null;
  let pendingDeleteSessionId = null;
  let pendingDeleteQuizId = null;
  let pendingMoveQuizId = null;
  let pendingMoveFolderId = null;

  /**
   * Rendszerértesítés megjelenítése elegáns modálban (böngészős alert helyett)
   */
  function showAdminAlert(title, message) {
    const titleEl = document.getElementById('admin-alert-title');
    const msgEl = document.getElementById('admin-alert-message');
    if (titleEl) titleEl.textContent = title || 'Értesítés';
    if (msgEl) msgEl.textContent = message || '';
    openModal('modal-admin-alert');
  }

  function openLoginModal() {
    openModal('login-modal');
    if (adminMainContainer) adminMainContainer.style.display = 'none';
    if (badgeNavBar) badgeNavBar.style.display = 'none';
    if (headerMetaBox) headerMetaBox.style.display = 'none';
    if (inputPin) {
      inputPin.value = '';
      setTimeout(() => inputPin.focus(), 100);
    }
  }

  function closeLoginModal() {
    closeModal('login-modal');
    if (adminMainContainer) adminMainContainer.style.display = 'block';
    if (badgeNavBar) badgeNavBar.style.display = 'flex';
    if (headerMetaBox) headerMetaBox.style.display = 'flex';
  }

  /**
   * Alkalmazás indítása
   */
  async function init() {
    // Hitelesítés ellenőrzése
    const isAuth = await checkAuth();
    if (!isAuth) {
      openLoginModal();
      return;
    }

    closeLoginModal();
    applyKpiVisibility();
    setupSocket();
    initSettingsHandlers();
    await loadInitialData();
    loadSettings();
  }

  /**
   * Hitelesítés ellenőrzése
   */
  function updateDefaultPinWarning(isDefaultPin) {
    const banner = document.getElementById('default-pin-warning');
    if (!banner) return;
    banner.style.display = isDefaultPin ? 'flex' : 'none';
    const dismissBtn = document.getElementById('btn-dismiss-pin-warning');
    if (dismissBtn && !dismissBtn.dataset.bound) {
      dismissBtn.dataset.bound = '1';
      dismissBtn.addEventListener('click', () => {
        banner.style.display = 'none';
      });
    }
  }

  async function checkAuth() {
    try {
      const res = await fetch('/api/auth/check');
      const data = await res.json();
      if (data.isAuthenticated) {
        updateDefaultPinWarning(Boolean(data.isDefaultPin));
      }
      return !!data.isAuthenticated;
    } catch {
      return false;
    }
  }

  // Bejelentkezés
  btnLoginSubmit.addEventListener('click', async () => {
    const pin = inputPin.value.trim();
    if (!pin) return;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        updateDefaultPinWarning(Boolean(data.isDefaultPin));
        closeLoginModal();
        applyKpiVisibility();
        setupSocket();
        initSettingsHandlers();
        await loadInitialData();
        loadSettings();
      } else {
        showAdminAlert('🔐 Helytelen tanári jelszó', data.message || 'A megadott tanári jelszó érvénytelen!');
        inputPin.value = '';
        inputPin.focus();
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült kapcsolatot létesíteni a szerverrel a bejelentkezés során.');
    }
  });

  inputPin.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      btnLoginSubmit.click();
    }
  });

  // Kijelentkezés (a Tanári munkaállomás URL-jelölésének megőrzésével)
  btnLogout.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    const isTeacherWs = sessionStorage.getItem('ropdolgozat_workstation') === 'tanar';
    window.location.href = isTeacherWs ? '/?gep=tanar&logout=1' : '/';
  });

  // Logóra kattintás: mindig a 'Jelenleg nincs folyamatban lévő dolgozat' kezdőképernyőt jeleníti meg
  if (adminLogoLink) {
    adminLogoLink.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('tab-live');
      showNoSessionView();
      renderBadges();
    });
  }

  /**
   * Kezdeti adatok betöltése
   */
  async function loadInitialData() {
    await loadSubjects();
    await loadActiveSessions();
    await loadQuizzes();
    await loadRosterClasses();

    // Ha van éppen aktív dolgozat, automatikusan megnyitjuk az elsőt
    if (activeSessionsList.length > 0) {
      switchSession(activeSessionsList[0].id);
    } else {
      showNoSessionView();
    }
  }

  /**
   * Socket.io inicializálása
   */
  function setupSocket() {
    if (socket || typeof io === 'undefined') return;
    socket = io();

    // Újracsatlakozáskor automatikus állapot-újraszinkronizálás (Report 14 / 20.)
    socket.on('connect', () => {
      loadActiveSessions();
      if (currentSessionId) {
        socket.emit('join:session', { sessionId: currentSessionId, role: 'teacher' });
        switchSession(currentSessionId);
      }
    });

    socket.on('badges:changed', () => {
      loadActiveSessions();
    });

    socket.on('matrix:updated', (data) => {
      if (currentSessionId && String(data.session.id) === String(currentSessionId)) {
        renderMatrix(data);
      }
    });

    socket.on('participant:focus_lost', (data) => {
      // Csak az aktuálisan kezelt dolgozat fókuszvesztéseit jelezzük ki (Report 14 / 21.)
      if (!data || !currentSessionId || String(data.sessionId) === String(currentSessionId)) {
        showToast(`⚠️ Fókuszvesztés: ${escapeHtml(data.studentName)} (${data.focusLostCount}x)`, 'danger');
      }
    });

    socket.on('session:finished', (data) => {
      if (currentSessionId && (!data || !data.sessionId || String(data.sessionId) === String(currentSessionId))) {
        showToast('A dolgozat befejeződött!', 'info');
        switchSession(currentSessionId);
      }
    });

    socket.on('race:started', () => {
      if (btnAdminStartRace) btnAdminStartRace.style.display = 'none';
    });

    socket.on('session:question_changed', (data) => {
      if (currentSessionId && (!data || !data.sessionId || String(data.sessionId) === String(currentSessionId))) {
        switchSession(currentSessionId);
      }
    });
  }

  /**
   * Felső Live Badges Sáv (Single Source of Truth)
   */
  async function loadActiveSessions() {
    try {
      const res = await fetch('/api/admin/sessions/active');
      if (!res.ok) return;
      activeSessionsList = await res.json();
      renderBadges();
    } catch (err) {
      console.error('Hiba az aktív munkamenetek lekérésekor:', err);
    }
  }

  function getSubjectTheme(subjectName) {
    const norm = String(subjectName || '').toLowerCase().trim();
    if (norm.includes('digit') || norm.includes('info')) {
      return { cssClass: 'badge-subject-digital', color: '#38bdf8' };
    }
    if (norm.includes('tech')) {
      return { cssClass: 'badge-subject-tech', color: '#fbbf24' };
    }
    if (norm.includes('fejl') || norm.includes('fogl')) {
      return { cssClass: 'badge-subject-dev', color: '#c084fc' };
    }
    return { cssClass: 'badge-subject-other', color: '#2dd4bf' };
  }

  function renderBadges() {
    liveBadgesList.innerHTML = '';
    if (activeSessionsList.length === 0) {
      liveBadgesList.innerHTML = '<span style="color: #64748b; font-size: 0.85rem; padding: 4px;">Nincs futó dolgozat</span>';
      return;
    }

    activeSessionsList.forEach(session => {
      const theme = getSubjectTheme(session.subject_name);
      const isCurrent = String(session.id) === String(currentSessionId);
      const badge = document.createElement('div');
      badge.className = `live-badge ${theme.cssClass} ${isCurrent ? 'badge-active' : ''}`;
      badge.title = `${session.subject_name} ${session.grade_level}. évfolyam – „${session.quiz_title}” (${session.participant_count} diák)`;
      badge.innerHTML = `
        <span class="badge-subject-dot" style="background-color: ${theme.color};"></span>
        <span class="badge-text-compact">${escapeHtml(session.grade_level)}. évf. · ${escapeHtml(session.quiz_title)}</span>
        <span class="badge-count-pill">${session.participant_count}</span>
      `;

      badge.addEventListener('click', () => {
        switchSession(session.id);
      });

      liveBadgesList.appendChild(badge);
    });
  }

  /**
   * Váltás egy adott munkamenet élő mátrixára
   */
  async function switchSession(sessionId) {
    // Ha volt előző dolgozat, kilépünk annak a szobájából (Report 14 / 20.)
    if (currentSessionId && String(currentSessionId) !== String(sessionId) && socket) {
      socket.emit('leave:session', { sessionId: currentSessionId });
    }
    currentSessionId = sessionId;
    renderBadges();

    if (socket) {
      socket.emit('join:session', { sessionId, role: 'teacher' });
    }

    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/matrix`);
      const data = await res.json();
      if (!res.ok) {
        showNoSessionView();
        return;
      }

      noActiveSessionBox.style.display = 'none';
      activeSessionPanel.style.display = 'block';

      // Fejléc és státusz frissítése
      const isFinished = data.session.status === 'FINISHED';
      const classMeta = data.session.class_name ? ` | Osztály: ${escapeHtml(data.session.class_name)}` : '';
      if (isFinished) {
        if (sessionBadgeChannel) {
          sessionBadgeChannel.className = 'admin-session-finished-pill';
          sessionBadgeChannel.innerHTML = '<span class="material-symbols-outlined" style="font-size: 14px;">lock</span><span>Lezárva</span>';
        }
        liveSessionTitle.textContent = data.session.quiz_title;
        const endedFormatted = data.session.ended_at ? data.session.ended_at.replace('T', ' ').substring(0, 16) : '–';
        liveSessionInfo.textContent = `Tantárgy: ${data.session.subject_name} | Évfolyam: ${data.session.grade_level}. évfolyam${classMeta} | Mód: ${formatSessionMode(data.session.mode)} | Befejezve: ${endedFormatted}`;
        if (btnFinishSession) btnFinishSession.style.display = 'none';
        if (btnAdminStartRace) btnAdminStartRace.style.display = 'none';
      } else {
        if (sessionBadgeChannel) {
          sessionBadgeChannel.className = 'admin-session-badge';
          sessionBadgeChannel.innerHTML = '<span class="admin-pulse-dot"></span><span>Kitöltés folyamatban</span>';
        }
        liveSessionTitle.textContent = data.session.quiz_title;
        liveSessionInfo.textContent = `Tantárgy: ${data.session.subject_name} | Évfolyam: ${data.session.grade_level}. évfolyam${classMeta} | Mód: ${formatSessionMode(data.session.mode)}`;
        if (btnFinishSession) btnFinishSession.style.display = 'inline-flex';

        if (btnAdminStartRace) {
          const isSpaceRace = data.session.mode === 'SPACE_RACE';
          const isWaiting = isSpaceRace && (!data.session.current_question_index || data.session.current_question_index === 0);
          btnAdminStartRace.style.display = isWaiting ? 'inline-flex' : 'none';
        }
      }

      // Export linkek beállítása
      if (btnExportExcel) btnExportExcel.href = `/api/admin/export/excel/${sessionId}`;
      if (btnExportHtml) btnExportHtml.href = `/api/admin/export/html/${sessionId}`;
      if (btnExportZip) btnExportZip.href = `/api/admin/export/zip/${sessionId}`;
      if (btnExportPrint) btnExportPrint.href = `/print?sessionId=${sessionId}`;

      const exportCenterExcel = document.getElementById('export-center-excel');
      const exportCenterHtml = document.getElementById('export-center-html');
      const exportCenterZip = document.getElementById('export-center-zip');
      const exportCenterPrint = document.getElementById('export-center-print');
      if (exportCenterExcel) exportCenterExcel.href = `/api/admin/export/excel/${sessionId}`;
      if (exportCenterHtml) exportCenterHtml.href = `/api/admin/export/html/${sessionId}`;
      if (exportCenterZip) exportCenterZip.href = `/api/admin/export/zip/${sessionId}`;
      if (exportCenterPrint) exportCenterPrint.href = `/print?sessionId=${sessionId}`;

      const liveExportExcel = document.getElementById('live-export-excel');
      const liveExportPrint = document.getElementById('live-export-print');
      const liveExportHtml = document.getElementById('live-export-html');
      const liveExportZip = document.getElementById('live-export-zip');
      const liveExportSubtitle = document.getElementById('live-export-modal-subtitle');
      if (liveExportExcel) liveExportExcel.href = `/api/admin/export/excel/${sessionId}`;
      if (liveExportPrint) liveExportPrint.href = `/print?sessionId=${sessionId}`;
      if (liveExportHtml) liveExportHtml.href = `/api/admin/export/html/${sessionId}`;
      if (liveExportZip) liveExportZip.href = `/api/admin/export/zip/${sessionId}`;
      if (liveExportSubtitle && data.session) {
        liveExportSubtitle.textContent = `${data.session.quiz_title} (${data.session.grade_level}. évf.)`;
      }

      renderMatrix(data);

      // Biztosítjuk, hogy a tab-live fül legyen aktív
      switchTab('tab-live');
    } catch (err) {
      console.error('Hiba a mátrix betöltésekor:', err);
    }
  }

  function showNoSessionView() {
    if (currentSessionId && socket) {
      socket.emit('leave:session', { sessionId: currentSessionId });
    }
    currentSessionId = null;
    noActiveSessionBox.style.display = 'flex';
    activeSessionPanel.style.display = 'none';
    if (sessionBadgeChannel) {
      sessionBadgeChannel.className = 'live-badge badge-active';
      sessionBadgeChannel.textContent = '🟢 ÉLŐ';
    }
    if (badgeSessionFinished) {
      badgeSessionFinished.style.display = 'none';
    }
    if (btnFinishSession) {
      btnFinishSession.style.display = 'inline-block';
    }
    if (teacherPacedControls) {
      teacherPacedControls.style.display = 'none';
    }
  }

  /**
   * 4 Kompakt KPI Összegző Kártya Kiszámítása és Megjelenítése
   */
  function renderKpiCards(data) {
    const { questions = [], participants = [], answers = [] } = data;

    const kpiAvgGrade = document.getElementById('kpi-avg-grade');
    const kpiAvgPercent = document.getElementById('kpi-avg-percent');
    const kpiAvgDesc = document.getElementById('kpi-avg-desc');

    const kpiCompletedCount = document.getElementById('kpi-completed-count');
    const kpiCompletedPercent = document.getElementById('kpi-completed-percent');
    const kpiCompletedDesc = document.getElementById('kpi-completed-desc');

    const kpiHardestTitle = document.getElementById('kpi-hardest-title');
    const kpiHardestRate = document.getElementById('kpi-hardest-rate');

    const kpiBestTitle = document.getElementById('kpi-best-title');
    const kpiBestRate = document.getElementById('kpi-best-rate');

    // 1. KÁRTYA: Osztályátlag és százalék
    if (participants.length > 0) {
      let sumGrades = 0;
      let sumPercentages = 0;
      let validCount = 0;

      participants.forEach(p => {
        if (p.grade) {
          sumGrades += Number(p.grade);
          sumPercentages += Number(p.percentage || 0);
          validCount++;
        }
      });

      if (validCount > 0 && answers.length > 0) {
        const avgGrade = (sumGrades / validCount).toFixed(1);
        const avgPct = Math.round(sumPercentages / validCount);

        if (kpiAvgGrade) kpiAvgGrade.textContent = avgGrade;
        if (kpiAvgPercent) kpiAvgPercent.textContent = `${avgPct}%`;

        if (kpiAvgDesc) {
          const numAvg = parseFloat(avgGrade);
          if (numAvg >= 4.5) {
            kpiAvgDesc.textContent = 'Kiemelkedő felkészültség';
          } else if (numAvg >= 3.5) {
            kpiAvgDesc.textContent = 'Stabil, jó felkészültség';
          } else if (numAvg >= 2.5) {
            kpiAvgDesc.textContent = 'Közepes szint, gyakorlást igényel';
          } else {
            kpiAvgDesc.textContent = 'Alapos átismétlés szükséges';
          }
        }
      } else {
        if (kpiAvgGrade) kpiAvgGrade.textContent = '–';
        if (kpiAvgPercent) kpiAvgPercent.textContent = '–%';
        if (kpiAvgDesc) kpiAvgDesc.textContent = 'Még nincs leadott válasz';
      }
    } else {
      if (kpiAvgGrade) kpiAvgGrade.textContent = '–';
      if (kpiAvgPercent) kpiAvgPercent.textContent = '–%';
      if (kpiAvgDesc) kpiAvgDesc.textContent = 'Még nem csatlakozott diák';
    }

    // 2. KÁRTYA: Leadott dolgozatok
    const totalStudents = participants.length;
    const finishedStudents = participants.filter(p => p.is_finished).length;
    const pendingStudents = totalStudents - finishedStudents;
    const finishPercent = totalStudents > 0 ? Math.round((finishedStudents / totalStudents) * 100) : 0;

    if (kpiCompletedCount) kpiCompletedCount.textContent = `${finishedStudents} / ${totalStudents}`;
    if (kpiCompletedPercent) kpiCompletedPercent.textContent = `${finishPercent}%`;

    if (kpiCompletedDesc) {
      if (totalStudents === 0) {
        kpiCompletedDesc.textContent = 'Még nem csatlakozott diák';
      } else if (finishedStudents === totalStudents) {
        kpiCompletedDesc.textContent = 'Minden tanuló leadta';
      } else if (pendingStudents === 1) {
        kpiCompletedDesc.textContent = '1 tanuló még válaszol';
      } else if (finishedStudents === 0) {
        kpiCompletedDesc.textContent = `${pendingStudents} tanuló még dolgozik`;
      } else {
        kpiCompletedDesc.textContent = `${pendingStudents} tanuló még válaszol`;
      }
    }

    // 3. és 4. KÁRTYA: Legnehezebb és legjobb feladat számítása
    if (questions.length > 0 && answers.length > 0) {
      const qStats = questions.map((q, idx) => {
        const qAnswers = answers.filter(a => a.question_id === q.id);
        if (qAnswers.length === 0) return null;

        const maxPossiblePoints = q.points * qAnswers.length;
        const totalEarnedPoints = qAnswers.reduce((sum, a) => sum + (Number(a.points_earned) || 0), 0);
        const rate = maxPossiblePoints > 0 ? Math.round((totalEarnedPoints / maxPossiblePoints) * 100) : 0;

        let title = q.question_text || `K${idx + 1}`;
        if (title.length > 18) {
          title = title.substring(0, 16) + '…';
        }

        return {
          idx: idx + 1,
          title: `${idx + 1}. ${title}`,
          rate,
          answersCount: qAnswers.length
        };
      }).filter(Boolean);

      if (qStats.length > 0) {
        const sorted = [...qStats].sort((a, b) => a.rate - b.rate);
        const hardest = sorted[0];
        const best = sorted[sorted.length - 1];

        if (kpiHardestTitle) kpiHardestTitle.textContent = hardest.title;
        if (kpiHardestRate) kpiHardestRate.textContent = `${hardest.rate}%`;

        if (kpiBestTitle) kpiBestTitle.textContent = best.title;
        if (kpiBestRate) kpiBestRate.textContent = `${best.rate}%`;
      } else {
        if (kpiHardestTitle) kpiHardestTitle.textContent = '–';
        if (kpiHardestRate) kpiHardestRate.textContent = '–';
        if (kpiBestTitle) kpiBestTitle.textContent = '–';
        if (kpiBestRate) kpiBestRate.textContent = '–';
      }
    } else {
      if (kpiHardestTitle) kpiHardestTitle.textContent = '–';
      if (kpiHardestRate) kpiHardestRate.textContent = '–';
      if (kpiBestTitle) kpiBestTitle.textContent = '–';
      if (kpiBestRate) kpiBestRate.textContent = '–';
    }
  }

  /**
   * Tanuló monogramjának képzése az avatárhoz
   */
  function getStudentInitials(name) {
    if (!name) return '??';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  let lastMatrixData = null;
  let isMatrixAnonymous = false;

  /**
   * Tanári léptetés (Teacher Paced) vezérlősáv kirajzolása és szinkronizálása
   */
  function renderTeacherPacedBar(data) {
    if (!teacherPacedControls) return;
    const { questions = [], participants = [], answers = [], session } = data || {};
    const isActiveTp = Boolean(session && session.mode === 'TEACHER_PACED' && session.status === 'ACTIVE' && questions.length > 0);

    if (!isActiveTp) {
      teacherPacedControls.style.display = 'none';
      return;
    }

    teacherPacedControls.style.display = 'flex';
    const total = questions.length;
    const rawIdx = Number(session.current_question_index) || 0;
    const isReviewPhase = rawIdx >= total;
    const currentIdx = Math.max(0, Math.min(total - 1, rawIdx));
    const activeQ = questions[currentIdx];

    if (tpQuestionSelect) {
      tpQuestionSelect.innerHTML = questions.map((q, idx) => {
        const plain = stripFormatting(String(q.question_text || '').replace(/<[^>]*>/g, ''));
        const shortTxt = plain.length > 36 ? `${plain.slice(0, 36)}…` : plain;
        return `<option value="${idx}" ${idx === currentIdx ? 'selected' : ''}>${idx + 1} / ${total}. kérdés${shortTxt ? ' – ' + escapeHtml(shortTxt) : ''}</option>`;
      }).join('');
      tpQuestionSelect.value = String(currentIdx);
      tpQuestionSelect.disabled = tpStepInFlight || isReviewPhase;
    }

    if (btnTpPrev) {
      btnTpPrev.disabled = tpStepInFlight || isReviewPhase || currentIdx <= 0;
    }
    if (btnTpNext) {
      const isLastQuestion = currentIdx >= total - 1;
      btnTpNext.disabled = tpStepInFlight || isReviewPhase;
      if (isReviewPhase) {
        btnTpNext.classList.remove('btn-primary');
        btnTpNext.classList.add('btn-danger');
        btnTpNext.title = 'A kérdések lezárva – a válaszok még javíthatók a mátrixban';
        btnTpNext.innerHTML = '<span>Befejezve</span><span class="material-symbols-outlined">check_circle</span>';
      } else if (isLastQuestion) {
        btnTpNext.classList.remove('btn-primary');
        btnTpNext.classList.add('btn-danger');
        btnTpNext.title = 'Kérdések befejezése és összegzés megjelenítése a diákoknak';
        btnTpNext.innerHTML = '<span>Befejezés</span><span class="material-symbols-outlined">flag</span>';
      } else {
        btnTpNext.classList.remove('btn-danger');
        btnTpNext.classList.add('btn-primary');
        btnTpNext.title = 'Következő kérdés';
        btnTpNext.innerHTML = '<span>Következő</span><span class="material-symbols-outlined">arrow_forward</span>';
      }
    }

    if (tpQuestionPreview) {
      if (isReviewPhase) {
        tpQuestionPreview.textContent = 'Kérdések lezárva – a tanulók látják az összegzést. A mátrixban még javíthatsz és adhatsz részpontot!';
      } else if (activeQ) {
        const plainText = stripFormatting(String(activeQ.question_text || '').replace(/<[^>]*>/g, ''));
        tpQuestionPreview.textContent = `${currentIdx + 1}. kérdés: ${plainText || '–'}`;
      }
    }

    if (tpAnsweredCounter && activeQ) {
      if (isReviewPhase) {
        tpAnsweredCounter.textContent = `${participants.length} tanuló · Javítás nyitva`;
      } else {
        const answeredIds = new Set(
          answers.filter(a => Number(a.question_id) === Number(activeQ.id)).map(a => a.participant_id)
        );
        tpAnsweredCounter.textContent = `${answeredIds.size} / ${participants.length} diák válaszolt`;
      }
    }
  }

  async function stepTeacherQuestion(targetIndex, expectedFromIndex = null) {
    if (!currentSessionId || tpStepInFlight) return;
    tpStepInFlight = true;
    if (btnTpPrev) btnTpPrev.disabled = true;
    if (btnTpNext) btnTpNext.disabled = true;
    if (tpQuestionSelect) tpQuestionSelect.disabled = true;

    try {
      const body = { questionIndex: targetIndex };
      if (expectedFromIndex !== null && expectedFromIndex !== undefined) {
        body.fromIndex = expectedFromIndex;
      }

      const res = await fetch(`/api/admin/sessions/${currentSessionId}/question-index`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const result = await res.json();

      if (res.status === 409 && result && result.conflict) {
        showToast(result.error || 'Egy másik tanári gépen közben léptették a kérdést.', 'warning');
        await switchSession(currentSessionId);
        return;
      }

      if (!res.ok || !result.success) {
        showToast((result && result.error) || 'Nem sikerült léptetni a kérdést!', 'danger');
        if (lastMatrixData) renderTeacherPacedBar(lastMatrixData);
        return;
      }

      if (lastMatrixData && lastMatrixData.session) {
        lastMatrixData.session.current_question_index = result.currentIndex;
        renderMatrix(lastMatrixData);
      }
    } catch (err) {
      console.error('Hiba a tanári léptetés során:', err);
      showToast('Hálózati hiba a kérdés léptetésekor!', 'danger');
    } finally {
      tpStepInFlight = false;
      if (lastMatrixData) renderTeacherPacedBar(lastMatrixData);
    }
  }

  if (btnTpPrev) {
    btnTpPrev.addEventListener('click', () => {
      if (!lastMatrixData || !lastMatrixData.session) return;
      const curr = Number(lastMatrixData.session.current_question_index) || 0;
      if (curr > 0) stepTeacherQuestion(curr - 1, curr);
    });
  }

  if (btnTpNext) {
    btnTpNext.addEventListener('click', () => {
      if (!lastMatrixData || !lastMatrixData.session) return;
      const curr = Number(lastMatrixData.session.current_question_index) || 0;
      const total = Array.isArray(lastMatrixData.questions) ? lastMatrixData.questions.length : 0;
      if (curr >= total) return;
      if (curr + 1 < total) {
        stepTeacherQuestion(curr + 1, curr);
      } else if (currentSessionId) {
        openModal('modal-confirm-tp-complete');
      }
    });
  }

  const btnSubmitTpComplete = document.getElementById('btn-submit-tp-complete');
  if (btnSubmitTpComplete) {
    btnSubmitTpComplete.addEventListener('click', async () => {
      if (!currentSessionId || tpStepInFlight) return;
      tpStepInFlight = true;
      btnSubmitTpComplete.disabled = true;
      try {
        const res = await fetch(`/api/admin/sessions/${currentSessionId}/complete-questions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        const result = await res.json();
        closeModal('modal-confirm-tp-complete');
        if (res.ok && result.success) {
          showToast('Összegzés megjelenítve a tanulóknak! A mátrixban még javíthatsz a végleges lezárás előtt.', 'success');
          await switchSession(currentSessionId);
        } else {
          showToast((result && result.error) || 'Nem sikerült befejezni a kérdéseket!', 'danger');
        }
      } catch (err) {
        console.error('Hiba a kérdések befejezésekor:', err);
        showToast('Hálózati hiba a kérdések befejezésekor!', 'danger');
      } finally {
        tpStepInFlight = false;
        btnSubmitTpComplete.disabled = false;
      }
    });
  }

  if (tpQuestionSelect) {
    tpQuestionSelect.addEventListener('change', () => {
      const target = parseInt(tpQuestionSelect.value, 10);
      if (!Number.isNaN(target)) {
        stepTeacherQuestion(target, null);
      }
    });
  }

  /**
   * Élő Mátrix Táblázat Kirajzolása
   */
  function renderMatrix(data) {
    lastMatrixData = data;
    const { questions, participants, answers, session } = data;

    // KPI összegző kártyák és Teacher Paced léptetősáv frissítése
    renderKpiCards(data);
    renderTeacherPacedBar(data);

    const isActiveTp = Boolean(session && session.mode === 'TEACHER_PACED' && session.status === 'ACTIVE');
    const rawTpIdx = isActiveTp ? (Number(session.current_question_index) || 0) : -1;
    const activeTpIdx = (isActiveTp && rawTpIdx < questions.length) ? Math.max(0, rawTpIdx) : -1;

    // Fejléc sor összeállítása (Calm Learner Mátrix – beírós feladatok jelölése kis ceruza ikonnal)
    const qColsHtml = questions.map((q, idx) => {
      const isShort = Boolean(q && q.question_type === 'SHORT');
      const baseTitle = q.question_text || `${idx + 1}. kérdés`;
      const tooltip = isShort ? `[Beírós feladat – részpont adható] ${baseTitle}` : baseTitle;
      return `
      <th class="matrix-q-col col-question ${idx === activeTpIdx ? 'tp-active-col' : ''} ${isShort ? 'matrix-q-short' : ''}" data-q-idx="${idx}" title="${escapeHtml(tooltip)}"><span class="matrix-q-head-inner"><span>${idx + 1}</span>${isShort ? '<span class="material-symbols-outlined matrix-q-short-icon" aria-label="Beírós feladat">edit</span>' : ''}</span></th>
    `;
    }).join('');

    matrixHeadRow.innerHTML = `
      <th class="col-num">#</th>
      <th class="col-name">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
          <span>Tanuló neve</span>
          <label class="matrix-anon-wrap" title="Anonim mód: nevek elrejtése / felfedése">
            <span class="material-symbols-outlined">${isMatrixAnonymous ? 'visibility_off' : 'visibility'}</span>
            <span class="matrix-anon-label">Anonim</span>
            <input type="checkbox" id="matrix-anon-checkbox" class="matrix-anon-checkbox" ${isMatrixAnonymous ? 'checked' : ''}>
            <span class="matrix-anon-slider"></span>
          </label>
        </div>
      </th>
      <th class="col-pc">Gép</th>
      ${qColsHtml}
      <th class="col-points">Pont</th>
      <th class="col-pct">%</th>
      <th class="col-grade">Jegy</th>
      <th class="col-focus">Fókusz</th>
      <th class="col-actions">Műveletek</th>
    `;

    const anonWrap = matrixHeadRow.querySelector('.matrix-anon-wrap');
    if (anonWrap) {
      anonWrap.addEventListener('click', (e) => e.stopPropagation());
    }

    const anonCheckbox = matrixHeadRow.querySelector('#matrix-anon-checkbox');
    if (anonCheckbox) {
      anonCheckbox.onchange = (e) => {
        isMatrixAnonymous = e.target.checked;
        if (lastMatrixData) renderMatrix(lastMatrixData);
      };
    }

    // Eseménydelegáció a fejléc sorra (Best Practice - soha nem vész el)
    matrixHeadRow.onclick = (e) => {
      const qCol = e.target.closest('.matrix-q-col');
      if (!qCol) return;
      const qIdx = parseInt(qCol.dataset.qIdx, 10);
      if (!isNaN(qIdx) && questions[qIdx]) {
        openQuestionDetailModal(questions[qIdx], qIdx + 1, data);
      }
    };

    // Válaszok és Open Navigation piszkozatok indexelése gyors eléréshez
    const answerMap = new Map();
    answers.forEach(a => {
      answerMap.set(`${a.participant_id}:${a.question_id}`, a);
    });
    const draftSet = new Set();
    if (Array.isArray(data.drafts)) {
      data.drafts.forEach(d => draftSet.add(`${d.participant_id}:${d.question_id}`));
    }

    // Sorok renderelése
    matrixBody.innerHTML = '';
    if (participants.length === 0) {
      const emptyRow = document.createElement('tr');
      emptyRow.innerHTML = `<td colspan="${questions.length + 8}" style="text-align: center; color: var(--text-muted); padding: 36px 20px; font-weight: 600;">Még nem csatlakozott diák a dolgozathoz.</td>`;
      matrixBody.appendChild(emptyRow);
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(syncMatrixTopScrollbar);
      } else {
        syncMatrixTopScrollbar();
      }
      return;
    }

    participants.forEach((p, pIdx) => {
      const tr = document.createElement('tr');

      // 0. Sorszám
      const tdNum = document.createElement('td');
      tdNum.className = 'col-num';
      tdNum.style.fontWeight = '400';
      tdNum.style.color = 'var(--text-muted, #5a4138)';
      tdNum.textContent = String(pIdx + 1);
      tr.appendChild(tdNum);

      // 1. Név és befejezett állapot
      const tdName = document.createElement('td');
      tdName.className = 'col-name';
      const statusHtml = p.is_finished
        ? `<span class="admin-student-status status-finished"><span class="material-symbols-outlined" style="font-size: 13px;">check_circle</span> Kész</span>`
        : `<span class="admin-student-status status-working"><span class="material-symbols-outlined" style="font-size: 13px;">edit_note</span> Folyamatban...</span>`;

      const displayedName = isMatrixAnonymous
        ? (p.pc_number ? `PC-${p.pc_number} tanulója` : `${pIdx + 1}. diák`)
        : escapeHtml(p.student_name);

      tdName.innerHTML = `
        <div class="admin-student-cell">
          <div class="admin-student-info">
            <span class="admin-student-name" title="${isMatrixAnonymous ? 'Anonim mód aktív (kattints a fenti csúszkára a nevek felfedéséhez)' : escapeHtml(p.student_name)}">${displayedName}</span>
            ${statusHtml}
          </div>
        </div>
      `;
      tr.appendChild(tdName);

      // 2. Gépszám
      const tdPc = document.createElement('td');
      tdPc.className = 'col-pc';
      tdPc.innerHTML = p.pc_number
        ? `<span style="font-weight: 400; color: var(--text-muted); font-size: 0.85rem;">PC-${p.pc_number}</span>`
        : '<span style="color: #94a3b8;">–</span>';
      tr.appendChild(tdPc);

      // 3. Kérdés cellák (kattintásra a kérdésrészletező modal nyílik meg, a pontozás ott történik)
      const isSessionActive = session && session.status === 'ACTIVE';

      questions.forEach((q, qIdx) => {
        const tdQ = document.createElement('td');
        tdQ.className = 'col-question';
        const ans = answerMap.get(`${p.id}:${q.id}`);

        if (!ans) {
          const emptySpan = document.createElement('span');
          if (draftSet.has(`${p.id}:${q.id}`)) {
            emptySpan.className = 'matrix-cell cell-draft';
            emptySpan.title = 'Elmentett piszkozat (a tanuló még nem adta be a dolgozatot) – kattints a kérdés részleteihez';
            emptySpan.innerHTML = `<span class="material-symbols-outlined" style="font-size: 14px;">edit</span>`;
          } else {
            emptySpan.className = 'matrix-cell cell-empty';
            emptySpan.title = 'Még nincs válasz – kattints a kérdés részleteihez';
            emptySpan.textContent = '–';
          }
          emptySpan.addEventListener('click', () => {
            openQuestionDetailModal(q, qIdx + 1, data, p.id);
          });
          tdQ.appendChild(emptySpan);
        } else {
          let cellClass = 'cell-wrong';
          let icon = 'close';
          let text = '0p';

          if (ans.eval_status === 'CORRECT') {
            cellClass = 'cell-correct';
            icon = 'check';
            text = `${ans.points_earned}p`;
          } else if (ans.eval_status === 'PARTIAL') {
            cellClass = 'cell-partial';
            icon = 'remove';
            text = `${ans.points_earned}p`;
          }

          const cellSpan = document.createElement('span');
          cellSpan.className = `matrix-cell ${cellClass}`;
          cellSpan.innerHTML = `<span class="material-symbols-outlined" style="font-size: 14px; margin-right: 2px;">${icon}</span>${text}`;
          cellSpan.title = isSessionActive
            ? `Diák válasza: ${ans.submitted_answer} (Kattints a kérdés részleteihez és pontozáshoz)`
            : `Diák válasza: ${ans.submitted_answer} (Lezárt dolgozat – kattints a részletekhez)`;

          cellSpan.addEventListener('click', () => {
            openQuestionDetailModal(q, qIdx + 1, data, p.id);
          });

          tdQ.appendChild(cellSpan);
        }

        tr.appendChild(tdQ);
      });

      // 4. Összpontszám
      const tdPoints = document.createElement('td');
      tdPoints.className = 'col-points';
      tdPoints.innerHTML = `<span style="font-size: 0.95rem; color: var(--text-main);">${p.total_points}</span> <span style="font-size: 0.78rem; color: var(--text-muted);">/ ${data.totalMaxPoints}</span>`;
      tr.appendChild(tdPoints);

      // 5. Százalék
      const tdPct = document.createElement('td');
      tdPct.className = 'col-pct';
      let pctColor = 'var(--text-main)';
      if (p.percentage >= 85) pctColor = 'var(--success, #16a34a)';
      else if (p.percentage < 50) pctColor = 'var(--danger, #dc2626)';
      tdPct.innerHTML = `<span style="color: ${pctColor}; font-size: 0.92rem;">${p.percentage}%</span>`;
      tr.appendChild(tdPct);

      // 6. KRÉTA érdemjegy (MTA 12. kiadása szerinti kisbetűs alakok)
      const tdGrade = document.createElement('td');
      tdGrade.className = 'col-grade';
      const gradeNum = parseInt(p.grade, 10) || 1;
      const gradeLabels = { 5: '5 (jeles)', 4: '4 (jó)', 3: '3 (közepes)', 2: '2 (elégséges)', 1: '1 (elégtelen)' };
      const gradeLabel = gradeLabels[gradeNum] || `${gradeNum}`;
      tdGrade.innerHTML = `<span class="admin-grade-badge grade-${gradeNum}">${gradeLabel}</span>`;
      tr.appendChild(tdGrade);

      // 7. Fókuszvesztések
      const tdFocus = document.createElement('td');
      tdFocus.className = 'col-focus';
      if (p.focus_lost_count > 0) {
        tdFocus.innerHTML = `<span class="focus-alert">⚠️ ${p.focus_lost_count}x</span>`;
      } else {
        tdFocus.innerHTML = `<span style="color: #94a3b8; font-size: 0.85rem;">0</span>`;
      }
      tr.appendChild(tdFocus);

      // 8. Diák műveletek: Gép váltása és Név törlése (Calm Learner Stílus & Report 12 / 2.2)
      const tdAction = document.createElement('td');
      tdAction.className = 'col-actions';
      tdAction.style.whiteSpace = 'nowrap';

      const actionWrap = document.createElement('div');
      actionWrap.style.display = 'inline-flex';
      actionWrap.style.gap = '6px';
      actionWrap.style.alignItems = 'center';
      actionWrap.style.justifyContent = 'center';

      if (isSessionActive) {
        // Gép váltása gomb (tantermi munkaállomás átvitele adatvesztés nélkül)
        const btnSeatChange = document.createElement('button');
        btnSeatChange.className = 'admin-btn-seat-change';
        btnSeatChange.type = 'button';
        btnSeatChange.innerHTML = '<span class="material-symbols-outlined">swap_horiz</span> <span>Gép váltása</span>';

        if (p.is_finished) {
          btnSeatChange.disabled = true;
          btnSeatChange.title = 'A tanuló már befejezte a dolgozatot, a gépváltás nem szükséges';
        } else {
          btnSeatChange.disabled = false;
          btnSeatChange.title = 'Gép átvitele fagyás esetén (a tanuló eddigi válaszai megmaradnak)';
          btnSeatChange.addEventListener('click', () => {
            pendingSeatChangeParticipantId = p.id;
            const targetEl = document.getElementById('seat-change-student-name');
            if (targetEl) targetEl.textContent = p.student_name;
            openModal('modal-confirm-seat-change');
          });
        }
        actionWrap.appendChild(btnSeatChange);

        // Név törlése gomb (téves névválasztás korrekciójára)
        const btnReset = document.createElement('button');
        btnReset.className = 'admin-btn-delete-name';
        btnReset.type = 'button';
        btnReset.innerHTML = '<span class="material-symbols-outlined">delete</span> <span>Név törlése</span>';
        btnReset.title = 'Téves névválasztás törlése a dolgozatból (ha a tanuló téves névre kattintott bejelentkezéskor)';
        btnReset.addEventListener('click', () => {
          pendingDeleteParticipantId = p.id;
          const targetEl = document.getElementById('delete-name-student-name');
          if (targetEl) targetEl.textContent = p.student_name;
          openModal('modal-confirm-delete-name');
        });
        actionWrap.appendChild(btnReset);
      } else {
        const spanFinished = document.createElement('span');
        spanFinished.style.color = '#94a3b8';
        spanFinished.style.fontSize = '0.78rem';
        spanFinished.style.fontWeight = '600';
        spanFinished.textContent = 'Dolgozat lezárva';
        actionWrap.appendChild(spanFinished);
      }

      tdAction.appendChild(actionWrap);
      tr.appendChild(tdAction);

      matrixBody.appendChild(tr);
    });

    // Felső és alsó vízszintes görgetősáv szinkronizálása
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(syncMatrixTopScrollbar);
    } else {
      syncMatrixTopScrollbar();
    }

    // Értesítési központ időbélyeg frissítése
    const notifyTime = document.getElementById('notify-server-time');
    if (notifyTime) {
      notifyTime.textContent = 'Rendszeridő: ' + new Date().toLocaleTimeString('hu-HU');
    }

    // Ha a kérdésrészletező modal épp nyitva van, azonnal frissítjük a tartalmát bezárás nélkül
    const qdModalEl = document.getElementById('modal-question-detail');
    if (qdModalEl && qdModalEl.classList.contains('active') && openQdState) {
      const qIdx = questions.findIndex(item => String(item.id) === String(openQdState.questionId));
      if (qIdx !== -1) {
        openQuestionDetailModal(questions[qIdx], qIdx + 1, data, openQdState.highlightParticipantId, true);
      }
    }
  }

  let openQdState = null; // { questionId, qNum, highlightParticipantId, matrixData }

  function navigateQuestionDetail(delta) {
    if (!openQdState) return;
    const activeData = lastMatrixData || openQdState.matrixData;
    const questions = activeData && Array.isArray(activeData.questions) ? activeData.questions : [];
    if (questions.length === 0) return;

    const currentIdx = questions.findIndex(item => String(item.id) === String(openQdState.questionId));
    if (currentIdx === -1) return;
    const nextIdx = currentIdx + delta;
    if (nextIdx < 0 || nextIdx >= questions.length) return;

    openQuestionDetailModal(questions[nextIdx], nextIdx + 1, activeData, null, true);
    const bodyEl = document.querySelector('#modal-question-detail .qd-modal-body');
    if (bodyEl) bodyEl.scrollTop = 0;
  }

  /**
   * Kérdés és Tanulói Válaszok Részletező Modál Megnyitása (aktív dolgozatnál beépített 3 gombos pontozással)
   */
  function openQuestionDetailModal(q, qNum, matrixData, highlightParticipantId = null, keepOpen = false) {
    if (!q) return;
    openQdState = { questionId: q.id, qNum, highlightParticipantId, matrixData };

    // Előre/Vissza navigációs gombok frissítése
    const navQuestions = (matrixData && Array.isArray(matrixData.questions)) ? matrixData.questions : [];
    const navIdx = navQuestions.findIndex(item => String(item.id) === String(q.id));
    const btnQdPrev = document.getElementById('btn-qd-prev');
    const btnQdNext = document.getElementById('btn-qd-next');
    const qdCounter = document.getElementById('qd-modal-nav-counter');
    if (btnQdPrev) btnQdPrev.disabled = navIdx <= 0;
    if (btnQdNext) btnQdNext.disabled = navIdx === -1 || navIdx >= navQuestions.length - 1;
    if (qdCounter) {
      qdCounter.textContent = navQuestions.length > 0 && navIdx !== -1
        ? `${navIdx + 1} / ${navQuestions.length}`
        : `${qNum}`;
    }

    // 1. Cím és típus / pontszám
    const titleEl = document.getElementById('qd-modal-title');
    const subtitleEl = document.getElementById('qd-modal-subtitle');
    if (titleEl) {
      titleEl.innerHTML = `<span class="material-symbols-outlined" style="font-size: 22px; vertical-align: middle; margin-right: 6px; color: var(--primary);">quiz</span><span>${qNum}. kérdés részletei</span>`;
    }

    const typeNames = {
      'ABCD': 'Feleletválasztó (ABCD)',
      'TF': 'Igaz / Hamis (TF)',
      'SHORT': 'Rövid szöveges válasz'
    };
    const typeLabel = typeNames[q.question_type] || q.question_type;
    if (subtitleEl) subtitleEl.textContent = `${typeLabel} • ${q.points} pont`;

    // 2. Kérdés szövege és formázása
    const textEl = document.getElementById('qd-modal-text');
    if (textEl) textEl.innerHTML = formatCode(q.question_text || '');

    // 3. Kép megjelenítése (ha van)
    const imageBox = document.getElementById('qd-modal-image-box');
    const imageEl = document.getElementById('qd-modal-image');
    if (imageBox && imageEl) {
      if (q.image_path) {
        imageEl.src = q.image_path;
        imageBox.style.display = 'block';
      } else {
        imageBox.style.display = 'none';
        imageEl.src = '';
      }
    }

    // 4. Helyes válaszok és opciók felépítése
    const optionsWrap = document.getElementById('qd-modal-options-wrap');
    if (optionsWrap) {
      optionsWrap.innerHTML = '';

      let acceptedAnswers = [];
      try {
        const parsed = JSON.parse(q.correct_answer);
        if (Array.isArray(parsed)) {
          acceptedAnswers = parsed.map(a => String(a).trim());
        } else {
          acceptedAnswers = [String(q.correct_answer).trim()];
        }
      } catch {
        if (q.question_type === 'SHORT' && q.correct_answer && q.correct_answer.includes('|')) {
          acceptedAnswers = q.correct_answer.split('|').map(s => s.trim());
        } else if (q.question_type === 'SHORT' && q.correct_answer && q.correct_answer.includes(';')) {
          acceptedAnswers = q.correct_answer.split(';').map(s => s.trim());
        } else {
          acceptedAnswers = [String(q.correct_answer || '').trim()];
        }
      }

      if (q.question_type === 'ABCD') {
        const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
        let opts = [];
        if (Array.isArray(q.options) && q.options.length > 0) {
          opts = q.options;
        } else if (typeof q.options_json === 'string') {
          try {
            opts = JSON.parse(q.options_json || '[]');
          } catch {
            opts = [];
          }
        }

        const abcdAccepted = parseMultiAnswerValues(q.correct_answer, opts);
        const resolvedCorrectSet = new Set(
          abcdAccepted
            .map(ans => resolveAbcdOptionValueClient(ans, opts))
            .filter(Boolean)
        );

        opts.forEach((optRaw, optIdx) => {
          const optObj = normalizeOptionItem(optRaw);
          const letter = letters[optIdx] || String(optIdx + 1);
          const optRow = document.createElement('div');

          const isCorrectOpt = Boolean(optObj.value) && resolvedCorrectSet.has(optObj.value);

          const contentHtml = optObj.image_path
            ? `<span class="summary-answer-with-img"><img src="${escapeHtml(optObj.image_path)}" alt="Opció képe" class="summary-answer-thumb">${optObj.text ? `<span>${formatCode(optObj.text)}</span>` : ''}</span>`
            : formatCode(optObj.text);

          optRow.className = `qd-option-row ${isCorrectOpt ? 'is-correct' : ''}`;
          optRow.innerHTML = `
            <span class="qd-option-badge">${letter}</span>
            <span class="qd-option-text">${contentHtml}</span>
            ${isCorrectOpt ? '<span class="qd-option-tag"><span class="material-symbols-outlined" style="font-size: 14px;">check</span> Helyes megoldás</span>' : ''}
          `;
          optionsWrap.appendChild(optRow);
        });

      } else if (q.question_type === 'TF') {
        const tfOptions = [
          { label: 'Igaz', val: 'Igaz', badge: 'I' },
          { label: 'Hamis', val: 'Hamis', badge: 'H' }
        ];

        tfOptions.forEach(opt => {
          const optRow = document.createElement('div');
          const isCorrectOpt = acceptedAnswers.some(ans => {
            const n = ans.toLowerCase();
            if (opt.val === 'Igaz') return ['igaz', 'true', 'i', 't', '1'].includes(n);
            if (opt.val === 'Hamis') return ['hamis', 'false', 'h', 'f', '0'].includes(n);
            return false;
          });

          optRow.className = `qd-option-row ${isCorrectOpt ? 'is-correct' : ''}`;
          optRow.innerHTML = `
            <span class="qd-option-badge">${opt.badge}</span>
            <span class="qd-option-text"><strong>${opt.label}</strong></span>
            ${isCorrectOpt ? '<span class="qd-option-tag"><span class="material-symbols-outlined" style="font-size: 14px;">check</span> Helyes megoldás</span>' : ''}
          `;
          optionsWrap.appendChild(optRow);
        });

      } else if (q.question_type === 'SHORT') {
        const shortRow = document.createElement('div');
        shortRow.className = 'qd-option-row is-correct';
        shortRow.innerHTML = `
          <span class="qd-option-badge"><span class="material-symbols-outlined" style="font-size: 16px;">edit_note</span></span>
          <div class="qd-option-text">
            <div style="font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--success, #16a34a); font-weight: 800; margin-bottom: 2px;">Elfogadott helyes válasz(ok):</div>
            <div>${acceptedAnswers.map(a => `<code>${escapeHtml(a)}</code>`).join(' <span style="color: var(--text-muted); font-weight: 600;">vagy</span> ')}</div>
          </div>
        `;
        optionsWrap.appendChild(shortRow);
      }
    }

    // 5. Tanári magyarázat (ha van)
    const expBox = document.getElementById('qd-modal-explanation-box');
    const expEl = document.getElementById('qd-modal-explanation');
    if (expBox && expEl) {
      if (q.explanation && q.explanation.trim()) {
        expEl.innerHTML = formatCode(q.explanation);
        expBox.style.display = 'block';
      } else {
        expBox.style.display = 'none';
        expEl.innerHTML = '';
      }
    }

    // 6. Tanulói válaszok táblázat feltöltése, statisztikák és 3 gombos pontozás (aktív dolgozatnál)
    const answersBody = document.getElementById('qd-modal-answers-body');
    const isSessionActive = matrixData && matrixData.session && matrixData.session.status === 'ACTIVE';
    const maxPts = Number(q.points) || 1;
    const halfPts = Math.round((maxPts / 2) * 100) / 100;

    if (answersBody) {
      answersBody.innerHTML = '';

      const participants = matrixData.participants || [];
      const answers = matrixData.answers || [];

      let answeredCount = 0;
      let correctCount = 0;
      let partialCount = 0;
      let wrongCount = 0;
      let highlightedRow = null;

      if (participants.length === 0) {
        const emptyRow = document.createElement('tr');
        emptyRow.innerHTML = `<td colspan="5" style="text-align: center; color: var(--text-muted); padding: 24px; font-weight: 600;">Még nem csatlakozott tanuló a dolgozathoz.</td>`;
        answersBody.appendChild(emptyRow);
      } else {
        participants.forEach((p, pIdx) => {
          const tr = document.createElement('tr');
          if (highlightParticipantId !== null && String(p.id) === String(highlightParticipantId)) {
            tr.classList.add('qd-row-highlight');
            highlightedRow = tr;
          }
          const ans = answers.find(a => String(a.participant_id) === String(p.id) && String(a.question_id) === String(q.id));

          let answerHtml = '<span style="color: var(--text-muted); font-style: italic;">Még nem válaszolt</span>';
          let timeText = '–';

          if (ans) {
            answeredCount++;
            answerHtml = typeof renderAnswerDisplayHtml === 'function'
              ? renderAnswerDisplayHtml(ans.submitted_answer, q.options || [])
              : formatCode(ans.submitted_answer || '–');
            if (ans.time_spent_sec) {
              timeText = `${ans.time_spent_sec} mp`;
            }

            if (ans.eval_status === 'CORRECT') correctCount++;
            else if (ans.eval_status === 'PARTIAL') partialCount++;
            else wrongCount++;
          }

          tr.innerHTML = `
            <td style="text-align: center; font-weight: 700; color: var(--text-muted);">${pIdx + 1}</td>
            <td>
              <div style="font-weight: 700; color: var(--text-main);">${escapeHtml(p.student_name)}</div>
            </td>
            <td>${answerHtml}</td>
            <td style="text-align: center; color: var(--text-muted); font-size: 0.85rem;">${timeText}</td>
            <td class="qd-eval-cell" style="text-align: center;"></td>
          `;

          const evalCell = tr.querySelector('.qd-eval-cell');
          if (!ans) {
            evalCell.innerHTML = '<span class="qd-eval-badge qd-eval-none">–</span>';
          } else {
            let cellClass = 'cell-wrong';
            let icon = 'close';
            let text = '0p';
            if (ans.eval_status === 'CORRECT') {
              cellClass = 'cell-correct';
              icon = 'check';
              text = `${ans.points_earned}p`;
            } else if (ans.eval_status === 'PARTIAL') {
              cellClass = 'cell-partial';
              icon = 'remove';
              text = `${ans.points_earned}p`;
            }

            if (isSessionActive) {
              const evalBtn = document.createElement('button');
              evalBtn.type = 'button';
              evalBtn.className = `matrix-cell ${cellClass}`;
              evalBtn.title = 'Kattints az értékelés váltásához (Teljes → Részpont → Hibás)';
              evalBtn.innerHTML = `<span class="material-symbols-outlined" style="font-size: 14px; margin-right: 2px;">${icon}</span>${text}`;
              evalBtn.addEventListener('click', async () => {
                let nextStatus = 'CORRECT';
                if (ans.eval_status === 'CORRECT') nextStatus = 'PARTIAL';
                else if (ans.eval_status === 'PARTIAL') nextStatus = 'WRONG';
                else nextStatus = 'CORRECT';

                evalBtn.disabled = true;
                const ok = await overrideCell(ans.id, nextStatus);
                if (!ok) evalBtn.disabled = false;
              });
              evalCell.appendChild(evalBtn);
            } else {
              evalCell.innerHTML = `<span class="matrix-cell ${cellClass} cell-locked"><span class="material-symbols-outlined" style="font-size: 14px; margin-right: 2px;">${icon}</span>${text}</span>`;
            }
          }

          answersBody.appendChild(tr);
        });
      }

      const statsBadge = document.getElementById('qd-modal-stats-badge');
      if (statsBadge) {
        if (participants.length === 0) {
          statsBadge.textContent = 'Még nem csatlakozott tanuló';
        } else {
          const statParts = [`${correctCount} helyes`];
          if (partialCount > 0) statParts.push(`${partialCount} részpontos`);
          statParts.push(`${wrongCount} hibás`);
          statsBadge.textContent = `${answeredCount} / ${participants.length} tanuló válaszolt • ${statParts.join(', ')}`;
        }
      }

      if (!keepOpen) {
        openModal('modal-question-detail');
        if (highlightedRow) {
          setTimeout(() => {
            try { highlightedRow.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
          }, 60);
        }
      }
    } else if (!keepOpen) {
      openModal('modal-question-detail');
    }
  }

  // Globálisan is elérhetővé tesszük a konzolos diagnosztikához és teszteléshez
  window.openQuestionDetailModal = openQuestionDetailModal;

  // 1-kattintásos tanári felülbírálás (a kérdésrészletező modalból)
  async function overrideCell(answerId, nextStatus) {
    try {
      const res = await fetch(`/api/admin/answers/${answerId}/override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eval_status: nextStatus })
      });
      if (!res.ok) {
        const err = await res.json();
        showAdminAlert('⚠️ Értékelési hiba', err.error || 'Hiba a felülbíráláskor!');
        return false;
      }
      return true;
    } catch (err) {
      console.error('Hiba a felülbíráláskor:', err);
      return false;
    }
  }

  // Gépváltás engedélyezése adatvesztés nélkül (Report 12 / 2.2)
  async function authorizeSeatChange(participantId) {
    try {
      const res = await fetch(`/api/admin/participants/${participantId}/authorize-seat-change`, { method: 'POST' });
      if (res.ok) {
        showToast('Gépváltás engedélyezve! A diák bejelentkezhet az új gépéről.', 'success');
        if (currentSessionId) switchSession(currentSessionId);
      } else {
        const err = await res.json();
        showAdminAlert('⚠️ Sikertelen gépváltás', err.error || 'Hiba a gépváltás engedélyezésekor!');
      }
    } catch (err) {
      console.error('Hiba a gépváltáskor:', err);
      showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült kommunikálni a szerverrel.');
    }
  }

  // Téves névfoglalás törlése (Report 12 / 2.2 - Reset)
  async function resetParticipant(participantId) {
    try {
      const res = await fetch(`/api/admin/participants/${participantId}/reset`, { method: 'POST' });
      if (res.ok) {
        showToast('Téves név sikeresen törölve a dolgozatból!', 'success');
        if (currentSessionId) switchSession(currentSessionId);
      } else {
        const err = await res.json();
        showAdminAlert('⚠️ Sikertelen törlés', err.error || 'Hiba a név törlésekor!');
      }
    } catch (err) {
      console.error('Hiba a név törlésekor:', err);
      showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült kommunikálni a szerverrel.');
    }
  }

  // Kompatibilitási névfeloldó alias
  async function unlockParticipant(participantId) {
    return resetParticipant(participantId);
  }

  // Modális jóváhagyó gombok eseménykezelői
  const btnSubmitFinishSession = document.getElementById('btn-submit-finish-session');
  if (btnSubmitFinishSession) {
    btnSubmitFinishSession.addEventListener('click', async () => {
      const targetSessionId = pendingFinishSessionId;
      pendingFinishSessionId = null;
      closeModal('modal-confirm-finish');
      if (!targetSessionId) return;

      try {
        const res = await fetch(`/api/admin/sessions/${targetSessionId}/finish`, { method: 'POST' });
        if (res.ok) {
          showToast('Dolgozat sikeresen lezárva!', 'success');
          await loadActiveSessions();
          if (String(currentSessionId) === String(targetSessionId)) {
            await switchSession(targetSessionId);
          }
        } else {
          const err = await res.json();
          showAdminAlert('⚠️ Hiba a lezáráskor', err.error || 'Hiba a dolgozat lezárásakor!');
        }
      } catch (err) {
        console.error('Hiba a dolgozat lezárásakor:', err);
        showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült elérni a szervert a lezáráshoz.');
      }
    });
  }

  const modalConfirmFinish = document.getElementById('modal-confirm-finish');
  if (modalConfirmFinish && typeof MutationObserver === 'function') {
    const finishModalObserver = new MutationObserver(() => {
      if (!modalConfirmFinish.classList.contains('active')) {
        pendingFinishSessionId = null;
      }
    });
    finishModalObserver.observe(modalConfirmFinish, { attributes: true, attributeFilter: ['class'] });
  }

  const btnSubmitDeleteName = document.getElementById('btn-submit-delete-name');
  if (btnSubmitDeleteName) {
    btnSubmitDeleteName.addEventListener('click', async () => {
      closeModal('modal-confirm-delete-name');
      if (pendingDeleteParticipantId) {
        await resetParticipant(pendingDeleteParticipantId);
        pendingDeleteParticipantId = null;
      }
    });
  }

  const btnSubmitSeatChange = document.getElementById('btn-submit-seat-change');
  if (btnSubmitSeatChange) {
    btnSubmitSeatChange.addEventListener('click', async () => {
      closeModal('modal-confirm-seat-change');
      if (pendingSeatChangeParticipantId) {
        await authorizeSeatChange(pendingSeatChangeParticipantId);
        pendingSeatChangeParticipantId = null;
      }
    });
  }

  const btnSubmitDeleteSession = document.getElementById('btn-submit-delete-session');
  if (btnSubmitDeleteSession) {
    btnSubmitDeleteSession.addEventListener('click', async () => {
      closeModal('modal-confirm-delete-session');
      if (!pendingDeleteSessionId) return;

      try {
        const res = await fetch(`/api/admin/sessions/${pendingDeleteSessionId}`, { method: 'DELETE' });
        if (res.ok) {
          showToast('Dolgozat sikeresen törölve az archívumból!', 'success');
          if (currentSessionId === pendingDeleteSessionId) {
            currentSessionId = null;
            await loadActiveSessions();
            switchSession(null);
          } else {
            await loadActiveSessions();
          }
          await loadReports();
        } else {
          const err = await res.json();
          showAdminAlert('⚠️ Törlési hiba', err.error || 'Hiba a dolgozat törlése során!');
        }
      } catch (err) {
        console.error('Hiba a dolgozat törlésekor:', err);
        showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült elérni a szervert a törléshez.');
      } finally {
        pendingDeleteSessionId = null;
      }
    });
  }

  const btnSubmitDeleteQuiz = document.getElementById('btn-submit-delete-quiz');
  if (btnSubmitDeleteQuiz) {
    btnSubmitDeleteQuiz.addEventListener('click', async () => {
      closeModal('modal-confirm-delete-quiz');
      if (!pendingDeleteQuizId) return;

      try {
        await deleteQuiz(pendingDeleteQuizId);
      } catch (err) {
        console.error('Hiba a kvíz törlésekor:', err);
      } finally {
        pendingDeleteQuizId = null;
      }
    });
  }

  const btnSubmitDeleteFolder = document.getElementById('btn-submit-delete-folder');
  if (btnSubmitDeleteFolder) {
    btnSubmitDeleteFolder.addEventListener('click', async () => {
      closeModal('modal-confirm-delete-folder');
      if (!pendingDeleteFolderId) return;

      try {
        await deleteFolder(pendingDeleteFolderId);
      } catch (err) {
        console.error('Hiba a mappa törlésekor:', err);
      } finally {
        pendingDeleteFolderId = null;
      }
    });
  }

  const btnSubmitMoveQuiz = document.getElementById('btn-submit-move-quiz');
  const moveQuizTargetFolder = document.getElementById('move-quiz-target-folder');
  if (btnSubmitMoveQuiz) {
    btnSubmitMoveQuiz.addEventListener('click', async () => {
      closeModal('modal-move-quiz');
      if (!pendingMoveQuizId) return;

      try {
        const targetFolderId = moveQuizTargetFolder && moveQuizTargetFolder.value ? moveQuizTargetFolder.value : null;
        await moveQuiz(pendingMoveQuizId, targetFolderId);
      } catch (err) {
        console.error('Hiba a teszt áthelyezésekor:', err);
      } finally {
        pendingMoveQuizId = null;
      }
    });
  }

  const btnSubmitMoveFolder = document.getElementById('btn-submit-move-folder');
  const moveFolderTargetParent = document.getElementById('move-folder-target-parent');
  if (btnSubmitMoveFolder) {
    btnSubmitMoveFolder.addEventListener('click', async () => {
      closeModal('modal-move-folder');
      if (!pendingMoveFolderId) return;

      try {
        const targetParentId = moveFolderTargetParent && moveFolderTargetParent.value ? moveFolderTargetParent.value : null;
        await moveFolder(pendingMoveFolderId, targetParentId);
      } catch (err) {
        console.error('Hiba a mappa áthelyezésekor:', err);
      } finally {
        pendingMoveFolderId = null;
      }
    });
  }

  // Űrhajós verseny indítása (RAJT gomb)
  if (btnAdminStartRace) {
    btnAdminStartRace.addEventListener('click', async () => {
      if (!currentSessionId) return;
      try {
        btnAdminStartRace.disabled = true;
        btnAdminStartRace.textContent = '🚀 Indítás...';
        const res = await fetch(`/api/admin/sessions/${currentSessionId}/start-race`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
        if (res.ok) {
          showToast('🚀 A verseny sikeresen elindult!', 'success');
          btnAdminStartRace.style.display = 'none';
        } else {
          const err = await res.json();
          showAdminAlert('⚠️ Rajthiba', err.error || 'Hiba a rajt indításakor!');
          btnAdminStartRace.disabled = false;
          btnAdminStartRace.textContent = '🚀 RAJT! Verseny indítása';
        }
      } catch (err) {
        console.error('Hiba a rajt indításakor:', err);
        btnAdminStartRace.disabled = false;
        btnAdminStartRace.textContent = '🚀 RAJT! Verseny indítása';
      }
    });
  }

  // Dolgozat befejezése (Finish gomb a jobb felső sarokban)
  btnFinishSession.addEventListener('click', () => {
    if (!currentSessionId) return;
    pendingFinishSessionId = currentSessionId;
    const isCurrentMatrix = Boolean(
      lastMatrixData && lastMatrixData.session && String(lastMatrixData.session.id) === String(pendingFinishSessionId)
    );
    const sess = isCurrentMatrix
      ? lastMatrixData.session
      : (activeSessionsList.find(s => String(s.id) === String(pendingFinishSessionId)) || null);
    const titleEl = document.getElementById('finish-session-title');
    const metaEl = document.getElementById('finish-session-meta');
    if (titleEl) {
      titleEl.textContent = (sess && sess.quiz_title)
        ? sess.quiz_title
        : (liveSessionTitle ? liveSessionTitle.textContent : `Dolgozat #${pendingFinishSessionId}`);
    }
    if (metaEl) {
      const parts = [];
      if (sess && sess.subject_name) parts.push(sess.subject_name);
      if (sess && sess.class_name) {
        parts.push(sess.class_name);
      } else if (sess && sess.grade_level) {
        parts.push(`${sess.grade_level}. évfolyam`);
      }
      const pCount = (isCurrentMatrix && Array.isArray(lastMatrixData.participants))
        ? lastMatrixData.participants.length
        : (sess && typeof sess.participant_count === 'number' ? sess.participant_count : null);
      if (pCount !== null) parts.push(`${pCount} tanuló`);
      metaEl.textContent = parts.join(' • ');
    }
    openModal('modal-confirm-finish');
  });

  // Élő dolgozat exportálásának megnyitása
  const btnLiveExport = document.getElementById('btn-live-export');
  if (btnLiveExport) {
    btnLiveExport.addEventListener('click', () => {
      if (!currentSessionId) {
        showToast('Nincs kiválasztott dolgozat az exportáláshoz!', 'error');
        return;
      }
      openModal('modal-live-export');
    });
  }

  /**
   * Új Dolgozat Indítása (Modal)
   */
  let startShowFeedbackDirty = false;

  if (startShowFeedback) {
    startShowFeedback.addEventListener('change', () => {
      startShowFeedbackDirty = true;
    });
  }

  function initStartModalFeedbackDefault() {
    startShowFeedbackDirty = false;
    if (!startShowFeedback) return;
    if (currentClassroomSettings && currentClassroomSettings.hide_immediate_feedback !== undefined) {
      startShowFeedback.checked = !Boolean(currentClassroomSettings.hide_immediate_feedback);
    } else {
      startShowFeedback.checked = true;
    }
  }

  function syncStartQuizTimeLimit() {
    if (!startQuizId || !startTimeLimit) return;
    const selOpt = startQuizId.options[startQuizId.selectedIndex];
    if (selOpt && selOpt.dataset.timeLimit !== undefined) {
      startTimeLimit.value = selOpt.dataset.timeLimit;
    }
    if (currentClassroomSettings && currentClassroomSettings.shuffle_questions !== undefined) {
      if (startShuffleQuestions) startShuffleQuestions.checked = Boolean(currentClassroomSettings.shuffle_questions);
    }
    if (currentClassroomSettings && currentClassroomSettings.shuffle_options !== undefined) {
      if (startShuffleOptions) startShuffleOptions.checked = Boolean(currentClassroomSettings.shuffle_options);
    }
    syncStartModeConstraints();
  }

  function syncStartModeConstraints() {
    if (!startMode) return;
    const isTp = startMode.value === 'TEACHER_PACED';
    if (startShuffleQuestions) {
      if (isTp) startShuffleQuestions.checked = false;
      startShuffleQuestions.disabled = isTp;
    }
    if (startTimeLimit) {
      if (isTp) startTimeLimit.value = '0';
      startTimeLimit.disabled = isTp;
    }
  }

  if (startMode) {
    startMode.addEventListener('change', syncStartModeConstraints);
  }

  function isDevelopmentalSubjectSelect(subjectSelectEl) {
    if (!subjectSelectEl || subjectSelectEl.selectedIndex < 0) return false;
    const opt = subjectSelectEl.options[subjectSelectEl.selectedIndex];
    return opt ? /fejlesztő/i.test(opt.textContent || '') : false;
  }

  function populateGradeSelectForSubject(gradeSelectEl, subjectSelectEl, preferredGrade = '') {
    if (!gradeSelectEl) return;
    const isDev = isDevelopmentalSubjectSelect(subjectSelectEl);
    const minGrade = isDev ? 1 : 3;
    const maxGrade = 8;
    const rawPreferred = String(preferredGrade || gradeSelectEl.value || '').replace(/\D/g, '');
    const prefNum = parseInt(rawPreferred, 10);

    gradeSelectEl.innerHTML = '';
    for (let g = minGrade; g <= maxGrade; g++) {
      const opt = document.createElement('option');
      opt.value = String(g);
      opt.textContent = `${g}. évfolyam`;
      gradeSelectEl.appendChild(opt);
    }

    if (!Number.isNaN(prefNum) && prefNum >= minGrade && prefNum <= maxGrade) {
      gradeSelectEl.value = String(prefNum);
    } else {
      gradeSelectEl.value = String(minGrade);
    }
  }

  async function loadClassesForStartModal() {
    try {
      const res = await fetch('/api/classes');
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) cachedAdminClasses = list;
      }
    } catch {}
  }

  function renderStartClassChips(resetSelection = false) {
    if (!startClassChips || !startGradeLevel) return;
    const rawGrade = String(startGradeLevel.value || '').trim();
    const m = rawGrade.match(/^(\d+)/);
    const gradeNum = m ? m[1] : '';

    if (resetSelection) {
      startSelectedClasses.clear();
    }

    const base = gradeNum ? [`${gradeNum}.a`, `${gradeNum}.b`, `${gradeNum}.c`] : [];
    const fromDb = gradeNum
      ? cachedAdminClasses.filter(c => new RegExp(`^${gradeNum}\\b`).test(String(c).trim()))
      : [];
    const classes = Array.from(new Set([...base, ...fromDb])).sort((a, b) => a.localeCompare(b, 'hu'));

    // Ha évfolyamváltáskor maradt más évfolyamú kijelölés, kiszedjük
    for (const sel of Array.from(startSelectedClasses)) {
      if (!classes.includes(sel)) startSelectedClasses.delete(sel);
    }

    const allActive = startSelectedClasses.size === 0;
    startClassChips.innerHTML = `
      <button type="button" class="class-chip${allActive ? ' active' : ''}" data-class="__ALL__" aria-pressed="${allActive ? 'true' : 'false'}">Összes</button>
      ${classes.map(cls => {
        const isOn = startSelectedClasses.has(cls);
        return `<button type="button" class="class-chip${isOn ? ' active' : ''}" data-class="${escapeHtml(cls)}" aria-pressed="${isOn ? 'true' : 'false'}">${escapeHtml(cls)}</button>`;
      }).join('')}
    `;

    startClassChips.querySelectorAll('.class-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        const cls = btn.dataset.class;
        if (cls === '__ALL__') {
          startSelectedClasses.clear();
        } else if (startSelectedClasses.has(cls)) {
          startSelectedClasses.delete(cls);
        } else {
          startSelectedClasses.add(cls);
        }
        renderStartClassChips(false);
      });
    });
  }

  btnOpenStartModal.addEventListener('click', async () => {
    populateGradeSelectForSubject(startGradeLevel, startSubjectId, startGradeLevel ? startGradeLevel.value : '');
    await loadClassesForStartModal();
    renderStartClassChips(true);
    await updateStartSessionQuizOptions(true);
    syncStartQuizTimeLimit();
    initStartModalFeedbackDefault();
    openModal('modal-start-session');
  });
  btnOpenStartModalAlt.addEventListener('click', async () => {
    populateGradeSelectForSubject(startGradeLevel, startSubjectId, startGradeLevel ? startGradeLevel.value : '');
    await loadClassesForStartModal();
    renderStartClassChips(true);
    await updateStartSessionQuizOptions(true);
    syncStartQuizTimeLimit();
    initStartModalFeedbackDefault();
    openModal('modal-start-session');
  });

  if (startSubjectId) {
    startSubjectId.addEventListener('change', () => {
      populateGradeSelectForSubject(startGradeLevel, startSubjectId, startGradeLevel ? startGradeLevel.value : '');
      renderStartClassChips(true);
      updateStartSessionQuizOptions(false);
    });
  }

  if (startQuizId) {
    startQuizId.addEventListener('change', () => {
      syncStartQuizTimeLimit();
      // A tanár által kiválasztott cél-évfolyamot NEM írjuk felül (pl. 7.-es diáknak 3. évfolyamos fejlesztő teszt is indítható)
      if (startGradeLevel && !startGradeLevel.value) {
        const selOpt = startQuizId.options[startQuizId.selectedIndex];
        if (selOpt && selOpt.dataset && selOpt.dataset.grade) {
          populateGradeSelectForSubject(startGradeLevel, startSubjectId, selOpt.dataset.grade.trim());
          renderStartClassChips(true);
        }
      }
    });
  }

  if (startGradeLevel) {
    startGradeLevel.addEventListener('change', () => {
      renderStartClassChips(true);
      updateStartSessionQuizOptions(false);
    });
  }

  if (editSubjectId) {
    editSubjectId.addEventListener('change', () => {
      populateGradeSelectForSubject(editGradeLevel, editSubjectId, editGradeLevel ? editGradeLevel.value : '');
    });
  }

  if (importPdfSubjectId) {
    importPdfSubjectId.addEventListener('change', () => {
      const isDev = isDevelopmentalSubjectSelect(importPdfSubjectId);
      populateGradeSelectForSubject(importPdfGrade, importPdfSubjectId, importPdfGrade ? importPdfGrade.value : detectGradeFromCurrentFolder(isDev));
    });
  }

  formStartSession.addEventListener('submit', async () => {
    const selectedClassesList = Array.from(startSelectedClasses).sort((a, b) => a.localeCompare(b, 'hu'));
    const payload = {
      subject_id: parseInt(startSubjectId.value, 10),
      grade_level: startGradeLevel.value.trim(),
      class_name: selectedClassesList.join(', '),
      quiz_id: parseInt(startQuizId.value, 10),
      mode: startMode.value,
      time_limit_min: parseInt(startTimeLimit.value, 10) || 0,
      shuffle_questions: startShuffleQuestions.checked ? 1 : 0,
      shuffle_options: startShuffleOptions.checked ? 1 : 0
    };
    if (startShowFeedback && startShowFeedbackDirty) {
      payload.show_feedback_on_end = startShowFeedback.checked ? 1 : 0;
    }

    try {
      const res = await fetch('/api/admin/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok && data.success) {
        closeModal('modal-start-session');
        showToast('Dolgozat sikeresen elindítva!', 'success');
        await loadActiveSessions();
        switchSession(data.session.id);
      } else {
        showAdminAlert('⚠️ Indítási hiba', data.error || 'Hiba a dolgozat indításakor!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a dolgozat indításakor!');
    }
  });

  /**
   * Tantárgyak betöltése
   */
  async function loadSubjects() {
    try {
      const res = await fetch('/api/subjects');
      subjectsList = await res.json();

      startSubjectId.innerHTML = '';
      editSubjectId.innerHTML = '';
      if (importPdfSubjectId) importPdfSubjectId.innerHTML = '';

      subjectsList.forEach(s => {
        const opt1 = document.createElement('option');
        opt1.value = s.id;
        opt1.textContent = s.name;
        if (s.is_default) opt1.selected = true;
        startSubjectId.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = s.id;
        opt2.textContent = s.name;
        if (s.is_default) opt2.selected = true;
        editSubjectId.appendChild(opt2);

        if (importPdfSubjectId) {
          const opt3 = document.createElement('option');
          opt3.value = s.id;
          opt3.textContent = s.name;
          if (s.is_default) opt3.selected = true;
          importPdfSubjectId.appendChild(opt3);
        }
      });
    } catch (err) {
      console.error('Hiba a tantárgyak betöltésekor:', err);
    }
  }

  /**
   * Tesztek betöltése (Tesztszerkesztő)
   */
  let quizzesLoadSeq = 0;
  let isReorderingFolders = false;
  let isReorderingQuizzes = false;

  /**
   * Tesztek és mappák betöltése (Tesztszerkesztő hierarchikus nézet)
   * Generációszámlálóval védve a gyors A -> B -> A mappaváltások ellen.
   */
  async function loadQuizzes(targetFolderId = currentFolderId) {
    const requestedFolderId = (targetFolderId !== undefined) ? targetFolderId : currentFolderId;
    const myLoadSeq = ++quizzesLoadSeq;
    // Betöltés közben tiltjuk a régi kártyák húzását, hogy ne készülhessen elavult sorrendkérés
    if (quizzesListContainer) {
      quizzesListContainer.querySelectorAll('.folder-card, .quiz-card').forEach(el => el.setAttribute('draggable', 'false'));
    }
    try {
      const folderParam = (requestedFolderId === null || requestedFolderId === undefined) ? 'root' : requestedFolderId;

      // 1. Almappák és morzsamenü lekérése
      const folderRes = await fetch(`/api/admin/quiz-folders?parentId=${folderParam}`);
      if (!folderRes.ok) throw new Error(`Mappák lekérése sikertelen (HTTP ${folderRes.status})`);
      const folderData = await folderRes.json();
      if (myLoadSeq !== quizzesLoadSeq) return;
      const currentFolders = Array.isArray(folderData.folders) ? folderData.folders : [];
      const fetchedBreadcrumbs = Array.isArray(folderData.breadcrumbs) ? folderData.breadcrumbs : [];

      // 2. Kvízek lekérése az aktuális mappában
      const quizRes = await fetch(`/api/admin/quizzes?folderId=${folderParam}`);
      if (!quizRes.ok) throw new Error(`Tesztek lekérése sikertelen (HTTP ${quizRes.status})`);
      const fetchedQuizzes = await quizRes.json();
      if (myLoadSeq !== quizzesLoadSeq) return;
      if (!Array.isArray(fetchedQuizzes)) throw new Error('Érvénytelen tesztlista-formátum érkezett a szervertől');

      // 3. Dolgozatindító modál legördülő frissítése az összes teszttel
      await updateStartSessionQuizOptions(true);
      if (myLoadSeq !== quizzesLoadSeq) return;

      // Csak az aktuális, megerősített generációnál véglegesítjük a nézet állapotát!
      currentFolderId = requestedFolderId;
      currentBreadcrumbs = fetchedBreadcrumbs;
      quizzesList = fetchedQuizzes;

      // 4. Morzsamenü és navigáció kirajzolása
      renderBreadcrumbs();

      // 5. Kártyarács kirajzolása (mappák elöl, utána tesztek)
      renderQuizGrid(currentFolders, quizzesList);

    } catch (err) {
      if (myLoadSeq !== quizzesLoadSeq) return;
      // S2: Ha a betöltés sikertelen és még ez az aktuális generáció, állítsuk vissza a látható régi kártyák húzhatóságát!
      if (quizzesListContainer) {
        quizzesListContainer.querySelectorAll('.folder-card, .quiz-card').forEach(el => el.setAttribute('draggable', 'true'));
      }
      console.error('Hiba a tesztek és mappák betöltésekor:', err);
      if (typeof showToast === 'function') {
        showToast('Nem sikerült betölteni a mappát. Kérlek próbáld újra!', 'error');
      }
    }
  }

  let cachedQuizzesForStart = [];

  /**
   * Dolgozatindító modál kvíz-választó mezőjének frissítése:
   * - Évfolyam szerinti csoportosítás (<optgroup label="X. évfolyam">)
   * - Egyértelmű felirat: "3. évf. · [Mappa] Cím (X kérdés)"
   * - Intelligens dinamikus szűrés a beírt évfolyam alapján
   * - Kétirányú szinkronizáció az évfolyam mezővel
   */
  async function updateStartSessionQuizOptions(forceRefresh = false) {
    if (!startQuizId) return;
    try {
      if (forceRefresh || !cachedQuizzesForStart || cachedQuizzesForStart.length === 0) {
        const res = await fetch('/api/admin/quizzes');
        if (res.ok) {
          cachedQuizzesForStart = await res.json();
        }
      }

      const allQuizzes = Array.isArray(cachedQuizzesForStart) ? cachedQuizzesForStart : [];
      const currentSelectedId = startQuizId.value ? parseInt(startQuizId.value, 10) : null;
      const selectedSubjectId = startSubjectId && startSubjectId.value ? parseInt(startSubjectId.value, 10) : null;
      const selectedSubjectLabel = (startSubjectId && startSubjectId.selectedIndex >= 0)
        ? startSubjectId.options[startSubjectId.selectedIndex].textContent
        : '';
      const rawGradeFilter = startGradeLevel ? startGradeLevel.value.trim() : '';
      const numGradeFilter = rawGradeFilter.replace(/\D/g, '');
      const btnConfirmStart = document.getElementById('btn-confirm-start');

      // 1. Szigorú szűrés a kiválasztott tantárgyra (subject_id)
      const matchingQuizzes = selectedSubjectId
        ? allQuizzes.filter(q => Number(q.subject_id) === selectedSubjectId)
        : allQuizzes;

      startQuizId.innerHTML = '';

      if (matchingQuizzes.length === 0) {
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.disabled = true;
        emptyOpt.selected = true;
        emptyOpt.textContent = selectedSubjectLabel
          ? `Nincs elérhető teszt (${selectedSubjectLabel})`
          : 'Nincs elérhető teszt';
        startQuizId.appendChild(emptyOpt);
        if (btnConfirmStart) btnConfirmStart.disabled = true;
        syncStartQuizTimeLimit();
        return;
      }

      if (btnConfirmStart) btnConfirmStart.disabled = false;

      // 2. Kvízek csoportosítása évfolyamok szerint (a tantárgy összes évfolyama választható marad,
      // de a kiválasztott cél-évfolyam csoportja kiemelve legfelülre kerül)
      const gradeGroups = {};
      matchingQuizzes.forEach(q => {
        const qGradeNum = String(q.subject_grade || '').replace(/\D/g, '');
        const gradeKey = qGradeNum ? `${qGradeNum}. évfolyam` : 'Egyéb évfolyam';
        if (!gradeGroups[gradeKey]) gradeGroups[gradeKey] = { num: qGradeNum ? parseInt(qGradeNum, 10) : 999, items: [] };
        gradeGroups[gradeKey].items.push(q);
      });

      const targetGradeNum = numGradeFilter ? parseInt(numGradeFilter, 10) : null;
      const sortedGradeKeys = Object.keys(gradeGroups).sort((a, b) => {
        const numA = gradeGroups[a].num;
        const numB = gradeGroups[b].num;
        if (targetGradeNum !== null) {
          if (numA === targetGradeNum && numB !== targetGradeNum) return -1;
          if (numB === targetGradeNum && numA !== targetGradeNum) return 1;
        }
        return numA - numB;
      });

      let foundPreviousSelection = false;

      sortedGradeKeys.forEach(gradeKey => {
        const groupData = gradeGroups[gradeKey];
        const isPreferredGroup = targetGradeNum !== null && groupData.num === targetGradeNum;
        const groupEl = document.createElement('optgroup');
        groupEl.label = isPreferredGroup ? `★ ${gradeKey} (kiválasztott évfolyam)` : `▼ ${gradeKey}`;

        // Csoporton belül a Tesztszerkesztőben beállított egyéni sorrend (sort_order), nem rendezetteknél cím szerint
        groupData.items.sort((a, b) => {
          const ordA = Number(a.sort_order) || 0;
          const ordB = Number(b.sort_order) || 0;
          const hasA = ordA > 0;
          const hasB = ordB > 0;
          if (hasA && hasB && ordA !== ordB) return ordA - ordB;
          if (hasA && !hasB) return -1;
          if (!hasA && hasB) return 1;
          return (a.title || '').localeCompare(b.title || '', 'hu');
        });

        groupData.items.forEach(q => {
          const opt = document.createElement('option');
          opt.value = q.id;
          opt.dataset.timeLimit = (q.default_time_limit_min !== null && q.default_time_limit_min !== undefined) ? q.default_time_limit_min : 0;
          opt.dataset.grade = q.subject_grade || '';
          opt.dataset.subjectId = q.subject_id || '';

          const gradeBadge = q.subject_grade ? `${q.subject_grade}. évf.` : '';
          const folderTag = q.folder_name ? `[${q.folder_name}] ` : '';
          const prefix = gradeBadge ? `${gradeBadge} · ` : '';

          opt.textContent = `${prefix}${folderTag}${q.title} (${q.question_count} kérdés)`;

          if (currentSelectedId && q.id === currentSelectedId) {
            opt.selected = true;
            foundPreviousSelection = true;
          }

          groupEl.appendChild(opt);
        });

        startQuizId.appendChild(groupEl);
      });

      // Ha az előző kijelölés nem szerepelt a szűrt listában, akkor az első elem kiválasztása
      if (!foundPreviousSelection && startQuizId.options.length > 0) {
        startQuizId.selectedIndex = 0;
      }

      syncStartQuizTimeLimit();
    } catch (err) {
      console.error('Hiba az indító tesztválasztó frissítésekor:', err);
    }
  }

  /**
   * Morzsamenü sáv renderelése
   */
  function renderBreadcrumbs() {
    if (!quizBreadcrumbsList) return;
    quizBreadcrumbsList.innerHTML = '';

    // Főmappa (Gyökér)
    if (currentFolderId === null || currentFolderId === undefined) {
      const rootSpan = document.createElement('span');
      rootSpan.className = 'quiz-breadcrumb-item active';
      rootSpan.innerHTML = '<span class="material-symbols-outlined" style="font-size: 18px; vertical-align: middle;">folder_open</span> <span>Főmappa</span>';
      quizBreadcrumbsList.appendChild(rootSpan);
    } else {
      const rootBtn = document.createElement('button');
      rootBtn.type = 'button';
      rootBtn.className = 'quiz-breadcrumb-item';
      rootBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 18px; vertical-align: middle;">folder</span> <span>Főmappa</span>';
      rootBtn.addEventListener('click', () => loadQuizzes(null));
      quizBreadcrumbsList.appendChild(rootBtn);
    }

    // Útvonal elemei
    if (Array.isArray(currentBreadcrumbs)) {
      currentBreadcrumbs.forEach((bc, idx) => {
        const sep = document.createElement('span');
        sep.className = 'quiz-breadcrumb-separator';
        sep.innerHTML = '<span class="material-symbols-outlined" style="font-size: 16px;">chevron_right</span>';
        quizBreadcrumbsList.appendChild(sep);

        const isLast = (idx === currentBreadcrumbs.length - 1);
        if (isLast) {
          const itemSpan = document.createElement('span');
          itemSpan.className = 'quiz-breadcrumb-item active';
          itemSpan.innerHTML = `<span class="material-symbols-outlined" style="font-size: 18px; vertical-align: middle;">folder_open</span> <span>${escapeHtml(bc.name)}</span>`;
          quizBreadcrumbsList.appendChild(itemSpan);
        } else {
          const itemBtn = document.createElement('button');
          itemBtn.type = 'button';
          itemBtn.className = 'quiz-breadcrumb-item';
          itemBtn.innerHTML = `<span class="material-symbols-outlined" style="font-size: 18px; vertical-align: middle;">folder</span> <span>${escapeHtml(bc.name)}</span>`;
          itemBtn.addEventListener('click', () => loadQuizzes(bc.id));
          quizBreadcrumbsList.appendChild(itemBtn);
        }
      });
    }

    // Szülőmappa gomb kezelése
    if (quizBreadcrumbsBar) {
      let upBtn = quizBreadcrumbsBar.querySelector('.quiz-breadcrumb-up-btn');
      if (currentFolderId !== null && currentFolderId !== undefined) {
        if (!upBtn) {
          upBtn = document.createElement('button');
          upBtn.type = 'button';
          upBtn.className = 'quiz-breadcrumb-up-btn';
          quizBreadcrumbsBar.appendChild(upBtn);
        }
        upBtn.style.display = 'inline-flex';
        upBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 17px; vertical-align: middle;">arrow_upward</span> <span>Szülőmappa</span>';
        const parentId = (currentBreadcrumbs.length > 1) ? currentBreadcrumbs[currentBreadcrumbs.length - 2].id : null;
        upBtn.onclick = () => loadQuizzes(parentId);
      } else if (upBtn) {
        upBtn.style.display = 'none';
      }
    }
  }

  /**
   * Tesztek és mappák kártyarácsának kirajzolása
   */
  function renderQuizGrid(folders, quizzes) {
    if (!quizzesListContainer) return;
    quizzesListContainer.innerHTML = '';

    // Üres állapot kezelése
    if ((!folders || folders.length === 0) && (!quizzes || quizzes.length === 0)) {
      const emptyDiv = document.createElement('div');
      emptyDiv.style.gridColumn = '1 / -1';
      emptyDiv.style.padding = '36px 20px';
      emptyDiv.style.textAlign = 'center';
      emptyDiv.style.backgroundColor = '#f8fafc';
      emptyDiv.style.border = '1.5px dashed #cbd5e1';
      emptyDiv.style.borderRadius = '12px';
      emptyDiv.style.color = 'var(--text-muted, #64748b)';
      emptyDiv.innerHTML = `
        <span class="material-symbols-outlined" style="font-size: 40px; color: #94a3b8; display: block; margin-bottom: 8px;">folder_open</span>
        <p style="margin: 0; font-size: 0.95rem; font-weight: 500;">Ebben a mappában még nincs teszt vagy almappa.</p>
        <p style="margin: 6px 0 0 0; font-size: 0.85rem; color: #94a3b8;">Hozz létre egy új mappát vagy új tesztet a fenti eszköztár gombjaival!</p>
      `;
      quizzesListContainer.appendChild(emptyDiv);
      return;
    }

    // 1. Mappakártyák kirajzolása (Drag & Drop sorrendezéssel)
    if (Array.isArray(folders)) {
      let draggedFolderCard = null;
      let initialFolderOrderKey = '';

      const getDomFolderOrderIds = () => Array.from(quizzesListContainer.querySelectorAll('.folder-card'))
        .map(el => Number(el.dataset.folderId))
        .filter(id => Number.isInteger(id) && id > 0);

      folders.forEach(f => {
        const card = document.createElement('div');
        card.className = 'folder-card';
        card.dataset.folderId = String(f.id);
        card.setAttribute('draggable', 'true');
        card.title = `${f.name} mappa megnyitása`;

        const subCount = f.subfolder_count || 0;
        const qCount = f.quiz_count || 0;
        let metaText = '';
        if (subCount > 0 && qCount > 0) {
          metaText = `${subCount} almappa &bull; ${qCount} teszt`;
        } else if (subCount > 0) {
          metaText = `${subCount} almappa`;
        } else if (qCount > 0) {
          metaText = `${qCount} teszt`;
        } else {
          metaText = 'Üres mappa';
        }

        card.innerHTML = `
          <div class="folder-card-header">
            <span class="folder-card-drag-handle material-symbols-outlined" title="Húzd el a mappát a sorrend módosításához">drag_indicator</span>
            <div class="folder-card-icon">
              <span class="material-symbols-outlined">folder</span>
            </div>
            <div class="folder-card-info">
              <h4 class="folder-card-title">${escapeHtml(f.name)}</h4>
              <p class="folder-card-meta">${metaText}</p>
            </div>
          </div>
          <div class="folder-card-actions">
            <button type="button" class="folder-btn-action btn-export-folder" title="Mappa exportálása (.zip)">
              <span class="material-symbols-outlined" style="font-size: 18px;">download</span>
            </button>
            <button type="button" class="folder-btn-action btn-move-folder" title="Mappa áthelyezése">
              <span class="material-symbols-outlined" style="font-size: 18px;">drive_file_move</span>
            </button>
            <button type="button" class="folder-btn-action btn-rename-folder" title="Mappa átnevezése">
              <span class="material-symbols-outlined" style="font-size: 18px;">edit</span>
            </button>
            <button type="button" class="folder-btn-action folder-btn-delete btn-delete-folder" title="Mappa törlése">
              <span class="material-symbols-outlined" style="font-size: 18px;">delete</span>
            </button>
          </div>
        `;

        card.addEventListener('dragstart', (e) => {
          if (isReorderingFolders || (e.target && (e.target.closest('button') || e.target.closest('input')))) {
            e.preventDefault();
            return;
          }
          draggedFolderCard = card;
          initialFolderOrderKey = getDomFolderOrderIds().join(',');
          card.classList.add('is-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', `folder:${f.id}`);
          }
        });

        card.addEventListener('dragover', (e) => {
          if (!draggedFolderCard || draggedFolderCard === card) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          const rect = card.getBoundingClientRect();
          const insertAfter = e.clientX > (rect.left + rect.width / 2);
          if (insertAfter) {
            if (card.nextSibling !== draggedFolderCard) {
              quizzesListContainer.insertBefore(draggedFolderCard, card.nextSibling);
            }
          } else {
            if (card !== draggedFolderCard.nextSibling) {
              quizzesListContainer.insertBefore(draggedFolderCard, card);
            }
          }
        });

        card.addEventListener('drop', (e) => {
          if (!draggedFolderCard) return;
          e.preventDefault();
        });

        card.addEventListener('dragend', async () => {
          card.classList.remove('is-dragging');
          if (!draggedFolderCard) return;
          draggedFolderCard = null;

          const newOrderIds = getDomFolderOrderIds();
          const newOrderKey = newOrderIds.join(',');
          if (!newOrderKey || newOrderKey === initialFolderOrderKey) return;

          const expectedOrderIds = initialFolderOrderKey
            ? initialFolderOrderKey.split(',').map(Number).filter(n => Number.isInteger(n) && n > 0)
            : [];
          const opFolderId = currentFolderId;
          const opLoadSeq = quizzesLoadSeq;

          isReorderingFolders = true;
          try {
            const res = await fetch('/api/admin/quiz-folders/reorder', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                folderIds: newOrderIds,
                parentId: opFolderId,
                expectedOrderIds
              })
            });
            const data = await res.json();
            if (quizzesLoadSeq !== opLoadSeq || currentFolderId !== opFolderId) return;
            if (res.ok && data.success) {
              showToast('Mappák sorrendje elmentve!', 'success');
            } else {
              showAdminAlert(
                res.status === 409 ? '⚠️ Sorrend-ütközés' : '⚠️ Sorrend mentési hiba',
                (data && data.error) || 'Nem sikerült elmenteni a mappák sorrendjét!'
              );
              await loadQuizzes(currentFolderId);
            }
          } catch (err) {
            if (quizzesLoadSeq !== opLoadSeq || currentFolderId !== opFolderId) return;
            showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a mappák sorrendjének mentésekor!');
            await loadQuizzes(currentFolderId);
          } finally {
            isReorderingFolders = false;
          }
        });

        // Belépés a mappába
        card.addEventListener('click', (e) => {
          if (e.target.closest('.folder-card-actions') || e.target.closest('.folder-card-drag-handle') || e.target.closest('input') || e.target.closest('button')) return;
          loadQuizzes(f.id);
        });

        // Exportálás (.zip) – ZIP-02: fetch + Blob, hogy hiba esetén az UI-ban jelenjen meg a pontos hibaüzenet!
        const btnExportFolder = card.querySelector('.btn-export-folder');
        if (btnExportFolder) {
          btnExportFolder.addEventListener('click', (e) => {
            e.stopPropagation();
            downloadQuizExportZip(`/api/admin/quiz-folders/${f.id}/export`, `mappa_${f.id}.zip`, `„${f.name}” mappa exportálva!`);
          });
        }

        // Áthelyezés
        const btnMoveFolder = card.querySelector('.btn-move-folder');
        if (btnMoveFolder) {
          btnMoveFolder.addEventListener('click', (e) => {
            e.stopPropagation();
            pendingMoveFolderId = f.id;
            const targetEl = document.getElementById('move-folder-name');
            if (targetEl) targetEl.textContent = f.name;
            loadMoveParentFolderOptions(f.id, f.parent_id);
            openModal('modal-move-folder');
          });
        }

        // Átnevezés
        const btnRename = card.querySelector('.btn-rename-folder');
        if (btnRename) {
          btnRename.addEventListener('click', (e) => {
            e.stopPropagation();
            inlineRenameFolder(f, card);
          });
        }

        // Törlés
        const btnDel = card.querySelector('.btn-delete-folder');
        if (btnDel) {
          btnDel.addEventListener('click', (e) => {
            e.stopPropagation();
            pendingDeleteFolderId = f.id;
            const targetEl = document.getElementById('delete-folder-name');
            if (targetEl) targetEl.textContent = f.name;
            openModal('modal-confirm-delete-folder');
          });
        }

        quizzesListContainer.appendChild(card);
      });
    }

    // 2. Tesztkártyák kirajzolása (Drag & Drop sorrendezéssel)
    if (Array.isArray(quizzes)) {
      let draggedQuizCard = null;
      let initialQuizOrderKey = '';

      const getDomQuizOrderIds = () => Array.from(quizzesListContainer.querySelectorAll('.quiz-card'))
        .map(el => Number(el.dataset.quizId))
        .filter(id => Number.isInteger(id) && id > 0);

      quizzes.forEach(q => {
        const card = document.createElement('div');
        card.className = 'quiz-card';
        card.dataset.quizId = String(q.id);
        card.setAttribute('draggable', 'true');

        card.innerHTML = `
          <div class="quiz-card-header">
            <span class="quiz-card-drag-handle material-symbols-outlined" title="Húzd el a kártyát a sorrend módosításához">drag_indicator</span>
            <h4 class="quiz-card-title">${escapeHtml(q.title)}</h4>
          </div>
          <p class="quiz-card-meta">
            ${escapeHtml(q.subject_name)} &bull; ${escapeHtml(q.subject_grade)}. évfolyam<br>
            <span>${q.question_count} kérdés</span> (${q.total_points} pont)
          </p>
          <div class="quiz-card-actions">
            <button type="button" class="quiz-btn-icon quiz-btn-edit btn-edit" data-id="${q.id}" title="Teszt szerkesztése">
              <span class="material-symbols-outlined">edit</span>
            </button>
            <button type="button" class="quiz-btn-icon quiz-btn-copy btn-duplicate" data-id="${q.id}" title="Másolat készítése">
              <span class="material-symbols-outlined">content_copy</span>
            </button>
            <button type="button" class="quiz-btn-icon quiz-btn-merge btn-merge" data-id="${q.id}" title="Teszt egyesítése egy másikkal">
              <span class="material-symbols-outlined">call_merge</span>
            </button>
            <button type="button" class="quiz-btn-icon quiz-btn-move btn-move" data-id="${q.id}" title="Teszt áthelyezése másik mappába">
              <span class="material-symbols-outlined">drive_file_move</span>
            </button>
            <button type="button" class="quiz-btn-icon btn-export-quiz" data-id="${q.id}" title="Teszt exportálása (.zip)">
              <span class="material-symbols-outlined">download</span>
            </button>
            <button type="button" class="quiz-btn-icon quiz-btn-delete btn-delete" data-id="${q.id}" title="Teszt törlése">
              <span class="material-symbols-outlined">delete</span>
            </button>
          </div>
        `;

        card.addEventListener('dragstart', (e) => {
          if (isReorderingQuizzes || (e.target && e.target.closest('button'))) {
            e.preventDefault();
            return;
          }
          draggedQuizCard = card;
          initialQuizOrderKey = getDomQuizOrderIds().join(',');
          card.classList.add('is-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(q.id));
          }
        });

        card.addEventListener('dragover', (e) => {
          if (!draggedQuizCard || draggedQuizCard === card) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          const rect = card.getBoundingClientRect();
          const insertAfter = e.clientX > (rect.left + rect.width / 2);
          if (insertAfter) {
            if (card.nextSibling !== draggedQuizCard) {
              quizzesListContainer.insertBefore(draggedQuizCard, card.nextSibling);
            }
          } else {
            if (card !== draggedQuizCard.nextSibling) {
              quizzesListContainer.insertBefore(draggedQuizCard, card);
            }
          }
        });

        card.addEventListener('drop', (e) => {
          if (!draggedQuizCard) return;
          e.preventDefault();
        });

        card.addEventListener('dragend', async () => {
          card.classList.remove('is-dragging');
          if (!draggedQuizCard) return;
          draggedQuizCard = null;

          const newOrderIds = getDomQuizOrderIds();
          const newOrderKey = newOrderIds.join(',');
          if (!newOrderKey || newOrderKey === initialQuizOrderKey) return;

          const expectedOrderIds = initialQuizOrderKey
            ? initialQuizOrderKey.split(',').map(Number).filter(n => Number.isInteger(n) && n > 0)
            : [];
          const opFolderId = currentFolderId;
          const opLoadSeq = quizzesLoadSeq;

          isReorderingQuizzes = true;
          try {
            const res = await fetch('/api/admin/quizzes/reorder', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                quizIds: newOrderIds,
                folderId: opFolderId,
                expectedOrderIds
              })
            });
            const data = await res.json();
            if (quizzesLoadSeq !== opLoadSeq || currentFolderId !== opFolderId) return;
            if (res.ok && data.success) {
              showToast('Tesztek sorrendje elmentve!', 'success');
            } else {
              showAdminAlert(
                res.status === 409 ? '⚠️ Sorrend-ütközés' : '⚠️ Sorrend mentési hiba',
                (data && data.error) || 'Nem sikerült elmenteni a sorrendet!'
              );
              await loadQuizzes(currentFolderId);
            }
          } catch (err) {
            if (quizzesLoadSeq !== opLoadSeq || currentFolderId !== opFolderId) return;
            showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a tesztek sorrendjének mentésekor!');
            await loadQuizzes(currentFolderId);
          } finally {
            isReorderingQuizzes = false;
          }
        });

        const btnEdit = card.querySelector('.btn-edit');
        if (btnEdit) {
          btnEdit.addEventListener('click', () => openQuizEditor(q.id));
        }

        const btnDup = card.querySelector('.btn-duplicate');
        if (btnDup) {
          btnDup.addEventListener('click', async () => {
            await duplicateQuiz(q.id);
          });
        }

        const btnMerge = card.querySelector('.btn-merge');
        if (btnMerge) {
          btnMerge.addEventListener('click', () => {
            openMergeQuizzesModal(q.id);
          });
        }

        const btnMove = card.querySelector('.btn-move');
        if (btnMove) {
          btnMove.addEventListener('click', async () => {
            pendingMoveQuizId = q.id;
            const targetEl = document.getElementById('move-quiz-title');
            if (targetEl) targetEl.textContent = q.title;
            await loadMoveFolderOptions(q.folder_id);
            openModal('modal-move-quiz');
          });
        }

        const btnExportQuiz = card.querySelector('.btn-export-quiz');
        if (btnExportQuiz) {
          btnExportQuiz.addEventListener('click', () => {
            downloadQuizExportZip(`/api/admin/quizzes/${q.id}/export`, `teszt_${q.id}.zip`, `„${q.title}” exportálva!`);
          });
        }

        const btnDel = card.querySelector('.btn-delete');
        if (btnDel) {
          btnDel.addEventListener('click', () => {
            pendingDeleteQuizId = q.id;
            const targetEl = document.getElementById('delete-quiz-title');
            if (targetEl) targetEl.textContent = q.title;
            openModal('modal-confirm-delete-quiz');
          });
        }

        quizzesListContainer.appendChild(card);
      });
    }
  }

  // Közös, hibabiztos ZIP letöltő segéd teszt- és mappaexporthoz (ZIP-02)
  async function downloadQuizExportZip(url, fallbackFilename, successMsg) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        let errMsg = 'Nem sikerült elkészíteni az exportcsomagot!';
        try {
          const errData = await res.json();
          if (errData && errData.error) errMsg = errData.error;
        } catch {}
        showAdminAlert('⚠️ Exportálási hiba', errMsg);
        return;
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/i);
      const filename = (match && match[1]) ? match[1] : fallbackFilename;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
      if (successMsg) showToast(successMsg, 'success');
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba történt az exportcsomag letöltése közben!');
    }
  }

  // Hordozható teszt- és mappacsomag (.zip) importálása az aktuális mappába (konfliktus-modallal és eredmények megőrzésével)
  const btnImportQuizPackage = document.getElementById('btn-import-quiz-package');
  const inputImportQuizPackage = document.getElementById('input-import-quiz-package');
  const modalImportConflict = document.getElementById('modal-import-quiz-conflict');
  const importConflictList = document.getElementById('import-conflict-list');
  const importConflictDesc = document.getElementById('import-conflict-desc');
  const btnCancelImportConflict = document.getElementById('btn-cancel-import-conflict');
  const btnConfirmImportConflict = document.getElementById('btn-confirm-import-conflict');
  const importValSummary = document.getElementById('import-val-summary');
  const importValList = document.getElementById('import-val-list');
  const btnCopyImportValErrors = document.getElementById('btn-copy-import-val-errors');
  let lastImportValidationErrors = [];

  function openImportValidationErrorsModal(errors) {
    lastImportValidationErrors = Array.isArray(errors) ? errors : [];
    const count = lastImportValidationErrors.length;
    if (importValSummary) {
      importValSummary.textContent = `${count} hiba található a tesztcsomagban — egyetlen teszt sem lett módosítva vagy importálva.`;
    }
    if (importValList) {
      importValList.innerHTML = lastImportValidationErrors.map((err, idx) => {
        const metaItems = [];
        if (err.subjectName) metaItems.push(`<span>Tantárgy: <strong>${escapeHtml(err.subjectName)}</strong></span>`);
        if (err.grade) metaItems.push(`<span>Évfolyam: <strong>${escapeHtml(err.grade)}</strong></span>`);
        if (err.folderPath) metaItems.push(`<span>Mappa: <strong>${escapeHtml(err.folderPath)}</strong></span>`);
        if (err.questionOrder) metaItems.push(`<span>Kérdés: <strong>${escapeHtml(err.questionOrder)}. kérdés</strong></span>`);

        return `
          <div class="import-err-card">
            <div class="import-err-title">${idx + 1}. ${escapeHtml(err.quizTitle || 'Ismeretlen teszt')}</div>
            ${metaItems.length > 0 ? `<div class="import-err-meta">${metaItems.join('')}</div>` : ''}
            <div class="import-err-reason">${escapeHtml(err.reason || '')}</div>
          </div>
        `;
      }).join('');
    }
    openModal('modal-import-validation-errors');
  }

  if (btnCopyImportValErrors) {
    btnCopyImportValErrors.addEventListener('click', async () => {
      if (!lastImportValidationErrors.length) return;
      const lines = lastImportValidationErrors.map((err, idx) => {
        const meta = [
          err.subjectName ? `Tantárgy: ${err.subjectName}` : '',
          err.grade ? `Évfolyam: ${err.grade}` : '',
          err.folderPath ? `Mappa: ${err.folderPath}` : '',
          err.questionOrder ? `Kérdés: ${err.questionOrder}.` : ''
        ].filter(Boolean).join(' | ');
        return `${idx + 1}. ${err.quizTitle}\n   ${meta}\n   Hiba: ${err.reason}`;
      });
      const text = lines.join('\n\n');
      try {
        await navigator.clipboard.writeText(text);
        showToast('Hibalista a vágólapra másolva!', 'success');
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('Hibalista a vágólapra másolva!', 'success');
      }
    });
  }

  let pendingImportPackageState = null; // { file, folderId, conflicts }

  function updateImportConflictButtonState() {
    if (!importConflictList || !btnConfirmImportConflict || !pendingImportPackageState) return;
    const inputs = Array.from(importConflictList.querySelectorAll('.import-conflict-input'));
    let hasEmpty = false;
    let hasCollision = false;

    inputs.forEach(inp => {
      const val = inp.value.trim();
      const idx = Number(inp.dataset.conflictPos);
      const conflictItem = pendingImportPackageState.conflicts[idx];
      const existingSet = new Set((conflictItem && Array.isArray(conflictItem.existingTitlesInFolder)) ? conflictItem.existingTitlesInFolder : []);
      const badgeEl = inp.parentElement ? inp.parentElement.querySelector('.import-conflict-status') : null;

      if (!val) {
        hasEmpty = true;
        if (badgeEl) {
          badgeEl.textContent = 'A teszt neve nem lehet üres!';
          badgeEl.style.color = 'var(--danger)';
        }
      } else if (existingSet.has(val)) {
        hasCollision = true;
        if (badgeEl) {
          badgeEl.textContent = 'Meglévő teszt felülírása';
          badgeEl.style.color = 'var(--danger)';
        }
      } else {
        if (badgeEl) {
          badgeEl.textContent = 'Új tesztként jön létre';
          badgeEl.style.color = 'var(--success)';
        }
      }
    });

    btnConfirmImportConflict.disabled = hasEmpty;
    if (hasCollision) {
      btnConfirmImportConflict.classList.remove('btn-success');
      btnConfirmImportConflict.classList.add('btn-danger');
      btnConfirmImportConflict.textContent = 'Felülírás és importálás';
    } else {
      btnConfirmImportConflict.classList.remove('btn-danger');
      btnConfirmImportConflict.classList.add('btn-success');
      btnConfirmImportConflict.textContent = 'Importálás újként';
    }
  }

  function openImportConflictModal(file, folderId, conflicts) {
    pendingImportPackageState = { file, folderId, conflicts };
    if (importConflictDesc) {
      importConflictDesc.innerHTML = conflicts.length === 1
        ? 'Figyelj, mert ebben a mappában már létezik ilyen nevű teszt! Ha átírod a nevét, <strong>új tesztként</strong> jön létre; ha változatlanul hagyod, a meglévő teszt <strong>felülírásra kerül</strong> (a korábbi dolgozatok eredményei megmaradnak).'
        : `Figyelj, mert ebben a mappában már létezik <strong>${conflicts.length} azonos nevű teszt</strong>! Amelyik nevét átírod, új tesztként jön létre; amelyiket változatlanul hagyod, felülírásra kerül (a korábbi eredmények megmaradnak).`;
    }

    if (importConflictList) {
      importConflictList.innerHTML = conflicts.map((c, idx) => `
        <div class="form-group" style="margin-bottom: 0;">
          ${c.folderLabel ? `<label class="form-label" style="font-size: 0.85rem; color: var(--text-muted);">Mappa: ${escapeHtml(c.folderLabel)}</label>` : ''}
          <input type="text" class="form-control import-conflict-input" data-conflict-pos="${idx}" data-quiz-index="${c.quizIndex}" value="${escapeHtml(c.effectiveTitle)}" autocomplete="off">
          <div class="import-conflict-status" style="font-size: 0.82rem; font-weight: 600; margin-top: 4px;"></div>
        </div>
      `).join('');

      const inputs = Array.from(importConflictList.querySelectorAll('.import-conflict-input'));
      inputs.forEach(inp => {
        inp.addEventListener('input', updateImportConflictButtonState);
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !btnConfirmImportConflict.disabled) {
            e.preventDefault();
            btnConfirmImportConflict.click();
          }
        });
      });

      updateImportConflictButtonState();
      openModal('modal-import-quiz-conflict');

      if (inputs[0]) {
        setTimeout(() => {
          inputs[0].focus();
          inputs[0].select();
        }, 30);
      }
    }
  }

  let importPackageInFlight = false;

  async function submitQuizPackageImport(file, folderId, conflictMode, titleOverrides) {
    if (importPackageInFlight) return;
    importPackageInFlight = true;

    const origImportBtnHtml = btnImportQuizPackage ? btnImportQuizPackage.innerHTML : '';
    if (btnImportQuizPackage) {
      btnImportQuizPackage.disabled = true;
      btnImportQuizPackage.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px; vertical-align: middle; margin-right: 4px;">hourglass_top</span><span>Importálás…</span>';
    }
    if (btnConfirmImportConflict) {
      btnConfirmImportConflict.disabled = true;
      btnConfirmImportConflict.textContent = '⏳ Importálás folyamatban…';
    }
    if (btnCancelImportConflict) btnCancelImportConflict.disabled = true;
    if (importConflictList) {
      importConflictList.querySelectorAll('.import-conflict-input').forEach(inp => { inp.disabled = true; });
    }

    try {
      const formData = new FormData();
      formData.append('package', file);
      formData.append('conflictMode', conflictMode);
      if (folderId !== null && folderId !== undefined) {
        formData.append('folderId', String(folderId));
      }
      if (titleOverrides && Object.keys(titleOverrides).length > 0) {
        formData.append('titleOverrides', JSON.stringify(titleOverrides));
      }

      const res = await fetch('/api/admin/quizzes/import-package', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();

      if (res.status === 409 && data && data.code === 'IMPORT_CONFLICT' && Array.isArray(data.conflicts) && data.conflicts.length > 0) {
        openImportConflictModal(file, folderId, data.conflicts);
        return;
      }

      if (res.ok && data.success) {
        closeModal('modal-import-quiz-conflict');
        pendingImportPackageState = null;
        showToast(data.message || 'Tesztcsomag sikeresen importálva!', 'success');
        await loadQuizzes(currentFolderId);
      } else if (data && data.code === 'IMPORT_VALIDATION_ERRORS' && Array.isArray(data.validationErrors) && data.validationErrors.length > 0) {
        closeModal('modal-import-quiz-conflict');
        pendingImportPackageState = null;
        openImportValidationErrorsModal(data.validationErrors);
      } else {
        closeModal('modal-import-quiz-conflict');
        pendingImportPackageState = null;
        showAdminAlert('⚠️ Importálási hiba', (data && data.error) || 'Nem sikerült importálni a tesztcsomagot!');
      }
    } catch (err) {
      closeModal('modal-import-quiz-conflict');
      pendingImportPackageState = null;
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba történt a tesztcsomag importálása közben!');
    } finally {
      importPackageInFlight = false;
      if (btnImportQuizPackage) {
        btnImportQuizPackage.disabled = false;
        if (origImportBtnHtml) btnImportQuizPackage.innerHTML = origImportBtnHtml;
      }
      if (btnCancelImportConflict) btnCancelImportConflict.disabled = false;
      if (importConflictList) {
        importConflictList.querySelectorAll('.import-conflict-input').forEach(inp => { inp.disabled = false; });
      }
      if (inputImportQuizPackage) inputImportQuizPackage.value = '';
      if (pendingImportPackageState) {
        updateImportConflictButtonState();
      }
    }
  }

  if (btnCancelImportConflict) {
    btnCancelImportConflict.addEventListener('click', () => {
      if (importPackageInFlight) return;
      pendingImportPackageState = null;
      closeModal('modal-import-quiz-conflict');
    });
  }

  if (btnConfirmImportConflict) {
    btnConfirmImportConflict.addEventListener('click', async () => {
      if (importPackageInFlight || !pendingImportPackageState || !importConflictList) return;
      const overrides = {};
      const inputs = Array.from(importConflictList.querySelectorAll('.import-conflict-input'));
      for (const inp of inputs) {
        const val = inp.value.trim();
        if (!val) return;
        overrides[String(inp.dataset.quizIndex)] = val;
      }
      const { file, folderId } = pendingImportPackageState;
      await submitQuizPackageImport(file, folderId, 'overwrite', overrides);
    });
  }

  if (btnImportQuizPackage && inputImportQuizPackage) {
    btnImportQuizPackage.addEventListener('click', () => {
      inputImportQuizPackage.value = '';
      inputImportQuizPackage.click();
    });

    inputImportQuizPackage.addEventListener('change', async () => {
      const file = inputImportQuizPackage.files && inputImportQuizPackage.files[0];
      if (!file) return;
      await submitQuizPackageImport(file, currentFolderId, 'ask', null);
    });
  }

  /**
   * Mappa közvetlen helyi (in-place) átnevezése
   */
  function inlineRenameFolder(folder, card) {
    const infoEl = card.querySelector('.folder-card-info');
    const actionsEl = card.querySelector('.folder-card-actions');
    if (!infoEl) return;

    const originalHtml = infoEl.innerHTML;
    const originalActionsDisplay = actionsEl ? actionsEl.style.display : '';
    if (actionsEl) actionsEl.style.display = 'none';

    infoEl.innerHTML = `
      <input type="text" class="folder-card-new-input" value="${escapeHtml(folder.name)}" style="margin-bottom: 6px;">
      <div style="display: flex; gap: 6px;">
        <button type="button" class="btn btn-primary btn-save-rename" style="padding: 4px 10px; font-size: 0.8rem;">Mentés</button>
        <button type="button" class="btn btn-secondary btn-cancel-rename" style="padding: 4px 10px; font-size: 0.8rem;">Mégse</button>
      </div>
    `;

    const input = infoEl.querySelector('input');
    const btnSave = infoEl.querySelector('.btn-save-rename');
    const btnCancel = infoEl.querySelector('.btn-cancel-rename');

    input.focus();
    input.select();

    const cancel = (e) => {
      if (e) e.stopPropagation();
      infoEl.innerHTML = originalHtml;
      if (actionsEl) actionsEl.style.display = originalActionsDisplay;
    };

    const save = async (e) => {
      if (e) e.stopPropagation();
      const newName = input.value.trim();
      if (!newName) {
        showToast('A mappa neve nem lehet üres!', 'error');
        input.focus();
        return;
      }
      if (newName === folder.name) {
        cancel();
        return;
      }

      try {
        const res = await fetch(`/api/admin/quiz-folders/${folder.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: newName })
        });
        const data = await res.json();
        if (res.ok) {
          showToast('Mappa sikeresen átnevezve!', 'success');
          await loadQuizzes(currentFolderId);
        } else {
          showAdminAlert('⚠️ Hiba', data.error || 'Hiba a mappa átnevezésekor!');
          cancel();
        }
      } catch (err) {
        showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a mappa átnevezésekor!');
        cancel();
      }
    };

    btnCancel.addEventListener('click', cancel);
    btnSave.addEventListener('click', save);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save(e);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel(e);
      }
    });
    input.addEventListener('click', (e) => e.stopPropagation());
  }

  // Új mappa létrehozása gomb (eszköztár)
  if (btnNewFolder) {
    btnNewFolder.addEventListener('click', () => {
      if (!quizzesListContainer) return;

      const existingNewCard = quizzesListContainer.querySelector('.folder-card-new');
      if (existingNewCard) {
        const existingInput = existingNewCard.querySelector('.folder-card-new-input');
        if (existingInput) {
          existingInput.focus();
          existingInput.select();
        }
        return;
      }

      const newCard = document.createElement('div');
      newCard.className = 'folder-card-new';
      newCard.innerHTML = `
        <div class="folder-card-new-header">
          <span class="material-symbols-outlined" style="font-size: 26px; color: #d97706;">create_new_folder</span>
          <span style="color: #78350f; font-size: 0.95rem;">Új mappa</span>
        </div>
        <input type="text" class="folder-card-new-input" value="Új mappa" placeholder="Mappa neve...">
        <div class="folder-card-new-actions">
          <button type="button" class="btn btn-secondary btn-cancel-new-folder" style="padding: 6px 12px; font-size: 0.85rem;">Mégse</button>
          <button type="button" class="btn btn-primary btn-save-new-folder" style="padding: 6px 12px; font-size: 0.85rem;">Létrehozás</button>
        </div>
      `;

      quizzesListContainer.prepend(newCard);

      const input = newCard.querySelector('.folder-card-new-input');
      const btnSave = newCard.querySelector('.btn-save-new-folder');
      const btnCancel = newCard.querySelector('.btn-cancel-new-folder');

      input.focus();
      input.select();

      const cancel = () => {
        newCard.remove();
      };

      const save = async () => {
        const folderName = input.value.trim();
        if (!folderName) {
          showToast('A mappa neve nem lehet üres!', 'error');
          input.focus();
          return;
        }

        try {
          btnSave.disabled = true;
          const res = await fetch('/api/admin/quiz-folders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: folderName,
              parent_id: currentFolderId
            })
          });
          const data = await res.json();
          if (res.ok && data.success) {
            showToast('Mappa sikeresen létrehozva!', 'success');
            await loadQuizzes(currentFolderId);
          } else {
            showAdminAlert('⚠️ Hiba', data.error || 'Hiba a mappa létrehozásakor!');
            btnSave.disabled = false;
          }
        } catch (err) {
          showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a mappa létrehozásakor!');
          btnSave.disabled = false;
        }
      };

      btnCancel.addEventListener('click', cancel);
      btnSave.addEventListener('click', save);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          save();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancel();
        }
      });
    });
  }

  // Mappa törlése a szerveren
  async function deleteFolder(folderId) {
    try {
      const res = await fetch(`/api/admin/quiz-folders/${folderId}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.ok) {
        showToast('Mappa sikeresen törölve! A tesztek a szülő mappába kerültek.', 'success');
        await loadQuizzes(currentFolderId);
      } else {
        showAdminAlert('⚠️ Törlési hiba', data.error || 'Hiba a mappa törlésekor!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a mappa törlésekor!');
    }
  }

  // Duplikálás
  async function duplicateQuiz(quizId) {
    try {
      const res = await fetch(`/api/admin/quizzes/${quizId}/duplicate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (res.ok) {
        showToast('Teszt sikeresen másolva és duplikálva!', 'success');
        await loadQuizzes(currentFolderId);
        openQuizEditor(data.quiz.id);
      } else {
        showAdminAlert('⚠️ Másolási hiba', data.error || 'Hiba a másolás során!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a másoláskor!');
    }
  }

  // Törlés
  async function deleteQuiz(quizId) {
    try {
      const res = await fetch(`/api/admin/quizzes/${quizId}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('Teszt sikeresen törölve!', 'success');
        await loadQuizzes(currentFolderId);
      } else {
        const err = await res.json();
        showAdminAlert('⚠️ Törlési hiba', err.error || 'Hiba a törlés során!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a törléskor!');
    }
  }

  let allQuizzesForMerge = [];

  /**
   * Tesztek egyesítése modális ablak megnyitása és előkészítése
   */
  async function openMergeQuizzesModal(preselectedQuizId = null) {
    if (!modalMergeQuizzes) return;

    // 1. Mezők alaphelyzetbe állítása
    mergeQuizSource1.innerHTML = '<option value="">⏳ Tesztek betöltése...</option>';
    mergeQuizSource2.innerHTML = '<option value="">⏳ Tesztek betöltése...</option>';
    mergeQuizNewTitle.value = '';
    mergeQuizNewTitle.dataset.autoGenerated = 'false';
    mergeQuizTimeLimit.value = '0';
    if (mergeQuizSummaryBox) {
      mergeQuizSummaryBox.innerHTML = 'ℹ️ <strong>Tájékoztatás:</strong> Válassz ki két tesztet az egyesítéshez!';
    }

    // 2. Összes kvíz lekérése
    try {
      const res = await fetch('/api/admin/quizzes');
      if (res.ok) {
        allQuizzesForMerge = await res.json();
      } else {
        allQuizzesForMerge = [];
      }
    } catch {
      allQuizzesForMerge = [];
    }

    if (!Array.isArray(allQuizzesForMerge) || allQuizzesForMerge.length < 2) {
      showAdminAlert('⚠️ Kevés teszt', 'A tesztek egyesítéséhez legalább 2 meglévő teszt szükséges a rendszerben!');
      return;
    }

    // 3. Mappák betöltése a célmappa választóhoz
    await loadMergeFolderOptions();

    // 4. Legördülők feltöltése évfolyamonkénti optgroup csoportosítással
    populateMergeSelect(mergeQuizSource1, allQuizzesForMerge, preselectedQuizId ? Number(preselectedQuizId) : null);
    populateMergeSelect(mergeQuizSource2, allQuizzesForMerge, null);

    // 5. Összegzés és javasolt cím frissítése
    updateMergeSummary();

    // 6. Modál megnyitása
    openModal('modal-merge-quizzes');
  }

  /**
   * Tesztválasztó legördülő feltöltése évfolyamcsoportosítással
   */
  function populateMergeSelect(selectEl, quizzes, selectedId = null) {
    if (!selectEl) return;
    selectEl.innerHTML = '<option value="">-- Válassz tesztet... --</option>';

    const grouped = new Map();
    quizzes.forEach(q => {
      const rawGrade = String(q.subject_grade || '').trim();
      const numMatch = rawGrade.match(/\d+/);
      const gradeKey = numMatch ? `${numMatch[0]}. évfolyam` : (rawGrade ? `${rawGrade}. évfolyam` : 'Egyéb évfolyam');
      if (!grouped.has(gradeKey)) grouped.set(gradeKey, []);
      grouped.get(gradeKey).push(q);
    });

    const sortedKeys = Array.from(grouped.keys()).sort((a, b) => {
      const na = parseInt(a, 10) || 999;
      const nb = parseInt(b, 10) || 999;
      return na - nb;
    });

    sortedKeys.forEach(gradeKey => {
      const optGroup = document.createElement('optgroup');
      optGroup.label = `📚 ${gradeKey}`;
      const items = grouped.get(gradeKey);
      items.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'hu'));

      items.forEach(q => {
        const opt = document.createElement('option');
        opt.value = q.id;
        const qCount = q.question_count !== undefined ? q.question_count : (q.questions ? q.questions.length : 0);
        const pCount = q.total_points !== undefined ? q.total_points : 0;
        opt.textContent = `${q.title} (${qCount} kérdés, ${pCount} pont)`;
        if (selectedId && Number(q.id) === Number(selectedId)) {
          opt.selected = true;
        }
        optGroup.appendChild(opt);
      });

      selectEl.appendChild(optGroup);
    });
  }

  /**
   * Célmappa választó feltöltése
   */
  async function loadMergeFolderOptions() {
    if (!mergeQuizTargetFolder) return;
    mergeQuizTargetFolder.innerHTML = '<option value="">📁 Főmappa (Gyökér)</option>';

    try {
      const res = await fetch('/api/admin/quiz-folders?all=true');
      const allFolders = await res.json();
      if (Array.isArray(allFolders)) {
        const folderMap = new Map();
        allFolders.forEach(f => folderMap.set(f.id, f));

        function getFolderPath(folder) {
          const names = [folder.name];
          let cur = folder;
          while (cur.parent_id && folderMap.has(cur.parent_id)) {
            cur = folderMap.get(cur.parent_id);
            names.unshift(cur.name);
          }
          return names.join(' / ');
        }

        allFolders.sort((a, b) => getFolderPath(a).localeCompare(getFolderPath(b), 'hu'));

        allFolders.forEach(f => {
          const opt = document.createElement('option');
          opt.value = f.id;
          opt.textContent = `📁 ${getFolderPath(f)}`;
          if (currentFolderId && Number(f.id) === Number(currentFolderId)) {
            opt.selected = true;
          }
          mergeQuizTargetFolder.appendChild(opt);
        });
      }
    } catch {
      // ignore
    }
  }

  /**
   * Összegző doboz és javasolt cím kalkulációja a két kiválasztott teszt alapján
   */
  function updateMergeSummary() {
    const id1 = mergeQuizSource1.value ? Number(mergeQuizSource1.value) : null;
    const id2 = mergeQuizSource2.value ? Number(mergeQuizSource2.value) : null;

    Array.from(mergeQuizSource2.options).forEach(opt => {
      if (opt.value && Number(opt.value) === id1) {
        opt.disabled = true;
      } else {
        opt.disabled = false;
      }
    });

    if (!id1 || !id2) {
      if (mergeQuizSummaryBox) {
        mergeQuizSummaryBox.innerHTML = 'ℹ️ <strong>Tájékoztatás:</strong> Válassz ki mindkét legördülőből egy-egy tesztet az egyesítéshez!';
      }
      return;
    }

    if (id1 === id2) {
      if (mergeQuizSummaryBox) {
        mergeQuizSummaryBox.innerHTML = '⚠️ <strong>Hiba:</strong> Két különböző tesztet kell kiválasztanod!';
      }
      return;
    }

    const q1 = allQuizzesForMerge.find(q => q.id === id1);
    const q2 = allQuizzesForMerge.find(q => q.id === id2);
    if (!q1 || !q2) return;

    const count1 = q1.question_count || 0;
    const count2 = q2.question_count || 0;
    const points1 = q1.total_points || 0;
    const points2 = q2.total_points || 0;
    const totalCount = count1 + count2;
    const totalPoints = points1 + points2;

    const defaultTitle = `${q1.title} + ${q2.title}`;
    if (!mergeQuizNewTitle.value.trim() || mergeQuizNewTitle.dataset.autoGenerated === 'true') {
      mergeQuizNewTitle.value = defaultTitle;
      mergeQuizNewTitle.dataset.autoGenerated = 'true';
    }

    const time1 = Number(q1.default_time_limit_min) || 0;
    const time2 = Number(q2.default_time_limit_min) || 0;
    const suggestedTime = Math.max(time1, time2);
    if (!mergeQuizTimeLimit.value || mergeQuizTimeLimit.value === '0') {
      mergeQuizTimeLimit.value = String(suggestedTime);
    }

    if (mergeQuizSummaryBox) {
      mergeQuizSummaryBox.innerHTML = `
        🎯 <strong>Összegzés:</strong> Az új teszt <strong>${totalCount} kérdést</strong> fog tartalmazni (${count1} + ${count2} kérdés), összpontszáma: <strong>${totalPoints} pont</strong>.<br>
        <span style="font-size: 0.82rem; color: #64748b; margin-top: 4px; display: inline-block;">
          Az eredeti tesztek (<em>„${escapeHtml(q1.title)}”</em> és <em>„${escapeHtml(q2.title)}”</em>) és az azokhoz tartozó képek változatlanok maradnak!
        </span>
      `;
    }
  }

  /**
   * Egyesítés végrehajtása
   */
  async function submitMergeQuizzes() {
    const id1 = mergeQuizSource1.value ? Number(mergeQuizSource1.value) : null;
    const id2 = mergeQuizSource2.value ? Number(mergeQuizSource2.value) : null;
    const title = mergeQuizNewTitle.value.trim();
    const folderId = mergeQuizTargetFolder.value ? Number(mergeQuizTargetFolder.value) : null;
    const timeLimit = parseInt(mergeQuizTimeLimit.value, 10) || 0;

    if (!id1 || !id2) {
      showAdminAlert('⚠️ Hiányzó teszt', 'Kérlek, válaszd ki mindkét egyesítendő tesztet!');
      return;
    }

    if (id1 === id2) {
      showAdminAlert('⚠️ Azonos tesztek', 'Egy tesztet nem lehet önmagával egyesíteni! Válassz két különböző tesztet.');
      return;
    }

    if (!title) {
      showAdminAlert('⚠️ Hiányzó cím', 'Kérlek, add meg az új egyesített teszt nevét!');
      mergeQuizNewTitle.focus();
      return;
    }

    const q1 = allQuizzesForMerge.find(q => q.id === id1);
    const q2 = allQuizzesForMerge.find(q => q.id === id2);

    btnSubmitMergeQuizzes.disabled = true;
    btnSubmitMergeQuizzes.innerHTML = '<span class="material-symbols-outlined spin" style="font-size: 18px; vertical-align: middle; margin-right: 4px;">sync</span> Egyesítés folyamatban...';

    try {
      const res = await fetch('/api/admin/quizzes/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quiz_id_1: id1,
          quiz_id_2: id2,
          title,
          folder_id: folderId,
          subject_id: q1 ? q1.subject_id : 1,
          subject_grade: (q1 && q1.subject_grade) || (q2 && q2.subject_grade) || '',
          default_time_limit_min: timeLimit
        })
      });

      const data = await res.json();
      if (res.ok && data.success && data.quiz) {
        closeModal('modal-merge-quizzes');
        showToast(`„${data.quiz.title}” sikeresen létrehozva ${data.quiz.questions ? data.quiz.questions.length : ''} kérdéssel!`, 'success');
        await loadQuizzes(currentFolderId);
        openQuizEditor(data.quiz.id);
      } else {
        showAdminAlert('⚠️ Egyesítési hiba', data.error || 'Nem sikerült az egyesítés!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba történt a tesztek egyesítésekor!');
    } finally {
      btnSubmitMergeQuizzes.disabled = false;
      btnSubmitMergeQuizzes.innerHTML = '<span class="material-symbols-outlined" style="font-size: 18px; vertical-align: middle; margin-right: 4px;">call_merge</span> Egyesített teszt létrehozása';
    }
  }

  /**
   * Hierarchikus, kattintható mappafa-választó kirajzolása (duplázás nélkül:
   * a gyökérszintű mappák félkövérek, az almappák szintenként behúzva, normál betűvel jelennek meg)
   */
  function renderFolderTreePicker(treeEl, hiddenInputEl, allFolders, { selectedId = null, excludedFolderId = null } = {}) {
    if (!treeEl || !hiddenInputEl) return;
    treeEl.innerHTML = '';

    const normalizedSelected = (selectedId !== null && selectedId !== undefined && selectedId !== '')
      ? String(Number(selectedId))
      : '';
    hiddenInputEl.value = normalizedSelected;

    const excludedNum = (excludedFolderId !== null && excludedFolderId !== undefined && excludedFolderId !== '')
      ? Number(excludedFolderId)
      : null;

    // Gyermekmappák csoportosítása parent_id alapján
    const childrenMap = new Map();
    const validIds = new Set();
    (Array.isArray(allFolders) ? allFolders : []).forEach(f => validIds.add(Number(f.id)));
    (Array.isArray(allFolders) ? allFolders : []).forEach(f => {
      const pKey = (f.parent_id !== null && f.parent_id !== undefined && validIds.has(Number(f.parent_id)))
        ? Number(f.parent_id)
        : 0;
      if (!childrenMap.has(pKey)) childrenMap.set(pKey, []);
      childrenMap.get(pKey).push(f);
    });
    childrenMap.forEach(list => {
      list.sort((a, b) => {
        const ordA = Number(a.sort_order) || 0;
        const ordB = Number(b.sort_order) || 0;
        const hasA = ordA > 0;
        const hasB = ordB > 0;
        if (hasA && hasB && ordA !== ordB) return ordA - ordB;
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
        return String(a.name || '').localeCompare(String(b.name || ''), 'hu', { numeric: true });
      });
    });

    const selectOption = (btn) => {
      treeEl.querySelectorAll('.folder-tree-item').forEach(el => {
        el.classList.remove('is-selected');
        el.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('is-selected');
      btn.setAttribute('aria-selected', 'true');
      hiddenInputEl.value = btn.dataset.folderId || '';
    };

    const appendTreeRow = ({ value, label, depth, isRoot = false }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const classes = ['folder-tree-item'];
      if (isRoot) classes.push('is-root-folder');
      else if (depth === 0) classes.push('is-top-folder');
      else classes.push('is-sub-folder');

      const isSelected = value === normalizedSelected;
      if (isSelected) classes.push('is-selected');

      btn.className = classes.join(' ');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.dataset.folderId = value;
      if (!isRoot && depth > 0) {
        btn.style.paddingLeft = `${14 + depth * 22}px`;
      }

      const iconName = isRoot ? 'home' : (depth === 0 ? 'folder' : 'subdirectory_arrow_right');
      btn.innerHTML = `
        <span class="folder-tree-item-left">
          <span class="material-symbols-outlined folder-tree-icon">${iconName}</span>
          <span class="folder-tree-label">${escapeHtml(label)}</span>
        </span>
        <span class="material-symbols-outlined folder-tree-check" aria-hidden="true">check</span>
      `;

      btn.addEventListener('click', () => selectOption(btn));
      treeEl.appendChild(btn);
    };

    // 1. Gyökér (Főmappa) mindig az első választható elem
    appendTreeRow({ value: '', label: 'Főmappa (Gyökér)', depth: 0, isRoot: true });

    // 2. Rekurzív bejárás ciklusvédelemmel és a tiltott részfa kihagyásával
    const visited = new Set();
    const walk = (parentIdKey, depth) => {
      const list = childrenMap.get(parentIdKey) || [];
      list.forEach(folder => {
        const fid = Number(folder.id);
        if (visited.has(fid)) return;
        if (excludedNum !== null && fid === excludedNum) return; // Saját maga és az alatta lévő összes almappa kimarad
        visited.add(fid);

        appendTreeRow({ value: String(fid), label: folder.name, depth, isRoot: false });
        walk(fid, depth + 1);
      });
    };

    walk(0, 0);

    // Ha a kiválasztott ID nem szerepel a listában, essünk vissza a gyökérre
    const selectedEl = treeEl.querySelector('.folder-tree-item.is-selected');
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: 'nearest' });
    } else {
      const firstEl = treeEl.querySelector('.folder-tree-item');
      if (firstEl) selectOption(firstEl);
    }
  }

  /**
   * Célmappa választó mappafa feltöltése teszt áthelyezésekor
   */
  async function loadMoveFolderOptions(selectedFolderId = null) {
    const targetInput = document.getElementById('move-quiz-target-folder');
    const treeEl = document.getElementById('move-quiz-folder-tree');
    if (!targetInput || !treeEl) return;

    treeEl.innerHTML = '<div class="folder-tree-loading">Mappák betöltése…</div>';

    try {
      const res = await fetch('/api/admin/quiz-folders?all=true');
      const allFolders = await res.json();
      renderFolderTreePicker(treeEl, targetInput, allFolders, { selectedId: selectedFolderId });
    } catch (err) {
      console.error('Hiba a mappák lekérésekor az áthelyezési modálhoz:', err);
      renderFolderTreePicker(treeEl, targetInput, [], { selectedId: null });
    }
  }

  /**
   * Célmappa választó mappafa feltöltése mappa áthelyezésekor (saját maga és leszármazottai kiszűrve)
   */
  async function loadMoveParentFolderOptions(movingFolderId, currentParentId = null) {
    const targetInput = document.getElementById('move-folder-target-parent');
    const treeEl = document.getElementById('move-folder-parent-tree');
    if (!targetInput || !treeEl) return;

    treeEl.innerHTML = '<div class="folder-tree-loading">Mappák betöltése…</div>';

    try {
      const res = await fetch('/api/admin/quiz-folders?all=true');
      const allFolders = await res.json();
      renderFolderTreePicker(treeEl, targetInput, allFolders, {
        selectedId: currentParentId,
        excludedFolderId: movingFolderId
      });
    } catch (err) {
      console.error('Hiba a mappák lekérésekor a mappa áthelyezéséhez:', err);
      renderFolderTreePicker(treeEl, targetInput, [], { selectedId: null });
    }
  }

  /**
   * Mappa áthelyezése a szerveren
   */
  async function moveFolder(folderId, targetParentId) {
    try {
      const res = await fetch(`/api/admin/quiz-folders/${folderId}/move`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parentId: targetParentId })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('Mappa sikeresen áthelyezve!', 'success');
        await loadQuizzes(currentFolderId);
      } else {
        showAdminAlert('⚠️ Áthelyezési hiba', data.error || 'Hiba a mappa áthelyezésekor!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a mappa áthelyezésekor!');
    }
  }

  /**
   * Teszt áthelyezése a szerveren
   */
  async function moveQuiz(quizId, targetFolderId) {
    try {
      const res = await fetch(`/api/admin/quizzes/${quizId}/move`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: targetFolderId })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('Teszt sikeresen áthelyezve!', 'success');
        await loadQuizzes(currentFolderId);
      } else {
        showAdminAlert('⚠️ Áthelyezési hiba', data.error || 'Hiba a teszt áthelyezésekor!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a teszt áthelyezésekor!');
    }
  }

  /**
   * Mappa választó legördülő mező feltöltése a tesztszerkesztőben
   */
  async function loadFolderSelectOptions(selectedId = null) {
    if (!editQuizFolderId) return;
    try {
      const res = await fetch('/api/admin/quiz-folders?all=true');
      const allFolders = await res.json();

      editQuizFolderId.innerHTML = '<option value="">📁 Főmappa (Gyökér)</option>';

      const folderMap = new Map();
      allFolders.forEach(f => folderMap.set(f.id, f));

      function getPath(f) {
        const parts = [f.name];
        let curr = f;
        const visited = new Set([curr.id]);
        while (curr.parent_id && folderMap.has(curr.parent_id)) {
          curr = folderMap.get(curr.parent_id);
          if (visited.has(curr.id)) break;
          visited.add(curr.id);
          parts.unshift(curr.name);
        }
        return parts.join(' / ');
      }

      const sortedFolders = allFolders.map(f => ({
        id: f.id,
        name: f.name,
        path: getPath(f)
      })).sort((a, b) => a.path.localeCompare(b.path, 'hu'));

      sortedFolders.forEach(f => {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = `📁 ${f.path}`;
        if (selectedId !== null && selectedId !== undefined && Number(selectedId) === f.id) {
          opt.selected = true;
        }
        editQuizFolderId.appendChild(opt);
      });

      if (selectedId === null || selectedId === undefined || selectedId === '') {
        editQuizFolderId.value = '';
      }
    } catch (err) {
      console.error('Hiba a mappák betöltésekor a választóba:', err);
    }
  }

  // Tesztszerkesztő megnyitása
  async function openQuizEditor(quizId = null) {
    quizEditorCard.style.display = 'block';
    quizEditorCard.scrollIntoView({ behavior: 'smooth' });

    if (!quizId) {
      // Új teszt
      editQuizId.value = '';
      editQuizTitle.value = '';
      populateGradeSelectForSubject(editGradeLevel, editSubjectId, '3');
      editTimeLimit.value = '10';
      editorQuestionsList.innerHTML = '';
      await loadFolderSelectOptions(currentFolderId);
      if (editQuizFolderId) {
        editQuizFolderId.value = (currentFolderId !== null && currentFolderId !== undefined) ? String(currentFolderId) : '';
      }
      addQuestionBlock(); // 1 üres kérdés alapból
      renumberQuestions();
      return;
    }

    // Meglévő teszt betöltése
    try {
      const res = await fetch(`/api/admin/quizzes/${quizId}`);
      const quiz = await res.json();

      editQuizId.value = quiz.id;
      editQuizTitle.value = quiz.title;
      editSubjectId.value = quiz.subject_id;
      populateGradeSelectForSubject(editGradeLevel, editSubjectId, quiz.subject_grade);
      editTimeLimit.value = quiz.default_time_limit_min;
      await loadFolderSelectOptions(quiz.folder_id);
      if (editQuizFolderId) {
        editQuizFolderId.value = (quiz.folder_id !== null && quiz.folder_id !== undefined) ? String(quiz.folder_id) : '';
      }

      editorQuestionsList.innerHTML = '';
      quiz.questions.forEach(q => {
        addQuestionBlock(q);
      });
      renumberQuestions();
    } catch (err) {
      console.error('Hiba a teszt betöltésekor:', err);
    }
  }

  if (btnMergeQuizzes) {
    btnMergeQuizzes.addEventListener('click', () => openMergeQuizzesModal(null));
  }
  if (btnSubmitMergeQuizzes) {
    btnSubmitMergeQuizzes.addEventListener('click', submitMergeQuizzes);
  }
  if (mergeQuizSource1) {
    mergeQuizSource1.addEventListener('change', updateMergeSummary);
  }
  if (mergeQuizSource2) {
    mergeQuizSource2.addEventListener('change', updateMergeSummary);
  }
  if (mergeQuizNewTitle) {
    mergeQuizNewTitle.addEventListener('input', () => {
      mergeQuizNewTitle.dataset.autoGenerated = 'false';
    });
  }

  btnNewQuiz.addEventListener('click', () => openQuizEditor(null));
  btnCloseEditor.addEventListener('click', () => {
    quizEditorCard.style.display = 'none';
  });

  // Tesztszerkesztő in-line beszúrás, modális választó és Drag & Drop állapotok
  const btnInsertTop = document.getElementById('btn-insert-top');
  const qInsertTopZone = document.getElementById('q-insert-top-zone');
  let draggedEditorItem = null;
  let isDraggingAny = false;
  let pendingInsertBeforeItem = null;

  /**
   * Kérdésszámok és beszúrózónák dinamikus újrasorszámozása
   */
  function renumberQuestions() {
    const items = editorQuestionsList.querySelectorAll('.q-editor-item');
    if (qInsertTopZone) {
      qInsertTopZone.style.display = items.length > 0 ? 'flex' : 'none';
    }
    items.forEach((item, idx) => {
      const numEl = item.querySelector('.q-card-number');
      if (numEl) numEl.textContent = `${idx + 1}. kérdés`;
    });
  }

  /**
   * Kérdéstípus-választó modális ablak megnyitása
   * @param {HTMLElement|null} targetItem - Az az elem, amely ELÉ be kell szúrni; ha null, a lista végére kerül
   */
  function openQuestionTypePicker(targetItem = null) {
    pendingInsertBeforeItem = targetItem;
    openModal('modal-qtype-picker');
  }

  // Modális típusválasztó kártyák eseménykezelői
  document.querySelectorAll('#modal-qtype-picker .qtype-picker-card').forEach(btn => {
    btn.addEventListener('click', () => {
      const chosenType = btn.dataset.type || 'ABCD';
      closeModal('modal-qtype-picker');

      const target = pendingInsertBeforeItem;
      pendingInsertBeforeItem = null;

      const newBlock = addQuestionBlock({ question_type: chosenType }, target);
      renumberQuestions();

      if (newBlock) {
        const textInput = newBlock.querySelector('.q-text');
        if (textInput) textInput.focus();
        newBlock.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  });

  // Felső Kérdés hozzáadása és Legelejére beszúrás gombok
  btnAddQuestion.addEventListener('click', () => openQuestionTypePicker(null));
  if (btnInsertTop) {
    btnInsertTop.addEventListener('click', () => {
      const firstItem = editorQuestionsList.querySelector('.q-editor-item');
      openQuestionTypePicker(firstItem);
    });
  }

  // Lista-szintű Drag & Drop kezelés (valós idejű átrendezés)
  editorQuestionsList.addEventListener('dragover', (e) => {
    if (!draggedEditorItem) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    const targetItem = e.target.closest('.q-editor-item');
    if (!targetItem || targetItem === draggedEditorItem) return;

    const rect = targetItem.getBoundingClientRect();
    const midpoint = rect.top + rect.height / 2;
    if (e.clientY < midpoint) {
      editorQuestionsList.insertBefore(draggedEditorItem, targetItem);
    } else {
      editorQuestionsList.insertBefore(draggedEditorItem, targetItem.nextElementSibling);
    }
  });

  editorQuestionsList.addEventListener('drop', (e) => {
    if (!draggedEditorItem) return;
    e.preventDefault();
    renumberQuestions();
  });

  /**
   * Kérdésblokk létrehozása és beillesztése a szerkesztőhöz
   * @param {Object|null} existing - Meglévő kérdés adatai
   * @param {HTMLElement|null} insertBeforeItem - Beszúrási célpont
   */
  function addQuestionBlock(existing = null, insertBeforeItem = null) {
    const item = document.createElement('div');
    item.className = 'q-editor-item';
    item.draggable = false;
    if (existing && existing.id) {
      item.dataset.questionId = existing.id;
    }

    const qType = existing ? existing.question_type : 'ABCD';
    const qText = existing ? existing.question_text : '';
    const qPoints = existing ? existing.points : 1.0;
    const qCorrect = existing ? String(existing.correct_answer || '').trim() : '';
    const qExpl = existing ? existing.explanation : '';
    const qOptions = existing && Array.isArray(existing.options) ? existing.options : ['', '', '', ''];
    const qImagePath = existing && existing.image_path ? existing.image_path : '';

    const defaultInstructionsMap = {
      'ABCD': 'Válaszd ki az egyetlen helyes megoldást!',
      'TF': 'Döntsd el, hogy az állítás igaz vagy hamis!',
      'SHORT': 'Írd be a helyes választ a szövegmezőbe!'
    };
    const qInstructions = existing
      ? (existing.instructions !== undefined && existing.instructions !== null ? existing.instructions : (defaultInstructionsMap[qType] || ''))
      : (defaultInstructionsMap[qType] || '');

    // Meglévő helyes válaszok és érzékenység feldolgozása SHORT esetén (szinonimák / alternatívák)
    const isShortCaseSensitiveInit = Boolean(
      existing && existing.options && typeof existing.options === 'object' && !Array.isArray(existing.options) && existing.options.caseSensitive
    );
    let initialShortAnswers = [''];
    if (qType === 'SHORT' && qCorrect) {
      try {
        const parsed = JSON.parse(qCorrect);
        if (Array.isArray(parsed) && parsed.length > 0) {
          initialShortAnswers = parsed.map(s => String(s).trim()).filter(Boolean);
        } else {
          initialShortAnswers = [qCorrect];
        }
      } catch {
        if (qCorrect.includes('|')) {
          initialShortAnswers = qCorrect.split('|').map(s => s.trim()).filter(Boolean);
        } else if (qCorrect.includes(';')) {
          initialShortAnswers = qCorrect.split(';').map(s => s.trim()).filter(Boolean);
        } else {
          initialShortAnswers = [qCorrect];
        }
      }
    }
    if (initialShortAnswers.length === 0) initialShortAnswers = [''];

    // ABCD opciók előkészítése: a kulcsot SZIGORÚAN a tényleges tárolt opciókon oldjuk fel (A1 védelem),
    // mielőtt a megjelenítéshez legalább 4 sorra kiegészítjük.
    const rawStoredAbcdOptions = Array.isArray(qOptions) ? qOptions.map(normalizeOptionItem) : [];
    const initialAbcdOptions = rawStoredAbcdOptions.map(o => ({ ...o }));
    while (initialAbcdOptions.length < 4) initialAbcdOptions.push({ text: '', image_path: '', value: '' });

    // Meglévő helyes válasz(ok) indexeinek azonosítása ABCD esetén (grader.js-szel azonos feloldás)
    const correctOptionIndices = new Set();
    if (qType === 'ABCD' && qCorrect) {
      const correctList = parseMultiAnswerValues(qCorrect, rawStoredAbcdOptions);
      correctList.forEach(corItem => {
        const resolved = resolveAbcdOptionValueClient(corItem, rawStoredAbcdOptions);
        let foundIdx = rawStoredAbcdOptions.findIndex(opt => opt.value && opt.value === resolved);
        if (foundIdx === -1) {
          // Ha csak szöveg vagy image_path egyezik pontosan
          foundIdx = rawStoredAbcdOptions.findIndex(opt =>
            (opt.text && opt.text === resolved) ||
            (opt.image_path && opt.image_path === resolved)
          );
        }
        if (foundIdx !== -1) correctOptionIndices.add(foundIdx);
      });
    }

    // Meglévő helyes válasz azonosítása TF esetén
    let tfCorrectVal = '';
    if (qType === 'TF' && qCorrect) {
      const norm = qCorrect.toLowerCase();
      if (['igaz', 'true', '1', 't', 'i'].includes(norm)) tfCorrectVal = 'Igaz';
      else if (['hamis', 'false', '0', 'f', 'h'].includes(norm)) tfCorrectVal = 'Hamis';
    }

    item.innerHTML = `
      <div class="card q-editor-card">
        <div class="q-card-header">
          <div style="display: flex; align-items: center; gap: 10px;">
            <div class="q-drag-handle" title="Húzd a kérdés átrendezéséhez">
              <span class="material-symbols-outlined">drag_indicator</span>
            </div>
            <h5 class="q-card-number">Kérdés</h5>
          </div>
          <div class="q-card-header-actions">
            <button type="button" class="q-card-action-btn q-card-btn-save btn-save-q" title="Feladatsor mentése helyben (a szerkesztő nyitva marad)">
              <span class="material-symbols-outlined">save</span>
              <span>Mentés</span>
            </button>
            <button type="button" class="q-card-action-btn q-card-btn-remove btn-remove-q" title="Kérdés eltávolítása">
              <span class="material-symbols-outlined">close</span>
              <span>Eltávolítás</span>
            </button>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 200px 100px 1fr; gap: 12px; align-items: start; margin-bottom: 12px;">
          <div>
            <label class="form-label">Típus:</label>
            <select class="form-control q-type-select">
              <option value="ABCD" ${qType === 'ABCD' ? 'selected' : ''}>Feleletválasztós (ABCD)</option>
              <option value="TF" ${qType === 'TF' ? 'selected' : ''}>Igaz / Hamis (TF)</option>
              <option value="SHORT" ${qType === 'SHORT' ? 'selected' : ''}>Rövid válasz (SHORT)</option>
            </select>
          </div>
          <div>
            <label class="form-label">Pont:</label>
            <input type="number" step="0.5" min="0.5" class="form-control q-points" value="${qPoints}">
          </div>
          <div>
            <div class="q-text-label-row">
              <label class="form-label" style="display: inline-flex; align-items: center; gap: 5px;">
                <span>Kérdés szövege:</span>
                <span class="material-symbols-outlined help-tooltip-icon" title="Vizuális szövegformázás (a kérdésre és a válaszokra is működik): Félkövér (Ctrl+B), Dőlt (Ctrl+I), Aláhúzott (Ctrl+U), Kód, Felső/Alsó index, Formázás törlése, Visszavonás (Ctrl+Z).">help</span>
              </label>
              <div class="q-format-toolbar" role="toolbar" aria-label="Szövegformázás (kérdés és válaszok)">
                <button type="button" class="q-fmt-btn" data-fmt="bold" aria-pressed="false" title="Félkövér (Ctrl+B)"><strong>B</strong></button>
                <button type="button" class="q-fmt-btn" data-fmt="italic" aria-pressed="false" title="Dőlt (Ctrl+I)"><em>I</em></button>
                <button type="button" class="q-fmt-btn" data-fmt="underline" aria-pressed="false" title="Aláhúzott (Ctrl+U)"><u>U</u></button>
                <span class="q-fmt-sep" aria-hidden="true"></span>
                <button type="button" class="q-fmt-btn" data-fmt="code" aria-pressed="false" title="Kód / képlet">&lt;/&gt;</button>
                <button type="button" class="q-fmt-btn" data-fmt="sup" aria-pressed="false" title="Felső index">x<sup>2</sup></button>
                <button type="button" class="q-fmt-btn" data-fmt="sub" aria-pressed="false" title="Alsó index">x<sub>2</sub></button>
                <span class="q-fmt-sep" aria-hidden="true"></span>
                <button type="button" class="q-fmt-btn" data-fmt="clear" title="Formázás törlése">T<sub>x</sub></button>
                <button type="button" class="q-fmt-btn" data-fmt="br" title="Sortörés beszúrása (Enter)">↵</button>
              </div>
            </div>
            <div class="form-control q-rich-editor q-text" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="pl. Melyik képlet számol összeget?">${formatCode(qText)}</div>
          </div>
        </div>

        <!-- Instrukció és kép sáv (2 oszlopos ergonómikus elrendezés) -->
        <div class="q-instruction-image-row">
          <div class="q-instruction-col">
            <label class="form-label" style="font-size: 0.82rem; font-weight: 600; margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
              <span>További instrukciók a kérdéshez:</span>
              <span class="material-symbols-outlined help-tooltip-icon" title="A kérdés alatt megjelenő segédszöveg a diák képernyőjén. Sortöréshez nyomj Entert, kódformázáshoz használj \`kód\` visszahajló idézőjelet.">help</span>
            </label>
            <textarea class="form-control q-instructions" rows="2" placeholder="pl. Írd le egy szóval, kisbetűs írással, toldalékolás nélkül a megoldást!">${escapeHtml(qInstructions)}</textarea>
          </div>

          <div class="q-image-section">
            <input type="hidden" class="q-image-path" value="${escapeHtml(qImagePath)}">
            <input type="file" class="q-image-file-input" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" style="display: none;">

            <div class="q-image-empty-zone" style="${qImagePath ? 'display: none;' : 'display: flex;'}">
              <button type="button" class="btn btn-secondary q-btn-attach-image" style="font-size: 0.85rem; padding: 6px 14px; gap: 6px;">
                <span class="material-symbols-outlined" style="font-size: 18px;">add_photo_alternate</span>
                <span>Kép / ábra csatolása</span>
              </button>
              <span class="q-image-hint" style="font-size: 0.8rem; color: var(--text-muted); margin-left: 8px;">
                (opcionális, max. 2 MB)
              </span>
            </div>

            <div class="q-image-preview-zone" style="${qImagePath ? 'display: flex;' : 'display: none;'}">
              <div class="q-image-preview-thumb-wrap">
                <img src="${escapeHtml(qImagePath)}" alt="Kérdéshez csatolt ábra" class="q-image-preview-thumb">
              </div>
              <div class="q-image-preview-info">
                <span class="q-image-preview-name">${qImagePath ? escapeHtml(qImagePath.split('/').pop()) : ''}</span>
                <div class="q-image-preview-actions">
                  <button type="button" class="btn btn-secondary q-btn-change-image" style="padding: 4px 10px; font-size: 0.8rem;">
                    <span class="material-symbols-outlined" style="font-size: 16px;">cached</span>
                    <span>Csere</span>
                  </button>
                  <button type="button" class="btn btn-secondary q-btn-remove-image" style="padding: 4px 10px; font-size: 0.8rem; color: var(--danger);">
                    <span class="material-symbols-outlined" style="font-size: 16px;">delete</span>
                    <span>Törlés</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 1. Válaszlehetőségek szerkesztése ABCD esetén (Számozott gombokra kattintva kizöldül a helyes, több is kijelölhető) -->
        <div class="q-options-box" style="${qType === 'ABCD' ? '' : 'display:none;'} margin-bottom: 12px;">
          <label class="form-label" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
            <span>A helyes válasz(ok) megadásához kattints a válasz számára!</span>
            <span class="q-opt-correct-hint" style="font-size: 0.82rem; font-weight: normal; color: var(--text-muted);">${correctOptionIndices.size > 1 ? `🟢 ${correctOptionIndices.size} helyes válasz kijelölve (szigorú pontozás)` : '🟢 Legalább 1 kijelölendő (több is választható)'}</span>
          </label>
          <div class="q-opt-grid">
            ${initialAbcdOptions.map((optObj, i) => `
              <div class="q-opt-row ${correctOptionIndices.has(i) ? 'is-correct' : ''}">
                <button type="button" class="q-opt-correct-toggle ${correctOptionIndices.has(i) ? 'is-correct' : ''}" data-opt-index="${i}" title="Kattints ide a helyes válasz be- vagy kikapcsolásához (több is kijelölhető)!">
                  <span class="q-opt-num">${i + 1}</span>
                  <span class="material-symbols-outlined q-opt-check">check</span>
                </button>
                <div class="q-opt-content-col">
                  <div class="form-control q-rich-editor q-opt-input q-opt-${i}" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="${i + 1}. válaszlehetőség (vagy csatolj képet / Ctrl+V)">${formatCode(optObj.text || '')}</div>
                  <input type="hidden" class="q-opt-image-path" value="${escapeHtml(optObj.image_path || '')}">
                  <input type="file" class="q-opt-image-file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" style="display: none;">
                  <div class="q-opt-img-preview" style="${optObj.image_path ? 'display: flex;' : 'display: none;'}">
                    <img src="${escapeHtml(optObj.image_path || '')}" alt="Válasz képe" class="q-opt-img-thumb">
                    <button type="button" class="btn btn-secondary btn-remove-abcd-opt-img" title="Válasz képének eltávolítása">
                      <span class="material-symbols-outlined" style="font-size: 15px;">delete</span>
                    </button>
                  </div>
                </div>
                <button type="button" class="btn btn-secondary btn-attach-abcd-opt-img" title="Kép csatolása a válaszhoz (vagy Ctrl+V a szövegmezőben)" style="padding: 6px 8px; font-size: 0.85rem;">
                  <span class="material-symbols-outlined" style="font-size: 17px; vertical-align: middle;">add_photo_alternate</span>
                </button>
                <button type="button" class="btn btn-secondary btn-remove-abcd-opt" title="Válaszlehetőség eltávolítása" style="padding: 6px 8px; font-size: 0.85rem; ${initialAbcdOptions.length > 2 ? '' : 'display: none;'}">
                  <span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle;">close</span>
                </button>
              </div>
            `).join('')}
          </div>
          <div style="margin-top: 8px;">
            <button type="button" class="btn btn-secondary btn-add-abcd-opt" style="padding: 5px 12px; font-size: 0.84rem;">
              <span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle; margin-right: 4px;">add</span>
              <span>További válaszlehetőség hozzáadása</span>
            </button>
          </div>
        </div>

        <!-- 2. Igaz / Hamis (TF) esetén kizöldíthető gombok -->
        <div class="q-tf-box" style="${qType === 'TF' ? '' : 'display:none;'} margin-bottom: 12px;">
          <label class="form-label">A helyes állítás megadásához kattints az állításra!</label>
          <div class="q-tf-select-wrap">
            <button type="button" class="btn-tf-pick ${tfCorrectVal === 'Igaz' ? 'is-correct' : ''}" data-value="Igaz">
              <span class="material-symbols-outlined tf-pick-icon">check_circle</span>
              <span>IGAZ</span>
            </button>
            <button type="button" class="btn-tf-pick ${tfCorrectVal === 'Hamis' ? 'is-correct' : ''}" data-value="Hamis">
              <span class="material-symbols-outlined tf-pick-icon">check_circle</span>
              <span>HAMIS</span>
            </button>
          </div>
        </div>

        <!-- 3. Rövid válasz (SHORT) esetén elfogadott válaszok (szinonimák) -->
        <div class="q-short-box" style="${qType === 'SHORT' ? '' : 'display:none;'} margin-bottom: 12px;">
          <label class="form-label" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span>Elfogadott helyes válasz(ok) – szinonimák, alternatív írásmódok:</span>
            <span style="font-size: 0.82rem; font-weight: normal; color: var(--text-muted);">Bármelyik megadott változatért jár a pont</span>
          </label>
          <div class="q-short-answers-container" style="display: flex; flex-direction: column; gap: 8px;">
            ${initialShortAnswers.map((ans, idx) => `
              <div class="q-short-answer-row" style="display: flex; gap: 8px; align-items: center;">
                <span class="q-short-answer-num" style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted); min-width: 24px;">${idx + 1}.</span>
                <input type="text" class="form-control q-short-input-val" value="${escapeHtml(ans)}" placeholder="pl. ${idx === 0 ? 'fő megoldás (pl. Internet Protocol)' : 'szinonima / alternatíva (pl. IP)'}" style="flex: 1;">
                <button type="button" class="btn btn-secondary btn-remove-short-ans" title="Alternatíva törlése" style="padding: 6px 10px; font-size: 0.85rem; ${initialShortAnswers.length > 1 ? '' : 'display: none;'}">
                  <span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle;">close</span>
                </button>
              </div>
            `).join('')}
          </div>
          <div style="margin-top: 8px;">
            <button type="button" class="btn btn-secondary btn-add-short-ans" style="padding: 5px 12px; font-size: 0.84rem;">
              <span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle; margin-right: 4px;">add</span>
              <span>További elfogadott válasz (szinonima) hozzáadása</span>
            </button>
          </div>
          <div style="margin-top: 10px; padding: 8px 12px; background-color: var(--surface-low); border: 1px solid var(--border-color); border-radius: 8px;">
            <label style="display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-weight: 600; font-size: 0.88rem; color: var(--text-main);">
              <input type="checkbox" class="q-short-case-sensitive" ${isShortCaseSensitiveInit ? 'checked' : ''} style="width: 16px; height: 16px; accent-color: var(--primary); cursor: pointer;">
              <span>Kis- és nagybetűre, valamint írásjelre érzékeny</span>
            </label>
            <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 3px; line-height: 1.4;">
              Bepipálva a rendszer pontosan ellenőrzi a nagybetűket és a mondatvégi írásjeleket (pl. pont, kérdőjel). Kikapcsolva a kis- és nagybetűk, valamint a záró írásjel nem számítanak.
            </div>
          </div>
        </div>

        <!-- Magyarázat sor (elrejtve, szükség esetén a display: none eltávolításával azonnal felfedhető) -->
        <div style="display: none; margin-top: 10px;">
          <label class="form-label">Magyarázat (opcionális tanári indoklás a diák visszajelzéséhez):</label>
          <input type="text" class="form-control q-explanation" value="${escapeHtml(qExpl)}" placeholder="A megoldás magyarázata a diák képernyőjén megjelenő visszajelzéshez...">
        </div>
      </div>

      <!-- In-line lebegő kérdésbeszúró sáv közvetlenül a kérdés alatt -->
      <div class="q-insert-divider">
        <div class="q-insert-line"></div>
        <button type="button" class="q-insert-btn" title="Új kérdés beszúrása ide">
          <span class="material-symbols-outlined">add</span>
          <span class="q-insert-btn-label">Kérdés beszúrása</span>
        </button>
        <div class="q-insert-line"></div>
      </div>
    `;

    // Típusváltás figyelése
    const typeSelect = item.querySelector('.q-type-select');
    const optBox = item.querySelector('.q-options-box');
    const tfBox = item.querySelector('.q-tf-box');
    const shortBox = item.querySelector('.q-short-box');
    const instructionsTextarea = item.querySelector('.q-instructions');

    typeSelect.addEventListener('change', () => {
      const newType = typeSelect.value;
      optBox.style.display = newType === 'ABCD' ? 'block' : 'none';
      tfBox.style.display = newType === 'TF' ? 'block' : 'none';
      shortBox.style.display = newType === 'SHORT' ? 'block' : 'none';

      if (instructionsTextarea) {
        const currentVal = instructionsTextarea.value.trim();
        const defaultVals = Object.values(defaultInstructionsMap);
        if (!currentVal || defaultVals.includes(currentVal)) {
          instructionsTextarea.value = defaultInstructionsMap[newType] || '';
        }
      }
    });

    // ABCD opciók dinamikus kezelése (kizöldítés, hozzáadás, eltávolítás)
    const abcdGrid = item.querySelector('.q-opt-grid');
    const btnAddAbcdOpt = item.querySelector('.btn-add-abcd-opt');

    function refreshAbcdOptionRows() {
      if (!abcdGrid) return;
      const rows = abcdGrid.querySelectorAll('.q-opt-row');
      rows.forEach((row, idx) => {
        const toggle = row.querySelector('.q-opt-correct-toggle');
        const numSpan = row.querySelector('.q-opt-num');
        const input = row.querySelector('.q-opt-input');
        const btnDel = row.querySelector('.btn-remove-abcd-opt');
        if (toggle) toggle.dataset.optIndex = String(idx);
        if (numSpan) numSpan.textContent = String(idx + 1);
        if (input) input.setAttribute('data-placeholder', `${idx + 1}. válaszlehetőség (vagy csatolj képet / Ctrl+V)`);
        if (btnDel) btnDel.style.display = rows.length > 2 ? 'inline-flex' : 'none';
      });
    }

    async function uploadAbcdOptionImage(row, file) {
      if (!row || !file) return;
      if (file.size > 5 * 1024 * 1024) {
        showAdminAlert('⚠️ Túl nagy fájl', 'A kiválasztott kép mérete meghaladja az engedélyezett 5 MB-ot!');
        return;
      }
      const formData = new FormData();
      formData.append('image', file);
      const currentQuizId = editQuizId ? editQuizId.value.trim() : '';
      const uploadUrl = currentQuizId
        ? `/api/admin/upload-image?quizId=${encodeURIComponent(currentQuizId)}`
        : '/api/admin/upload-image';

      const attachBtn = row.querySelector('.btn-attach-abcd-opt-img');
      if (attachBtn) attachBtn.disabled = true;
      try {
        const resp = await fetch(uploadUrl, { method: 'POST', body: formData });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          throw new Error(data.error || 'A kép feltöltése sikertelen!');
        }
        const pathInput = row.querySelector('.q-opt-image-path');
        const previewBox = row.querySelector('.q-opt-img-preview');
        const previewImg = row.querySelector('.q-opt-img-thumb');
        if (pathInput) pathInput.value = data.imagePath;
        if (previewImg) previewImg.src = data.imagePath;
        if (previewBox) previewBox.style.display = 'flex';
      } catch (err) {
        showAdminAlert('❌ Feltöltési hiba', err.message);
      } finally {
        if (attachBtn) attachBtn.disabled = false;
      }
    }

    if (abcdGrid) {
      const updateAbcdCorrectHint = () => {
        const count = abcdGrid.querySelectorAll('.q-opt-correct-toggle.is-correct').length;
        const hintEl = item.querySelector('.q-opt-correct-hint');
        if (hintEl) {
          hintEl.textContent = count > 1
            ? `🟢 ${count} helyes válasz kijelölve (szigorú pontozás)`
            : '🟢 Legalább 1 kijelölendő (több is választható)';
        }
        if (instructionsTextarea && typeSelect && typeSelect.value === 'ABCD') {
          const singleDefault = 'Válaszd ki az egyetlen helyes megoldást!';
          const multiDefault = 'Jelöld meg az összes helyes megoldást!';
          const curInst = instructionsTextarea.value.trim();
          if (count > 1 && (!curInst || curInst === singleDefault)) {
            instructionsTextarea.value = multiDefault;
          } else if (count <= 1 && curInst === multiDefault) {
            instructionsTextarea.value = singleDefault;
          }
        }
      };

      abcdGrid.addEventListener('click', (e) => {
        const toggle = e.target.closest('.q-opt-correct-toggle');
        if (toggle) {
          const isAlreadyCorrect = toggle.classList.contains('is-correct');
          toggle.classList.toggle('is-correct', !isAlreadyCorrect);
          const parentRow = toggle.closest('.q-opt-row');
          if (parentRow) parentRow.classList.toggle('is-correct', !isAlreadyCorrect);
          updateAbcdCorrectHint();
          return;
        }
        const btnAttachImg = e.target.closest('.btn-attach-abcd-opt-img');
        if (btnAttachImg) {
          const row = btnAttachImg.closest('.q-opt-row');
          const fileInput = row ? row.querySelector('.q-opt-image-file') : null;
          if (fileInput) fileInput.click();
          return;
        }
        const btnRemoveImg = e.target.closest('.btn-remove-abcd-opt-img');
        if (btnRemoveImg) {
          const row = btnRemoveImg.closest('.q-opt-row');
          if (row) {
            const pathInput = row.querySelector('.q-opt-image-path');
            const previewBox = row.querySelector('.q-opt-img-preview');
            const previewImg = row.querySelector('.q-opt-img-thumb');
            const fileInput = row.querySelector('.q-opt-image-file');
            if (pathInput) pathInput.value = '';
            if (previewImg) previewImg.src = '';
            if (previewBox) previewBox.style.display = 'none';
            if (fileInput) fileInput.value = '';
          }
          return;
        }
        const btnDel = e.target.closest('.btn-remove-abcd-opt');
        if (btnDel) {
          const rows = abcdGrid.querySelectorAll('.q-opt-row');
          if (rows.length <= 2) return;
          const row = btnDel.closest('.q-opt-row');
          if (row) {
            row.remove();
            refreshAbcdOptionRows();
            updateAbcdCorrectHint();
          }
        }
      });

      abcdGrid.addEventListener('change', async (e) => {
        const fileInput = e.target.closest('.q-opt-image-file');
        if (!fileInput || !fileInput.files || !fileInput.files[0]) return;
        const row = fileInput.closest('.q-opt-row');
        await uploadAbcdOptionImage(row, fileInput.files[0]);
        fileInput.value = '';
      });
    }

    if (btnAddAbcdOpt && abcdGrid) {
      btnAddAbcdOpt.addEventListener('click', () => {
        const idx = abcdGrid.querySelectorAll('.q-opt-row').length;
        const row = document.createElement('div');
        row.className = 'q-opt-row';
        row.innerHTML = `
          <button type="button" class="q-opt-correct-toggle" data-opt-index="${idx}" title="Kattints ide a helyes válasz kizöldítéséhez!">
            <span class="q-opt-num">${idx + 1}</span>
            <span class="material-symbols-outlined q-opt-check">check</span>
          </button>
          <div class="q-opt-content-col">
            <div class="form-control q-rich-editor q-opt-input" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="${idx + 1}. válaszlehetőség (vagy csatolj képet / Ctrl+V)"></div>
            <input type="hidden" class="q-opt-image-path" value="">
            <input type="file" class="q-opt-image-file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" style="display: none;">
            <div class="q-opt-img-preview" style="display: none;">
              <img src="" alt="Válasz képe" class="q-opt-img-thumb">
              <button type="button" class="btn btn-secondary btn-remove-abcd-opt-img" title="Válasz képének eltávolítása">
                <span class="material-symbols-outlined" style="font-size: 15px;">delete</span>
              </button>
            </div>
          </div>
          <button type="button" class="btn btn-secondary btn-attach-abcd-opt-img" title="Kép csatolása a válaszhoz (vagy Ctrl+V a szövegmezőben)" style="padding: 6px 8px; font-size: 0.85rem;">
            <span class="material-symbols-outlined" style="font-size: 17px; vertical-align: middle;">add_photo_alternate</span>
          </button>
          <button type="button" class="btn btn-secondary btn-remove-abcd-opt" title="Válaszlehetőség eltávolítása" style="padding: 6px 8px; font-size: 0.85rem;">
            <span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle;">close</span>
          </button>
        `;
        abcdGrid.appendChild(row);
        refreshAbcdOptionRows();
        const input = row.querySelector('.q-opt-input');
        if (input) input.focus();
      });
    }

    // TF gombok kizöldítése kattintásra
    const tfButtons = item.querySelectorAll('.btn-tf-pick');
    tfButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const isAlreadyCorrect = btn.classList.contains('is-correct');
        tfButtons.forEach(b => b.classList.remove('is-correct'));
        if (!isAlreadyCorrect) {
          btn.classList.add('is-correct');
        }
      });
    });

    // Rövid válasz (SHORT) alternatívák dinamikus kezelése
    const shortContainer = item.querySelector('.q-short-answers-container');
    const btnAddShort = item.querySelector('.btn-add-short-ans');

    function refreshShortAnswerRows() {
      if (!shortContainer) return;
      const rows = shortContainer.querySelectorAll('.q-short-answer-row');
      rows.forEach((row, idx) => {
        const numSpan = row.querySelector('.q-short-answer-num');
        if (numSpan) numSpan.textContent = `${idx + 1}.`;
        const btnDel = row.querySelector('.btn-remove-short-ans');
        if (btnDel) {
          btnDel.style.display = rows.length > 1 ? 'inline-flex' : 'none';
        }
      });
    }

    if (btnAddShort && shortContainer) {
      btnAddShort.addEventListener('click', () => {
        const row = document.createElement('div');
        row.className = 'q-short-answer-row';
        row.style.cssText = 'display: flex; gap: 8px; align-items: center;';
        row.innerHTML = `
          <span class="q-short-answer-num" style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted); min-width: 24px;"></span>
          <input type="text" class="form-control q-short-input-val" placeholder="szinonima / alternatíva..." style="flex: 1;">
          <button type="button" class="btn btn-secondary btn-remove-short-ans" title="Alternatíva törlése" style="padding: 6px 10px; font-size: 0.85rem;">
            <span class="material-symbols-outlined" style="font-size: 16px; vertical-align: middle;">close</span>
          </button>
        `;
        const btnDel = row.querySelector('.btn-remove-short-ans');
        btnDel.addEventListener('click', () => {
          row.remove();
          refreshShortAnswerRows();
        });
        shortContainer.appendChild(row);
        refreshShortAnswerRows();
        const input = row.querySelector('input');
        if (input) input.focus();
      });

      shortContainer.querySelectorAll('.btn-remove-short-ans').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const row = e.target.closest('.q-short-answer-row');
          if (row) {
            row.remove();
            refreshShortAnswerRows();
          }
        });
      });
    }

    // Lokális mentés a kérdéskártyáról (csak ezt az 1 kérdést validálja és menti, a többi félkész kérdést nem blokkolja)
    const btnSaveQ = item.querySelector('.btn-save-q');
    if (btnSaveQ) {
      btnSaveQ.addEventListener('click', () => {
        saveSingleQuestionCard(item, btnSaveQ);
      });
    }

    // Eltávolítás
    item.querySelector('.btn-remove-q').addEventListener('click', () => {
      item.remove();
      renumberQuestions();
    });

    // Képcsatolás eseménykezelői
    const imgPathInput = item.querySelector('.q-image-path');
    const fileInput = item.querySelector('.q-image-file-input');
    const emptyZone = item.querySelector('.q-image-empty-zone');
    const previewZone = item.querySelector('.q-image-preview-zone');
    const previewThumb = item.querySelector('.q-image-preview-thumb');
    const previewName = item.querySelector('.q-image-preview-name');
    const attachBtn = item.querySelector('.q-btn-attach-image');
    const changeBtn = item.querySelector('.q-btn-change-image');
    const removeBtn = item.querySelector('.q-btn-remove-image');

    const triggerFilePick = () => fileInput.click();
    attachBtn.addEventListener('click', triggerFilePick);
    changeBtn.addEventListener('click', triggerFilePick);

    removeBtn.addEventListener('click', () => {
      imgPathInput.value = '';
      previewThumb.src = '';
      previewName.textContent = '';
      previewZone.style.display = 'none';
      emptyZone.style.display = 'flex';
      fileInput.value = '';
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      if (!file) return;

      if (file.size > 5 * 1024 * 1024) {
        showAdminAlert('⚠️ Túl nagy fájl', 'A kiválasztott kép mérete meghaladja az engedélyezett 5 MB-ot!');
        fileInput.value = '';
        return;
      }

      const formData = new FormData();
      formData.append('image', file);

      const currentQuizId = editQuizId ? editQuizId.value.trim() : '';
      const uploadUrl = currentQuizId
        ? `/api/admin/upload-image?quizId=${encodeURIComponent(currentQuizId)}`
        : '/api/admin/upload-image';

      attachBtn.disabled = true;
      changeBtn.disabled = true;

      try {
        const resp = await fetch(uploadUrl, {
          method: 'POST',
          body: formData
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          throw new Error(data.error || 'A kép feltöltése sikertelen!');
        }

        imgPathInput.value = data.imagePath;
        previewThumb.src = data.imagePath;
        previewName.textContent = data.imagePath.split('/').pop();
        emptyZone.style.display = 'none';
        previewZone.style.display = 'flex';
      } catch (err) {
        showAdminAlert('❌ Feltöltési hiba', err.message);
      } finally {
        attachBtn.disabled = false;
        changeBtn.disabled = false;
        fileInput.value = '';
      }
    });

    // Valódi WYSIWYG (contenteditable) szövegformázás, aktív gombállapot, natív Ctrl+Z/Ctrl+Y és tiszta beillesztés
    const formatToolbar = item.querySelector('.q-format-toolbar');
    let lastFocusedEditor = item.querySelector('.q-text');

    const findAncestorTag = (node, tagNames, boundary) => {
      let cur = node;
      while (cur && cur !== boundary) {
        if (cur.nodeType === 1 && tagNames.includes(cur.tagName.toUpperCase())) {
          return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    };

    // Ha a kurzor kijelölés nélkül egy szó belsejében áll, automatikusan kijelöli a teljes szót (Word-szerű működés)
    const expandSelectionToWordIfCollapsed = (editor) => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const range = sel.getRangeAt(0);
      if (range.startContainer.nodeType !== 3) return false;
      const text = range.startContainer.nodeValue || '';
      const pos = range.startOffset;
      const isWordChar = (ch) => Boolean(ch) && /[\p{L}\p{N}_]/u.test(ch);

      // Csak akkor jelöljük ki a szót, ha a kurzor ténylegesen betű/szám közvetlen közelében áll
      if (!isWordChar(text[pos]) && !isWordChar(text[pos - 1])) return false;

      let start = pos;
      let end = pos;
      while (start > 0 && isWordChar(text[start - 1])) start--;
      while (end < text.length && isWordChar(text[end])) end++;
      if (end <= start) return false;

      const wordRange = document.createRange();
      wordRange.setStart(range.startContainer, start);
      wordRange.setEnd(range.startContainer, end);
      sel.removeAllRanges();
      sel.addRange(wordRange);
      return true;
    };

    // Megkeresi a kijelölésben vagy kurzornál lévő <code> elemet (akkor is, ha a kijelölés kívülről fogja közre)
    const findSelectedCodeElement = (sel, editor) => {
      if (!sel || sel.rangeCount === 0) return null;
      const byAnchor = findAncestorTag(sel.anchorNode, ['CODE'], editor);
      if (byAnchor) return byAnchor;
      const byFocus = findAncestorTag(sel.focusNode, ['CODE'], editor);
      if (byFocus) return byFocus;
      if (!sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        const codes = editor.querySelectorAll('code');
        for (const c of codes) {
          try {
            if (range.intersectsNode(c)) return c;
          } catch { }
        }
      }
      return null;
    };

    const getActiveCardEditor = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const node = sel.anchorNode;
        const el = node && node.nodeType === 1 ? node : (node ? node.parentElement : null);
        const ed = el ? el.closest('.q-rich-editor') : null;
        if (ed && item.contains(ed)) return ed;
      }
      return null;
    };

    const setToolbarBtnActive = (fmtKey, isActive) => {
      if (!formatToolbar) return;
      const btn = formatToolbar.querySelector(`.q-fmt-btn[data-fmt="${fmtKey}"]`);
      if (!btn) return;
      btn.classList.toggle('is-active', Boolean(isActive));
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    };

    const updateToolbarState = () => {
      if (!formatToolbar) return;
      const activeEd = getActiveCardEditor();
      if (!activeEd) {
        ['bold', 'italic', 'underline', 'code', 'sup', 'sub'].forEach(k => setToolbarBtnActive(k, false));
        return;
      }
      const sel = window.getSelection();
      const anchor = sel ? sel.anchorNode : null;

      let isBold = false;
      let isItalic = false;
      let isUnderline = false;
      let isSup = false;
      let isSub = false;
      try {
        isBold = document.queryCommandState('bold') || Boolean(findAncestorTag(anchor, ['STRONG', 'B'], activeEd));
        isItalic = document.queryCommandState('italic') || Boolean(findAncestorTag(anchor, ['EM', 'I'], activeEd));
        isUnderline = document.queryCommandState('underline') || Boolean(findAncestorTag(anchor, ['U'], activeEd));
        isSup = document.queryCommandState('superscript') || Boolean(findAncestorTag(anchor, ['SUP'], activeEd));
        isSub = document.queryCommandState('subscript') || Boolean(findAncestorTag(anchor, ['SUB'], activeEd));
      } catch { }
      const isCode = Boolean(findSelectedCodeElement(sel, activeEd));

      setToolbarBtnActive('bold', isBold);
      setToolbarBtnActive('italic', isItalic);
      setToolbarBtnActive('underline', isUnderline);
      setToolbarBtnActive('code', isCode);
      setToolbarBtnActive('sup', isSup);
      setToolbarBtnActive('sub', isSub);
    };

    const unwrapElementToText = (el, sel) => {
      if (!el || !el.parentNode) return null;
      const plain = el.textContent || '';
      const textNode = document.createTextNode(plain);
      el.parentNode.replaceChild(textNode, el);
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(textNode);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      return textNode;
    };

    const toggleInlineCode = (editor) => {
      editor.focus();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;

      const existingCode = findSelectedCodeElement(sel, editor);
      if (existingCode) {
        // Tiszta DOM-kibontás: elkerüli a Chrome insertText miatti szürke <span style="background-color"> maradékot
        unwrapElementToText(existingCode, sel);
        return;
      }

      expandSelectionToWordIfCollapsed(editor);
      const selectedText = sel.toString();
      if (selectedText) {
        document.execCommand(
          'insertHTML',
          false,
          `<code class="inline-code" data-just-inserted="1">${escapeHtml(selectedText)}</code>`
        );
        const inserted = editor.querySelector('code[data-just-inserted="1"]');
        if (inserted) {
          inserted.removeAttribute('data-just-inserted');
          const r = document.createRange();
          r.selectNodeContents(inserted);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      } else {
        document.execCommand('insertHTML', false, '<code class="inline-code" data-just-inserted="1">&#8203;</code>');
        const inserted = editor.querySelector('code[data-just-inserted="1"]');
        if (inserted) {
          inserted.removeAttribute('data-just-inserted');
          if (inserted.firstChild) {
            const r = document.createRange();
            r.setStart(inserted.firstChild, inserted.firstChild.length);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
          }
        }
      }
    };

    const clearRichFormatting = (editor) => {
      editor.focus();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;

      // Ha nincs kijelölés, előbb a kurzor alatti <code>-ot vagy a teljes aktuális szót jelöljük ki
      if (sel.isCollapsed) {
        const codeUnderCaret = findSelectedCodeElement(sel, editor);
        if (codeUnderCaret) {
          const r = document.createRange();
          r.selectNode(codeUnderCaret);
          sel.removeAllRanges();
          sel.addRange(r);
        } else {
          expandSelectionToWordIfCollapsed(editor);
        }
      }

      if (!sel.isCollapsed) {
        const range = sel.getRangeAt(0);
        // 1. A kijelölést érintő összes <code> és böngésző-generált <span style> kibontása
        const styledNodes = Array.from(editor.querySelectorAll('code, span[style]'));
        for (const node of styledNodes) {
          try {
            if (range.intersectsNode(node)) {
              const parent = node.parentNode;
              if (parent) {
                while (node.firstChild) parent.insertBefore(node.firstChild, node);
                parent.removeChild(node);
              }
            }
          } catch { }
        }
        // 2. Natív formázások (b/strong, i/em, u, sup, sub) eltávolítása
        document.execCommand('removeFormat', false, null);
        try {
          if (document.queryCommandState('superscript')) document.execCommand('superscript', false, null);
          if (document.queryCommandState('subscript')) document.execCommand('subscript', false, null);
        } catch { }
      } else {
        document.execCommand('removeFormat', false, null);
      }
    };

    const applyWysiwygFormat = (editor, fmtKey) => {
      if (!editor) return;
      editor.focus();

      if (fmtKey === 'bold' || fmtKey === 'italic' || fmtKey === 'underline') {
        expandSelectionToWordIfCollapsed(editor);
        document.execCommand(fmtKey, false, null);
      } else if (fmtKey === 'sup') {
        expandSelectionToWordIfCollapsed(editor);
        try {
          if (document.queryCommandState('subscript')) {
            document.execCommand('subscript', false, null);
          }
        } catch { }
        document.execCommand('superscript', false, null);
      } else if (fmtKey === 'sub') {
        expandSelectionToWordIfCollapsed(editor);
        try {
          if (document.queryCommandState('superscript')) {
            document.execCommand('superscript', false, null);
          }
        } catch { }
        document.execCommand('subscript', false, null);
      } else if (fmtKey === 'code') {
        toggleInlineCode(editor);
      } else if (fmtKey === 'clear') {
        clearRichFormatting(editor);
      } else if (fmtKey === 'br') {
        if (!document.execCommand('insertLineBreak', false, null)) {
          document.execCommand('insertHTML', false, '<br>');
        }
      }
      updateToolbarState();
    };

    item.addEventListener('focusin', (e) => {
      const ed = e.target.closest('.q-rich-editor');
      if (ed) {
        lastFocusedEditor = ed;
        updateToolbarState();
      }
    });

    item.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!item.contains(document.activeElement)) {
          updateToolbarState();
        }
      }, 0);
    });

    item.addEventListener('keyup', (e) => {
      if (e.target.closest('.q-rich-editor')) updateToolbarState();
    });

    item.addEventListener('mouseup', (e) => {
      if (e.target.closest('.q-rich-editor')) updateToolbarState();
    });

    // Tiszta beillesztés (Word / web stílusok eldobása; ha kép van a vágólapon ABCD opcióban, feltölti!)
    item.addEventListener('paste', (e) => {
      const ed = e.target.closest('.q-rich-editor');
      if (!ed) return;
      const clipItems = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
      const imgItem = clipItems.find(it => it.type && it.type.startsWith('image/'));
      if (imgItem && ed.classList.contains('q-opt-input')) {
        e.preventDefault();
        const imgFile = imgItem.getAsFile();
        const row = ed.closest('.q-opt-row');
        if (imgFile && row) {
          uploadAbcdOptionImage(row, imgFile);
        }
        return;
      }
      e.preventDefault();
      const plain = (e.clipboardData || window.clipboardData)?.getData('text/plain') || '';
      document.execCommand('insertText', false, plain);
      updateToolbarState();
    });

    // Üres állapot normalizálása, hogy a placeholder szépen megjelenjen
    item.addEventListener('input', (e) => {
      const ed = e.target.closest('.q-rich-editor');
      if (!ed) return;
      if (ed.innerHTML === '<br>' || ed.innerHTML === '<div><br></div>') {
        ed.innerHTML = '';
      }
      updateToolbarState();
    });

    // Ctrl+B / Ctrl+I / Ctrl+U gyorsbillentyűk natív undo-val és aktív gombállapottal
    item.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const ed = e.target.closest('.q-rich-editor');
      if (!ed) return;
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        applyWysiwygFormat(ed, 'bold');
      } else if (key === 'i') {
        e.preventDefault();
        applyWysiwygFormat(ed, 'italic');
      } else if (key === 'u') {
        e.preventDefault();
        applyWysiwygFormat(ed, 'underline');
      }
    });

    if (formatToolbar) {
      formatToolbar.addEventListener('mousedown', (e) => {
        if (e.target.closest('.q-fmt-btn')) {
          e.preventDefault(); // Megőrzi a szövegkijelölést és a fókuszt
        }
      });
      formatToolbar.addEventListener('click', (e) => {
        const btn = e.target.closest('.q-fmt-btn');
        if (!btn) return;
        const targetEd = getActiveCardEditor()
          || (lastFocusedEditor && item.contains(lastFocusedEditor) ? lastFocusedEditor : item.querySelector('.q-text'));
        applyWysiwygFormat(targetEd, btn.dataset.fmt);
      });
    }

    const onSelectionChange = () => {
      if (!item.isConnected) {
        document.removeEventListener('selectionchange', onSelectionChange);
        return;
      }
      if (getActiveCardEditor()) {
        updateToolbarState();
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);

    // In-line beszúró gomb (ez az elem mögé = a következő elé szúr be)
    item.querySelector('.q-insert-btn').addEventListener('click', () => {
      openQuestionTypePicker(item.nextElementSibling);
    });

    // Drag Handle aktiválás
    const dragHandle = item.querySelector('.q-drag-handle');
    dragHandle.addEventListener('mouseenter', () => {
      if (!isDraggingAny) item.draggable = true;
    });
    dragHandle.addEventListener('mouseleave', () => {
      if (!isDraggingAny) item.draggable = false;
    });
    dragHandle.addEventListener('mousedown', () => {
      item.draggable = true;
    });

    // Item szintű Drag események
    item.addEventListener('dragstart', (e) => {
      isDraggingAny = true;
      draggedEditorItem = item;
      item.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
    });

    item.addEventListener('dragend', () => {
      isDraggingAny = false;
      item.draggable = false;
      item.classList.remove('is-dragging');
      draggedEditorItem = null;
      renumberQuestions();
    });

    // Beillesztés a listába a megadott helyre
    if (insertBeforeItem && insertBeforeItem.parentNode === editorQuestionsList) {
      editorQuestionsList.insertBefore(item, insertBeforeItem);
    } else {
      editorQuestionsList.appendChild(item);
    }

    return item;
  }

  // Közös helper: ABCD opció kiolvasása egy szerkesztő sorból (szöveg és/vagy kép)
  function extractAbcdOptionFromRow(row) {
    if (!row) return null;
    const inp = row.querySelector('.q-opt-input');
    const imgInput = row.querySelector('.q-opt-image-path');
    const text = inp ? serializeRichEditorToMarkdown(inp) : '';
    const image_path = imgInput ? imgInput.value.trim() : '';
    if (!text && !image_path) return null;
    if (image_path) {
      return {
        stored: { text, image_path },
        value: text || image_path,
        row,
        sentImagePath: image_path
      };
    }
    return { stored: text, value: text, row, sentImagePath: '' };
  }

  // Közös helper (K1 védelem): szerver által megerősített kérdés-ID, főkép és opcióképek visszaszinkronizálása
  // a nyitva maradó szerkesztőkártyába (csak a mentéskor elküldött értéket cseréli le, közben feltöltött új képet nem ír felül).
  function syncSavedQuestionToCard(cardEl, savedQuestion, sentMainImage = '', sentOptionRows = []) {
    if (!cardEl || !savedQuestion) return;
    if (savedQuestion.id) {
      cardEl.dataset.questionId = String(savedQuestion.id);
    }

    // 1. Főkép visszaszinkronizálása
    const mainImgInput = cardEl.querySelector('.q-image-path');
    if (mainImgInput && savedQuestion.image_path) {
      const currentVal = mainImgInput.value.trim();
      if (!sentMainImage || currentVal === sentMainImage) {
        mainImgInput.value = savedQuestion.image_path;
        const mainThumb = cardEl.querySelector('.q-image-preview-thumb');
        if (mainThumb) mainThumb.src = savedQuestion.image_path;
        const mainName = cardEl.querySelector('.q-image-preview-name');
        if (mainName) mainName.textContent = savedQuestion.image_path.split('/').pop();
      }
    }

    // 2. ABCD opcióképek visszaszinkronizálása a ténylegesen elküldött sorok sorrendje alapján
    const savedOpts = Array.isArray(savedQuestion.options)
      ? savedQuestion.options
      : (() => { try { return JSON.parse(savedQuestion.options_json || '[]'); } catch { return []; } })();

    if (Array.isArray(sentOptionRows) && sentOptionRows.length > 0 && Array.isArray(savedOpts)) {
      sentOptionRows.forEach((meta, idx) => {
        if (!meta || !meta.row) return;
        const savedOpt = savedOpts[idx];
        const savedImg = (savedOpt && typeof savedOpt === 'object' && savedOpt.image_path)
          ? String(savedOpt.image_path).trim()
          : '';
        if (!savedImg) return;
        const optPathInput = meta.row.querySelector('.q-opt-image-path');
        if (optPathInput) {
          const curOptVal = optPathInput.value.trim();
          if (!meta.sentImagePath || curOptVal === meta.sentImagePath) {
            optPathInput.value = savedImg;
            const optThumb = meta.row.querySelector('.q-opt-img-thumb');
            if (optThumb) optThumb.src = savedImg;
          }
        }
      });
    }
  }

  // Egyetlen kérdéskártya validálása és lokális mentése (a feladatsor többi kérdésétől függetlenül)
  async function saveSingleQuestionCard(cardEl, triggerBtn = null) {
    if (isSavingQuiz || !cardEl) return;

    const quizId = editQuizId.value;
    if (!quizId) {
      // Még nem létező, új feladatsornál az egész feladatsort hozzuk létre nyitva maradva
      await saveQuizEditor({ closeAfterSave: false, triggerBtn });
      return;
    }

    const items = Array.from(editorQuestionsList.querySelectorAll('.q-editor-item'));
    const qNum = Math.max(1, items.indexOf(cardEl) + 1);
    const type = cardEl.querySelector('.q-type-select').value;
    const text = serializeRichEditorToMarkdown(cardEl.querySelector('.q-text'));
    const points = parseFloat(cardEl.querySelector('.q-points').value) || 1.0;
    const explanation = cardEl.querySelector('.q-explanation').value.trim();

    if (!text) {
      showAdminAlert('⚠️ Hiányzó kérdésszöveg', `A(z) ${qNum}. kérdés szövegének megadása kötelező!`);
      return;
    }

    let correct = '';
    let options = [];
    let sentOptionRows = [];

    if (type === 'ABCD') {
      const selectedToggles = Array.from(cardEl.querySelectorAll('.q-opt-correct-toggle.is-correct'));
      if (selectedToggles.length === 0) {
        showAdminAlert('⚠️ Helyes válasz nincs kijelölve', `A(z) ${qNum}. feleletválasztós kérdésnél nem jelölted meg a helyes választ!\n\nKérlek, kattints legalább egy helyes válasz számozott körére!`);
        return;
      }
      const correctVals = [];
      for (const selToggle of selectedToggles) {
        const selRow = selToggle.closest('.q-opt-row');
        const selIdx = parseInt(selToggle.dataset.optIndex, 10) || 0;
        const selExtracted = extractAbcdOptionFromRow(selRow);
        const cVal = selExtracted ? selExtracted.value : '';
        if (!cVal) {
          showAdminAlert('⚠️ Üres a helyes válasz', `A(z) ${qNum}. kérdésnél a helyesnek jelölt (${selIdx + 1}.) válaszlehetőség nem lehet üres (adj meg szöveget vagy csatolj képet)!`);
          return;
        }
        if (!correctVals.includes(cVal)) correctVals.push(cVal);
      }
      const filledOptionItems = Array.from(cardEl.querySelectorAll('.q-opt-row'))
        .map(extractAbcdOptionFromRow)
        .filter(Boolean);
      const filledOpts = filledOptionItems.map(item => item.stored);
      sentOptionRows = filledOptionItems;
      if (filledOpts.length < 2) {
        showAdminAlert('⚠️ Kevés válaszlehetőség', `A(z) ${qNum}. feleletválasztós kérdésnél legalább 2 válaszlehetőség kitöltése kötelező!`);
        return;
      }
      options = filledOpts;
      correct = correctVals.length === 1 ? correctVals[0] : JSON.stringify(correctVals);
    } else if (type === 'TF') {
      const selectedTf = cardEl.querySelector('.btn-tf-pick.is-correct');
      if (!selectedTf) {
        showAdminAlert('⚠️ Helyes válasz nincs kijelölve', `A(z) ${qNum}. Igaz / Hamis kérdésnél nem választottad ki a helyes állítást!\n\nKérlek, kattints az IGAZ vagy a HAMIS gombra a kizöldítéshez.`);
        return;
      }
      correct = selectedTf.dataset.value;
      options = ['Igaz', 'Hamis'];
    } else if (type === 'SHORT') {
      const shortInputs = cardEl.querySelectorAll('.q-short-input-val');
      const shortValues = Array.from(shortInputs).map(inp => inp.value.trim()).filter(Boolean);
      if (shortValues.length === 0) {
        showAdminAlert('⚠️ Helyes válasz hiányzik', `A(z) ${qNum}. rövid válaszos kérdésnél legalább 1 elfogadott helyes válasz megadása kötelező!`);
        return;
      }
      correct = (shortValues.length === 1) ? shortValues[0] : JSON.stringify(shortValues);
      const shortCaseCheck = cardEl.querySelector('.q-short-case-sensitive');
      options = (shortCaseCheck && shortCaseCheck.checked) ? { caseSensitive: true } : [];
    }

    const imagePathInput = cardEl.querySelector('.q-image-path');
    const image_path = imagePathInput && imagePathInput.value.trim() ? imagePathInput.value.trim() : null;
    const instructionsInput = cardEl.querySelector('.q-instructions');
    const instructions = instructionsInput ? instructionsInput.value.trim() : '';
    const existingQId = cardEl.dataset.questionId ? parseInt(cardEl.dataset.questionId, 10) : null;

    const payload = {
      question_type: type,
      question_text: text,
      instructions,
      image_path,
      points,
      options,
      correct_answer: correct,
      explanation
    };

    isSavingQuiz = true;
    if (triggerBtn) triggerBtn.disabled = true;

    try {
      const url = existingQId
        ? `/api/admin/quizzes/${quizId}/questions/${existingQId}`
        : `/api/admin/quizzes/${quizId}/questions`;
      const method = existingQId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok && data.success && data.question) {
        syncSavedQuestionToCard(cardEl, data.question, image_path || '', sentOptionRows);
        showToast(`A(z) ${qNum}. kérdés sikeresen elmentve!`, 'success');
      } else {
        showAdminAlert('⚠️ Mentési hiba', (data && data.error) || 'Hiba a kérdés mentése során!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a kérdés mentésekor!');
    } finally {
      isSavingQuiz = false;
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  // Teszt mentése validációval (közös logika az alsó „Feladatsor mentése” és a kártyán lévő „Mentés” gombhoz)
  let isSavingQuiz = false;

  async function saveQuizEditor({ closeAfterSave = true, triggerBtn = null } = {}) {
    if (isSavingQuiz) return;

    const title = editQuizTitle.value.trim();
    if (!title) {
      showAdminAlert('⚠️ Hiányzó cím', 'A feladatsor címének megadása kötelező!');
      return;
    }

    const quizId = editQuizId.value;
    const questions = [];
    const sentCardMeta = [];

    const items = editorQuestionsList.querySelectorAll('.q-editor-item');
    if (items.length === 0) {
      showAdminAlert('⚠️ Nincsenek kérdések', 'A feladatsorban legalább 1 kérdésnek szerepelnie kell!');
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      const qNum = i + 1;
      const type = b.querySelector('.q-type-select').value;
      const text = serializeRichEditorToMarkdown(b.querySelector('.q-text'));
      const points = parseFloat(b.querySelector('.q-points').value) || 1.0;
      const explanation = b.querySelector('.q-explanation').value.trim();

      if (!text) {
        showAdminAlert('⚠️ Hiányzó kérdésszöveg', `A(z) ${qNum}. kérdés szövegének megadása kötelező!`);
        return;
      }

      let correct = '';
      let options = [];
      let sentCardOptionRows = [];

      if (type === 'ABCD') {
        const selectedToggles = Array.from(b.querySelectorAll('.q-opt-correct-toggle.is-correct'));
        if (selectedToggles.length === 0) {
          showAdminAlert('⚠️ Helyes válasz nincs kijelölve', `A(z) ${qNum}. feleletválasztós kérdésnél nem jelölted meg a helyes választ!\n\nKérlek, kattints legalább egy helyes válasz számozott körére!`);
          return;
        }

        const correctVals = [];
        for (const selToggle of selectedToggles) {
          const selRow = selToggle.closest('.q-opt-row');
          const selIdx = parseInt(selToggle.dataset.optIndex, 10) || 0;
          const selExtracted = extractAbcdOptionFromRow(selRow);
          const cVal = selExtracted ? selExtracted.value : '';

          if (!cVal) {
            showAdminAlert('⚠️ Üres a helyes válasz', `A(z) ${qNum}. kérdésnél a helyesnek jelölt (${selIdx + 1}.) válaszlehetőség nem lehet üres (adj meg szöveget vagy csatolj képet)!`);
            return;
          }
          if (!correctVals.includes(cVal)) correctVals.push(cVal);
        }

        const filledOptionItems = Array.from(b.querySelectorAll('.q-opt-row'))
          .map(extractAbcdOptionFromRow)
          .filter(Boolean);
        const filledOpts = filledOptionItems.map(item => item.stored);
        sentCardOptionRows = filledOptionItems;

        if (filledOpts.length < 2) {
          showAdminAlert('⚠️ Kevés válaszlehetőség', `A(z) ${qNum}. feleletválasztós kérdésnél legalább 2 válaszlehetőség kitöltése kötelező!`);
          return;
        }

        options = filledOpts;
        correct = correctVals.length === 1 ? correctVals[0] : JSON.stringify(correctVals);

      } else if (type === 'TF') {
        const selectedTf = b.querySelector('.btn-tf-pick.is-correct');
        if (!selectedTf) {
          showAdminAlert('⚠️ Helyes válasz nincs kijelölve', `A(z) ${qNum}. Igaz / Hamis kérdésnél nem választottad ki a helyes állítást!\n\nKérlek, kattints az IGAZ vagy a HAMIS gombra a kizöldítéshez.`);
          return;
        }
        correct = selectedTf.dataset.value;
        options = ['Igaz', 'Hamis'];

      } else if (type === 'SHORT') {
        const shortInputs = b.querySelectorAll('.q-short-input-val');
        const shortValues = Array.from(shortInputs).map(inp => inp.value.trim()).filter(Boolean);
        if (shortValues.length === 0) {
          showAdminAlert('⚠️ Helyes válasz hiányzik', `A(z) ${qNum}. rövid válaszos kérdésnél legalább 1 elfogadott helyes válasz megadása kötelező!`);
          return;
        }
        correct = (shortValues.length === 1) ? shortValues[0] : JSON.stringify(shortValues);
        const shortCaseCheck = b.querySelector('.q-short-case-sensitive');
        options = (shortCaseCheck && shortCaseCheck.checked) ? { caseSensitive: true } : [];
      }

      const imagePathInput = b.querySelector('.q-image-path');
      const image_path = imagePathInput && imagePathInput.value.trim() ? imagePathInput.value.trim() : null;

      const instructionsInput = b.querySelector('.q-instructions');
      const instructions = instructionsInput ? instructionsInput.value.trim() : '';

      const qId = b.dataset.questionId ? parseInt(b.dataset.questionId, 10) : undefined;
      questions.push({
        id: qId,
        question_order: qNum,
        question_type: type,
        question_text: text,
        instructions,
        image_path,
        points,
        options,
        correct_answer: correct,
        explanation
      });
      sentCardMeta.push({ cardEl: b, sentMainImage: image_path || '', sentOptionRows: sentCardOptionRows });
    }

    const payload = {
      subject_id: parseInt(editSubjectId.value, 10),
      folder_id: (editQuizFolderId && editQuizFolderId.value) ? parseInt(editQuizFolderId.value, 10) : null,
      title,
      subject_grade: editGradeLevel.value.trim(),
      default_time_limit_min: parseInt(editTimeLimit.value, 10) || 0,
      questions
    };

    isSavingQuiz = true;
    if (btnSaveQuiz) btnSaveQuiz.disabled = true;
    if (triggerBtn) triggerBtn.disabled = true;

    try {
      const url = quizId ? `/api/admin/quizzes/${quizId}` : '/api/admin/quizzes';
      const method = quizId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok && data.success) {
        if (!quizId && data.quiz && data.quiz.id) {
          editQuizId.value = String(data.quiz.id);
        }
        if (!closeAfterSave && data.quiz && Array.isArray(data.quiz.questions)) {
          const savedSorted = [...data.quiz.questions].sort((a, b) => (a.question_order || 0) - (b.question_order || 0));
          items.forEach((el, idx) => {
            if (savedSorted[idx]) {
              const meta = sentCardMeta[idx] || { sentMainImage: '', sentOptionRows: [] };
              syncSavedQuestionToCard(el, savedSorted[idx], meta.sentMainImage, meta.sentOptionRows);
            }
          });
        }
        showToast('Teszt sikeresen elmentve!', 'success');
        if (closeAfterSave) {
          quizEditorCard.style.display = 'none';
        }
        await loadQuizzes(currentFolderId);
      } else {
        showAdminAlert('⚠️ Mentési hiba', data.error || 'Hiba a mentés során!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a mentéskor!');
    } finally {
      isSavingQuiz = false;
      if (btnSaveQuiz) btnSaveQuiz.disabled = false;
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  btnSaveQuiz.addEventListener('click', () => {
    saveQuizEditor({ closeAfterSave: true, triggerBtn: btnSaveQuiz });
  });

  /**
   * Osztálynévsorok Kezelése
   */
  function renderRosterColumns(names) {
    if (!rosterColumnsView) return;
    if (!names || names.length === 0) {
      rosterColumnsView.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 32px 16px; color: var(--text-muted); background-color: var(--surface-low); border-radius: 12px; border: 1px dashed var(--border-color);">
          <span class="material-symbols-outlined" style="font-size: 32px; color: #94a3b8; display: block; margin-bottom: 6px;">person_off</span>
          <span>Még nincsenek tanulók ebben az osztályban.</span>
          <p style="margin: 4px 0 0 0; font-size: 0.85rem;">Kattints a fenti „Szöveges szerkesztés” gombra a nevek beillesztéséhez!</p>
        </div>
      `;
      return;
    }

    rosterColumnsView.innerHTML = names.map((name, idx) => `
      <div class="roster-student-item">
        <span class="roster-student-num">${String(idx + 1).padStart(2, '0')}.</span>
        <span class="roster-student-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
      </div>
    `).join('');
  }

  async function loadRosterClasses() {
    try {
      const res = await fetch('/api/classes');
      const classes = await res.json();
      adminRosterClassList.innerHTML = '';

      if (rosterClassCountBadge) {
        rosterClassCountBadge.textContent = `${classes.length} osztály`;
      }

      if (classes.length === 0) {
        adminRosterClassList.innerHTML = `<span style="color: var(--text-muted); font-size: 0.9rem;">Még nincs rögzített osztály. Kattints az „Új osztály rögzítése” vagy az „Import” gombra!</span>`;
        if (rosterEditorBox) rosterEditorBox.style.display = 'none';
        return;
      }

      let lastGrade = null;
      classes.forEach((cls) => {
        const gradeMatch = String(cls).match(/^(\d+)/);
        const curGrade = gradeMatch ? gradeMatch[1] : null;

        // Évfolyamok közötti diszkrét elválasztó
        if (lastGrade !== null && curGrade !== null && curGrade !== lastGrade) {
          const sep = document.createElement('span');
          sep.className = 'roster-grade-separator';
          adminRosterClassList.appendChild(sep);
        }
        lastGrade = curGrade;

        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `roster-class-chip ${cls === selectedRosterClass ? 'selected' : ''}`;
        chip.textContent = `${cls} osztály`;

        chip.addEventListener('click', () => {
          document.querySelectorAll('.roster-class-chip').forEach(b => b.classList.remove('selected'));
          chip.classList.add('selected');
          selectRosterClass(cls);
        });

        adminRosterClassList.appendChild(chip);
      });

      // Ha még nincs kiválasztott osztály vagy a korábbi már nem létezik, automatikusan nyissuk meg az elsőt!
      if (!selectedRosterClass || !classes.includes(selectedRosterClass)) {
        selectedRosterClass = classes[0];
        const firstChip = adminRosterClassList.querySelector('.roster-class-chip');
        if (firstChip) firstChip.classList.add('selected');
        await selectRosterClass(selectedRosterClass);
      } else {
        await selectRosterClass(selectedRosterClass);
      }
    } catch (err) {
      console.error('Hiba az osztályok betöltésekor:', err);
    }
  }

  async function selectRosterClass(className) {
    selectedRosterClass = className;
    if (rosterClassTitle) rosterClassTitle.textContent = `${className} osztály névsora`;
    if (rosterEditorBox) rosterEditorBox.style.display = 'block';

    // Alapértelmezetten a rendezett, számozott nézet jelenik meg
    isRosterRawEditMode = false;
    if (rosterColumnsView) rosterColumnsView.style.display = 'grid';
    if (rosterRawEditView) rosterRawEditView.style.display = 'none';
    if (btnSaveRoster) btnSaveRoster.style.display = 'none';
    if (btnToggleRosterModeText) btnToggleRosterModeText.textContent = 'Szöveges szerkesztés';
    if (btnToggleRosterMode) {
      const icon = btnToggleRosterMode.querySelector('.material-symbols-outlined');
      if (icon) icon.textContent = 'edit_note';
    }

    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(className)}/students`);
      const students = await res.json();
      const names = students.map(s => s.student_name);

      if (rosterStudentCountPill) {
        rosterStudentCountPill.textContent = `${names.length} tanuló`;
      }
      if (rosterNamesTextarea) {
        rosterNamesTextarea.value = names.join('\n');
      }

      renderRosterColumns(names);
    } catch (err) {
      console.error('Hiba a diákok betöltésekor:', err);
    }
  }

  // Váltás a számozott áttekintés és a KRÉTA szöveges szerkesztő között
  if (btnToggleRosterMode) {
    btnToggleRosterMode.addEventListener('click', () => {
      isRosterRawEditMode = !isRosterRawEditMode;
      if (isRosterRawEditMode) {
        if (rosterColumnsView) rosterColumnsView.style.display = 'none';
        if (rosterRawEditView) rosterRawEditView.style.display = 'block';
        if (btnSaveRoster) btnSaveRoster.style.display = 'inline-flex';
        if (btnToggleRosterModeText) btnToggleRosterModeText.textContent = 'Számozott áttekintés';
        const icon = btnToggleRosterMode.querySelector('.material-symbols-outlined');
        if (icon) icon.textContent = 'format_list_numbered';
        if (rosterNamesTextarea) rosterNamesTextarea.focus();
      } else {
        const raw = rosterNamesTextarea ? rosterNamesTextarea.value : '';
        const names = raw.split('\n').map(n => n.trim()).filter(Boolean);
        renderRosterColumns(names);
        if (rosterStudentCountPill) {
          rosterStudentCountPill.textContent = `${names.length} tanuló`;
        }
        if (rosterColumnsView) rosterColumnsView.style.display = 'grid';
        if (rosterRawEditView) rosterRawEditView.style.display = 'none';
        if (btnSaveRoster) btnSaveRoster.style.display = 'none';
        if (btnToggleRosterModeText) btnToggleRosterModeText.textContent = 'Szöveges szerkesztés';
        const icon = btnToggleRosterMode.querySelector('.material-symbols-outlined');
        if (icon) icon.textContent = 'edit_note';
      }
    });
  }

  // Névsor mentése
  btnSaveRoster.addEventListener('click', async () => {
    if (!selectedRosterClass) return;

    const raw = rosterNamesTextarea.value;
    const names = raw.split('\n').map(n => n.trim()).filter(Boolean);

    try {
      const res = await fetch(`/api/admin/classes/${encodeURIComponent(selectedRosterClass)}/students`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ students: names })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('Névsor sikeresen elmentve!', 'success');
        if (rosterStudentCountPill) {
          rosterStudentCountPill.textContent = `${names.length} tanuló`;
        }
        renderRosterColumns(names);
        // Visszaváltás számozott nézetre
        isRosterRawEditMode = false;
        if (rosterColumnsView) rosterColumnsView.style.display = 'grid';
        if (rosterRawEditView) rosterRawEditView.style.display = 'none';
        if (btnSaveRoster) btnSaveRoster.style.display = 'none';
        if (btnToggleRosterModeText) btnToggleRosterModeText.textContent = 'Szöveges szerkesztés';
        const icon = btnToggleRosterMode ? btnToggleRosterMode.querySelector('.material-symbols-outlined') : null;
        if (icon) icon.textContent = 'edit_note';
      } else {
        showAdminAlert('⚠️ Névsorhiba', data.error || 'Hiba a névsor mentésekor!');
      }
    } catch (err) {
      showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a névsor mentése során!');
    }
  });

  // Új osztály hozzáadása
  btnNewClass.addEventListener('click', () => {
    const name = prompt('Add meg az új osztály nevét (pl. 5.b):');
    if (!name || !name.trim()) return;

    selectedRosterClass = name.trim();
    if (rosterClassTitle) rosterClassTitle.textContent = `${selectedRosterClass} osztály névsora`;
    if (rosterNamesTextarea) rosterNamesTextarea.value = '';
    if (rosterStudentCountPill) rosterStudentCountPill.textContent = '0 tanuló';
    if (rosterEditorBox) rosterEditorBox.style.display = 'block';

    // Új osztály esetén rögtön a szerkesztő nyílik meg
    isRosterRawEditMode = true;
    if (rosterColumnsView) rosterColumnsView.style.display = 'none';
    if (rosterRawEditView) rosterRawEditView.style.display = 'block';
    if (btnSaveRoster) btnSaveRoster.style.display = 'inline-flex';
    if (btnToggleRosterModeText) btnToggleRosterModeText.textContent = 'Számozott áttekintés';
    const icon = btnToggleRosterMode ? btnToggleRosterMode.querySelector('.material-symbols-outlined') : null;
    if (icon) icon.textContent = 'format_list_numbered';
    if (rosterNamesTextarea) rosterNamesTextarea.focus();
  });

  // Osztály törlése modal megnyitása
  btnDeleteClass.addEventListener('click', () => {
    if (!selectedRosterClass) return;
    const deleteClassNameEl = document.getElementById('delete-class-name');
    if (deleteClassNameEl) {
      deleteClassNameEl.textContent = selectedRosterClass;
    }
    openModal('modal-confirm-delete-class');
  });

  // Osztály törlése megerősítése
  const btnSubmitDeleteClass = document.getElementById('btn-submit-delete-class');
  if (btnSubmitDeleteClass) {
    btnSubmitDeleteClass.addEventListener('click', async () => {
      closeModal('modal-confirm-delete-class');
      if (!selectedRosterClass) return;

      try {
        const res = await fetch(`/api/admin/classes/${encodeURIComponent(selectedRosterClass)}`, { method: 'DELETE' });
        if (res.ok) {
          showToast('Osztály sikeresen törölve!', 'success');
          rosterEditorBox.style.display = 'none';
          selectedRosterClass = null;
          await loadRosterClasses();
        } else {
          const err = await res.json();
          showAdminAlert('⚠️ Törlési hiba', err.error || 'Hiba az osztály törlésekor!');
        }
      } catch (err) {
        console.error('Hiba az osztály törlésekor:', err);
        showAdminAlert('⚠️ Hálózati hiba', 'Hálózati hiba a törléskor!');
      }
    });
  }

  // Hivatalos Osztálynévsorok Exportálása (.xlsx letöltése)
  const btnExportRoster = document.getElementById('btn-export-roster');
  if (btnExportRoster) {
    btnExportRoster.addEventListener('click', () => {
      window.location.href = '/api/admin/roster/export';
    });
  }

  // Hivatalos Osztálynévsorok Importálása (.xlsx / .csv feltöltése)
  const btnImportRoster = document.getElementById('btn-import-roster');
  const modalImportRoster = document.getElementById('modal-import-roster');
  const rosterDropzone = document.getElementById('roster-dropzone');
  const inputRosterFile = document.getElementById('input-roster-file');
  const rosterSelectedFileInfo = document.getElementById('roster-selected-file-info');
  const rosterSelectedFileName = document.getElementById('roster-selected-file-name');
  const btnSubmitImportRoster = document.getElementById('btn-submit-import-roster');
  const rosterImportStatus = document.getElementById('roster-import-status');
  let selectedRosterFile = null;

  function resetRosterImportModal() {
    selectedRosterFile = null;
    if (inputRosterFile) inputRosterFile.value = '';
    if (rosterSelectedFileInfo) rosterSelectedFileInfo.style.display = 'none';
    if (rosterSelectedFileName) rosterSelectedFileName.textContent = '';
    if (rosterImportStatus) {
      rosterImportStatus.style.display = 'none';
      rosterImportStatus.textContent = '';
    }
    if (btnSubmitImportRoster) {
      btnSubmitImportRoster.disabled = true;
      btnSubmitImportRoster.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px;">upload</span><span>Névsorok importálása</span>';
    }
  }

  function handleRosterFileSelect(file) {
    if (!file) return;
    selectedRosterFile = file;
    if (rosterSelectedFileName) {
      const sizeKb = (file.size / 1024).toFixed(1);
      rosterSelectedFileName.textContent = `${file.name} (${sizeKb} KB)`;
    }
    if (rosterSelectedFileInfo) rosterSelectedFileInfo.style.display = 'block';
    if (rosterImportStatus) rosterImportStatus.style.display = 'none';
    if (btnSubmitImportRoster) btnSubmitImportRoster.disabled = false;
  }

  if (btnImportRoster) {
    btnImportRoster.addEventListener('click', () => {
      resetRosterImportModal();
      openModal('modal-import-roster');
    });
  }

  if (rosterDropzone && inputRosterFile) {
    rosterDropzone.addEventListener('click', () => {
      inputRosterFile.click();
    });

    inputRosterFile.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleRosterFileSelect(e.target.files[0]);
      }
    });

    rosterDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      rosterDropzone.style.borderColor = 'var(--primary, #ea580c)';
      rosterDropzone.style.backgroundColor = 'var(--primary-light, #fff7ed)';
    });

    rosterDropzone.addEventListener('dragleave', () => {
      rosterDropzone.style.borderColor = 'var(--border-color, #cbd5e1)';
      rosterDropzone.style.backgroundColor = '#ffffff';
    });

    rosterDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      rosterDropzone.style.borderColor = 'var(--border-color, #cbd5e1)';
      rosterDropzone.style.backgroundColor = '#ffffff';
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleRosterFileSelect(e.dataTransfer.files[0]);
      }
    });
  }

  if (btnSubmitImportRoster) {
    btnSubmitImportRoster.addEventListener('click', async () => {
      if (!selectedRosterFile) return;

      btnSubmitImportRoster.disabled = true;
      btnSubmitImportRoster.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px; animation: spin 1s linear infinite;">sync</span><span>Importálás folyamatban...</span>';

      try {
        const formData = new FormData();
        formData.append('file', selectedRosterFile);

        const res = await fetch('/api/admin/roster/import', {
          method: 'POST',
          body: formData
        });

        const data = await res.json();
        if (res.ok && data.success) {
          closeModal('modal-import-roster');
          showToast(`Sikeres importálás: ${data.classesCount} osztály, ${data.totalParsed} tanuló beolvasva! (${data.insertedCount} új)`, 'success');
          await loadRosterClasses();
        } else {
          btnSubmitImportRoster.disabled = false;
          btnSubmitImportRoster.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px;">upload</span><span>Névsorok importálása</span>';
          if (rosterImportStatus) {
            rosterImportStatus.style.display = 'block';
            rosterImportStatus.style.backgroundColor = 'var(--danger-bg, #fee2e2)';
            rosterImportStatus.style.color = 'var(--danger, #dc2626)';
            rosterImportStatus.textContent = data.error || 'Hiba történt a névsor importálása során!';
          }
        }
      } catch (err) {
        console.error('Import hiba:', err);
        btnSubmitImportRoster.disabled = false;
        btnSubmitImportRoster.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px;">upload</span><span>Névsorok importálása</span>';
        if (rosterImportStatus) {
          rosterImportStatus.style.display = 'block';
          rosterImportStatus.style.backgroundColor = 'var(--danger-bg, #fee2e2)';
          rosterImportStatus.style.color = 'var(--danger, #dc2626)';
          rosterImportStatus.textContent = 'Hálózati hiba a fájl feltöltése során!';
        }
      }
    });
  }

  // ==========================================================================
  // Socrative PDF Teszt Importálása Kezelő
  // ==========================================================================
  /**
   * Évfolyam (Fejlesztő foglalkozásnál 1–8, egyébként 3–8) kiolvasása az aktuális mappa útvonalából
   */
  function detectGradeFromCurrentFolder(allowLowerGrades = false) {
    const defaultGrade = allowLowerGrades ? '1' : '3';
    if (!Array.isArray(currentBreadcrumbs) || currentBreadcrumbs.length === 0) {
      return defaultGrade;
    }
    const gradeRegex = allowLowerGrades
      ? /(?:^|[^\d])([1-8])\s*(?:\.\s*(?:évfolyam|évf\.?|osztály|oszt\.?|o\.?)|\s+(?:évfolyam|évf\.?|osztály|oszt\.?))(?:\s|$|[^a-zA-ZáéíóöőúüűÁÉÍÓÖŐÚÜŰ])/i
      : /(?:^|[^\d])([3-8])\s*(?:\.\s*(?:évfolyam|évf\.?|osztály|oszt\.?|o\.?)|\s+(?:évfolyam|évf\.?|osztály|oszt\.?))(?:\s|$|[^a-zA-ZáéíóöőúüűÁÉÍÓÖŐÚÜŰ])/i;
    for (let i = currentBreadcrumbs.length - 1; i >= 0; i--) {
      const folderName = String(currentBreadcrumbs[i] && currentBreadcrumbs[i].name || '');
      const match = folderName.match(gradeRegex);
      if (match && match[1]) {
        return match[1];
      }
    }
    return defaultGrade;
  }

  function resetQuizPdfImportModal() {
    selectedQuizPdfFile = null;
    if (inputQuizPdfFile) inputQuizPdfFile.value = '';
    if (quizPdfSelectedFileInfo) quizPdfSelectedFileInfo.style.display = 'none';
    if (quizPdfSelectedFileName) quizPdfSelectedFileName.textContent = '';
    if (quizPdfImportStatus) {
      quizPdfImportStatus.style.display = 'none';
      quizPdfImportStatus.textContent = '';
    }
    if (btnSubmitImportQuizPdf) {
      btnSubmitImportQuizPdf.disabled = true;
      btnSubmitImportQuizPdf.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px;">upload_file</span><span>Teszt importálása</span>';
    }
    if (importPdfGrade) {
      const isDev = isDevelopmentalSubjectSelect(importPdfSubjectId);
      populateGradeSelectForSubject(importPdfGrade, importPdfSubjectId, detectGradeFromCurrentFolder(isDev));
    }
  }

  function handleQuizPdfFileSelect(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      if (quizPdfImportStatus) {
        quizPdfImportStatus.style.display = 'block';
        quizPdfImportStatus.style.backgroundColor = 'var(--danger-bg, #fee2e2)';
        quizPdfImportStatus.style.color = 'var(--danger, #dc2626)';
        quizPdfImportStatus.textContent = 'Kizárólag PDF (.pdf) kiterjesztésű fájl tölthető fel!';
      }
      return;
    }
    selectedQuizPdfFile = file;
    if (quizPdfSelectedFileName) {
      const sizeKb = (file.size / 1024).toFixed(1);
      quizPdfSelectedFileName.textContent = `${file.name} (${sizeKb} KB)`;
    }
    if (quizPdfSelectedFileInfo) quizPdfSelectedFileInfo.style.display = 'block';
    if (quizPdfImportStatus) quizPdfImportStatus.style.display = 'none';
    if (btnSubmitImportQuizPdf) btnSubmitImportQuizPdf.disabled = false;
  }

  if (btnImportQuizPdf) {
    btnImportQuizPdf.addEventListener('click', () => {
      resetQuizPdfImportModal();
      openModal('modal-import-quiz-pdf');
    });
  }

  if (quizPdfDropzone && inputQuizPdfFile) {
    quizPdfDropzone.addEventListener('click', () => {
      inputQuizPdfFile.click();
    });

    inputQuizPdfFile.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleQuizPdfFileSelect(e.target.files[0]);
      }
    });

    quizPdfDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      quizPdfDropzone.style.borderColor = 'var(--primary, #ea580c)';
      quizPdfDropzone.style.backgroundColor = 'var(--primary-light, #fff7ed)';
    });

    quizPdfDropzone.addEventListener('dragleave', () => {
      quizPdfDropzone.style.borderColor = 'var(--border-color, #cbd5e1)';
      quizPdfDropzone.style.backgroundColor = '#ffffff';
    });

    quizPdfDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      quizPdfDropzone.style.borderColor = 'var(--border-color, #cbd5e1)';
      quizPdfDropzone.style.backgroundColor = '#ffffff';
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleQuizPdfFileSelect(e.dataTransfer.files[0]);
      }
    });
  }

  if (btnSubmitImportQuizPdf) {
    btnSubmitImportQuizPdf.addEventListener('click', async () => {
      if (!selectedQuizPdfFile) return;

      btnSubmitImportQuizPdf.disabled = true;
      btnSubmitImportQuizPdf.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px; animation: spin 1s linear infinite;">sync</span><span>Importálás folyamatban...</span>';

      try {
        const formData = new FormData();
        formData.append('pdfFile', selectedQuizPdfFile);
        if (importPdfSubjectId) formData.append('subjectId', importPdfSubjectId.value);
        if (importPdfGrade) formData.append('gradeLevel', importPdfGrade.value);
        if (currentFolderId !== null && currentFolderId !== undefined) {
          formData.append('folderId', currentFolderId);
        }

        const res = await fetch('/api/admin/quizzes/import-socrative-pdf', {
          method: 'POST',
          body: formData
        });

        const data = await res.json();
        if (res.ok && data.success && data.quiz) {
          closeModal('modal-import-quiz-pdf');
          showToast(data.message || 'Sikeres PDF importálás!', 'success');
          await loadQuizzes(currentFolderId);
          await openQuizEditor(data.quiz.id);
        } else {
          btnSubmitImportQuizPdf.disabled = false;
          btnSubmitImportQuizPdf.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px;">upload_file</span><span>Teszt importálása</span>';
          if (quizPdfImportStatus) {
            quizPdfImportStatus.style.display = 'block';
            quizPdfImportStatus.style.backgroundColor = 'var(--danger-bg, #fee2e2)';
            quizPdfImportStatus.style.color = 'var(--danger, #dc2626)';
            quizPdfImportStatus.textContent = data.error || 'Hiba történt a PDF importálása során!';
          }
        }
      } catch (err) {
        console.error('PDF import hiba:', err);
        btnSubmitImportQuizPdf.disabled = false;
        btnSubmitImportQuizPdf.innerHTML = '<span class="material-symbols-outlined" style="font-size: 19px;">upload_file</span><span>Teszt importálása</span>';
        if (quizPdfImportStatus) {
          quizPdfImportStatus.style.display = 'block';
          quizPdfImportStatus.style.backgroundColor = 'var(--danger-bg, #fee2e2)';
          quizPdfImportStatus.style.color = 'var(--danger, #dc2626)';
          quizPdfImportStatus.textContent = 'Hálózati hiba a PDF feltöltése során!';
        }
      }
    });
  }

  /**
   * Dolgozat exportálása modal megnyitása és hivatkozások beállítása (Calm Learner)
   */
  function openSessionExportModal(sessionId, quizTitle, gradeLevel, subjectName, className) {
    const liveExportExcel = document.getElementById('live-export-excel');
    const liveExportPrint = document.getElementById('live-export-print');
    const liveExportHtml = document.getElementById('live-export-html');
    const liveExportZip = document.getElementById('live-export-zip');
    const liveExportSubtitle = document.getElementById('live-export-modal-subtitle');
    if (liveExportExcel) liveExportExcel.href = `/api/admin/export/excel/${sessionId}`;
    if (liveExportPrint) liveExportPrint.href = `/print?sessionId=${sessionId}`;
    if (liveExportHtml) liveExportHtml.href = `/api/admin/export/html/${sessionId}`;
    if (liveExportZip) liveExportZip.href = `/api/admin/export/zip/${sessionId}`;
    if (liveExportSubtitle) {
      const classPart = className ? ` • ${className}` : '';
      const subjectPart = subjectName ? `${subjectName} ` : '';
      const gradePart = gradeLevel ? `(${gradeLevel}. évf.)` : '';
      liveExportSubtitle.textContent = `${quizTitle || 'Dolgozat'} – ${subjectPart}${gradePart}${classPart}`;
    }
    openModal('modal-live-export');
  }

  /**
   * Korábbi és aktív dolgozatok (Reports archívum) betöltése
   */
  async function loadReports() {
    try {
      const res = await fetch('/api/admin/sessions', {
        headers: { 'Accept': 'application/json' }
      });
      if (res.status === 401) {
        openLoginModal();
        return;
      }
      if (!res.ok) {
        console.error('Hiba a jelentések lekérésekor, status:', res.status);
        return;
      }
      const data = await res.json();
      allReports = Array.isArray(data) ? data : [];

      // Osztály szűrő legördülő feltöltése a meglévő dolgozatok osztályaival
      if (selectFilterReportsClass) {
        const curVal = selectFilterReportsClass.value;
        const classes = [...new Set(allReports.map(s => s.class_name).filter(Boolean))].sort();
        selectFilterReportsClass.innerHTML = '<option value="">Összes osztály</option>';
        classes.forEach(c => {
          const opt = document.createElement('option');
          opt.value = c;
          opt.textContent = `${c} osztály`;
          selectFilterReportsClass.appendChild(opt);
        });
        if (curVal && classes.includes(curVal)) {
          selectFilterReportsClass.value = curVal;
        }
      }

      filterAndRenderReports();
    } catch (err) {
      console.error('Hiba a jelentések betöltésekor:', err);
    }
  }

  function filterAndRenderReports() {
    if (!reportsCardsContainer) return;
    const query = inputSearchReports ? inputSearchReports.value.trim().toLowerCase() : '';
    const selectedClass = selectFilterReportsClass ? selectFilterReportsClass.value.trim() : '';

    let filtered = allReports;
    if (selectedClass) {
      filtered = filtered.filter(s => s.class_name === selectedClass);
    }
    if (query) {
      filtered = filtered.filter(s =>
        (s.quiz_title && s.quiz_title.toLowerCase().includes(query)) ||
        (s.subject_name && s.subject_name.toLowerCase().includes(query)) ||
        (s.class_name && s.class_name.toLowerCase().includes(query)) ||
        (s.grade_level && String(s.grade_level).includes(query))
      );
    }

    if (filtered.length === 0) {
      reportsCardsContainer.innerHTML = `
        <div class="card" style="text-align: center; padding: 48px 24px; border-radius: 16px; border: 1px solid var(--border-color); background-color: #ffffff;">
          <div style="width: 56px; height: 56px; border-radius: 16px; background-color: var(--surface-low); color: var(--text-muted); display: inline-flex; align-items: center; justify-content: center; margin-bottom: 12px;">
            <span class="material-symbols-outlined" style="font-size: 28px; font-weight: 300; font-variation-settings: 'wght' 300;">history_edu</span>
          </div>
          <h4 style="margin: 0 0 6px 0; font-size: 1.1rem; font-weight: 400; color: var(--text-main);">Nem található dolgozat</h4>
          <p style="margin: 0; font-size: 0.9rem; color: var(--text-muted);">
            A megadott keresési vagy szűrési feltételeknek nem felel meg egyetlen dolgozat sem az archívumban.
          </p>
        </div>
      `;
      return;
    }

    reportsCardsContainer.innerHTML = '';
    filtered.forEach(s => {
      const card = document.createElement('div');
      card.className = 'report-card';

      const startedFormatted = s.started_at ? s.started_at.replace('T', ' ').substring(0, 16) : '–';
      const isAct = s.status === 'ACTIVE';
      const statusBadge = isAct
        ? `<span class="badge" style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 9999px; background-color: rgba(34, 197, 94, 0.12); color: #15803d; font-weight: 400; font-size: 0.78rem;"><span class="material-symbols-outlined" style="font-size: 14px; color: #16a34a;">radio_button_checked</span><span>Folyamatban</span></span>`
        : `<span class="badge" style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 9999px; background-color: rgba(100, 116, 139, 0.12); color: #475569; font-weight: 400; font-size: 0.78rem;"><span class="material-symbols-outlined" style="font-size: 14px; color: #64748b;">lock</span><span>Lezárva</span></span>`;

      const modeStyleMap = {
        'TEACHER_PACED': { icon: 'co_present', bg: '#eff6ff', color: '#1d4ed8' },
        'OPEN_NAVIGATION': { icon: 'explore', bg: '#ecfeff', color: '#0e7490' },
        'SPACE_RACE': { icon: 'rocket_launch', bg: '#f3e8ff', color: '#7e22ce' },
        'STUDENT_PACED': { icon: 'person', bg: '#fff7ed', color: '#c2410c' }
      };
      const modeCfg = modeStyleMap[s.mode] || modeStyleMap['STUDENT_PACED'];
      const modeBadge = `<span class="badge" style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 9999px; background-color: ${modeCfg.bg}; color: ${modeCfg.color}; font-weight: 400; font-size: 0.78rem;"><span class="material-symbols-outlined" style="font-size: 14px; color: ${modeCfg.color};">${modeCfg.icon}</span><span>${escapeHtml(formatSessionMode(s.mode))}</span></span>`;

      const classPill = s.class_name
        ? `<span class="report-card-pill">${escapeHtml(s.class_name)} osztály</span>`
        : `<span class="report-card-pill" style="color: var(--text-muted);">${s.grade_level ? `${escapeHtml(s.grade_level)}. évfolyam` : 'Minden osztály'}</span>`;

      let avgText = '';
      if (s.avg_grade !== null && s.avg_grade !== undefined && s.participant_count > 0) {
        const formattedGrade = Number(s.avg_grade).toFixed(1);
        avgText = `<span class="report-card-avg">Átlag: ${formattedGrade} (${s.avg_percentage}%)</span>`;
      } else if (s.avg_points !== null && s.avg_points !== undefined && s.participant_count > 0) {
        avgText = `<span class="report-card-avg">Átlag: ${s.avg_points} pont</span>`;
      }

      card.innerHTML = `
        <div class="report-card-left">
          <div class="report-card-icon">
            <span class="material-symbols-outlined">history_edu</span>
          </div>
          <div class="report-card-content">
            <div class="report-card-title-row">
              <h3 class="report-card-title">${escapeHtml(s.quiz_title)}</h3>
              ${statusBadge}
              ${modeBadge}
            </div>
            <div class="report-card-meta-row">
              ${classPill}
              <span class="report-card-meta-item">
                <span class="material-symbols-outlined">school</span>
                <span>${escapeHtml(s.subject_name)}</span>
              </span>
              <span style="color: var(--border-color);">•</span>
              <span class="report-card-meta-item">
                <span class="material-symbols-outlined">calendar_today</span>
                <span>${startedFormatted}</span>
              </span>
              <span style="color: var(--border-color);">•</span>
              <span class="report-card-meta-item">
                <span class="material-symbols-outlined">group</span>
                <span>${s.participant_count || 0} diák kitöltötte</span>
              </span>
              ${avgText ? `<span style="color: var(--border-color);">•</span> ${avgText}` : ''}
            </div>
          </div>
        </div>

        <div class="report-card-actions">
          <button class="btn btn-primary btn-report-view" data-id="${s.id}" type="button" title="Dolgozat eredménytáblájának (mátrix) megnyitása">
            <span class="material-symbols-outlined">grid_view</span>
            <span>Eredménytábla</span>
          </button>
          <button class="btn btn-secondary btn-report-export" data-id="${s.id}" type="button" title="Dolgozat exportálása (.xlsx, .pdf, .html, .zip)">
            <span class="material-symbols-outlined">download</span>
            <span>Exportálás</span>
          </button>
          <button class="btn btn-soft-danger btn-report-delete" data-id="${s.id}" type="button" ${s.status === 'ACTIVE' ? 'disabled style="opacity: 0.45; cursor: not-allowed;" title="Folyamatban lévő dolgozat nem törölhető – előbb zárd le!"' : 'title="Dolgozat végleges törlése az archívumból"'}>
            <span class="material-symbols-outlined">delete</span>
            <span>Törlés</span>
          </button>
        </div>
      `;

      // 1. Eredménytábla (Mátrix) megnyitása
      const btnView = card.querySelector('.btn-report-view');
      if (btnView) {
        btnView.addEventListener('click', () => {
          switchSession(s.id);
        });
      }

      // 2. Exportálás modal megnyitása a kiválasztott dolgozathoz
      const btnExport = card.querySelector('.btn-report-export');
      if (btnExport) {
        btnExport.addEventListener('click', () => {
          openSessionExportModal(s.id, s.quiz_title, s.grade_level, s.subject_name, s.class_name);
        });
      }

      // 3. Törlés jóváhagyó modal megnyitása (kizárólag lezárt dolgozathoz)
      const btnDelete = card.querySelector('.btn-report-delete');
      if (btnDelete && s.status !== 'ACTIVE') {
        btnDelete.addEventListener('click', () => {
          pendingDeleteSessionId = s.id;
          const targetEl = document.getElementById('delete-session-title');
          if (targetEl) targetEl.textContent = `${s.quiz_title} (${s.subject_name} ${s.grade_level}. évf. ${s.class_name || ''})`;
          openModal('modal-confirm-delete-session');
        });
      }

      reportsCardsContainer.appendChild(card);
    });
  }

  if (inputSearchReports) {
    inputSearchReports.addEventListener('input', filterAndRenderReports);
  }

  if (selectFilterReportsClass) {
    selectFilterReportsClass.addEventListener('change', filterAndRenderReports);
  }

  if (btnRefreshReports) {
    btnRefreshReports.addEventListener('click', loadReports);
  }

  /**
   * Fülváltás kezelése
   */
  navTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabId = btn.dataset.tab;
      switchTab(tabId);
    });
  });

  const btnOpenRosterManager = document.getElementById('btn-open-roster-manager');
  if (btnOpenRosterManager) {
    btnOpenRosterManager.addEventListener('click', () => {
      switchTab('tab-roster');
      loadRosterClasses();
    });
  }

  const btnRosterBreadcrumbBack = document.getElementById('btn-roster-breadcrumb-back');
  const btnRosterBackUp = document.getElementById('btn-roster-back-up');
  if (btnRosterBreadcrumbBack) {
    btnRosterBreadcrumbBack.addEventListener('click', () => {
      switchTab('tab-backup');
    });
  }
  if (btnRosterBackUp) {
    btnRosterBackUp.addEventListener('click', () => {
      switchTab('tab-backup');
    });
  }

  function switchTab(tabId) {
    currentTab = tabId;
    navTabBtns.forEach(b => {
      const isTargetTab = (tabId === 'tab-roster' && b.dataset.tab === 'tab-backup') || (b.dataset.tab === tabId);
      b.classList.toggle('active', isTargetTab);
    });
    tabContents.forEach(c => {
      c.style.display = c.id === tabId ? 'block' : 'none';
    });

    if (tabId === 'tab-reports') {
      loadReports();
    }
    if (tabId === 'tab-backup') {
      loadSettings();
    }
  }

  // ==========================================================================
  // BEÁLLÍTÁSOK ÉS BIZTONSÁGI MENTÉS KEZELÉSE
  // ==========================================================================

  let pendingRestoreFile = null;
  let currentClassroomSettings = null;

  async function loadSettings() {
    try {
      const res = await fetch('/api/admin/settings');
      if (!res.ok) return;
      const data = await res.json();
      if (!data.success || !data.settings) return;

      const { grade_thresholds, classroom_settings } = data.settings;
      currentClassroomSettings = classroom_settings;

      const t5Input = document.getElementById('threshold-input-5');
      const t4Input = document.getElementById('threshold-input-4');
      const t3Input = document.getElementById('threshold-input-3');
      const t2Input = document.getElementById('threshold-input-2');

      if (t5Input && grade_thresholds) t5Input.value = grade_thresholds[5] ?? 90;
      if (t4Input && grade_thresholds) t4Input.value = grade_thresholds[4] ?? 75;
      if (t3Input && grade_thresholds) t3Input.value = grade_thresholds[3] ?? 55;
      if (t2Input && grade_thresholds) t2Input.value = grade_thresholds[2] ?? 30;

      updateThresholdLabels();

      if (classroom_settings) {
        const anon = document.getElementById('setting-anonym-mode');
        const shuf = document.getElementById('setting-shuffle-questions');
        const shufOpt = document.getElementById('setting-shuffle-options');
        const hide = document.getElementById('setting-hide-feedback');

        if (anon) anon.checked = Boolean(classroom_settings.anonym_mode_default);
        if (shuf) shuf.checked = Boolean(classroom_settings.shuffle_questions);
        if (shufOpt) shufOpt.checked = Boolean(classroom_settings.shuffle_options);
        if (hide) hide.checked = Boolean(classroom_settings.hide_immediate_feedback);
        if (startShowFeedback && !startShowFeedbackDirty && classroom_settings.hide_immediate_feedback !== undefined) {
          startShowFeedback.checked = !Boolean(classroom_settings.hide_immediate_feedback);
        }

        isMatrixAnonymous = Boolean(classroom_settings.anonym_mode_default);
        if (lastMatrixData) renderMatrix(lastMatrixData);
      }

      // Diagnosztikai állapot betöltése
      await loadDiagnosticsStatus();
    } catch (err) {
      console.error('Hiba a beállítások betöltésekor:', err);
    }
  }

  async function loadDiagnosticsStatus() {
    try {
      const res = await fetch('/api/admin/diagnostics/status');
      if (!res.ok) return;
      const data = await res.json();
      if (!data.success || !data.status) return;

      const s = data.status;
      const badge = document.getElementById('diagnostics-status-badge');
      const runIdEl = document.getElementById('diag-run-id');
      const startedAtEl = document.getElementById('diag-started-at');
      const statusCodeEl = document.getElementById('diag-status-code');
      const totalEventsEl = document.getElementById('diag-total-events');
      const droppedEventsEl = document.getElementById('diag-dropped-events');
      const uncertainEventsEl = document.getElementById('diag-uncertain-events');
      const rejectedEventsEl = document.getElementById('diag-rejected-events');
      const diskSizeEl = document.getElementById('diag-disk-size');
      const btnDownload = document.getElementById('btn-download-diagnostics');

      if (runIdEl) runIdEl.textContent = s.runId ? s.runId.slice(0, 8) : '-';
      if (startedAtEl) {
        startedAtEl.textContent = s.startedAt ? new Date(s.startedAt).toLocaleTimeString('hu-HU') : '-';
      }
      if (statusCodeEl) statusCodeEl.textContent = s.statusCode || '-';
      if (totalEventsEl) totalEventsEl.textContent = String(s.totalWritten || 0);
      if (droppedEventsEl) droppedEventsEl.textContent = String(s.droppedEventsCount || 0);
      if (uncertainEventsEl) uncertainEventsEl.textContent = String(s.uncertainEventsCount || 0);
      if (rejectedEventsEl) rejectedEventsEl.textContent = String(s.rejectedBatchEventsCount || 0);
      if (diskSizeEl) {
        const kb = Math.round((s.diskSizeBytes || 0) / 1024);
        diskSizeEl.textContent = `${kb} KB`;
      }

      if (badge) {
        if (!s.enabled) {
          badge.textContent = 'Kikapcsolva';
          badge.style.backgroundColor = 'var(--surface-variant, #e7e0ec)';
          badge.style.color = 'var(--text-muted, #79747e)';
        } else if (s.configurationError) {
          badge.textContent = 'Konfigurációs hiba';
          badge.style.backgroundColor = 'var(--danger-bg, #fef2f2)';
          badge.style.color = 'var(--danger, #b91c1c)';
        } else if (s.isDegraded) {
          badge.textContent = `Korlátozott (${s.statusCode || 'HIBA'})`;
          badge.style.backgroundColor = 'var(--danger-bg, #fef2f2)';
          badge.style.color = 'var(--danger, #b91c1c)';
        } else {
          badge.textContent = 'Bekapcsolva (Aktív)';
          badge.style.backgroundColor = '#ecfdf5';
          badge.style.color = '#047857';
        }
      }

      if (btnDownload) {
        if (!s.exportAvailable) {
          btnDownload.classList.add('disabled');
          btnDownload.style.pointerEvents = 'none';
          btnDownload.style.opacity = '0.5';
        } else {
          btnDownload.classList.remove('disabled');
          btnDownload.style.pointerEvents = 'auto';
          btnDownload.style.opacity = '1';
        }
      }
    } catch (err) {
      console.warn('Nem sikerült lekérni a diagnosztikai állapotot:', err);
    }
  }

  function updateThresholdLabels() {
    const t5 = parseInt(document.getElementById('threshold-input-5')?.value, 10) || 90;
    const t4 = parseInt(document.getElementById('threshold-input-4')?.value, 10) || 75;
    const t3 = parseInt(document.getElementById('threshold-input-3')?.value, 10) || 55;
    const t2 = parseInt(document.getElementById('threshold-input-2')?.value, 10) || 30;

    const desc5 = document.getElementById('threshold-desc-5');
    const desc4 = document.getElementById('threshold-desc-4');
    const desc3 = document.getElementById('threshold-desc-3');
    const desc2 = document.getElementById('threshold-desc-2');
    const desc1 = document.getElementById('threshold-desc-1');

    if (desc5) desc5.textContent = `${t5}% – 100%`;
    if (desc4) desc4.textContent = `${t4}% – ${Math.max(t4, t5 - 1)}%`;
    if (desc3) desc3.textContent = `${t3}% – ${Math.max(t3, t4 - 1)}%`;
    if (desc2) desc2.textContent = `${t2}% – ${Math.max(t2, t3 - 1)}%`;
    if (desc1) desc1.textContent = `0% – ${Math.max(0, t2 - 1)}%`;
  }

  function showSettingsToast(msg) {
    const toast = document.getElementById('settings-toast');
    const toastMsg = document.getElementById('settings-toast-message');
    if (toast && toastMsg) {
      toastMsg.textContent = msg;
      toast.style.display = 'flex';
      setTimeout(() => {
        toast.style.display = 'none';
      }, 4000);
    } else {
      showToast(msg, 'success');
    }
  }

  async function saveSettings() {
    const t5 = parseInt(document.getElementById('threshold-input-5')?.value, 10);
    const t4 = parseInt(document.getElementById('threshold-input-4')?.value, 10);
    const t3 = parseInt(document.getElementById('threshold-input-3')?.value, 10);
    const t2 = parseInt(document.getElementById('threshold-input-2')?.value, 10);

    if (isNaN(t2) || isNaN(t3) || isNaN(t4) || isNaN(t5)) {
      showAdminAlert('⚠️ Érvénytelen ponthatárok', 'Kérjük, minden érdemjegyhez adj meg érvényes százalékos alsó határt!');
      return;
    }

    if (t2 <= 0 || t2 >= t3 || t3 >= t4 || t4 >= t5 || t5 > 100) {
      showAdminAlert('⚠️ Helytelen ponthatár-sorrend', 'A ponthatároknak szigorúan növekvő sorrendben kell lenniük:\n0 < 2-es < 3-as < 4-es < 5-ös <= 100%!');
      return;
    }

    const payload = {
      grade_thresholds: { 2: t2, 3: t3, 4: t4, 5: t5 },
      classroom_settings: {
        anonym_mode_default: Boolean(document.getElementById('setting-anonym-mode')?.checked),
        shuffle_questions: Boolean(document.getElementById('setting-shuffle-questions')?.checked),
        shuffle_options: Boolean(document.getElementById('setting-shuffle-options')?.checked),
        hide_immediate_feedback: Boolean(document.getElementById('setting-hide-feedback')?.checked)
      }
    };

    try {
      const btnSave = document.getElementById('btn-save-settings');
      if (btnSave) btnSave.disabled = true;

      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (res.ok && data.success) {
        showSettingsToast('A beállítások sikeresen mentve a helyi gép profiljában!');
      } else {
        showAdminAlert('⚠️ Mentési hiba', data.error || 'Nem sikerült elmenteni a beállításokat.');
      }
    } catch (err) {
      console.error('Hiba a beállítások mentésekor:', err);
      showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült elérni a szervert a mentéshez.');
    } finally {
      const btnSave = document.getElementById('btn-save-settings');
      if (btnSave) btnSave.disabled = false;
    }
  }

  async function executeResetSettings() {
    closeModal('modal-confirm-reset-settings');
    try {
      const res = await fetch('/api/admin/settings/reset', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        await loadSettings();
        showSettingsToast('A gyári alapértékek sikeresen visszaállítva!');
      } else {
        showAdminAlert('⚠️ Visszaállítási hiba', data.error || 'Nem sikerült visszaállítani az alapértékeket.');
      }
    } catch (err) {
      console.error('Hiba a beállítások alaphelyzetbe állításakor:', err);
      showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült elérni a szervert a visszaállításhoz.');
    }
  }

  let settingsHandlersInitialized = false;
  function initSettingsHandlers() {
    if (settingsHandlersInitialized) return;
    settingsHandlersInitialized = true;
    // Ponthatár élő szövegfrissítés
    ['threshold-input-5', 'threshold-input-4', 'threshold-input-3', 'threshold-input-2'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', updateThresholdLabels);
      }
    });

    // Mentés gomb
    const btnSave = document.getElementById('btn-save-settings');
    if (btnSave) {
      btnSave.addEventListener('click', saveSettings);
    }

    // Diagnosztikai állapot frissítése gomb
    const btnRefreshDiag = document.getElementById('btn-refresh-diagnostics');
    if (btnRefreshDiag) {
      btnRefreshDiag.addEventListener('click', () => {
        loadDiagnosticsStatus();
        showSettingsToast('Diagnosztikai állapot frissítve!');
      });
    }

    // Diagnosztikai eseménynapló letöltése (részleges/rövidített export egyértelmű jelzésével)
    const btnDownloadDiag = document.getElementById('btn-download-diagnostics');
    if (btnDownloadDiag) {
      btnDownloadDiag.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          const res = await fetch('/api/admin/diagnostics/export', { cache: 'no-store' });
          if (!res.ok) {
            let errText = 'Nem sikerült letölteni a diagnosztikai naplót.';
            try {
              const errData = await res.json();
              if (errData && errData.error) errText = errData.error;
            } catch {}
            showAdminAlert('⚠️ Exportálási hiba', errText);
            return;
          }

          const isTruncated = res.headers.get('X-Diagnostics-Export-Truncated') === 'true';
          const disposition = res.headers.get('Content-Disposition') || '';
          const nameMatch = disposition.match(/filename="([^"]+)"/);
          const fileName = nameMatch ? nameMatch[1] : 'okoskodo_diagnostics.jsonl';

          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);

          if (isTruncated) {
            showAdminAlert(
              '⚠️ Részleges diagnosztikai export',
              'Az eseménynapló mérete meghaladta az exportálási méretkorlátot, ezért a letöltött fájl csak részleges tartalmat tartalmaz (teljes sor határán lezárva).'
            );
          } else {
            showSettingsToast('Diagnosztikai eseménynapló sikeresen letöltve!');
          }
        } catch (err) {
          console.error('Hiba a diagnosztikai export letöltésekor:', err);
          showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült letölteni a diagnosztikai naplót.');
        }
      });
    }

    // Alapértelmezések visszaállítása gomb (modal megnyitása)
    const btnReset = document.getElementById('btn-reset-settings');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        openModal('modal-confirm-reset-settings');
      });
    }

    // Alapértelmezések véglegesítése a modálban
    const btnExecuteReset = document.getElementById('btn-execute-reset-settings');
    if (btnExecuteReset) {
      btnExecuteReset.addEventListener('click', executeResetSettings);
    }

    // Mentésfájl kiválasztása gomb
    const btnTriggerRestore = document.getElementById('btn-trigger-restore');
    const inputRestore = document.getElementById('input-restore-backup');
    if (btnTriggerRestore && inputRestore) {
      btnTriggerRestore.addEventListener('click', () => {
        inputRestore.value = '';
        inputRestore.click();
      });

      inputRestore.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;

        pendingRestoreFile = file;
        const nameEl = document.getElementById('restore-file-display-name');
        const sizeEl = document.getElementById('restore-file-display-size');
        if (nameEl) nameEl.textContent = file.name;
        if (sizeEl) sizeEl.textContent = `Fájlméret: ${(file.size / (1024 * 1024)).toFixed(2)} MB`;

        openModal('modal-confirm-restore');
      });
    }

    // Visszaállítás megerősítése
    const btnExecuteRestore = document.getElementById('btn-execute-restore');
    if (btnExecuteRestore) {
      btnExecuteRestore.addEventListener('click', async () => {
        if (!pendingRestoreFile) return;

        const originalHtml = btnExecuteRestore.innerHTML;
        btnExecuteRestore.disabled = true;
        btnExecuteRestore.innerHTML = `
          <span class="material-symbols-outlined spin">sync</span>
          <span>Visszaállítás folyamatban...</span>
        `;

        try {
          const formData = new FormData();
          formData.append('backupFile', pendingRestoreFile);

          const res = await fetch('/api/admin/restore', {
            method: 'POST',
            body: formData
          });

          const data = await res.json();
          if (res.ok && data.success) {
            closeModal('modal-confirm-restore');
            showToast('A rendszermentés sikeresen visszaállítva! Az oldal 2 másodperc múlva frissül...', 'success');
            setTimeout(() => {
              window.location.reload();
            }, 1800);
          } else {
            showAdminAlert('⚠️ Visszaállítási hiba', data.error || 'A mentés visszaállítása sikertelen volt!');
            btnExecuteRestore.disabled = false;
            btnExecuteRestore.innerHTML = originalHtml;
          }
        } catch (err) {
          console.error('Hiba a visszaállítás során:', err);
          showAdminAlert('⚠️ Hálózati hiba', 'Nem sikerült feltölteni a mentésfájlt a szerverre.');
          btnExecuteRestore.disabled = false;
          btnExecuteRestore.innerHTML = originalHtml;
        }
      });
    }
  }

  // Mátrix felső vízszintes görgetősávjának szinkronizálása az alsóval
  let isSyncingMatrixScroll = false;
  function syncMatrixTopScrollbar() {
    const topBar = document.getElementById('matrix-top-scrollbar');
    const topInner = document.getElementById('matrix-top-scrollbar-inner');
    const scrollWrap = document.getElementById('matrix-scroll-wrap');
    const matrixTable = document.getElementById('matrix-table');
    if (!topBar || !topInner || !scrollWrap || !matrixTable) return;

    const tableWidth = matrixTable.scrollWidth || scrollWrap.scrollWidth;
    const hasOverflow = scrollWrap.scrollWidth > scrollWrap.clientWidth + 1;
    topInner.style.width = `${tableWidth}px`;
    topBar.classList.toggle('is-visible', hasOverflow);
    if (hasOverflow) {
      topBar.scrollLeft = scrollWrap.scrollLeft;
    }
  }

  function setupMatrixTopScrollbar() {
    const topBar = document.getElementById('matrix-top-scrollbar');
    const scrollWrap = document.getElementById('matrix-scroll-wrap');
    if (!topBar || !scrollWrap) return;

    topBar.addEventListener('scroll', () => {
      if (isSyncingMatrixScroll) return;
      isSyncingMatrixScroll = true;
      scrollWrap.scrollLeft = topBar.scrollLeft;
      isSyncingMatrixScroll = false;
    });

    scrollWrap.addEventListener('scroll', () => {
      if (isSyncingMatrixScroll) return;
      isSyncingMatrixScroll = true;
      topBar.scrollLeft = scrollWrap.scrollLeft;
      isSyncingMatrixScroll = false;
    });

    window.addEventListener('resize', syncMatrixTopScrollbar);
  }

  setupMatrixTopScrollbar();

  // Kérdésrészletező modal Előre / Vissza gombjai és billentyűzet-navigációja
  const btnQdPrevGlobal = document.getElementById('btn-qd-prev');
  const btnQdNextGlobal = document.getElementById('btn-qd-next');
  if (btnQdPrevGlobal) btnQdPrevGlobal.addEventListener('click', () => navigateQuestionDetail(-1));
  if (btnQdNextGlobal) btnQdNextGlobal.addEventListener('click', () => navigateQuestionDetail(1));

  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const qdModal = document.getElementById('modal-question-detail');
    if (!qdModal || !qdModal.classList.contains('active')) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      navigateQuestionDetail(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      navigateQuestionDetail(1);
    }
  });

  // Delegált modal-bezárás, toast-elrejtés és űrlap-submit védelem (inline handler kiváltása)
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      const modalId = closeBtn.getAttribute('data-close-modal');
      if (modalId === 'modal-confirm-finish') pendingFinishSessionId = null;
      if (modalId) closeModal(modalId);
      return;
    }
    const dismissBtn = e.target.closest('[data-dismiss-target]');
    if (dismissBtn) {
      const targetId = dismissBtn.getAttribute('data-dismiss-target');
      const targetEl = targetId ? document.getElementById(targetId) : null;
      if (targetEl) targetEl.style.display = 'none';
    }
  });

  ['form-login', 'form-quiz-editor', 'form-start-session'].forEach((formId) => {
    const formEl = document.getElementById(formId);
    if (formEl) {
      formEl.addEventListener('submit', (e) => e.preventDefault());
    }
  });

  // Futtatás indításkor
  document.addEventListener('DOMContentLoaded', init);

})();

