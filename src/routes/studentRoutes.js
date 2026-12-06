const express = require('express');
const config = require('../../config');
const rosterRepo = require('../db/rosterRepo');
const quizRepo = require('../db/quizRepo');
const sessionRepo = require('../db/sessionRepo');
const grader = require('../services/grader');
const db = require('../db/init');
const presenceService = require('../services/presenceService');
const diagnosticsService = require('../services/diagnostics');
const { getRepoErrorHttpStatus, sendServerError, sendRepoError } = require('./httpError');
const { broadcastMatrixUpdate, toUtcIsoTimestamp, scheduleMatrixUpdate } = require('./sessionHelpers');

const router = express.Router();

/* ==========================================================================
   5. DIÁK MŰVELETEK (STUDENT ACTIONS)
   ========================================================================== */

// Belépés dolgozatba (vagy Session Recovery)
router.post('/student/join', (req, res) => {
  req.routeLogged = 'student.join';
  try {
    const { session_id, student_id, student_name, pc_number, team_color, session_token } = req.body;
    const clientToken = session_token || req.headers['x-session-token'] || null;
    if (!session_id || !student_id || !student_name) {
      return res.status(400).json({ error: 'A dolgozat, a tanuló azonosítója és neve kötelező!' });
    }

    const joinResult = sessionRepo.joinSession({
      session_id,
      student_id,
      student_name,
      pc_number: pc_number ? parseInt(pc_number, 10) : null,
      team_color: team_color || null,
      session_token: clientToken,
      enforceClassRestriction: true
    });

    // Értesítés a tanári mátrixnak új csatlakozóról és a diákoknak a foglalt névről
    const io = req.app.get('io');
    if (io) {
      const matrixData = sessionRepo.getLiveMatrixData(session_id);
      io.to(`session_${session_id}_teacher`).emit('matrix:updated', matrixData);
      io.emit('badges:changed');

      // Diák osztályának kinyerése a valós idejű jelenlét frissítéséhez
      const student = rosterRepo.getStudentById(student_id);
      if (student && student.class_name) {
        io.emit('students:occupied_updated', {
          className: student.class_name,
          occupiedStudentIds: presenceService.getOccupiedStudentIds(student.class_name)
        });
      }
    }

    const joinedSession = sessionRepo.getSessionById(session_id);
    const isOpenNavJoinMasked = Boolean(
      joinedSession && joinedSession.mode === 'OPEN_NAVIGATION' &&
      (joinedSession.show_feedback_on_end === 0 || (joinResult.participant && joinResult.participant.is_finished === 0))
    );
    const isTpJoinMasked = Boolean(
      joinedSession && joinedSession.mode === 'TEACHER_PACED' &&
      joinedSession.status === 'ACTIVE' && joinedSession.show_feedback_on_end === 0
    );
    const safeJoinAnswers = isOpenNavJoinMasked
      ? []
      : (isTpJoinMasked
        ? (Array.isArray(joinResult.answers)
          ? joinResult.answers.map(a => ({
            question_id: a.question_id,
            submitted_answer: a.submitted_answer
          }))
          : [])
        : joinResult.answers);

    res.json({
      success: true,
      diagnosticsEnabled: config.diagnosticsEnabled,
      isRecovery: joinResult.isRecovery,
      token: joinResult.participant.session_token,
      participant: joinResult.participant,
      answers: safeJoinAnswers
    });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Diák felület adatainak lekérése (SZIGORÚAN correct_answer és explanation NÉLKÜL!)
router.get('/student/session-data', (req, res) => {
  req.routeLogged = 'student.session_data';
  try {
    const token = req.headers['x-session-token'] || req.query.token;
    if (!token) {
      return res.status(401).json({ error: 'Munkamenet token hiányzik!' });
    }

    const participant = sessionRepo.getParticipantByToken(token);
    if (!participant) {
      return res.status(404).json({ error: 'Érvénytelen vagy lejárt munkamenet!' });
    }

    // Kvíz adatok beolvasása: elsősorban a rögzített snapshotból (Report 15 / 2. fejezet), fallbackként az élő kvízből
    let quiz = null;
    let fullSnapshotQuestions = [];
    if (participant.quiz_snapshot_json) {
      try {
        const snap = JSON.parse(participant.quiz_snapshot_json);
        if (snap && Array.isArray(snap.questions) && snap.questions.length > 0) {
          fullSnapshotQuestions = snap.questions;
          // Diák nézet a snapshotból: helyes válasz és magyarázat kitakarása a dolgozatírás közben
          quiz = {
            id: snap.id || participant.quiz_id,
            title: snap.title || participant.quiz_title,
            total_points: snap.total_points || 0,
            questions: snap.questions.map(q => {
              const qOpts = Array.isArray(q.options) ? q.options : [];
              return {
                id: q.id,
                quiz_id: q.quiz_id,
                question_order: q.question_order,
                question_type: q.question_type,
                question_text: q.question_text,
                instructions: q.instructions || '',
                image_path: q.image_path || null,
                options: qOpts,
                allow_multiple: grader.isMultipleChoiceCorrectAnswer(q.question_type, q.correct_answer, qOpts),
                points: Number(q.points) || 1.0
              };
            })
          };
        }
      } catch {
        quiz = null;
      }
    }

    if (!quiz) {
      // Történeti dolgozat esetén a sablon akkor is feloldható a diáknak, ha már törölve van a feladattárból (Report 18 / 3. pont)
      quiz = quizRepo.getQuizById(participant.quiz_id, true, true);
    }

    if (!quiz) {
      quiz = {
        id: participant.quiz_id,
        title: participant.quiz_title || 'Dolgozat',
        total_points: Number(participant.max_points) || 0,
        questions: []
      };
    }

    // Kérdések sorrendezése a résztvevő egyedi question_order_json-ja szerint
    let questionOrder = [];
    try {
      questionOrder = JSON.parse(participant.question_order_json || '[]');
    } catch {
      questionOrder = [];
    }

    let orderedQuestions = quiz.questions;
    if (questionOrder.length > 0) {
      const qMap = new Map(quiz.questions.map(q => [q.id, q]));
      orderedQuestions = questionOrder.map(id => qMap.get(id)).filter(Boolean);
    }

    // ABCD válaszok opcionális determinisztikus keverése (shuffle_options) – oldalfrissítéskor és visszalépéskor is stabil sorrend
    if (participant.shuffle_options === 1) {
      const hashSeed = (str) => {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < str.length; i++) {
          h ^= str.charCodeAt(i);
          h = Math.imul(h, 16777619) >>> 0;
        }
        return (h >>> 0) || 1;
      };
      const shuffleDeterministic = (arr, seedStr) => {
        const shuffled = [...arr];
        let state = hashSeed(seedStr);
        const nextRand = () => {
          state = (state + 0x6D2B79F5) >>> 0;
          let t = Math.imul(state ^ (state >>> 15), 1 | state);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(nextRand() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled;
      };

      orderedQuestions = orderedQuestions.map(q => {
        if (q.question_type === 'ABCD' && Array.isArray(q.options)) {
          return {
            ...q,
            options: shuffleDeterministic(q.options, `${participant.session_id}:${participant.id}:${q.id}`)
          };
        }
        return q;
      });
    }

    const isTeacherPaced = participant.mode === 'TEACHER_PACED';
    const isOpenNav = participant.mode === 'OPEN_NAVIGATION';

    // Open Navigation: ha a résztvevő határideje már lejárt, a lekérés pillanatában automatikusan véglegesítjük a piszkozatait
    if (isOpenNav && participant.session_status === 'ACTIVE' && participant.is_finished === 0 && participant.deadline_at) {
      const deadlineMs = new Date(participant.deadline_at).getTime();
      if (!Number.isNaN(deadlineMs) && Date.now() >= deadlineMs) {
        try {
          const finRes = sessionRepo.finalizeOpenNavigationParticipant(participant.id);
          participant.is_finished = 1;
          if (finRes && finRes.participant && finRes.participant.finished_at) {
            participant.finished_at = finRes.participant.finished_at;
          }
          try {
            const io = req.app.get('io');
            if (io) broadcastMatrixUpdate(io, participant.session_id);
          } catch (matErr) {
            console.warn('Mátrix-frissítési figyelmeztetés lejárati véglegesítés után:', matErr.message);
          }
        } catch (finErr) {
          console.error('Hiba az Open Navigation automatikus lejárati véglegesítésekor:', finErr.message);
          return res.status(500).json({
            error: 'A határidő lejártakor a válaszok véglegesítése átmenetileg sikertelen volt. Kérlek, próbáld újra!',
            code: 'AUTO_FINALIZE_FAILED'
          });
        }
      }
    }

    const isActiveOpenNav = isOpenNav && participant.session_status === 'ACTIVE' && participant.is_finished === 0;
    const hideOpenNavEval = isOpenNav && (isActiveOpenNav || participant.show_feedback_on_end === 0);

    const rawTpIdx = Number(participant.current_question_index) || 0;
    const isTpReviewPhase = isTeacherPaced && participant.session_status === 'ACTIVE' && orderedQuestions.length > 0 && rawTpIdx >= orderedQuestions.length;
    const isActiveTeacherPaced = isTeacherPaced && participant.session_status === 'ACTIVE' && !isTpReviewPhase;
    const activeIdx = orderedQuestions.length > 0
      ? Math.max(0, Math.min(orderedQuestions.length - 1, rawTpIdx))
      : 0;
    const hideActiveTpFeedback = isActiveTeacherPaced && participant.show_feedback_on_end === 0;
    const hideResults = hideActiveTpFeedback || hideOpenNavEval;

    // Tanuló pontszámának és jegyének kalkulációja
    const pointsRow = db.prepare('SELECT COALESCE(SUM(points_earned), 0.0) AS total_points FROM answers WHERE participant_id = ?').get(participant.id);
    const totalPoints = pointsRow ? Number(pointsRow.total_points.toFixed(2)) : 0;
    const totalMax = (participant.max_points !== null && participant.max_points !== undefined && Number(participant.max_points) > 0)
      ? Number(participant.max_points)
      : (quiz.total_points || 0);
    const percentage = totalMax > 0 ? Math.round((totalPoints / totalMax) * 100) : 0;
    const thresholds = grader.parseGradeThresholds(participant.grade_thresholds_json);
    const grade = grader.calculateGrade(percentage, thresholds);
    const gradeText = grader.getGradeText(grade);

    // Megoldókulcs térkép előkészítése (csak jogosult ágakban használjuk; ABCD esetén az eredeti opciólistán feloldva, keverésbiztosan)
    const buildCorrectMap = () => {
      if (fullSnapshotQuestions.length > 0) {
        return new Map(fullSnapshotQuestions.map(q => {
          const origOpts = Array.isArray(q.options) ? q.options : (() => { try { return JSON.parse(q.options_json || '[]'); } catch { return []; } })();
          return [q.id, {
            ...q,
            correct_answer: grader.resolveAbcdDisplayAnswer(q.question_type, q.correct_answer, origOpts)
          }];
        }));
      }
      return new Map(
        db.prepare('SELECT id, question_type, options_json, correct_answer, explanation FROM questions WHERE quiz_id = ?').all(participant.quiz_id).map(r => {
          const origOpts = (() => { try { return JSON.parse(r.options_json || '[]'); } catch { return []; } })();
          return [r.id, {
            ...r,
            correct_answer: grader.resolveAbcdDisplayAnswer(r.question_type, r.correct_answer, origOpts)
          }];
        })
      );
    };

    // Tanuló leadott válaszai az értékeléshez és áttekintéshez
    // Teacher Paced lezárása vagy a kérdéskör befejezése (review_phase) után mindkét visszajelzés-állásban megjelenhet a személyes értékelőlap és a megoldások
    const showSolutions = (isTeacherPaced && (participant.session_status === 'FINISHED' || isTpReviewPhase))
      || ((participant.is_finished === 1 || participant.session_status === 'FINISHED') && participant.show_feedback_on_end !== 0);

    let answers = [];
    let drafts = [];
    let currentQuestion = null;
    let currentAnswer = null;
    let exposedQuestions = [];

    if (isActiveOpenNav) {
      drafts = sessionRepo.getParticipantDrafts(participant.id);
      answers = [];
      exposedQuestions = orderedQuestions;
    } else if (isOpenNav && participant.show_feedback_on_end === 0) {
      // Kikapcsolt visszajelzésnél beadás után kizárólag beadási nyugta (pontszám, helyesség, megoldás nélkül)
      answers = [];
      exposedQuestions = orderedQuestions;
    } else if (isActiveTeacherPaced) {
      currentQuestion = orderedQuestions[activeIdx] || null;
      if (currentQuestion) {
        const rawCurrentAnswer = db.prepare(`
          SELECT question_id, submitted_answer, is_correct, points_earned, eval_status
          FROM answers
          WHERE participant_id = ? AND question_id = ?
        `).get(participant.id, currentQuestion.id);

        if (rawCurrentAnswer) {
          if (hideActiveTpFeedback) {
            currentAnswer = {
              question_id: rawCurrentAnswer.question_id,
              submitted_answer: rawCurrentAnswer.submitted_answer
            };
          } else {
            const correctMap = buildCorrectMap();
            const sol = correctMap.get(currentQuestion.id);
            currentAnswer = {
              ...rawCurrentAnswer,
              correct_answer: sol ? sol.correct_answer : null,
              explanation: sol ? sol.explanation : null
            };
            if (sol) {
              currentQuestion = {
                ...currentQuestion,
                correct_answer: sol.correct_answer,
                explanation: sol.explanation
              };
            }
          }
          answers = [currentAnswer];
        }
        exposedQuestions = [currentQuestion];
      }
    } else if (showSolutions) {
      const rawAnswers = db.prepare(`
        SELECT question_id, submitted_answer, is_correct, points_earned, eval_status
        FROM answers
        WHERE participant_id = ?
      `).all(participant.id);

      const correctMap = buildCorrectMap();

      answers = rawAnswers.map(a => {
        const sol = correctMap.get(a.question_id);
        return {
          ...a,
          correct_answer: sol ? sol.correct_answer : null,
          explanation: sol ? sol.explanation : null
        };
      });

      orderedQuestions = orderedQuestions.map(q => {
        const sol = correctMap.get(q.id);
        return sol ? { ...q, correct_answer: sol.correct_answer, explanation: sol.explanation } : q;
      });
      const isRaceStarted = participant.mode === 'SPACE_RACE' ? (participant.current_question_index >= 1) : true;
      exposedQuestions = isRaceStarted ? orderedQuestions : [];
    } else {
      answers = db.prepare(`
        SELECT question_id, submitted_answer, is_correct, points_earned, eval_status
        FROM answers
        WHERE participant_id = ?
      `).all(participant.id);
      const isRaceStarted = participant.mode === 'SPACE_RACE' ? (participant.current_question_index >= 1) : true;
      exposedQuestions = isRaceStarted ? orderedQuestions : [];
    }

    const isRaceStarted = participant.mode === 'SPACE_RACE' ? (participant.current_question_index >= 1) : true;

    res.json({
      diagnosticsEnabled: config.diagnosticsEnabled,
      session: {
        id: participant.session_id,
        subject_name: participant.subject_name,
        grade_level: participant.grade_level,
        class_name: participant.session_class_name,
        quiz_title: participant.quiz_title,
        mode: participant.mode,
        grade_thresholds_json: participant.grade_thresholds_json,
        current_question_index: isTpReviewPhase ? orderedQuestions.length : activeIdx,
        total_questions: orderedQuestions.length,
        review_phase: isTpReviewPhase
      },
      participant: {
        id: participant.id,
        session_id: participant.session_id,
        student_name: participant.student_name,
        pc_number: participant.pc_number,
        team_color: participant.team_color,
        is_finished: participant.is_finished,
        deadline_at: participant.deadline_at,
        time_limit_min: participant.time_limit_min,
        joined_at: toUtcIsoTimestamp(participant.joined_at) || participant.joined_at,
        finished_at: toUtcIsoTimestamp(participant.finished_at),
        session_status: participant.session_status,
        session_mode: participant.mode,
        is_race_started: isRaceStarted,
        show_feedback_on_end: participant.show_feedback_on_end
      },
      quiz: {
        id: quiz.id,
        title: quiz.title,
        questions: exposedQuestions,
        total_points: quiz.total_points
      },
      currentQuestionIndex: activeIdx,
      totalQuestions: orderedQuestions.length,
      currentQuestion: isActiveTeacherPaced ? currentQuestion : null,
      currentAnswer: isActiveTeacherPaced ? currentAnswer : null,
      drafts: isActiveOpenNav ? drafts : [],
      results: hideResults ? null : {
        total_points: totalPoints,
        max_points: totalMax,
        percentage,
        grade,
        grade_text: gradeText
      },
      answers
    });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Válasz beküldése
router.post('/student/submit-answer', (req, res) => {
  req.routeLogged = 'student.submit_answer';
  const opId = req.headers['x-operation-id'];

  diagnosticsService.logEvent({
    source: 'server',
    event: 'answer.received',
    requestId: req.requestId,
    operationId: opId,
    route: 'student.submit_answer'
  });

  try {
    const token = req.body.session_token || req.headers['x-session-token'];
    const { question_id, submitted_answer, time_spent_sec } = req.body;

    if (!token) {
      diagnosticsService.logEvent({
        source: 'server',
        event: 'answer.rejected',
        requestId: req.requestId,
        operationId: opId,
        reasonCode: 'TOKEN_MISSING',
        httpStatus: 401
      });
      return res.status(401).json({ error: 'Munkamenet token hiányzik!' });
    }
    if (!question_id) {
      diagnosticsService.logEvent({
        source: 'server',
        event: 'answer.rejected',
        requestId: req.requestId,
        operationId: opId,
        reasonCode: 'QUESTION_ID_MISSING',
        httpStatus: 400
      });
      return res.status(400).json({ error: 'A kérdés azonosítója hiányzik!' });
    }

    const participant = sessionRepo.getParticipantByToken(token);
    if (!participant) {
      diagnosticsService.logEvent({
        source: 'server',
        event: 'answer.rejected',
        requestId: req.requestId,
        operationId: opId,
        reasonCode: 'PARTICIPANT_UNKNOWN',
        httpStatus: 404
      });
      return res.status(404).json({ error: 'Érvénytelen munkamenet!' });
    }

    let submission;
    try {
      submission = sessionRepo.submitAnswer({
        participant_id: participant.id,
        question_id: Number(question_id),
        submitted_answer,
        time_spent_sec
      });
    } catch (persErr) {
      const businessRejectCodes = new Set(['SESSION_INACTIVE', 'DEADLINE_EXCEEDED', 'RACE_NOT_STARTED', 'PARTICIPANT_UNKNOWN', 'QUESTION_NOT_FOUND', 'QUESTION_NOT_ACTIVE']);
      const persHttpStatus = getRepoErrorHttpStatus(persErr);
      if (persErr && typeof persErr.code === 'string' && businessRejectCodes.has(persErr.code)) {
        diagnosticsService.logEvent({
          source: 'server',
          event: 'answer.rejected',
          requestId: req.requestId,
          operationId: opId,
          reasonCode: persErr.code,
          httpStatus: persHttpStatus
        });
      } else {
        diagnosticsService.logEvent({
          source: 'server',
          event: 'answer.failed',
          requestId: req.requestId,
          operationId: opId,
          reasonCode: 'PERSISTENCE_CALL_FAILED',
          httpStatus: persHttpStatus
        });
      }
      throw persErr;
    }

    const durationMs = req.startTimeHr ? Number((process.hrtime.bigint() - req.startTimeHr) / 1000000n) : undefined;
    diagnosticsService.logEvent({
      source: 'server',
      event: 'answer.persisted',
      requestId: req.requestId,
      operationId: opId,
      outcome: submission.alreadySubmitted ? 'duplicate' : 'saved',
      durationMs
    });

    try {
      // Értesítés a tanári mátrixnak valós időben (csak tanári szobába)
      const io = req.app.get('io');
      if (io) {
        broadcastMatrixUpdate(io, participant.session_id);
      }

      const session = sessionRepo.getSessionById(participant.session_id);
      const hideFeedback = session ? (session.show_feedback_on_end === 0) : false;

      let liveResults = null;
      if (!hideFeedback) {
        const pointsRow = db.prepare('SELECT COALESCE(SUM(points_earned), 0.0) AS total_points FROM answers WHERE participant_id = ?').get(participant.id);
        const totalPoints = pointsRow ? Number(pointsRow.total_points.toFixed(2)) : 0;
        let totalMax = (participant.max_points !== null && participant.max_points !== undefined && Number(participant.max_points) > 0)
          ? Number(participant.max_points)
          : 0;
        if (totalMax <= 0 && session && session.quiz_snapshot_json) {
          try {
            const snap = JSON.parse(session.quiz_snapshot_json);
            if (snap && Number(snap.total_points) > 0) totalMax = Number(snap.total_points);
          } catch {}
        }
        const percentage = totalMax > 0 ? Math.round((totalPoints / totalMax) * 100) : 0;
        const thresholds = grader.parseGradeThresholds((session && session.grade_thresholds_json) || participant.grade_thresholds_json);
        const grade = grader.calculateGrade(percentage, thresholds);
        const gradeText = grader.getGradeText(grade);
        liveResults = {
          total_points: totalPoints,
          max_points: totalMax,
          percentage,
          grade,
          grade_text: gradeText
        };
      }

      res.json({
        success: true,
        alreadySubmitted: submission.alreadySubmitted,
        submittedAnswer: submission.answer ? submission.answer.submitted_answer : null,
        eval_status: hideFeedback ? null : submission.answer.eval_status,
        is_correct: hideFeedback ? null : submission.answer.is_correct,
        points_earned: hideFeedback ? null : submission.answer.points_earned,
        isFinished: submission.isFinished,
        correctAnswer: hideFeedback ? null : submission.correctAnswer,
        explanation: hideFeedback ? null : submission.explanation,
        hideFeedback: hideFeedback,
        results: liveResults
      });
    } catch (afterErr) {
      diagnosticsService.logEvent({
        source: 'server',
        event: 'answer.failed',
        requestId: req.requestId,
        operationId: opId,
        reasonCode: 'AFTER_PERSISTENCE_FAILED',
        httpStatus: getRepoErrorHttpStatus(afterErr)
      });
      throw afterErr;
    }
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Open Navigation: Verziózott diák piszkozatválasz mentése (kiértékelés nélkül)
router.post('/student/save-draft', (req, res) => {
  req.routeLogged = 'student.save_draft';
  const opId = (req.body && typeof req.body.operation_id === 'string' && req.body.operation_id.length <= 64)
    ? req.body.operation_id
    : null;
  try {
    const token = (req.body && req.body.session_token) || req.headers['x-session-token'];
    const { question_id, draft_answer, base_version } = req.body || {};

    if (!token || typeof token !== 'string') {
      return res.status(401).json({ error: 'Munkamenet token hiányzik!', code: 'AUTH_TOKEN_MISSING' });
    }
    if (typeof question_id !== 'number' || !Number.isSafeInteger(question_id) || question_id <= 0) {
      return res.status(400).json({ error: 'A kérdés azonosítójának pozitív egész számnak kell lennie!', code: 'INVALID_QUESTION_ID' });
    }
    if (typeof base_version !== 'number' || !Number.isSafeInteger(base_version) || base_version < 0) {
      return res.status(400).json({ error: 'A base_version kötelező nem negatív egész szám!', code: 'INVALID_BASE_VERSION' });
    }
    if (typeof draft_answer !== 'string') {
      return res.status(400).json({ error: 'A piszkozatválasz csak szöveges érték lehet!', code: 'INVALID_DRAFT_ANSWER' });
    }

    const participant = sessionRepo.getParticipantByToken(token);
    if (!participant) {
      return res.status(404).json({ error: 'Érvénytelen munkamenet!', code: 'PARTICIPANT_UNKNOWN' });
    }

    const result = sessionRepo.saveDraftAnswer({
      participant_id: participant.id,
      question_id,
      draft_answer,
      base_version
    });

    const io = req.app.get('io');

    if (result.deadlineExceeded) {
      try {
        if (io) broadcastMatrixUpdate(io, participant.session_id);
      } catch (matErr) {
        console.warn('Mátrix-frissítési figyelmeztetés lejáratnál:', matErr.message);
      }
      return res.status(400).json({
        error: 'Lejárt a rendelkezésre álló időd! Az eddigi válaszaid automatikusan beadásra kerültek.',
        code: 'DEADLINE_EXCEEDED',
        autoFinalized: true,
        finished_at: toUtcIsoTimestamp(result.finished_at)
      });
    }

    if (result.conflict) {
      return res.status(409).json({
        success: false,
        conflict: true,
        code: 'DRAFT_VERSION_CONFLICT',
        error: 'A válasz közben egy újabb verzióval frissült.',
        question_id: result.question_id,
        currentVersion: result.currentVersion,
        currentAnswer: result.currentAnswer
      });
    }

    // Mátrix-értesítés hibája nem ronthatja el a már sikeresen mentett választ
    try {
      if (io) {
        scheduleMatrixUpdate(io, participant.session_id, 350, opId);
      }
    } catch (matErr) {
      console.warn('Mátrix-értesítési figyelmeztetés piszkozatmentés után:', matErr.message);
    }

    res.json({
      success: true,
      question_id: result.question_id,
      draft_answer: result.draft_answer,
      isEmpty: Boolean(result.isEmpty),
      version: result.version,
      savedCount: result.savedCount
    });
  } catch (err) {
    const clientErrorCodes = new Set([
      'INVALID_QUESTION_ID', 'INVALID_BASE_VERSION', 'INVALID_DRAFT_ANSWER',
      'DRAFT_ANSWER_TOO_LONG', 'INVALID_DRAFT_OPTION', 'PARTICIPANT_UNKNOWN',
      'INVALID_SESSION_MODE', 'SESSION_INACTIVE', 'PARTICIPANT_ALREADY_FINISHED',
      'QUESTION_NOT_FOUND'
    ]);
    if (err && err.code && clientErrorCodes.has(err.code)) {
      diagnosticsService.logEvent({
        source: 'server',
        event: 'draft.rejected',
        requestId: req.requestId,
        operationId: opId,
        reasonCode: err.code,
        httpStatus: 400
      });
      return res.status(400).json({ error: err.message, code: err.code });
    }
    diagnosticsService.logEvent({
      source: 'server',
      event: 'draft.failed',
      requestId: req.requestId,
      operationId: opId,
      reasonCode: 'DRAFT_PERSISTENCE_ERROR',
      httpStatus: 500
    });
    res.status(500).json({
      error: 'Szerverhiba történt a válasz mentése közben. Kérlek, próbáld újra!',
      code: 'DRAFT_PERSISTENCE_ERROR'
    });
  }
});

// Fókuszvesztés rögzítése (Report 14 / 21., 24.)
router.post('/student/focus-lost', (req, res) => {
  try {
    const token = req.body.session_token || req.headers['x-session-token'];
    if (!token) return res.status(401).json({ error: 'Token hiányzik!' });

    const participant = sessionRepo.getParticipantByToken(token);
    if (!participant) return res.status(404).json({ error: 'Érvénytelen munkamenet!' });

    // Ha a dolgozat már lezárult vagy a diák önállóan befejezte, nem növeljük tovább a számlálót
    if (participant.session_status === 'FINISHED' || participant.is_finished === 1) {
      return res.json({ success: true, count: participant.focus_lost_count, ignored: true });
    }

    const updated = sessionRepo.recordFocusLost(participant.id);

    // Értesítés kizárólag az adott dolgozat tanári szobájának
    const io = req.app.get('io');
    if (io) {
      io.to(`session_${participant.session_id}_teacher`).emit('participant:focus_lost', {
        sessionId: participant.session_id,
        participantId: participant.id,
        studentName: participant.student_name,
        focusLostCount: updated.focus_lost_count
      });
    }

    res.json({ success: true, count: updated.focus_lost_count });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Dolgozat manuális befejezése (Beküldés a végén)
router.post('/student/finish', (req, res) => {
  try {
    const token = req.body.session_token || req.headers['x-session-token'];
    if (!token) return res.status(401).json({ error: 'Token hiányzik!' });

    const participant = sessionRepo.getParticipantByToken(token);
    if (!participant) return res.status(404).json({ error: 'Érvénytelen munkamenet!' });

    const finished = sessionRepo.finishParticipant(participant.id);

    try {
      const io = req.app.get('io');
      if (io) {
        broadcastMatrixUpdate(io, participant.session_id);
      }
    } catch (matErr) {
      console.warn('Mátrix-értesítési figyelmeztetés beadás után:', matErr.message);
    }

    const finishedAtUtc = toUtcIsoTimestamp(finished ? finished.finished_at : null);
    const finishedPayload = finished ? { ...finished, finished_at: finishedAtUtc } : finished;

    res.json({
      success: true,
      participant: finishedPayload,
      receipt: {
        is_finished: 1,
        finished_at: finishedAtUtc,
        session_status: participant.session_status,
        session_mode: participant.session_mode || participant.mode || null,
        show_feedback_on_end: participant.show_feedback_on_end
      }
    });
  } catch (err) {
    const clientCodes = new Set(['TEACHER_PACED_FINISH_FORBIDDEN', 'SESSION_INACTIVE', 'PARTICIPANT_UNKNOWN', 'INVALID_SESSION_MODE']);
    if (err && err.code && clientCodes.has(err.code)) {
      return res.status(400).json({ error: err.message, code: err.code });
    }
    sendServerError(req, res, err, { context: 'Dolgozat befejezése', code: err && err.code ? err.code : undefined });
  }
});

module.exports = router;
