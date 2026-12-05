const express = require('express');
const { requireAdminAuth } = require('../middleware/auth');
const sessionRepo = require('../db/sessionRepo');
const db = require('../db/init');
const presenceService = require('../services/presenceService');
const { sendServerError, sendRepoError } = require('./httpError');
const { broadcastMatrixUpdate } = require('./sessionHelpers');

const router = express.Router();

/* ==========================================================================
   4. DOLGOZATOK (SESSIONS) ÉS ÉLŐ MÁTRIX
   ========================================================================== */

// Aktív dolgozatok lekérése a fejléc "Live Badges" számára
router.get('/sessions/active', (req, res) => {
  try {
    const activeSessions = sessionRepo.getActiveSessions();
    res.json(activeSessions);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Összes dolgozat lekérése (Eredmények / Reports archívumhoz)
router.get('/admin/sessions', requireAdminAuth, (req, res) => {
  try {
    const sessions = sessionRepo.getAllSessions();
    res.json(sessions);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Adott tantárgy és évfolyam aktív dolgozatának keresése (diák belépéshez)
router.get('/sessions/active-by-channel', (req, res) => {
  try {
    const { subjectId, gradeLevel, className } = req.query;
    if (!subjectId || !gradeLevel) {
      return res.status(400).json({ error: 'A subjectId és gradeLevel paraméter kötelező!' });
    }
    const session = sessionRepo.getActiveSessionByChannel(
      Number(subjectId),
      String(gradeLevel),
      className ? String(className).trim() : null
    );
    res.json(session || null);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Új dolgozat indítása (Admin)
router.post('/admin/sessions/start', requireAdminAuth, (req, res) => {
  req.routeLogged = 'admin.start_session';
  try {
    const session = sessionRepo.startSession(req.body);
    // Socket.io értesítés küldése KIZÁRÓLAG nyilvános metaadatokkal (Report 16 / 1.1 - megoldókulcs és pillanatkép-szivárgás ellen)
    const io = req.app.get('io');
    if (io) {
      const publicSession = {
        id: session.id,
        subject_id: session.subject_id,
        subject_name: session.subject_name,
        grade_level: session.grade_level,
        quiz_id: session.quiz_id,
        quiz_title: session.quiz_title,
        class_name: session.class_name,
        mode: session.mode,
        status: session.status,
        time_limit_min: session.time_limit_min,
        started_at: session.started_at
      };
      io.emit('session:started', publicSession);
      io.emit('badges:updated', sessionRepo.getActiveSessions());
    }
    res.json({ success: true, session });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Dolgozat befejezése / lezárása (Admin)
router.post('/admin/sessions/:id/finish', requireAdminAuth, (req, res) => {
  req.routeLogged = 'admin.finish_session';
  try {
    const finished = sessionRepo.finishSession(req.params.id);
    const io = req.app.get('io');
    if (io) {
      const payload = { sessionId: req.params.id };
      io.to(`session_${req.params.id}_student`).emit('session:finished', payload);
      io.to(`session_${req.params.id}_teacher`).emit('session:finished', payload);
      io.to(`session_${req.params.id}_projector`).emit('session:finished', payload);
      io.to(`session_${req.params.id}`).emit('session:finished', payload);
      io.emit('badges:updated', sessionRepo.getActiveSessions());
    }
    res.json({ success: true, session: finished });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Dolgozat végleges törlése az archívumból (Admin)
router.delete('/admin/sessions/:id', requireAdminAuth, (req, res) => {
  try {
    sessionRepo.deleteSession(req.params.id);
    const io = req.app.get('io');
    if (io) {
      io.emit('badges:updated', sessionRepo.getActiveSessions());
    }
    res.json({ success: true, message: 'Dolgozat sikeresen törölve az archívumból!' });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Űrhajós verseny indítása (Közös Rajt - Space Race)
router.post('/admin/sessions/:id/start-race', requireAdminAuth, (req, res) => {
  req.routeLogged = 'admin.start_race';
  try {
    const session = sessionRepo.startRace(req.params.id);
    const io = req.app.get('io');
    if (io) {
      io.to(`session_${req.params.id}_student`).emit('race:started', { sessionId: req.params.id });
      io.to(`session_${req.params.id}_teacher`).emit('race:started', { sessionId: req.params.id });
      io.to(`session_${req.params.id}_projector`).emit('race:started', { sessionId: req.params.id });
      broadcastMatrixUpdate(io, req.params.id);
    }
    res.json({ success: true, session });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Tanári léptetés (Teacher Paced): aktív kérdés sorszámának beállítása (Admin)
router.post('/admin/sessions/:id/question-index', requireAdminAuth, (req, res) => {
  req.routeLogged = 'admin.teacher_step';
  try {
    const rawTarget = req.body ? req.body.questionIndex : undefined;
    const rawFrom = req.body ? req.body.fromIndex : undefined;
    const expectedFromIndex = (rawFrom !== undefined && rawFrom !== null && rawFrom !== '') ? rawFrom : null;

    const result = sessionRepo.setTeacherQuestionIndex(req.params.id, rawTarget, expectedFromIndex);
    if (result.conflict) {
      return res.status(409).json({
        success: false,
        conflict: true,
        error: 'Egy másik tanári gépen közben léptették a kérdést.',
        currentIndex: result.currentIndex,
        totalQuestions: result.totalQuestions
      });
    }

    if (result.changed) {
      const io = req.app.get('io');
      if (io) {
        const payload = {
          sessionId: Number(req.params.id),
          questionIndex: result.currentIndex
        };
        io.to(`session_${req.params.id}_student`).emit('session:question_changed', payload);
        io.to(`session_${req.params.id}_teacher`).emit('session:question_changed', payload);
        io.to(`session_${req.params.id}_projector`).emit('session:question_changed', payload);
        broadcastMatrixUpdate(io, req.params.id);
      }
    }

    res.json({
      success: true,
      changed: result.changed,
      currentIndex: result.currentIndex,
      totalQuestions: result.totalQuestions
    });
  } catch (err) {
    sendRepoError(req, res, err, 'Tanári kérdésléptetés');
  }
});

// Tanári léptetés (Teacher Paced): kérdések befejezése, összegzés kiosztása a diákoknak (a munkamenet ACTIVE marad javításhoz!)
router.post('/admin/sessions/:id/complete-questions', requireAdminAuth, (req, res) => {
  req.routeLogged = 'admin.teacher_step';
  try {
    const result = sessionRepo.completeTeacherPacedQuestions(req.params.id);
    const io = req.app.get('io');
    if (io) {
      const payload = {
        sessionId: Number(req.params.id),
        questionIndex: result.currentIndex,
        reviewPhase: true
      };
      io.to(`session_${req.params.id}_student`).emit('session:question_changed', payload);
      io.to(`session_${req.params.id}_teacher`).emit('session:question_changed', payload);
      io.to(`session_${req.params.id}_projector`).emit('session:question_changed', payload);
      broadcastMatrixUpdate(io, req.params.id);
    }
    res.json({
      success: true,
      currentIndex: result.currentIndex,
      totalQuestions: result.totalQuestions,
      reviewPhase: true
    });
  } catch (err) {
    sendRepoError(req, res, err, 'Tanári kérdésléptetés');
  }
});

// Kivetítő anonimizált és kulcsmentes adatainak lekérése (tanári jogosultsághoz kötve)
router.get('/sessions/:id/projector-matrix', requireAdminAuth, (req, res) => {
  try {
    const projectorData = sessionRepo.getProjectorData(req.params.id);
    if (!projectorData) return res.status(404).json({ error: 'A dolgozat nem található!' });
    res.json(projectorData);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Élő mátrix adatok lekérése a tanári 1. monitorhoz
router.get('/admin/sessions/:id/matrix', requireAdminAuth, (req, res) => {
  try {
    const matrixData = sessionRepo.getLiveMatrixData(req.params.id);
    if (!matrixData) return res.status(404).json({ error: 'A dolgozat nem található!' });
    res.json(matrixData);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Tanári 1-kattintásos válaszfelülbírálás
router.post('/admin/answers/:id/override', requireAdminAuth, (req, res) => {
  try {
    const { eval_status, custom_points } = req.body;
    const updatedAnswer = sessionRepo.overrideAnswer({
      answer_id: req.params.id,
      eval_status,
      custom_points
    });

    // Frissült mátrix adatok kiküldése Socket.io-n (tanári szobának teljes, kivetítőnek anonimizált, célzott diáknak élő pontfrissítés)
    const io = req.app.get('io');
    if (io) {
      broadcastMatrixUpdate(io, updatedAnswer.session_id);
      io.to(`participant_${updatedAnswer.participant_id}`).emit('participant:score_updated', {
        sessionId: updatedAnswer.session_id,
        participantId: updatedAnswer.participant_id
      });
    }

    res.json({ success: true, answer: updatedAnswer });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Gépváltás engedélyezése adatvesztés nélkül (Report 12 / 2.2 & Report 13 / 1.2 & Report 14 / 06., 07.)
router.post('/admin/participants/:id/authorize-seat-change', requireAdminAuth, (req, res) => {
  try {
    const participantId = req.params.id;
    const { target_pc_number } = req.body || {};

    // Résztvevő és diák adatainak lekérdezése a jelenléti feloldáshoz
    const participant = db.prepare(`
      SELECT p.id, p.session_id, p.student_id, p.student_name, stu.class_name
      FROM participants p
      LEFT JOIN students stu ON p.student_id = stu.id
      WHERE p.id = ?
    `).get(participantId);

    const result = sessionRepo.authorizeSeatChange(participantId, target_pc_number);

    // Memóriabeli foglalás feloldása, hogy a célgépen azonnal kiválasztható legyen
    if (participant && participant.student_id) {
      presenceService.releaseStudent(participant.student_id);
    }

    const io = req.app.get('io');
    if (io) {
      // Célzott értesítés a régi gépnek a munkamenet lezárásához (sessionId + participantId!)
      io.emit('participant:kicked', {
        sessionId: result.sessionId,
        participantId: Number(participantId),
        studentId: participant ? participant.student_id : null
      });
      io.emit('participant:seat-change-authorized', {
        participantId: Number(participantId),
        studentId: participant ? participant.student_id : null,
        targetPcNumber: result.targetPcNumber
      });

      // Frissített foglaltság kiküldése az érintett osztálynak
      if (participant && participant.class_name) {
        io.emit('students:occupied_updated', {
          className: participant.class_name,
          occupiedStudentIds: presenceService.getOccupiedStudentIds(participant.class_name)
        });
      }

      // Mátrix frissítése a tanári felületen és a kivetítőn
      broadcastMatrixUpdate(io, result.sessionId);
    }

    const targetMsg = result.targetPcNumber ? ` a(z) ${result.targetPcNumber}. gépre` : '';
    res.json({ success: true, message: `Gépváltás engedélyezve ${result.studentName} számára${targetMsg}! Az új gépről bejelentkezhet.`, result });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Téves névfoglalás törlése (Report 12 / 2.2 & Report 14 / 07. - Reset: törli a téves rekordot és válaszokat)
router.post('/admin/participants/:id/reset', requireAdminAuth, (req, res) => {
  try {
    const participantId = req.params.id;

    const participant = db.prepare(`
      SELECT p.id, p.session_id, p.student_id, stu.class_name
      FROM participants p
      LEFT JOIN students stu ON p.student_id = stu.id
      WHERE p.id = ?
    `).get(participantId);

    if (!participant) {
      return res.status(404).json({ error: 'A résztvevő nem található!' });
    }

    sessionRepo.resetParticipant(participantId);

    // Memóriabeli foglalás feloldása
    if (participant.student_id) {
      presenceService.releaseStudent(participant.student_id);
    }

    const io = req.app.get('io');
    if (io) {
      // Célzott kiléptetés a tévesen bejelentkezett kliensnek (sessionId + participantId!)
      io.emit('participant:kicked', {
        sessionId: participant.session_id,
        participantId: Number(participantId),
        studentId: participant.student_id
      });
      io.emit('participant:reset', {
        participantId: Number(participantId),
        studentId: participant.student_id
      });
      io.emit('participant:unlocked', {
        participantId: Number(participantId),
        studentId: participant.student_id
      });

      // Frissített foglaltság kiküldése az osztálynak
      if (participant.class_name) {
        io.emit('students:occupied_updated', {
          className: participant.class_name,
          occupiedStudentIds: presenceService.getOccupiedStudentIds(participant.class_name)
        });
      }

      // Mátrix frissítése a tanári felületen és a kivetítőn
      broadcastMatrixUpdate(io, participant.session_id);
    }

    res.json({ success: true, message: 'A diák téves rekordja és válaszai sikeresen törölve!' });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Visszamenőleges kompatibilitási alias a téves névfoglalás törléséhez
router.post('/admin/participants/:id/unlock', requireAdminAuth, (req, res) => {
  try {
    const participantId = req.params.id;

    const participant = db.prepare(`
      SELECT p.id, p.session_id, p.student_id, stu.class_name
      FROM participants p
      LEFT JOIN students stu ON p.student_id = stu.id
      WHERE p.id = ?
    `).get(participantId);

    if (!participant) {
      return res.status(404).json({ error: 'A résztvevő nem található!' });
    }

    sessionRepo.resetParticipant(participantId);

    if (participant.student_id) {
      presenceService.releaseStudent(participant.student_id);
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('participant:kicked', {
        sessionId: participant.session_id,
        participantId: Number(participantId),
        studentId: participant.student_id
      });
      io.emit('participant:unlocked', {
        participantId: Number(participantId),
        studentId: participant.student_id
      });
      io.emit('participant:reset', {
        participantId: Number(participantId),
        studentId: participant.student_id
      });

      if (participant.class_name) {
        io.emit('students:occupied_updated', {
          className: participant.class_name,
          occupiedStudentIds: presenceService.getOccupiedStudentIds(participant.class_name)
        });
      }

      broadcastMatrixUpdate(io, participant.session_id);
    }

    res.json({ success: true, message: 'A diák sikeresen feloldva!' });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

module.exports = router;
