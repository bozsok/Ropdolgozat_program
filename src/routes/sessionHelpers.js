const sessionRepo = require('../db/sessionRepo');
const diagnosticsService = require('../services/diagnostics');

// Szobák és kivetítő szinkronizált frissítése (Report 15 / 1. fejezet)
const pendingMatrixTimers = new Map();

function broadcastMatrixUpdate(io, sessionId) {
  if (!io || !sessionId) return;
  const key = String(sessionId);
  if (pendingMatrixTimers.has(key)) {
    clearTimeout(pendingMatrixTimers.get(key));
    pendingMatrixTimers.delete(key);
  }
  const matrixData = sessionRepo.getLiveMatrixData(sessionId);
  if (matrixData) {
    io.to(`session_${sessionId}_teacher`).emit('matrix:updated', matrixData);
  }
  const projectorData = sessionRepo.getProjectorData(sessionId);
  if (projectorData) {
    io.to(`session_${sessionId}_projector`).emit('matrix:updated', projectorData);
  }
}

// Közös UTC ISO 8601 időbélyeg-formázó (SQLite zóna nélküli UTC 'YYYY-MM-DD HH:mm:ss' -> 'YYYY-MM-DDTHH:mm:ssZ')
function toUtcIsoTimestamp(rawVal) {
  if (rawVal === null || rawVal === undefined) return null;
  const s = String(rawVal).trim();
  if (!s) return null;
  // SQLite CURRENT_TIMESTAMP formátum: 'YYYY-MM-DD HH:mm:ss' (vagy tizedesmásodperccel)
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    const dt = new Date(s.replace(' ', 'T') + 'Z');
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  // Ha már van időzóna jelölés (Z vagy ±HH:MM), normalizáljuk ISO UTC-re
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const dt = new Date(s);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  const dt = new Date(s + 'Z');
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

// Ritkított (összevont) mátrix-frissítés sűrű Open Navigation piszkozatmentésekhez (saját hibakezeléssel!)
function scheduleMatrixUpdate(io, sessionId, delayMs = 350, operationId = null) {
  if (!io || !sessionId) return;
  const key = String(sessionId);
  if (pendingMatrixTimers.has(key)) return;
  const timer = setTimeout(() => {
    pendingMatrixTimers.delete(key);
    try {
      broadcastMatrixUpdate(io, sessionId);
    } catch (err) {
      console.warn(`Háttérmátrix-frissítési hiba (session ${sessionId}):`, err.message);
      try {
        diagnosticsService.logEvent({
          source: 'server',
          event: 'matrix.broadcast_failed',
          operationId: operationId || null,
          reasonCode: 'MATRIX_BROADCAST_ERROR'
        });
      } catch {}
    }
  }, delayMs);
  if (typeof timer.unref === 'function') timer.unref();
  pendingMatrixTimers.set(key, timer);
}

module.exports = {
  broadcastMatrixUpdate,
  toUtcIsoTimestamp,
  scheduleMatrixUpdate
};
