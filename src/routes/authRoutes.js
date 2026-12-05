const express = require('express');
const config = require('../../config');
const {
  isValidToken,
  loginAdmin,
  logoutAdmin,
  checkLoginRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
  isDefaultAdminPin
} = require('../middleware/auth');

const router = express.Router();

/* ==========================================================================
   1. HITELESÍTÉS (AUTH)
   ========================================================================== */

router.post('/auth/login', (req, res) => {
  const clientIp = req.ip || req.connection?.remoteAddress || '127.0.0.1';
  const rateLimitStatus = checkLoginRateLimit(clientIp);
  if (!rateLimitStatus.allowed) {
    return res.status(429).json({ success: false, message: rateLimitStatus.message });
  }

  const { pin } = req.body;
  if (!pin) {
    return res.status(400).json({ success: false, message: 'A PIN-kód megadása kötelező!' });
  }

  const success = loginAdmin(res, pin);
  if (success) {
    recordSuccessfulLogin(clientIp);
    return res.json({ success: true, message: 'Sikeres bejelentkezés!', isDefaultPin: isDefaultAdminPin() });
  }

  const attempt = recordFailedLogin(clientIp);
  const remaining = 5 - attempt.count;
  const msg = remaining > 0
    ? `Helytelen tanári PIN-kód! Még ${remaining} próbálkozási lehetőség maradt.`
    : 'Helytelen tanári PIN-kód! Túl sok sikertelen kísérlet miatt a bejelentkezés 1 percre zárolva.';

  return res.status(401).json({ success: false, message: msg });
});

router.post('/auth/logout', (req, res) => {
  const token = req.cookies ? req.cookies[config.cookieName] : null;
  logoutAdmin(res, token);
  res.json({ success: true, message: 'Sikeres kijelentkezés!' });
});

router.get('/auth/check', (req, res) => {
  const token = req.cookies ? req.cookies[config.cookieName] : null;
  const isAuthenticated = isValidToken(token);
  if (isAuthenticated) {
    return res.json({ isAuthenticated: true, isDefaultPin: isDefaultAdminPin() });
  }
  res.json({ isAuthenticated: false });
});

module.exports = router;
