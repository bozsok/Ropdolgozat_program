const express = require('express');
const path = require('path');
const config = require('../../config');
const { requireAdminAuth } = require('../middleware/auth');

const router = express.Router();

// Diák belépő és tesztíró felület (publikus)
router.get('/', (req, res) => {
  res.sendFile(path.join(config.publicDir, 'student.html'));
});

// Tanári fő vezérlőpult (A felület beépített PIN modallal védi a hozzáférést)
router.get('/admin', (req, res) => {
  res.sendFile(path.join(config.publicDir, 'admin.html'));
});

const protectedViewsDir = path.join(__dirname, '..', 'views');

// Tanári másodlagos kivetítő monitor (PIN védelem, nem publikus sablonból kiszolgálva)
router.get('/projector', requireAdminAuth, (req, res) => {
  res.sendFile(path.join(protectedViewsDir, 'projector.html'));
});

// Nyomtatható A4-es egyéni értékelőlapok sablonja (PIN védelem, nem publikus sablonból kiszolgálva)
router.get('/print', requireAdminAuth, (req, res) => {
  res.sendFile(path.join(protectedViewsDir, 'print-report.html'));
});

module.exports = router;

