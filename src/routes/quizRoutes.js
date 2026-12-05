const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pipeline } = require('stream/promises');
const multer = require('multer');
const config = require('../../config');
const { requireAdminAuth } = require('../middleware/auth');
const quizRepo = require('../db/quizRepo');
const quizTransfer = require('../services/quizTransfer');
const socrativePdfParser = require('../services/socrativePdfParser');
const { getRepoErrorHttpStatus, sendServerError, sendRepoError } = require('./httpError');

const router = express.Router();

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // max 15 MB
});

const uploadBackup = multer({
  dest: path.join(os.tmpdir(), 'okoskodo_backups'),
  limits: { fileSize: 500 * 1024 * 1024 } // max 500 MB
});

// Multer feltöltési konfiguráció: minden új képfeltöltés ideiglenes (temp) tárba kerül,
// és csak a teszt/kérdés sikeres mentésekor publikálódik a kvíz végleges almappájába (K2 védelem).
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const targetDir = path.join(config.uploadsDir, 'quizzes', 'temp');
    fs.mkdirSync(targetDir, { recursive: true });
    cb(null, targetDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `kep-${uniqueSuffix}${ext}`);
  }
});

const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg']);
const ALLOWED_IMAGE_MIMETYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml']);

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // max 5 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (ALLOWED_IMAGE_EXTENSIONS.has(ext) && ALLOWED_IMAGE_MIMETYPES.has(mime)) {
      return cb(null, true);
    }
    const filterErr = new Error('Csak érvényes képfájlok (JPG, PNG, GIF, WEBP, SVG) tölthetők fel!');
    filterErr.status = 400;
    cb(filterErr);
  }
});

/* ==========================================================================
   3. TESZTEK (QUIZZES) KEZELÉSE (ADMIN)
   ========================================================================== */

router.get('/admin/quizzes', requireAdminAuth, (req, res) => {
  try {
    const { subjectId, gradeLevel, folderId } = req.query;
    const quizzes = quizRepo.getQuizzes(subjectId || null, gradeLevel || null, folderId);
    res.json(quizzes);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Mappák listázása (almappák és morzsamenü útvonal)
router.get('/admin/quiz-folders', requireAdminAuth, (req, res) => {
  try {
    if (req.query.all === 'true') {
      const allFolders = quizRepo.getAllFolders();
      return res.json(allFolders);
    }

    const rawParent = req.query.parentId;
    const parentId = (rawParent === undefined || rawParent === '' || rawParent === 'null' || rawParent === 'root') ? null : Number(rawParent);
    const folders = quizRepo.getFolders(parentId);
    const breadcrumbs = quizRepo.getFolderBreadcrumbs(parentId);

    res.json({
      success: true,
      currentFolderId: parentId,
      folders,
      breadcrumbs
    });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

// Új mappa létrehozása
router.post('/admin/quiz-folders', requireAdminAuth, (req, res) => {
  try {
    const { name, parent_id } = req.body;
    const created = quizRepo.createFolder({ name, parent_id });
    res.json({ success: true, folder: created });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Mappák egyéni megjelenítési sorrendjének mentése (Drag & Drop)
router.put('/admin/quiz-folders/reorder', requireAdminAuth, (req, res) => {
  try {
    const { folderIds, parentId, expectedOrderIds } = req.body || {};
    if (expectedOrderIds === undefined) {
      return res.status(400).json({
        error: 'Az elvárt alap-sorrendlista (expectedOrderIds) megadása kötelező!',
        code: 'INVALID_EXPECTED_ORDER'
      });
    }
    const result = quizRepo.reorderFolders(folderIds, { parentId, expectedOrderIds });
    res.json({ success: true, ...result });
  } catch (err) {
    sendRepoError(req, res, err, 'Mappák átrendezése');
  }
});

// Mappa átnevezése
router.put('/admin/quiz-folders/:id', requireAdminAuth, (req, res) => {
  try {
    const updated = quizRepo.renameFolder(req.params.id, req.body.name);
    res.json({ success: true, folder: updated });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Mappa áthelyezése másik mappába (vagy gyökérbe)
router.put('/admin/quiz-folders/:id/move', requireAdminAuth, (req, res) => {
  try {
    const targetParentId = req.body.parentId !== undefined
      ? req.body.parentId
      : (req.body.targetParentId !== undefined ? req.body.targetParentId : req.body.folderId);
    const updated = quizRepo.moveFolder(req.params.id, targetParentId);
    res.json({ success: true, folder: updated });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Mappa törlése (benne lévő tesztek a szülő mappába kerülnek át)
router.delete('/admin/quiz-folders/:id', requireAdminAuth, (req, res) => {
  try {
    quizRepo.deleteFolder(req.params.id);
    res.json({ success: true, message: 'Mappa sikeresen törölve, a tesztek felkerültek a szülő mappába.' });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

router.get('/admin/quizzes/:id', requireAdminAuth, (req, res) => {
  try {
    const quiz = quizRepo.getQuizById(req.params.id, false);
    if (!quiz) return res.status(404).json({ error: 'A teszt nem található!' });
    res.json(quiz);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.post('/admin/quizzes', requireAdminAuth, (req, res) => {
  try {
    const created = quizRepo.createQuiz(req.body);
    res.json({ success: true, quiz: created });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Tesztek egyéni megjelenítési sorrendjének mentése (Drag & Drop)
router.put('/admin/quizzes/reorder', requireAdminAuth, (req, res) => {
  try {
    const { quizIds, folderId, expectedOrderIds } = req.body || {};
    if (expectedOrderIds === undefined) {
      return res.status(400).json({
        error: 'Az elvárt alap-sorrendlista (expectedOrderIds) megadása kötelező!',
        code: 'INVALID_EXPECTED_ORDER'
      });
    }
    const result = quizRepo.reorderQuizzes(quizIds, { folderId, expectedOrderIds });
    res.json({ success: true, ...result });
  } catch (err) {
    sendRepoError(req, res, err, 'Mappák átrendezése');
  }
});

router.put('/admin/quizzes/:id', requireAdminAuth, (req, res) => {
  try {
    const updated = quizRepo.updateQuiz(req.params.id, req.body);
    res.json({ success: true, quiz: updated });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Egyetlen kérdés lokális mentése egy meglévő feladatsorban (a többi kérdés validálása nélkül)
router.put('/admin/quizzes/:id/questions/:questionId', requireAdminAuth, (req, res) => {
  try {
    const saved = quizRepo.saveSingleQuestion(req.params.id, {
      ...req.body,
      id: Number(req.params.questionId)
    });
    res.json({ success: true, question: saved });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

router.post('/admin/quizzes/:id/questions', requireAdminAuth, (req, res) => {
  try {
    const saved = quizRepo.saveSingleQuestion(req.params.id, req.body || {});
    res.json({ success: true, question: saved });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

router.post('/admin/quizzes/:id/duplicate', requireAdminAuth, (req, res) => {
  try {
    const duplicated = quizRepo.duplicateQuiz(req.params.id, req.body.title || null);
    res.json({ success: true, quiz: duplicated });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Tesztek egyesítése (Merge)
router.post('/admin/quizzes/merge', requireAdminAuth, (req, res) => {
  try {
    const { quiz_id_1, quiz_id_2, title, folder_id, subject_id, subject_grade, default_time_limit_min } = req.body;
    if (!quiz_id_1 || !quiz_id_2) {
      return res.status(400).json({ error: 'Mindkét teszt azonosítójának megadása kötelező!' });
    }
    const merged = quizRepo.mergeQuizzes(quiz_id_1, quiz_id_2, {
      title,
      folder_id,
      subject_id,
      subject_grade,
      default_time_limit_min
    });
    res.json({ success: true, quiz: merged });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Közös, ellenőrzött ideiglenes ZIP letöltő segéd (ZIP-02 & ZIP-03):
// A kapcsolat lezárását MÉG a csomagépítés előtt figyeli, és pipeline + finally segítségével
// garantálja a temp ZIP és könyvtárának azonnali kitakarítását megszakítás és hiba esetén is.
async function sendCheckedExportZip(req, res, buildFn) {
  if (res.destroyed || res.writableEnded) return;

  let aborted = false;
  let activeStream = null;
  let prepared = null;
  let cleaned = false;

  const safeCleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (prepared && typeof prepared.cleanup === 'function') {
      prepared.cleanup();
    }
  };

  const onClose = () => {
    if (!res.writableFinished) {
      aborted = true;
      if (activeStream && !activeStream.destroyed) {
        activeStream.destroy();
      }
    }
  };

  res.once('close', onClose);

  try {
    prepared = await buildFn();
    if (aborted || res.destroyed || res.writableEnded) {
      return;
    }

    const { zipPath, filename } = prepared;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    activeStream = fs.createReadStream(zipPath);
    await pipeline(activeStream, res);
  } catch (err) {
    // Ha a kliens közben bontotta a kapcsolatot, az nem szerverhiba és nem írunk a zárt válaszra
    if (aborted || res.destroyed || res.writableEnded) {
      return;
    }
    if (!res.headersSent) {
      res.removeHeader('Content-Type');
      res.removeHeader('Content-Disposition');
      const errStatus = getRepoErrorHttpStatus(err);
      if (errStatus >= 500) {
        return sendServerError(req, res, err, { context: 'Tesztcsomag exportálás', status: errStatus, code: err && err.code ? err.code : undefined });
      }
      res.status(errStatus).json({
        error: err.message,
        code: err && err.code ? err.code : undefined,
        quizId: err && err.quizId ? err.quizId : undefined,
        quizTitle: err && err.quizTitle ? err.quizTitle : undefined,
        questionOrder: err && err.questionOrder ? err.questionOrder : undefined,
        optionIndex: err && err.optionIndex ? err.optionIndex : undefined
      });
    } else {
      console.error('Hiba az exportált ZIP küldésekor:', err);
      res.destroy(err);
    }
  } finally {
    res.removeListener('close', onClose);
    if (activeStream && !activeStream.closed) {
      await new Promise((resolve) => {
        activeStream.once('close', resolve);
        if (!activeStream.destroyed) activeStream.destroy();
        setTimeout(resolve, 250);
      });
    }
    safeCleanup();
  }
}

// Egyetlen teszt exportálása hordozható .zip csomagba (kérdések + képek, eredmények nélkül)
router.get('/admin/quizzes/:id/export', requireAdminAuth, async (req, res) => {
  await sendCheckedExportZip(req, res, () => quizTransfer.createQuizExportZipFile(req.params.id));
});

// Teljes mappa (almappák + tesztek + képek) exportálása hordozható .zip csomagba
router.get('/admin/quiz-folders/:id/export', requireAdminAuth, async (req, res) => {
  await sendCheckedExportZip(req, res, () => quizTransfer.createFolderExportZipFile(req.params.id));
});

// Hordozható teszt- vagy mappacsomag (.zip) additív importálása (a meglévő eredményeket NEM érinti!)
router.post('/admin/quizzes/import-package', requireAdminAuth, uploadBackup.single('package'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Nem érkezett tesztcsomag (.zip) fájl!' });
  }
  try {
    const targetFolderId = req.body && req.body.folderId !== undefined ? req.body.folderId : null;
    const conflictMode = (req.body && req.body.conflictMode === 'ask') ? 'ask' : 'overwrite';
    let titleOverrides = null;
    if (req.body && typeof req.body.titleOverrides === 'string' && req.body.titleOverrides.trim()) {
      try {
        titleOverrides = JSON.parse(req.body.titleOverrides);
      } catch {
        return res.status(400).json({ error: 'Érvénytelen átnevezési paraméter (titleOverrides)!' });
      }
    }
    const result = await quizTransfer.importQuizPackage(req.file.path, { targetFolderId, conflictMode, titleOverrides });
    const parts = [];
    if (result.importedFoldersCount > 0) parts.push(`${result.importedFoldersCount} új mappa létrehozva`);
    if (result.importedQuizzesCount > 0) parts.push(`${result.importedQuizzesCount} új teszt hozzáadva`);
    if (result.updatedQuizzesCount > 0) parts.push(`${result.updatedQuizzesCount} meglévő teszt frissítve (felülírva)`);
    res.json({
      success: true,
      ...result,
      message: `Sikeres importálás: ${parts.join(', ') || '0 változás'} (a meglévő eredmények érintetlenek maradtak).`
    });
  } catch (err) {
    if (err && err.code === 'IMPORT_CONFLICT') {
      return res.status(409).json({
        error: err.message,
        code: 'IMPORT_CONFLICT',
        conflicts: Array.isArray(err.conflicts) ? err.conflicts : []
      });
    }
    if (err && err.code === 'IMPORT_VALIDATION_ERRORS') {
      return res.status(400).json({
        error: err.message,
        code: 'IMPORT_VALIDATION_ERRORS',
        validationErrors: Array.isArray(err.validationErrors) ? err.validationErrors : []
      });
    }
    sendRepoError(req, res, err);
  } finally {
    try {
      if (req.file && req.file.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
    } catch {}
  }
});

router.delete('/admin/quizzes/:id', requireAdminAuth, (req, res) => {
  try {
    quizRepo.deleteQuiz(req.params.id);
    res.json({ success: true, message: 'Teszt sikeresen törölve!' });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Teszt áthelyezése másik mappába
router.put('/admin/quizzes/:id/move', requireAdminAuth, (req, res) => {
  try {
    const { folderId } = req.body;
    const updated = quizRepo.moveQuiz(req.params.id, folderId);
    res.json({ success: true, quiz: updated });
  } catch (err) {
    sendRepoError(req, res, err);
  }
});

// Socrative PDF teszt importálása (Kérdések, opciók, megoldókulcs és ábrák kinyerése)
router.post('/admin/quizzes/import-socrative-pdf', requireAdminAuth, uploadMemory.single('pdfFile'), (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Nem érkezett feltöltött PDF fájl!' });
    }

    const parsed = socrativePdfParser.parseSocrativePdf(req.file.buffer);
    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return res.status(400).json({ error: 'A megadott PDF fájlból nem sikerült kérdéseket kinyerni! Kérjük ellenőrizd, hogy a fájl érvényes Socrative feladatsor-e.' });
    }

    // Cél könyvtár az ideiglenes képekhez
    const tempDir = path.join(config.uploadsDir, 'quizzes', 'temp');
    fs.mkdirSync(tempDir, { recursive: true });

    // Képek lementése a kérdésekhez
    const timestamp = Date.now();
    parsed.questions.forEach((q, idx) => {
      if (q.imageBuffer && Buffer.isBuffer(q.imageBuffer)) {
        const imgFileName = `imported_${timestamp}_${idx + 1}.png`;
        const tempFilePath = path.join(tempDir, imgFileName);
        fs.writeFileSync(tempFilePath, q.imageBuffer);
        q.image_path = `/uploads/quizzes/temp/${imgFileName}`;
      } else {
        q.image_path = null;
      }
      delete q.imageBuffer;
    });

    const subjectId = req.body.subjectId ? parseInt(req.body.subjectId, 10) : 1;
    const folderId = req.body.folderId ? parseInt(req.body.folderId, 10) : null;
    const gradeLevel = req.body.gradeLevel ? String(req.body.gradeLevel).trim() : '6';
    const defaultTimeLimitMin = req.body.defaultTimeLimitMin ? parseInt(req.body.defaultTimeLimitMin, 10) : 0;

    let quizTitle = parsed.quizTitle && parsed.quizTitle !== 'Socrative Teszt'
      ? parsed.quizTitle
      : path.parse(req.file.originalname).name.replace(/[-_]1$/, '').trim();

    if (!quizTitle) quizTitle = 'Socrative importált teszt';

    const newQuiz = quizRepo.createQuiz({
      subject_id: subjectId,
      folder_id: folderId,
      title: quizTitle,
      subject_grade: gradeLevel,
      default_time_limit_min: defaultTimeLimitMin,
      questions: parsed.questions
    });

    res.json({
      success: true,
      quiz: newQuiz,
      message: `Sikeres importálás: „${newQuiz.title}” (${newQuiz.questions.length} kérdés, ${newQuiz.questions.filter(q => q.image_path).length} ábra beolvasva)!`
    });
  } catch (err) {
    console.error('Hiba a Socrative PDF importálásakor:', err);
    sendServerError(req, res, err, { context: 'PDF feldolgozás' });
  }
});

router.post('/admin/upload-image', requireAdminAuth, upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Nem érkezett képfájl!' });
  }
  const relativeFromUploads = path.relative(config.uploadsDir, req.file.path).replace(/\\/g, '/');
  const relativePath = `/uploads/${relativeFromUploads}`;
  res.json({ success: true, imagePath: relativePath });
});

module.exports = router;
