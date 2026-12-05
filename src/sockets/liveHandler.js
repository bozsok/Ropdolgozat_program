const sessionRepo = require('../db/sessionRepo');
const presenceService = require('../services/presenceService');
const auth = require('../middleware/auth');
const config = require('../../config');

/**
 * liveHandler.js - Socket.io eseménykezelő valós idejű órai kommunikációhoz és jelenléthez
 */

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function parsePositiveInt(val) {
  if (typeof val === 'number') {
    return Number.isInteger(val) && val > 0 ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function parseNonEmptyString(val, maxLen = 256) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

function getAdminTokenFromSocket(socket) {
  const cookieHeader = socket && socket.request && socket.request.headers ? socket.request.headers.cookie : '';
  if (typeof cookieHeader !== 'string' || !cookieHeader) return null;

  const targetName = config.cookieName;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== targetName) continue;
    const rawValue = part.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return null;
    }
  }
  return null;
}

function initLiveHandler(io) {
  // Védett (tanári és kivetítői) socketek nyilvántartása tanári munkamenet-azonosító (sid) szerint,
  // hogy kijelentkezéskor vagy lejáratkor a már nyitott kapcsolatok is azonnal kilépjenek a védett szobákból.
  const adminSessionSockets = new Map(); // sid -> Set<socket>

  function bindSocketToAdminSession(socket, sid, roomName) {
    if (!sid) return;
    if (!socket._protectedAdminRooms) {
      socket._protectedAdminRooms = new Set();
    }
    if (!socket._adminSessionIds) {
      socket._adminSessionIds = new Set();
    }
    socket._protectedAdminRooms.add(roomName);
    socket._adminSessionIds.add(sid);
    if (!adminSessionSockets.has(sid)) {
      adminSessionSockets.set(sid, new Set());
    }
    adminSessionSockets.get(sid).add(socket);
  }

  function unbindSocketFromAllAdminSessions(socket) {
    if (!socket._adminSessionIds) return;
    for (const sid of socket._adminSessionIds) {
      const set = adminSessionSockets.get(sid);
      if (set) {
        set.delete(socket);
        if (set.size === 0) adminSessionSockets.delete(sid);
      }
    }
    socket._adminSessionIds.clear();
    if (socket._protectedAdminRooms) {
      socket._protectedAdminRooms.clear();
    }
  }

  auth.onSessionRevoked((revokedSid) => {
    const sockets = adminSessionSockets.get(revokedSid);
    if (!sockets || sockets.size === 0) return;
    for (const sock of Array.from(sockets)) {
      if (sock._protectedAdminRooms) {
        for (const room of Array.from(sock._protectedAdminRooms)) {
          try {
            sock.leave(room);
          } catch {}
        }
        sock._protectedAdminRooms.clear();
      }
      if (sock._adminSessionIds) {
        sock._adminSessionIds.delete(revokedSid);
      }
      try {
        sock.emit('auth:revoked', { message: 'A tanári munkamenet lejárt vagy kijelentkezés történt!' });
      } catch {}
    }
    adminSessionSockets.delete(revokedSid);
  });

  io.on('connection', (socket) => {
    // Feliratkozás egy adott órai dolgozat szobájára (elkülönített tanári, kivetítői és diák szoba)
    socket.on('join:session', (payload) => {
      if (!isPlainObject(payload)) {
        socket.emit('error', { message: 'Érvénytelen csatlakozási adatok!' });
        return;
      }

      const sessionId = parsePositiveInt(payload.sessionId);
      if (!sessionId) return;

      const role = payload.role === undefined ? 'student' : payload.role;
      if (role !== 'teacher' && role !== 'projector' && role !== 'student') {
        socket.emit('error', { message: 'Érvénytelen csatlakozási szerepkör!' });
        return;
      }

      const token = parseNonEmptyString(payload.token, 512);

      if (role === 'teacher') {
        const adminToken = getAdminTokenFromSocket(socket);
        const adminSid = auth.getSessionIdFromToken(adminToken);
        if (!adminSid) {
          socket.emit('error', { message: 'A tanári szobához érvényes tanári bejelentkezés szükséges!' });
          return;
        }
        const teacherRoom = `session_${sessionId}_teacher`;
        socket.join(teacherRoom);
        bindSocketToAdminSession(socket, adminSid, teacherRoom);
        try {
          const matrixData = sessionRepo.getLiveMatrixData(sessionId);
          if (matrixData) {
            socket.emit('matrix:updated', matrixData);
          }
        } catch (err) {
          console.error('Hiba a mátrix adatok küldésekor:', err.message);
        }
      } else if (role === 'projector') {
        const adminToken = getAdminTokenFromSocket(socket);
        const adminSid = auth.getSessionIdFromToken(adminToken);
        if (!adminSid) {
          socket.emit('error', { message: 'A kivetítő szobához érvényes tanári bejelentkezés szükséges!' });
          return;
        }
        // Másodlagos kivetítő: csak anonimizált, kulcsmentes adatokat kap!
        const projectorRoom = `session_${sessionId}_projector`;
        socket.join(projectorRoom);
        bindSocketToAdminSession(socket, adminSid, projectorRoom);
        try {
          const projectorData = sessionRepo.getProjectorData(sessionId);
          if (projectorData) {
            socket.emit('matrix:updated', projectorData);
          }
        } catch (err) {
          console.error('Hiba a kivetítő adatok küldésekor:', err.message);
        }
      } else {
        // Diák szobához csatlakozás: token szigorú ellenőrzése az adott dolgozathoz
        if (token) {
          try {
            const participant = sessionRepo.getParticipantByToken(token);
            if (participant && String(participant.session_id) === String(sessionId)) {
              socket.join(`session_${sessionId}_student`);
              socket.join(`participant_${participant.id}`);
              return;
            }
          } catch {}
        }
        socket.emit('error', { message: 'A diák szobához érvényes diák munkamenet-token szükséges!' });
      }
    });

    // Kilépés a dolgozat szobájából
    socket.on('leave:session', (payload) => {
      if (!isPlainObject(payload)) return;
      const sessionId = parsePositiveInt(payload.sessionId);
      if (!sessionId) return;
      const teacherRoom = `session_${sessionId}_teacher`;
      const projectorRoom = `session_${sessionId}_projector`;
      socket.leave(teacherRoom);
      socket.leave(projectorRoom);
      socket.leave(`session_${sessionId}_student`);
      if (socket._protectedAdminRooms) {
        socket._protectedAdminRooms.delete(teacherRoom);
        socket._protectedAdminRooms.delete(projectorRoom);
      }
    });

    // Megjegyzés: A Tanári léptetés (TEACHER_PACED) írási útja kizárólag a védett
    // POST /api/admin/sessions/:id/question-index REST végpont (a kimenő session:question_changed
    // értesítést a sikeres tranzakció után az API réteg sugározza).

    // Tanári diák kizárás / feloldás esemény (védett tanári munkamenet vizsgálattal)
    socket.on('teacher:kick_participant', (payload) => {
      if (!isPlainObject(payload)) return;
      const sessionId = parsePositiveInt(payload.sessionId);
      const participantId = parsePositiveInt(payload.participantId);
      if (!sessionId || !participantId) return;
      const adminToken = getAdminTokenFromSocket(socket);
      if (!auth.isValidToken(adminToken)) {
        socket.emit('error', { message: 'A diák feloldásához tanári jogosultság szükséges!' });
        return;
      }
      try {
        const participant = sessionRepo.getParticipantById ? sessionRepo.getParticipantById(participantId) : null;
        sessionRepo.unlockParticipant(participantId);
        if (participant && participant.student_id) {
          const affectedClasses = presenceService.releaseStudent(participant.student_id);
          affectedClasses.forEach(className => {
            io.emit('students:occupied_updated', {
              className,
              occupiedStudentIds: presenceService.getOccupiedStudentIds(className)
            });
          });
        }
        io.to(`session_${sessionId}_student`).emit('participant:kicked', { participantId });
        io.to(`session_${sessionId}_teacher`).emit('participant:kicked', { participantId });
        const matrixData = sessionRepo.getLiveMatrixData(sessionId);
        io.to(`session_${sessionId}_teacher`).emit('matrix:updated', matrixData);
        const projectorData = sessionRepo.getProjectorData(sessionId);
        io.to(`session_${sessionId}_projector`).emit('matrix:updated', projectorData);
        io.emit('badges:updated', sessionRepo.getActiveSessions());
      } catch (err) {
        socket.emit('error', { message: err.message });
      }
    });

    // =========================================================================
    // VALÓS IDEJŰ NÉVFOGLALÁS ÉS JELENLÉT (AKÁR TESZT NÉLKÜL IS)
    // =========================================================================

    // Diák név kiválasztása a legördülőből (lefoglalás)
    socket.on('student:claim_name', (data, callback) => {
      if (!isPlainObject(data)) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Érvénytelen névfoglalási adatok!' });
        }
        return;
      }
      const className = parseNonEmptyString(data.className, 64);
      const studentId = parsePositiveInt(data.studentId);
      if (!className || !studentId) {
        if (typeof callback === 'function') {
          callback({ success: false, message: 'Hiányzó vagy érvénytelen osztály- vagy tanulóazonosító!' });
        }
        return;
      }
      const result = presenceService.claimSeat(socket.id, {
        className,
        studentId,
        studentName: typeof data.studentName === 'string' ? data.studentName.trim().slice(0, 128) : '',
        pcNumber: parsePositiveInt(data.pcNumber)
      });
      if (result) {
        if (result.success) {
          io.emit('students:occupied_updated', {
            className: result.className,
            occupiedStudentIds: result.occupiedStudentIds
          });
        }
        if (typeof callback === 'function') {
          callback(result);
        }
      }
    });

    // Diák név feloldása (visszalépés, másik név választása)
    socket.on('student:release_name', (callback) => {
      const result = presenceService.releaseSeat(socket.id);
      if (result) {
        io.emit('students:occupied_updated', result);
        if (typeof callback === 'function') {
          callback({ success: true });
        }
      } else {
        if (typeof callback === 'function') {
          callback({ success: true });
        }
      }
    });

    // Aktuálisan foglalt diákok lekérdezése egy osztályhoz
    socket.on('student:get_occupied', (payload) => {
      if (!isPlainObject(payload)) return;
      const className = parseNonEmptyString(payload.className, 64);
      if (!className) return;
      socket.emit('students:occupied_updated', {
        className,
        occupiedStudentIds: presenceService.getOccupiedStudentIds(className)
      });
    });

    // Kapcsolat bontása (ablak bezárása, gép leállítása -> foglalás és védett szobaregisztráció azonnali feloldása)
    socket.on('disconnect', () => {
      unbindSocketFromAllAdminSessions(socket);
      const result = presenceService.releaseSeat(socket.id);
      if (result) {
        io.emit('students:occupied_updated', result);
      }
    });
  });
}

module.exports = initLiveHandler;

