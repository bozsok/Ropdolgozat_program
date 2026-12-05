const express = require('express');
const authRoutes = require('./authRoutes');
const rosterRoutes = require('./rosterRoutes');
const quizRoutes = require('./quizRoutes');
const sessionRoutes = require('./sessionRoutes');
const studentRoutes = require('./studentRoutes');
const systemRoutes = require('./systemRoutes');

const router = express.Router();

// Globális no-store cache fejléc minden dinamikus API végponthoz (Report 14 / 10. pont)
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

/* ==========================================================================
   API ROUTEREK ÖSSZEÁLLÍTÁSA (az eredeti útvonalsorrend megőrzésével)
   ========================================================================== */

router.use(authRoutes);
router.use(rosterRoutes);
router.use(quizRoutes);
router.use(sessionRoutes);
router.use(studentRoutes);
router.use(systemRoutes);

module.exports = router;
