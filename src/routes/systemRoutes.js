const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const multer = require('multer');
const { requireAdminAuth } = require('../middleware/auth');
const exporter = require('../services/exporter');
const backup = require('../services/backup');
const settingsRepo = require('../db/settingsRepo');
const diagnosticsService = require('../services/diagnostics');
const { sendServerError, sendRepoError } = require('./httpError');

const router = express.Router();

const uploadBackup = multer({
  dest: path.join(os.tmpdir(), 'okoskodo_backups'),
  limits: { fileSize: 500 * 1024 * 1024 } // max 500 MB
});

/* ==========================================================================
   6. EXPORTOK ÉS BIZTONSÁGI MENTÉS (ADMIN)
   ========================================================================== */

router.get('/admin/export/excel/:sessionId', requireAdminAuth, async (req, res) => {
  req.routeLogged = 'admin.export_results';
  try {
    const buffer = await exporter.generateExcelReport(req.params.sessionId);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="eredmenyek_${req.params.sessionId}.xlsx"`);
    res.send(buffer);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.get('/admin/export/html/:sessionId', requireAdminAuth, (req, res) => {
  req.routeLogged = 'admin.export_results';
  try {
    const html = exporter.generateInteractiveHtml(req.params.sessionId);
    const filename = exporter.getExportFilename(req.params.sessionId, 'html');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', exporter.buildContentDisposition(filename));
    res.send(html);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.get('/admin/export/zip/:sessionId', requireAdminAuth, (req, res) => {
  req.routeLogged = 'admin.export_results';
  try {
    const archive = exporter.createIndividualZipStream(req.params.sessionId);
    const filename = exporter.getExportFilename(req.params.sessionId, 'zip');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', exporter.buildContentDisposition(filename));
    archive.pipe(res);
    archive.finalize();
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.get('/admin/backup', requireAdminAuth, async (req, res) => {
  try {
    const archive = await backup.createSystemBackupStream();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="ropdolgozat_backup_${timestamp}.zip"`);
    archive.pipe(res);
    archive.finalize();
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Diagnosztikai állapot lekérdezése (Admin - aszinkron, nem blokkoló)
router.get('/admin/diagnostics/status', requireAdminAuth, async (req, res) => {
  try {
    const status = await diagnosticsService.getStatusAsync();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, status });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Diagnosztikai eseménynapló exportálása streamelve (Admin)
router.get('/admin/diagnostics/export', requireAdminAuth, async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const dirCheck = diagnosticsService.writer.validateDirectory();
    if (!dirCheck.valid) {
      return res.status(503).json({
        error: 'A diagnosztikai könyvtár konfigurációja érvénytelen, az export letiltva.',
        code: 'CONFIG_ERROR'
      });
    }

    const abortController = new AbortController();
    const onInspectAbort = () => abortController.abort();
    res.once('close', onInspectAbort);

    const meta = await diagnosticsService.inspectExport({ hours: 24, signal: abortController.signal });
    res.removeListener('close', onInspectAbort);
    if (meta.aborted || res.writableEnded || res.destroyed) return;

    const timestamp = new Date(meta.exportNowMs).toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filenameSuffix = meta.truncated ? '_reszleges' : '';

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="okoskodo_diagnostics_${timestamp}${filenameSuffix}.jsonl"`);
    res.setHeader('X-Diagnostics-Export-Truncated', meta.truncated ? 'true' : 'false');
    res.setHeader('X-Diagnostics-Export-Max-Bytes', String(meta.maxExportBytes));

    const exportStream = diagnosticsService.createExportStream({
      hours: 24,
      nowMs: meta.exportNowMs,
      maxExportBytes: meta.maxExportBytes,
      _precomputedFiles: meta.validFiles
    });

    const onClientClose = () => {
      if (!exportStream.destroyed) {
        exportStream.destroy();
      }
    };
    res.once('close', onClientClose);
    exportStream.once('end', () => {
      res.removeListener('close', onClientClose);
    });
    exportStream.once('error', () => {
      res.removeListener('close', onClientClose);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Hiba a diagnosztikai export olvasása közben!' });
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    exportStream.pipe(res);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Rendszerbeállítások lekérése (Admin)
router.get('/admin/settings', requireAdminAuth, (req, res) => {
  try {
    const settings = settingsRepo.getSettings();
    res.json({ success: true, settings });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Rendszerbeállítások mentése (Admin)
router.post('/admin/settings', requireAdminAuth, (req, res) => {
  try {
    const settings = settingsRepo.saveSettings(req.body);
    res.json({ success: true, settings });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Rendszerbeállítások visszaállítása gyári alapértékekre (Admin)
router.post('/admin/settings/reset', requireAdminAuth, (req, res) => {
  try {
    const settings = settingsRepo.resetSettings();
    res.json({ success: true, settings });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Teljes rendszermentés visszaállítása (Admin)
router.post('/admin/restore', requireAdminAuth, uploadBackup.single('backupFile'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Nincs kijelölt feltöltendő mentésfájl!' });
  }
  const uploadedPath = req.file.path;
  try {
    await new Promise(resolve => setImmediate(resolve));
    backup.restoreSystemBackup(uploadedPath);
    try {
      if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
    } catch {}
    res.json({ success: true, message: 'A rendszermentés visszaállítása sikeresen befejeződött!' });
  } catch (err) {
    try {
      if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath);
    } catch {}
    const rawStatus = Number.isInteger(err && err.statusCode) ? err.statusCode : (err && err.status);
    const httpStatus = (Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599) ? rawStatus : 500;
    if (httpStatus >= 500) {
      return sendServerError(req, res, err, { context: 'Rendszermentés visszaállítása', status: httpStatus });
    }
    res.status(httpStatus).json({ error: err.message });
  }
});

module.exports = router;
