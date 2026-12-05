const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { EventEmitter } = require('events');
const { spawnSync } = require('child_process');
const os = require('os');
const config = require('../config');
const db = require('../src/db/init');
const auth = require('../src/middleware/auth');
const quizRepo = require('../src/db/quizRepo');
const rosterRepo = require('../src/db/rosterRepo');
const sessionRepo = require('../src/db/sessionRepo');
const backup = require('../src/services/backup');
const initLiveHandler = require('../src/sockets/liveHandler');
const { startServer, gracefulShutdown } = require('../server');

async function httpReq(port, reqPath, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, raw, json });
      });
    });
    req.on('error', reject);
    if (body) req.write(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function runTests() {
  console.log('================================================================');
  console.log('   AUDIT JAVÍTÁSOK (1–5. LÉPÉS) REGRESSZIÓS TESZTCSOMAG         ');
  console.log('================================================================\n');

  // -------------------------------------------------------------------------
  // 1. LÉPÉS: Socket bemeneti védelem és hibás sütidekódolás
  // -------------------------------------------------------------------------
  console.log('--- 1. TESZT: liveHandler bemeneti védelem és hibás cookie ---');
  const fakeIo = new EventEmitter();
  fakeIo.to = () => ({ emit: () => {} });
  initLiveHandler(fakeIo);

  const fakeSocket = new EventEmitter();
  fakeSocket.id = 'test-socket-audit-1';
  fakeSocket.request = { headers: { cookie: `${config.cookieName}=%E0%A4%A` } };
  fakeSocket.joinedRooms = [];
  fakeSocket.emitted = [];
  fakeSocket.join = (room) => fakeSocket.joinedRooms.push(room);
  fakeSocket.leave = () => {};
  const origEmit = fakeSocket.emit.bind(fakeSocket);
  fakeSocket.emit = (ev, data) => {
    fakeSocket.emitted.push({ ev, data });
    if (ev !== 'error') return origEmit(ev, data);
    return true;
  };

  fakeIo.emit('connection', fakeSocket);

  // Hibás payloadok egyike sem dobhat kivételt
  origEmit('join:session', null);
  origEmit('join:session', undefined);
  origEmit('join:session', ['not', 'object']);
  origEmit('join:session', { sessionId: 1, role: 'superadmin' });
  origEmit('join:session', { sessionId: 1, role: 'teacher' }); // hibás %E0%A4%A cookie!
  origEmit('join:session', { sessionId: 1, role: 'projector' }); // 2. lépés: auth nélkül elutasítva!
  origEmit('leave:session', null);
  origEmit('teacher:kick_participant', null);
  origEmit('student:get_occupied', null);
  let claimCbResult = null;
  origEmit('student:claim_name', null, (res) => { claimCbResult = res; });

  assert.strictEqual(fakeSocket.joinedRooms.length, 0, 'Hibás / jogosulatlan kérések nem csatlakozhatnak szobába!');
  assert.strictEqual(claimCbResult && claimCbResult.success, false, 'Hibás claim_name callbacknek success:false kell!');
  console.log('✓ liveHandler minden hibás payloadot és sérült sütit biztonságosan kezelt.');

  // -------------------------------------------------------------------------
  // 2. & 3. LÉPÉS: Kivetítő védelme, tartós COOKIE_SECRET és visszavonható token
  // -------------------------------------------------------------------------
  console.log('\n--- 2–3. TESZT: Kivetítő védelme, COOKIE_SECRET és kijelentkezés ---');
  const secret = auth.getEffectiveCookieSecret();
  assert.ok(secret && secret.length >= 32, 'Az effektív aláírókulcs legalább 32 karakteres legyen!');
  assert.notStrictEqual(secret, 'ropdolgozat-titkos-kulcs-2026', 'Nem maradhat a nyilvános gyári COOKIE_SECRET!');

  const { port } = await startServer({ port: 0, host: '127.0.0.1', silent: true });
  try {
    // Hitelesítés nélküli kivetítő-hozzáférés tiltása
    const projPageAnon = await httpReq(port, '/projector');
    assert.strictEqual(projPageAnon.status, 302, '/projector bejelentkezés nélkül átirányítson!');
    assert.strictEqual(projPageAnon.headers.location, '/admin');

    const projHtmlAnon = await httpReq(port, '/projector.html');
    assert.strictEqual(projHtmlAnon.status, 302, '/projector.html átirányítson!');

    const projApiAnon = await httpReq(port, '/api/sessions/1/projector-matrix');
    assert.strictEqual(projApiAnon.status, 401, '/api/sessions/:id/projector-matrix 401-et adjon auth nélkül!');

    const checkAnon = await httpReq(port, '/api/auth/check');
    assert.strictEqual(checkAnon.json.isAuthenticated, false);
    assert.strictEqual(checkAnon.json.isDefaultPin, undefined, 'Hitelesítetlenül ne árulja el, hogy gyári-e a PIN!');

    // Bejelentkezés
    const loginRes = await httpReq(port, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { pin: config.adminPin }
    });
    assert.strictEqual(loginRes.status, 200, 'Tanári bejelentkezés sikertelen!');
    const setCookie = (loginRes.headers['set-cookie'] || [])[0];
    assert.ok(setCookie, 'Bejelentkezéskor süti kell!');
    const cookieHeader = setCookie.split(';')[0];

    // Bejelentkezve a /projector és az /api/auth/check működik
    const projPageAuth = await httpReq(port, '/projector', { headers: { Cookie: cookieHeader } });
    assert.strictEqual(projPageAuth.status, 200, 'Bejelentkezett tanár elérje a /projector oldalt!');

    const checkAuth = await httpReq(port, '/api/auth/check', { headers: { Cookie: cookieHeader } });
    assert.strictEqual(checkAuth.json.isAuthenticated, true);

    // Nyitott tanári és kivetítő socketek csatlakoztatása a bejelentkezett sütivel
    const createAuthSocket = (id) => {
      const s = new EventEmitter();
      s.id = id;
      s.request = { headers: { cookie: cookieHeader } };
      s.rooms = new Set();
      s.revokedEvents = [];
      s.join = (r) => s.rooms.add(r);
      s.leave = (r) => s.rooms.delete(r);
      const rawEmit = s.emit.bind(s);
      s._trigger = rawEmit;
      s.emit = (ev, data) => {
        if (ev === 'auth:revoked') s.revokedEvents.push(data);
        if (ev !== 'error') return rawEmit(ev, data);
        return true;
      };
      fakeIo.emit('connection', s);
      return s;
    };

    const teacherSock = createAuthSocket('audit-teacher-sock');
    const projectorSock = createAuthSocket('audit-projector-sock');
    teacherSock._trigger('join:session', { sessionId: 999, role: 'teacher' });
    projectorSock._trigger('join:session', { sessionId: 999, role: 'projector' });
    assert.strictEqual(teacherSock.rooms.has('session_999_teacher'), true, 'Tanári socketnek csatlakoznia kell!');
    assert.strictEqual(projectorSock.rooms.has('session_999_projector'), true, 'Kivetítő socketnek csatlakoznia kell!');

    // Kijelentkezés -> a korábbi süti szerveroldalon is azonnal érvénytelenedik ÉS a nyitott socketek kilépnek!
    const logoutRes = await httpReq(port, '/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: cookieHeader }
    });
    assert.strictEqual(logoutRes.status, 200);

    assert.strictEqual(teacherSock.rooms.has('session_999_teacher'), false, 'Kijelentkezéskor a nyitott tanári socketnek ki kell lépnie!');
    assert.strictEqual(projectorSock.rooms.has('session_999_projector'), false, 'Kijelentkezéskor a nyitott kivetítő socketnek ki kell lépnie!');
    assert.strictEqual(teacherSock.revokedEvents.length, 1, 'Tanári socket kapjon auth:revoked értesítést!');
    assert.strictEqual(projectorSock.revokedEvents.length, 1, 'Kivetítő socket kapjon auth:revoked értesítést!');

    const afterLogoutCheck = await httpReq(port, '/api/auth/check', { headers: { Cookie: cookieHeader } });
    assert.strictEqual(afterLogoutCheck.json.isAuthenticated, false, 'Kijelentkezés után a régi token nem lehet érvényes!');

    const projAfterLogout = await httpReq(port, '/api/sessions/1/projector-matrix', { headers: { Cookie: cookieHeader } });
    assert.strictEqual(projAfterLogout.status, 401, 'Kijelentkezés után a régi tokennel a kivetítő API is 401 legyen!');

    // Tartós COOKIE_SECRET két elfogadási esete külön gyermekfolyamatokban:
    // (a) újraindítás után azonos kulcs, (b) nem írható kulcsfájl egyértelmű hibajelzése
    const secretTestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'okoskodo_secret_test_'));
    try {
      const secretDbPath = path.join(secretTestDir, 'test.db');
      const envBase = { ...process.env, DB_PATH: secretDbPath };
      delete envBase.COOKIE_SECRET;
      const run1 = spawnSync(process.execPath, ['-e', "const a = require('./src/middleware/auth'); console.log(a.getEffectiveCookieSecret());"], { cwd: path.join(__dirname, '..'), env: envBase, encoding: 'utf8' });
      const run2 = spawnSync(process.execPath, ['-e', "const a = require('./src/middleware/auth'); console.log(a.getEffectiveCookieSecret());"], { cwd: path.join(__dirname, '..'), env: envBase, encoding: 'utf8' });
      assert.strictEqual(run1.status, 0);
      assert.strictEqual(run2.status, 0);
      assert.strictEqual(run1.stdout.trim(), run2.stdout.trim(), 'Újraindítás után azonos tartós COOKIE_SECRET kulcsot kell betölteni!');
      assert.ok(run1.stdout.trim().length >= 64);

      const blockedDir = path.join(secretTestDir, 'blocked');
      fs.mkdirSync(path.join(blockedDir, '.cookie_secret'), { recursive: true }); // könyvtár a kulcsfájl helyén -> garantált írás/olvasási hiba
      const envBlocked = { ...process.env, DB_PATH: path.join(blockedDir, 'test.db') };
      delete envBlocked.COOKIE_SECRET;
      const runFail = spawnSync(process.execPath, ['-e', "const a = require('./src/middleware/auth'); a.getEffectiveCookieSecret();"], { cwd: path.join(__dirname, '..'), env: envBlocked, encoding: 'utf8' });
      assert.notStrictEqual(runFail.status, 0, 'Nem írható kulcsfájl esetén hibával kell leállni, nem szabad csendben memóriabeli kulcsra váltani!');
      assert.ok(runFail.stderr.includes('COOKIE_SECRET'), 'A hibaüzenet egyértelműen utaljon a COOKIE_SECRET kulcsfájlra!');
    } finally {
      fs.rmSync(secretTestDir, { recursive: true, force: true });
    }
    console.log('✓ Kivetítő védelme, nyitott socketek visszavonása, tartós COOKIE_SECRET és íráshiba-jelzés igazolt.');

    // -------------------------------------------------------------------------
    // 5. LÉPÉS: Azonos nevű tanulók évfolyamszintű dolgozatban
    // -------------------------------------------------------------------------
    console.log('\n--- 5. TESZT: Azonos nevű tanulók (7.a és 7.b) egy dolgozatban ---');
    for (const act of sessionRepo.getActiveSessions()) {
      sessionRepo.finishSession(act.id);
    }

    const stu7a = rosterRepo.addStudent('7.a', 'Kovács Péter');
    const stu7b = rosterRepo.addStudent('7.b', 'Kovács Péter');
    assert.notStrictEqual(stu7a.id, stu7b.id);

    const quiz = quizRepo.createQuiz({
      subject_id: 1,
      title: 'Audit Azonos Nevű Teszt',
      subject_grade: '7',
      default_time_limit_min: 10,
      questions: [{
        question_order: 1,
        question_type: 'ABCD',
        question_text: 'Mi 2+2?',
        options: ['3', '4', '5', '6'],
        correct_answer: '4',
        explanation: '4',
        points: 1.0
      }]
    });

    const sess = sessionRepo.startSession({
      subject_id: 1,
      grade_level: '7',
      quiz_id: quiz.id,
      class_name: '',
      mode: 'STUDENT_PACED',
      time_limit_min: 10
    });

    const j1 = sessionRepo.joinSession({
      session_id: sess.id,
      student_id: stu7a.id,
      student_name: 'Kovács Péter',
      pc_number: 1
    });
    const j2 = sessionRepo.joinSession({
      session_id: sess.id,
      student_id: stu7b.id,
      student_name: 'Kovács Péter',
      pc_number: 2
    });

    assert.notStrictEqual(j1.participant.id, j2.participant.id, 'A két névrokon külön résztvevőként csatlakozzon!');
    assert.notStrictEqual(j1.participant.session_token, j2.participant.session_token);

    // Ugyanaz a student_id token nélkül továbbra is elutasítva
    let dupBlocked = false;
    try {
      sessionRepo.joinSession({
        session_id: sess.id,
        student_id: stu7a.id,
        student_name: 'Kovács Péter',
        pc_number: 3
      });
    } catch {
      dupBlocked = true;
    }
    assert.strictEqual(dupBlocked, true, 'Ugyanaz a student_id token nélkül továbbra sem veheti át a munkamenetet!');

    // Külön válaszok leadása
    sessionRepo.submitAnswer({ participant_id: j1.participant.id, question_id: quiz.questions[0].id, submitted_answer: '4' });
    sessionRepo.submitAnswer({ participant_id: j2.participant.id, question_id: quiz.questions[0].id, submitted_answer: '3' });

    // 4. LÉPÉS (1. rész): Aktív dolgozat mellett a restore elutasítva (409)
    console.log('\n--- 4. TESZT: Rendszermentés visszaállítása (aktív tiltás + képtár csere) ---');
    const dummyZip = path.join(path.dirname(config.dbPath), 'audit_dummy.zip');
    fs.writeFileSync(dummyZip, 'not-even-used');
    let activeRestoreBlocked = false;
    try {
      backup.restoreSystemBackup(dummyZip);
    } catch (e) {
      activeRestoreBlocked = e.status === 409;
    } finally {
      if (fs.existsSync(dummyZip)) fs.unlinkSync(dummyZip);
    }
    assert.strictEqual(activeRestoreBlocked, true, 'Aktív dolgozat mellett 409-cel el kell utasítani a visszaállítást!');

    // Dolgozat lezárása, majd mindkét azonos nevű tanuló törlése a névsorból (ON DELETE SET NULL nem okozhat UNIQUE hibát!)
    sessionRepo.finishSession(sess.id);
    rosterRepo.removeStudent(stu7a.id);
    rosterRepo.removeStudent(stu7b.id);
    console.log('✓ Két azonos nevű tanuló párhuzamos belépése, válaszadása és utólagos névsortörlése hibátlan.');

    // 4. LÉPÉS (2. rész): Mentéskori kép megmarad, mentés utáni későbbi kép eltűnik a visszaállításkor!
    const quizImgDir = path.join(config.uploadsDir, 'quizzes', 'quiz-audit-img');
    fs.mkdirSync(quizImgDir, { recursive: true });
    const beforeImg = path.join(quizImgDir, 'before.png');
    const afterImg = path.join(quizImgDir, 'after_later.png');
    fs.writeFileSync(beforeImg, 'BEFORE_IMG');

    const bStream = await backup.createSystemBackupStream();
    const auditBackupZip = path.join(path.dirname(config.dbPath), 'audit_restore_imgs.zip');
    await new Promise((resolve, reject) => {
      const ws = fs.createWriteStream(auditBackupZip);
      bStream.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      bStream.finalize();
    });

    // Mentés után új kép kerül be, a régi törlődik
    fs.unlinkSync(beforeImg);
    fs.writeFileSync(afterImg, 'AFTER_LATER_IMG');
    assert.strictEqual(fs.existsSync(afterImg), true);

    // 4. LÉPÉS (3. rész): Kibontás előtti méretkorlát ellenőrzése (szolgáltatás + HTTP /api/admin/restore 413!)
    const prevMaxRestore = process.env.RESTORE_MAX_BYTES;
    let sizeLimitBlocked = false;
    try {
      process.env.RESTORE_MAX_BYTES = '1024';
      backup.restoreSystemBackup(auditBackupZip);
    } catch (sizeErr) {
      sizeLimitBlocked = sizeErr.statusCode === 413;
    } finally {
      if (prevMaxRestore === undefined) delete process.env.RESTORE_MAX_BYTES;
      else process.env.RESTORE_MAX_BYTES = prevMaxRestore;
    }
    assert.strictEqual(sizeLimitBlocked, true, 'A méretkorlátot meghaladó ZIP-et 413-as alkalmazási hibával kell elutasítani!');

    // HTTP végpont ellenőrzése: érvényes HTTP 413 státuszkód (nem exit code 1 RangeError!)
    const loginRes2 = await httpReq(port, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { pin: config.adminPin }
    });
    const adminCookie2 = (loginRes2.headers['set-cookie'] || [])[0].split(';')[0];
    const boundary = '----AuditRestoreBoundary7MA4YWxkTrZu0gW';
    const zipBytes = fs.readFileSync(auditBackupZip);
    const bodyStart = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="backupFile"; filename="audit.zip"\r\nContent-Type: application/zip\r\n\r\n`,
      'utf8'
    );
    const bodyEnd = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const multipartBody = Buffer.concat([bodyStart, zipBytes, bodyEnd]);

    process.env.RESTORE_MAX_BYTES = '1024';
    let restoreHttpRes;
    try {
      restoreHttpRes = await httpReq(port, '/api/admin/restore', {
        method: 'POST',
        headers: {
          Cookie: adminCookie2,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': multipartBody.length
        },
        body: multipartBody
      });
    } finally {
      if (prevMaxRestore === undefined) delete process.env.RESTORE_MAX_BYTES;
      else process.env.RESTORE_MAX_BYTES = prevMaxRestore;
    }
    assert.strictEqual(restoreHttpRes.status, 413, 'A /api/admin/restore végpontnak 413-as HTTP státuszkódot kell adnia túlméretes ZIP-nél!');
    assert.ok(restoreHttpRes.json && restoreHttpRes.json.error, 'A /api/admin/restore válasza érvényes JSON hibaobjektum legyen!');

    // Csonkolt / sérült ZIP ellenőrzése a HTTP /api/admin/restore végponton -> 400 (nem 500!)
    const truncatedBytes = zipBytes.subarray(0, Math.min(64, zipBytes.length));
    const truncatedMultipart = Buffer.concat([bodyStart, truncatedBytes, bodyEnd]);
    const truncHttpRes = await httpReq(port, '/api/admin/restore', {
      method: 'POST',
      headers: {
        Cookie: adminCookie2,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': truncatedMultipart.length
      },
      body: truncatedMultipart
    });
    assert.strictEqual(truncHttpRes.status, 400, 'Csonkolt ZIP esetén a /api/admin/restore végpontnak 400-as HTTP státuszkódot kell adnia!');
    assert.ok(truncHttpRes.json && truncHttpRes.json.error, 'Csonkolt ZIP esetén érvényes JSON hibaüzenet kell!');

    backup.restoreSystemBackup(auditBackupZip);
    if (fs.existsSync(auditBackupZip)) fs.unlinkSync(auditBackupZip);

    assert.strictEqual(fs.existsSync(beforeImg), true, 'A mentéskori képnek vissza kell állnia!');
    assert.strictEqual(fs.existsSync(afterImg), false, 'A mentés utáni későbbi képnek el kell tűnnie visszaállításkor!');
    console.log('✓ Rendszermentés visszaállítása tiltott aktív dolgozatnál, méretkorláttal védett, és tisztán cseréli a képtárat.');
  } finally {
    await gracefulShutdown('AUDIT_TEST_DONE');
  }

  console.log('\n================================================================');
  console.log('🎉 MINDEN AUDIT-JAVÍTÁSI REGRESSZIÓS TESZT SIKERES! 🎉');
  console.log('================================================================\n');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ AUDIT TESZT HIBA:', err);
  process.exit(1);
});
