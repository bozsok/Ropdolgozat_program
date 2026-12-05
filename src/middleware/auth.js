const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../../config');

const KNOWN_INSECURE_COOKIE_SECRET = 'ropdolgozat-titkos-kulcs-2026';
const KNOWN_DEFAULT_ADMIN_PIN = 'admin123';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 óra

let resolvedCookieSecret = null;

/**
 * Kriptográfiailag biztonságos, tartós aláírókulcs feloldása.
 * Ha a konfigurációban a régi gyári kulcs szerepel, a data/ könyvtárban tárolt
 * egyedi, 256 bites véletlen kulcsot használja (automatikusan létrehozva).
 */
function getEffectiveCookieSecret() {
  if (resolvedCookieSecret) return resolvedCookieSecret;

  const configured = typeof config.cookieSecret === 'string' ? config.cookieSecret.trim() : '';
  if (configured && configured !== KNOWN_INSECURE_COOKIE_SECRET) {
    resolvedCookieSecret = configured;
    return resolvedCookieSecret;
  }

  const secretPath = path.join(path.dirname(config.dbPath), '.cookie_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const stored = fs.readFileSync(secretPath, 'utf8').trim();
      if (stored.length >= 32) {
        resolvedCookieSecret = stored;
        return resolvedCookieSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600 });
    resolvedCookieSecret = generated;
    return resolvedCookieSecret;
  } catch (err) {
    throw new Error(
      `Nem sikerült a tartós COOKIE_SECRET kulcsfájl olvasása vagy létrehozása (${secretPath}): ${err.message}. ` +
      'Ellenőrizd az adatkönyvtár írási jogosultságait, vagy adj meg egyedi COOKIE_SECRET környezeti változót!'
    );
  }
}

function isDefaultAdminPin() {
  return String(config.adminPin) === KNOWN_DEFAULT_ADMIN_PIN;
}

// Időzítésbiztos titok-összehasonlítás (eltérő hosszúságú bemenetnél is állandó idejű)
function safeCompareSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// Szerveroldali aktív tanári munkamenetek (kijelentkezéskor és lejáratkor azonnal visszavonható)
const activeAdminSessions = new Map(); // sessionId -> expiresAt (ms)
const sessionRevokeListeners = new Set();

function onSessionRevoked(listener) {
  if (typeof listener !== 'function') return () => {};
  sessionRevokeListeners.add(listener);
  return () => sessionRevokeListeners.delete(listener);
}

function notifySessionRevoked(sid) {
  if (!sid) return;
  for (const listener of Array.from(sessionRevokeListeners)) {
    try {
      listener(sid);
    } catch {}
  }
}

function pruneExpiredSessions(now = Date.now()) {
  for (const [sid, expiresAt] of activeAdminSessions.entries()) {
    if (expiresAt <= now) {
      activeAdminSessions.delete(sid);
      notifySessionRevoked(sid);
    }
  }
}

// Időzített lejárat-ellenőrzés a nyitott védett socketek automatikus kiléptetéséhez (nem blokkolja a leállást)
const sessionPruneTimer = setInterval(() => pruneExpiredSessions(), 60 * 1000);
if (typeof sessionPruneTimer.unref === 'function') {
  sessionPruneTimer.unref();
}

// Aláírt, visszavonható token generálása a tanári munkamenethez
function generateToken() {
  const now = Date.now();
  pruneExpiredSessions(now);

  const timestamp = now.toString();
  const sid = crypto.randomBytes(16).toString('hex');
  activeAdminSessions.set(sid, now + SESSION_TTL_MS);

  const hmac = crypto.createHmac('sha256', getEffectiveCookieSecret());
  hmac.update(`admin:${config.adminPin}:${timestamp}:${sid}`);
  return `${timestamp}.${sid}.${hmac.digest('hex')}`;
}

// Token érvényességének ellenőrzése
function isValidToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [timestamp, sid, signature] = parts;
  if (!/^\d+$/.test(timestamp) || !/^[a-f0-9]{32}$/i.test(sid) || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }

  const hmac = crypto.createHmac('sha256', getEffectiveCookieSecret());
  hmac.update(`admin:${config.adminPin}:${timestamp}:${sid}`);
  const expectedSignature = hmac.digest('hex');

  // Időzítéses támadások elleni biztonságos összehasonlítás
  try {
    const sigBuf = Buffer.from(signature, 'hex');
    const expBuf = Buffer.from(expectedSignature, 'hex');
    if (sigBuf.length !== expBuf.length) return false;
    const isSignatureValid = crypto.timingSafeEqual(sigBuf, expBuf);
    if (!isSignatureValid) return false;

    const tokenTime = parseInt(timestamp, 10);
    const now = Date.now();
    if (now - tokenTime >= SESSION_TTL_MS || tokenTime > now + 60000) {
      if (activeAdminSessions.delete(sid)) notifySessionRevoked(sid);
      return false;
    }

    const expiresAt = activeAdminSessions.get(sid);
    if (!expiresAt || expiresAt <= now) {
      if (activeAdminSessions.delete(sid)) notifySessionRevoked(sid);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function getSessionIdFromToken(token) {
  if (!isValidToken(token)) return null;
  return token.split('.')[1] || null;
}

/**
 * Express middleware tanári jogosultság megköveteléséhez
 */
function requireAdminAuth(req, res, next) {
  const token = req.cookies ? req.cookies[config.cookieName] : null;

  if (isValidToken(token)) {
    req.isAdmin = true;
    return next();
  }

  // Ha API hívás
  const isApi = (req.originalUrl && req.originalUrl.startsWith('/api/')) || 
                (req.baseUrl && req.baseUrl.startsWith('/api/')) || 
                (req.path && req.path.startsWith('/api/')) || 
                req.xhr || 
                req.headers.accept?.includes('application/json');

  if (isApi) {
    return res.status(401).json({
      success: false,
      message: 'A művelethez tanári bejelentkezés szükséges!'
    });
  }

  // Ha védett böngészős navigáció (pl. /print, /projector bejelentkezés nélkül), átirányítás a tanári vezérlőpultra
  return res.redirect('/admin');
}

/**
 * Tanári bejelentkezés végrehajtása
 */
function loginAdmin(res, pin) {
  if (!safeCompareSecret(String(pin), String(config.adminPin))) {
    return false;
  }

  const token = generateToken();
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS // 24 óra
  });
  return true;
}

/**
 * Tanári kijelentkezés (szerveroldali munkamenet-visszavonással és sütitörléssel)
 */
function logoutAdmin(res, token = null) {
  if (typeof token === 'string') {
    const parts = token.split('.');
    if (parts.length === 3 && parts[1]) {
      const sid = parts[1];
      activeAdminSessions.delete(sid);
      notifySessionRevoked(sid);
    }
  }
  res.clearCookie(config.cookieName, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax'
  });
}

// Rate limiting a tanári bejelentkezési kísérletekhez (brute-force védelem)
const loginAttempts = new Map(); // ip -> { count: number, blockedUntil: number, lastAttemptAt: number }

function pruneLoginAttempts(now = Date.now()) {
  if (loginAttempts.size <= 200) return;
  for (const [ip, attempt] of loginAttempts.entries()) {
    const expiredBlock = attempt.blockedUntil && now >= attempt.blockedUntil;
    const staleAttempt = !attempt.blockedUntil && attempt.lastAttemptAt && (now - attempt.lastAttemptAt > 15 * 60 * 1000);
    if (expiredBlock || staleAttempt) {
      loginAttempts.delete(ip);
    }
  }
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const attempt = loginAttempts.get(ip);
  if (!attempt) return { allowed: true };

  if (attempt.blockedUntil && now < attempt.blockedUntil) {
    const remainingSec = Math.ceil((attempt.blockedUntil - now) / 1000);
    return { 
      allowed: false, 
      message: `Túl sok sikertelen próbálkozás! Biztonsági okokból kérjük, várj még ${remainingSec} másodpercet.` 
    };
  }

  if (attempt.blockedUntil && now >= attempt.blockedUntil) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }

  return { allowed: true };
}

function recordFailedLogin(ip) {
  const now = Date.now();
  pruneLoginAttempts(now);
  const attempt = loginAttempts.get(ip) || { count: 0, blockedUntil: 0, lastAttemptAt: now };
  attempt.count += 1;
  attempt.lastAttemptAt = now;
  if (attempt.count >= 5) {
    attempt.blockedUntil = now + (60 * 1000); // 1 perc tiltás 5 sikertelen kísérlet után
  }
  loginAttempts.set(ip, attempt);
  return attempt;
}

function recordSuccessfulLogin(ip) {
  loginAttempts.delete(ip);
}

module.exports = {
  requireAdminAuth,
  isValidToken,
  loginAdmin,
  logoutAdmin,
  checkLoginRateLimit,
  recordFailedLogin,
  recordSuccessfulLogin,
  getEffectiveCookieSecret,
  isDefaultAdminPin,
  getSessionIdFromToken,
  onSessionRevoked
};

