const express = require('express');
const multer = require('multer');
const ExcelJS = require('exceljs');
const { requireAdminAuth } = require('../middleware/auth');
const rosterRepo = require('../db/rosterRepo');
const quizRepo = require('../db/quizRepo');
const presenceService = require('../services/presenceService');
const { sendServerError } = require('./httpError');

const router = express.Router();

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 } // max 15 MB
});

/* ==========================================================================
   2. TANTÁRGYAK ÉS OSZTÁLYNÉVSOROK
   ========================================================================== */

router.get('/subjects', (req, res) => {
  try {
    const subjects = quizRepo.getSubjects();
    res.json(subjects);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.get('/classes', (req, res) => {
  try {
    const classes = rosterRepo.getClasses();
    res.json(classes);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.get('/classes/:className/students', (req, res) => {
  try {
    const students = rosterRepo.getStudentsByClass(req.params.className);
    const occupiedIds = new Set(presenceService.getOccupiedStudentIds(req.params.className));
    const enriched = students.map(s => ({
      ...s,
      is_occupied: occupiedIds.has(String(s.id))
    }));
    res.json(enriched);
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.post('/admin/classes/:className/students', requireAdminAuth, (req, res) => {
  try {
    const { students } = req.body;
    if (!Array.isArray(students)) {
      return res.status(400).json({ error: 'A tanulók listája kötelező tömb formátumban!' });
    }
    const updated = rosterRepo.saveClassRoster(req.params.className, students);
    res.json({ success: true, students: updated });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

router.delete('/admin/classes/:className', requireAdminAuth, (req, res) => {
  try {
    const deletedCount = rosterRepo.deleteClass(req.params.className);
    res.json({ success: true, deletedCount });
  } catch (err) {
    sendServerError(req, res, err);
  }
});

/**
 * Hivatalos osztálynévsorok exportálása (.xlsx munkafüzet - KRÉTA kompatibilis)
 */
router.get('/admin/roster/export', requireAdminAuth, async (req, res) => {
  try {
    const students = rosterRepo.getAllStudentsWithClass();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Okoskodó Röpdolgozat Rendszer';
    wb.created = new Date();

    const ws = wb.addWorksheet('Tanulók listája');

    // Fejlécek (KRÉTA export kompatibilis: 1. oszlop: Neve, 7. oszlop: Osztály)
    ws.columns = [
      { header: 'Neve', key: 'name', width: 32 },
      { header: 'Oktatási azonosító', key: 'edu_id', width: 20 },
      { header: 'Anyja születési neve', key: 'mother_name', width: 26 },
      { header: 'Születési hely', key: 'birth_place', width: 22 },
      { header: 'Születési idő', key: 'birth_date', width: 16 },
      { header: 'Tankötelezett', key: 'compulsory', width: 16 },
      { header: 'Osztály', key: 'class_name', width: 14 }
    ];

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' }
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
    headerRow.height = 24;

    students.forEach(s => {
      ws.addRow({
        name: s.student_name,
        edu_id: '',
        mother_name: '',
        birth_place: '',
        birth_date: '',
        compulsory: '',
        class_name: s.class_name
      });
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="tanulok_KRETA.xlsx"');

    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    sendServerError(req, res, err);
  }
});

/**
 * Hivatalos osztálynévsorok importálása (.xlsx vagy .csv KRÉTA fájlból)
 */
router.post('/admin/roster/import', requireAdminAuth, uploadMemory.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Nincs feltöltött fájl!' });
    }

    const studentsToImport = [];
    const fileName = (req.file.originalname || '').toLowerCase();

    if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(req.file.buffer);
      const ws = wb.worksheets[0];
      if (!ws) {
        return res.status(400).json({ error: 'Az Excel fájl nem tartalmaz munkalapot!' });
      }

      // Szigorúan az A oszlop (1. oszlop = Tanuló neve) és G oszlop (7. oszlop = Osztály) a KRÉTA fájl alapján
      const nameColIndex = 1;
      const classColIndex = 7;

      ws.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return; // Fejléc kihagyása
        const studentName = String(row.getCell(nameColIndex).text || '').trim();
        const className = String(row.getCell(classColIndex).text || '').trim();
        if (studentName && className) {
          studentsToImport.push({
            student_name: studentName,
            class_name: className
          });
        }
      });
    } else {
      // CSV vagy szöveges formátum (Idézőjelek és határolók robusztus kezelésével - Report 14 / 35.)
      const content = req.file.buffer.toString('utf-8');
      const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

      function parseCsvLine(line) {
        const result = [];
        let current = '';
        let inQuotes = false;
        const delim = line.includes(';') ? ';' : (line.includes('\t') ? '\t' : ',');

        for (let i = 0; i < line.length; i++) {
          const char = line[i];
          if (char === '"') {
            if (inQuotes && line[i + 1] === '"') {
              current += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (char === delim && !inQuotes) {
            result.push(current.trim());
            current = '';
          } else {
            current += char;
          }
        }
        result.push(current.trim());
        return result;
      }

      let isFirst = true;
      for (const line of lines) {
        const parts = parseCsvLine(line);
        if (isFirst && (line.toLowerCase().includes('osztály') || line.toLowerCase().includes('név'))) {
          isFirst = false;
          continue;
        }
        isFirst = false;

        if (parts.length >= 7) {
          // Teljes KRÉTA CSV: A (0.) a tanuló neve, G (6.) az osztály
          const name = parts[0];
          const cls = parts[6];
          if (name && cls) {
            studentsToImport.push({ student_name: name, class_name: cls });
          }
        } else if (parts.length >= 2) {
          let name = parts[0];
          let cls = parts[1];
          if (/^\d+\.?[a-z]?$/i.test(parts[0])) {
            cls = parts[0];
            name = parts[1];
          }
          if (name && cls) {
            studentsToImport.push({ student_name: name, class_name: cls });
          }
        }
      }
    }

    if (studentsToImport.length === 0) {
      return res.status(400).json({ error: 'A fájl nem tartalmaz feldolgozható tanulói adatokat! Ellenőrizd, hogy az 1. oszlop a nevet, a 7. oszlop az osztályt tartalmazza-e!' });
    }

    const result = rosterRepo.importRosterStudents(studentsToImport);
    res.json({
      success: true,
      totalParsed: studentsToImport.length,
      insertedCount: result.insertedCount,
      classesCount: result.classesCount,
      classes: result.classes
    });
  } catch (err) {
    sendServerError(req, res, err, { context: 'Névsor importálás' });
  }
});

module.exports = router;
