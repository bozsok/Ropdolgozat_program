/**
 * httpError.js - Egységes szerveroldali (5xx) és adattár-hibakezelő segédfüggvények az API routerekhez
 */

function isInternalRuntimeError(err) {
  return (
    err instanceof TypeError ||
    err instanceof ReferenceError ||
    err instanceof RangeError ||
    err instanceof SyntaxError ||
    err instanceof URIError ||
    err instanceof EvalError
  );
}

function getRepoErrorHttpStatus(err) {
  if (isInternalRuntimeError(err)) {
    return 500;
  }
  const raw = Number.isInteger(err && err.statusCode) ? err.statusCode : (err && err.status);
  if (Number.isInteger(raw) && raw >= 400 && raw <= 599) {
    return raw;
  }
  // Fail-closed: minden explicit 4xx státusz nélküli (jelöletlen) hiba belső szerverhibának (500) minősül
  return 500;
}

/**
 * Váratlan 5xx kiszolgálói hiba egységes naplózása és biztonságos kliensválasz küldése
 * (belső hibaüzenet kiszivárgása nélkül, az 'error' mező és 'requestId' megőrzésével).
 */
function sendServerError(req, res, err, { context = 'API hiba', status = 500, code = undefined } = {}) {
  const reqId = (req && req.requestId) || 'unknown';
  const httpStatus = (Number.isInteger(status) && status >= 500 && status <= 599) ? status : 500;
  console.error(`[${reqId}] ${context}:`, err);

  const payload = {
    error: `Belső szerverhiba történt! (Kérésazonosító: ${reqId})`,
    requestId: reqId
  };
  if (code) {
    payload.code = code;
  }
  return res.status(httpStatus).json(payload);
}

/**
 * Adattár- és üzleti hibák leképezése:
 * - 4xx esetén a megszokott üzleti hibaüzenet és hibakód megy vissza.
 * - 5xx esetén a sendServerError általános, kérésazonosítós választ ad.
 */
function sendRepoError(req, res, err, context = 'API művelet') {
  const status = getRepoErrorHttpStatus(err);
  if (status >= 500) {
    return sendServerError(req, res, err, {
      context,
      status,
      code: err && err.code ? err.code : undefined
    });
  }
  const payload = { error: (err && err.message) || 'Érvénytelen kérés!' };
  if (err && err.code) {
    payload.code = err.code;
  }
  return res.status(status).json(payload);
}

module.exports = {
  getRepoErrorHttpStatus,
  sendServerError,
  sendRepoError
};
