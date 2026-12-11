const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { EventEmitter } = require('events');
const { spawnSync } = require('child_process');
const os = require('os');
const zlib = require('zlib');
const config = require('../config');
const db = require('../src/db/init');
const auth = require('../src/middleware/auth');
const quizRepo = require('../src/db/quizRepo');
const rosterRepo = require('../src/db/rosterRepo');
const sessionRepo = require('../src/db/sessionRepo');
const backup = require('../src/services/backup');
const exporter = require('../src/services/exporter');
const quizTransfer = require('../src/services/quizTransfer');
const diagnosticsService = require('../src/services/diagnostics');
const initLiveHandler = require('../src/sockets/liveHandler');
const { io, startServer, gracefulShutdown } = require('../server');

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

    // Bejelentkezve a /projector, /print és az /api/auth/check működik, és globális biztonsági fejlécek jelen vannak
    assert.strictEqual(fs.existsSync(path.join(config.publicDir, 'projector.html')), false, 'projector.html nem lehet a public/ mappában!');
    assert.strictEqual(fs.existsSync(path.join(config.publicDir, 'print-report.html')), false, 'print-report.html nem lehet a public/ mappában!');

    const projPageAuth = await httpReq(port, '/projector', { headers: { Cookie: cookieHeader } });
    assert.strictEqual(projPageAuth.status, 200, 'Bejelentkezett tanár elérje a /projector oldalt!');
    assert.strictEqual(projPageAuth.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(projPageAuth.headers['x-frame-options'], 'SAMEORIGIN');
    assert.strictEqual(projPageAuth.headers['referrer-policy'], 'no-referrer');

    const printPageAuth = await httpReq(port, '/print', { headers: { Cookie: cookieHeader } });
    assert.strictEqual(printPageAuth.status, 200, 'Bejelentkezett tanár elérje a /print oldalt!');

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

    // 4. LÉPÉS (4. rész): Hamisított fejlécű ZIP írás közbeni (stream) méretkorlát-tesztje
    // A fejléc 100 bájtot hazudik (átjut az 1024 bájtos előzetes ellenőrzésen), de 8192 valódi bájtra bomlik ki!
    const rawPayload = Buffer.alloc(8192, 0x41);
    const deflated = zlib.deflateRawSync(rawPayload);
    const entryNameBuf = Buffer.from('data/ropdolgozat.db', 'utf8');
    const fakeDeclaredSize = 100;
    // CRC32 (a stream-olvasás az 1024. bájt túllépésekor megszakad, mielőtt a stream végére érne)
    const lfh = Buffer.alloc(30 + entryNameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0); // local file header signature
    lfh.writeUInt16LE(20, 4);         // version needed
    lfh.writeUInt16LE(0, 6);          // flags
    lfh.writeUInt16LE(8, 8);          // method: deflate
    lfh.writeUInt32LE(0, 14);         // crc32
    lfh.writeUInt32LE(deflated.length, 18);
    lfh.writeUInt32LE(fakeDeclaredSize, 22);
    lfh.writeUInt16LE(entryNameBuf.length, 26);
    entryNameBuf.copy(lfh, 30);

    const cdOffset = lfh.length + deflated.length;
    const cdh = Buffer.alloc(46 + entryNameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0); // central dir signature
    cdh.writeUInt16LE(20, 4);         // version made by
    cdh.writeUInt16LE(20, 6);         // version needed
    cdh.writeUInt16LE(8, 10);         // method: deflate
    cdh.writeUInt32LE(0, 16);         // crc32
    cdh.writeUInt32LE(deflated.length, 20);
    cdh.writeUInt32LE(fakeDeclaredSize, 24);
    cdh.writeUInt16LE(entryNameBuf.length, 28);
    cdh.writeUInt32LE(0, 42);         // local header offset
    entryNameBuf.copy(cdh, 46);

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
    eocd.writeUInt16LE(1, 8);          // entries on disk
    eocd.writeUInt16LE(1, 10);         // total entries
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const spoofedZipPath = path.join(path.dirname(config.dbPath), 'spoofed_size_bomb.zip');
    fs.writeFileSync(spoofedZipPath, Buffer.concat([lfh, deflated, cdh, eocd]));
    let streamLimitBlocked = false;
    try {
      process.env.RESTORE_MAX_BYTES = '1024';
      backup.restoreSystemBackup(spoofedZipPath);
    } catch (streamErr) {
      streamLimitBlocked = streamErr.statusCode === 413;
    } finally {
      if (prevMaxRestore === undefined) delete process.env.RESTORE_MAX_BYTES;
      else process.env.RESTORE_MAX_BYTES = prevMaxRestore;
      if (fs.existsSync(spoofedZipPath)) fs.unlinkSync(spoofedZipPath);
    }
    assert.strictEqual(streamLimitBlocked, true, 'Hamisított fejlécű ZIP-nél az írás közbeni másolóciklusnak 413-mal meg kell állnia!');

    backup.restoreSystemBackup(auditBackupZip);
    if (fs.existsSync(auditBackupZip)) fs.unlinkSync(auditBackupZip);

    assert.strictEqual(fs.existsSync(beforeImg), true, 'A mentéskori képnek vissza kell állnia!');
    assert.strictEqual(fs.existsSync(afterImg), false, 'A mentés utáni későbbi képnek el kell tűnnie visszaállításkor!');
    console.log('✓ Rendszermentés visszaállítása tiltott aktív dolgozatnál, méretkorláttal védett, és tisztán cseréli a képtárat.');

    // 6. TESZT: Multer 2.x képfeltöltés (érvényes PNG -> 200, tiltott .txt -> elutasítva)
    console.log('\n--- 6. TESZT: Multer 2.x képfeltöltés és napi automatikus mentés ---');
    const loginRes3 = await httpReq(port, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { pin: config.adminPin }
    });
    const adminCookie3 = (loginRes3.headers['set-cookie'] || [])[0].split(';')[0];
    const pngTiny = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
    const imgBoundary = '----AuditImgBoundary7MA4YWxkTrZu0gW';
    const pngBody = Buffer.concat([
      Buffer.from(`--${imgBoundary}\r\nContent-Disposition: form-data; name="image"; filename="ok.png"\r\nContent-Type: image/png\r\n\r\n`, 'utf8'),
      pngTiny,
      Buffer.from(`\r\n--${imgBoundary}--\r\n`, 'utf8')
    ]);
    const uploadOk = await httpReq(port, '/api/admin/upload-image', {
      method: 'POST',
      headers: {
        Cookie: adminCookie3,
        'Content-Type': `multipart/form-data; boundary=${imgBoundary}`,
        'Content-Length': pngBody.length
      },
      body: pngBody
    });
    assert.strictEqual(uploadOk.status, 200, 'Multer 2.x érvényes PNG képfeltöltés sikeres legyen!');
    assert.ok(uploadOk.json && uploadOk.json.imagePath, 'A feltöltött kép útvonala visszatérjen!');

    const badFileBody = Buffer.concat([
      Buffer.from(`--${imgBoundary}\r\nContent-Disposition: form-data; name="image"; filename="evil.txt"\r\nContent-Type: text/plain\r\n\r\nhello`, 'utf8'),
      Buffer.from(`\r\n--${imgBoundary}--\r\n`, 'utf8')
    ]);
    const uploadBad = await httpReq(port, '/api/admin/upload-image', {
      method: 'POST',
      headers: {
        Cookie: adminCookie3,
        'Content-Type': `multipart/form-data; boundary=${imgBoundary}`,
        'Content-Length': badFileBody.length
      },
      body: badFileBody
    });
    assert.notStrictEqual(uploadBad.status, 200, 'Tiltott kiterjesztésű fájlt a Multer 2.x utasítsa el!');

    // Automatikus napi mentés + duplikáció-elkerülés
    const autoDir = path.join(path.dirname(config.dbPath), 'test_auto_backups');
    const b1 = await backup.createScheduledBackupFile(autoDir, { keepCount: 2 });
    assert.strictEqual(b1.skipped, false, 'Az első napi mentésnek el kell készülnie!');
    assert.strictEqual(fs.existsSync(b1.path), true, 'A napi mentésfájlnak léteznie kell!');
    const b2 = await backup.createScheduledBackupFile(autoDir, { keepCount: 2 });
    assert.strictEqual(b2.skipped, true, 'Ugyanazon a napon ne készítsen duplikált napi mentést!');
    assert.strictEqual(b2.reason, 'already_exists_today');
    fs.rmSync(autoDir, { recursive: true, force: true });

    // REQUIRE_CUSTOM_PIN=true elutasítja a gyári PIN-t
    const prevStrict = process.env.REQUIRE_CUSTOM_PIN;
    process.env.REQUIRE_CUSTOM_PIN = 'true';
    let strictRejected = false;
    try {
      if (auth.isDefaultAdminPin()) {
        await startServer({ port: 0, host: '127.0.0.1', silent: true });
      } else {
        strictRejected = true;
      }
    } catch (strictErr) {
      strictRejected = String(strictErr.message || '').includes('REQUIRE_CUSTOM_PIN');
    } finally {
      if (prevStrict === undefined) delete process.env.REQUIRE_CUSTOM_PIN;
      else process.env.REQUIRE_CUSTOM_PIN = prevStrict;
    }
    assert.strictEqual(strictRejected, true, 'REQUIRE_CUSTOM_PIN=true esetén gyári PIN-nel nem indulhat el a szerver!');
    console.log('✓ Multer 2.x képfeltöltés, napi automatikus mentés és REQUIRE_CUSTOM_PIN mód igazolt.');

    // 7. TESZT (5/4.1): Helyi API 500-as hibakezelő nem szivárogtatja ki a belső hibaüzenetet, requestId egyezik
    console.log('\n--- 7. TESZT: Egységes 5xx API hibakezelés (belső üzenet maszkolása + requestId) ---');
    const origGetClasses = rosterRepo.getClasses;
    let err500Res;
    try {
      rosterRepo.getClasses = () => {
        throw new Error('BELSO_TITKOS_SQLITE_DIAGNOSZTIKA_12345');
      };
      err500Res = await httpReq(port, '/api/classes');
    } finally {
      rosterRepo.getClasses = origGetClasses;
    }
    assert.strictEqual(err500Res.status, 500, '/api/classes váratlan hibánál 500-at adjon!');
    assert.ok(err500Res.json && typeof err500Res.json.error === 'string', 'Az error mező legyen meg!');
    assert.strictEqual(err500Res.json.error.includes('BELSO_TITKOS_SQLITE_DIAGNOSZTIKA_12345'), false, 'Belső hibaüzenet nem szivároghat ki a kliensnek!');
    assert.ok(err500Res.json.requestId, 'A 500-as válasz tartalmazza a requestId mezőt!');
    assert.strictEqual(err500Res.json.requestId, err500Res.headers['x-request-id'], 'A requestId egyezzen az X-Request-Id fejléccel!');

    // 4xx üzleti hiba továbbra is megőrzi a megszokott magyar üzenetét
    const err400Login = await httpReq(port, '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {}
    });
    assert.strictEqual(err400Login.status, 400);
    assert.ok(err400Login.json && err400Login.json.message && err400Login.json.message.includes('PIN'), 'A 4xx üzleti hibaüzenet változatlanul érkezzen meg!');

    // ZIP-export 5xx hibaág ellenőrzése (sendCheckedExportZip req átadás + requestId)
    const origExportZip = quizTransfer.createQuizExportZipFile;
    let exportErrRes;
    try {
      quizTransfer.createQuizExportZipFile = async () => {
        const e = new Error('BELSO_ZIP_EXPORT_TITOK_999');
        e.code = 'ENOSPC';
        throw e;
      };
      exportErrRes = await httpReq(port, '/api/admin/quizzes/1/export', { headers: { Cookie: adminCookie3 } });
    } finally {
      quizTransfer.createQuizExportZipFile = origExportZip;
    }
    assert.strictEqual(exportErrRes.status, 500, 'ZIP-export belső hibánál 500-as JSON választ adjon!');
    assert.ok(exportErrRes.json && typeof exportErrRes.json.error === 'string');
    assert.strictEqual(exportErrRes.json.error.includes('BELSO_ZIP_EXPORT_TITOK_999'), false, 'ZIP-export belső hiba nem szivároghat ki!');
    assert.strictEqual(exportErrRes.json.requestId, exportErrRes.headers['x-request-id'], 'ZIP-export 500-nál a requestId egyezzen az X-Request-Id fejléccel!');

    // Mappasorrend végponton TypeError -> maszkolt 500 (nem 400!)
    const origReorderFolders = quizRepo.reorderFolders;
    let typeErrRes;
    try {
      quizRepo.reorderFolders = () => {
        throw new TypeError('BELSO_TYPEERROR_NULL_DEREF_777');
      };
      typeErrRes = await httpReq(port, '/api/admin/quiz-folders/reorder', {
        method: 'PUT',
        headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
        body: { folderIds: [1], expectedOrderIds: [1] }
      });
    } finally {
      quizRepo.reorderFolders = origReorderFolders;
    }
    assert.strictEqual(typeErrRes.status, 500, 'Váratlan TypeError esetén 500-at (nem 400-at) kell adni!');
    assert.ok(typeErrRes.json && typeof typeErrRes.json.error === 'string');
    assert.strictEqual(typeErrRes.json.error.includes('BELSO_TYPEERROR_NULL_DEREF_777'), false, 'TypeError belső szövege nem szivároghat ki!');
    assert.strictEqual(typeErrRes.json.requestId, typeErrRes.headers['x-request-id'], 'TypeError 500-nál a requestId egyezzen az X-Request-Id fejléccel!');

    // Mappasorrend végponton jelöletlen sima Error -> fail-closed maszkolt 500 (nem 400!)
    let plainErrRes;
    try {
      quizRepo.reorderFolders = () => {
        throw new Error('BELSO_JELOLET_SIMA_ERROR_555');
      };
      plainErrRes = await httpReq(port, '/api/admin/quiz-folders/reorder', {
        method: 'PUT',
        headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
        body: { folderIds: [1], expectedOrderIds: [1] }
      });
    } finally {
      quizRepo.reorderFolders = origReorderFolders;
    }
    assert.strictEqual(plainErrRes.status, 500, 'Jelöletlen sima Error esetén fail-closed 500-at kell adni!');
    assert.strictEqual(plainErrRes.json.error.includes('BELSO_JELOLET_SIMA_ERROR_555'), false, 'Jelöletlen Error szövege nem szivároghat ki!');
    assert.strictEqual(plainErrRes.json.requestId, plainErrRes.headers['x-request-id']);

    // Mappaátnevezés végponton (korábbi közvetlen 400-as catch) szimulált belső hiba -> maszkolt 500!
    const origRenameFolder = quizRepo.renameFolder;
    let renameErrRes;
    try {
      quizRepo.renameFolder = () => {
        throw new Error('BELSO_RENAME_FOLDER_TITOK_444');
      };
      renameErrRes = await httpReq(port, '/api/admin/quiz-folders/1', {
        method: 'PUT',
        headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
        body: { name: 'Új név' }
      });
    } finally {
      quizRepo.renameFolder = origRenameFolder;
    }
    assert.strictEqual(renameErrRes.status, 500, 'Mappaátnevezés váratlan hibájánál maszkolt 500 kell!');
    assert.strictEqual(renameErrRes.json.error.includes('BELSO_RENAME_FOLDER_TITOK_444'), false);
    assert.strictEqual(renameErrRes.json.requestId, renameErrRes.headers['x-request-id']);

    // Olvashatatlan / sérült tesztcsomag ZIP import -> explicit 400 (nem 500!)
    const pkgBoundary = '----AuditPkgBoundary7MA4YWxkTrZu0gW';
    const corruptPkgBody = Buffer.concat([
      Buffer.from(`--${pkgBoundary}\r\nContent-Disposition: form-data; name="package"; filename="corrupt.zip"\r\nContent-Type: application/zip\r\n\r\nNOT_A_VALID_ZIP_FILE_CONTENT`, 'utf8'),
      Buffer.from(`\r\n--${pkgBoundary}--\r\n`, 'utf8')
    ]);
    const corruptPkgRes = await httpReq(port, '/api/admin/quizzes/import-package', {
      method: 'POST',
      headers: {
        Cookie: adminCookie3,
        'Content-Type': `multipart/form-data; boundary=${pkgBoundary}`,
        'Content-Length': corruptPkgBody.length
      },
      body: corruptPkgBody
    });
    assert.strictEqual(corruptPkgRes.status, 400, 'Olvashatatlan tesztcsomag ZIP esetén 400-as választ kell adni!');
    assert.strictEqual(corruptPkgRes.json && corruptPkgRes.json.code, 'INVALID_PACKAGE_ZIP');

    // Tanári léptetés (question-index és complete-questions): nem létező dolgozat -> 404, belső hiba -> maszkolt 500
    const qIdx404 = await httpReq(port, '/api/admin/sessions/999999/question-index', {
      method: 'POST',
      headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
      body: { questionIndex: 0 }
    });
    assert.strictEqual(qIdx404.status, 404, 'question-index nem létező dolgozatnál 404-et adjon!');
    assert.strictEqual(qIdx404.json && qIdx404.json.code, 'SESSION_NOT_FOUND');

    const comp404 = await httpReq(port, '/api/admin/sessions/999999/complete-questions', {
      method: 'POST',
      headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
      body: {}
    });
    assert.strictEqual(comp404.status, 404, 'complete-questions nem létező dolgozatnál 404-et adjon!');
    assert.strictEqual(comp404.json && comp404.json.code, 'SESSION_NOT_FOUND');

    const origSetQIdx = sessionRepo.setTeacherQuestionIndex;
    let qIdx500;
    try {
      sessionRepo.setTeacherQuestionIndex = () => {
        throw new Error('BELSO_QIDX_TITOK_321');
      };
      qIdx500 = await httpReq(port, '/api/admin/sessions/1/question-index', {
        method: 'POST',
        headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
        body: { questionIndex: 0 }
      });
    } finally {
      sessionRepo.setTeacherQuestionIndex = origSetQIdx;
    }
    assert.strictEqual(qIdx500.status, 500, 'question-index váratlan hibánál maszkolt 500-at adjon!');
    assert.strictEqual(qIdx500.json.error.includes('BELSO_QIDX_TITOK_321'), false);
    assert.strictEqual(qIdx500.json.requestId, qIdx500.headers['x-request-id']);

    const origCompleteQ = sessionRepo.completeTeacherPacedQuestions;
    let comp500;
    try {
      sessionRepo.completeTeacherPacedQuestions = () => {
        throw new Error('BELSO_COMPQ_TITOK_654');
      };
      comp500 = await httpReq(port, '/api/admin/sessions/1/complete-questions', {
        method: 'POST',
        headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
        body: {}
      });
    } finally {
      sessionRepo.completeTeacherPacedQuestions = origCompleteQ;
    }
    assert.strictEqual(comp500.status, 500, 'complete-questions váratlan hibánál maszkolt 500-at adjon!');
    assert.strictEqual(comp500.json.error.includes('BELSO_COMPQ_TITOK_654'), false);
    assert.strictEqual(comp500.json.requestId, comp500.headers['x-request-id']);

    console.log('✓ Egységes fail-closed 5xx hibakezelés (question-index, complete-questions, mappaátnevezés, TypeError, sima Error, ZIP-export) és üzleti 4xx válaszok igazolva.');

    // -------------------------------------------------------------------------
    // 8. TESZT: Leválasztott authRoutes és rosterRoutes végpontok, fejlécek és jogosultságok
    // -------------------------------------------------------------------------
    console.log('\n--- 8. TESZT: authRoutes és rosterRoutes (URL, no-store, jogosultság, válaszformátum) ---');
    const authCheckPub = await httpReq(port, '/api/auth/check');
    assert.strictEqual(authCheckPub.status, 200);
    assert.strictEqual(authCheckPub.json.isAuthenticated, false);
    assert.ok((authCheckPub.headers['cache-control'] || '').includes('no-store'), 'authRoutes megkapja a globális no-store fejlécet!');

    const subjectsRes = await httpReq(port, '/api/subjects');
    assert.strictEqual(subjectsRes.status, 200);
    assert.ok(Array.isArray(subjectsRes.json) && subjectsRes.json.length > 0);
    assert.ok((subjectsRes.headers['cache-control'] || '').includes('no-store'), 'rosterRoutes megkapja a globális no-store fejlécet!');

    // Hitelesítés nélkül az admin roster végpontok 401-et adnak
    const unauthSave = await httpReq(port, '/api/admin/classes/9.z/students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { students: ['Teszt Elek'] }
    });
    assert.strictEqual(unauthSave.status, 401);
    const unauthExport = await httpReq(port, '/api/admin/roster/export');
    assert.strictEqual(unauthExport.status, 401);
    const unauthDelete = await httpReq(port, '/api/admin/classes/9.z', { method: 'DELETE' });
    assert.strictEqual(unauthDelete.status, 401);

    // Hitelesített CRUD + CSV import + XLSX export a rosterRoutes-on
    const saveRosterRes = await httpReq(port, '/api/admin/classes/9.z/students', {
      method: 'POST',
      headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
      body: { students: ['Teszt Anna', 'Teszt Béla'] }
    });
    assert.strictEqual(saveRosterRes.status, 200);
    assert.strictEqual(saveRosterRes.json.success, true);
    assert.strictEqual(saveRosterRes.json.students.length, 2);

    const listStudentsRes = await httpReq(port, '/api/classes/9.z/students');
    assert.strictEqual(listStudentsRes.status, 200);
    assert.strictEqual(listStudentsRes.json.length, 2);
    assert.strictEqual(typeof listStudentsRes.json[0].is_occupied, 'boolean');

    const exportRosterRes = await httpReq(port, '/api/admin/roster/export', { headers: { Cookie: adminCookie3 } });
    assert.strictEqual(exportRosterRes.status, 200);
    assert.ok((exportRosterRes.headers['content-type'] || '').includes('spreadsheetml'), 'XLSX Content-Type megmaradt!');

    const csvBoundary = '----AuditCsvBoundary7MA4YWxkTrZu0gW';
    const csvPayload = 'Név;Osztály\r\n"Importált Gábor";9.z\r\n';
    const csvBody = Buffer.concat([
      Buffer.from(`--${csvBoundary}\r\nContent-Disposition: form-data; name="file"; filename="nevsor.csv"\r\nContent-Type: text/csv\r\n\r\n${csvPayload}`, 'utf8'),
      Buffer.from(`\r\n--${csvBoundary}--\r\n`, 'utf8')
    ]);
    const importRosterRes = await httpReq(port, '/api/admin/roster/import', {
      method: 'POST',
      headers: {
        Cookie: adminCookie3,
        'Content-Type': `multipart/form-data; boundary=${csvBoundary}`,
        'Content-Length': csvBody.length
      },
      body: csvBody
    });
    assert.strictEqual(importRosterRes.status, 200);
    assert.strictEqual(importRosterRes.json.success, true);
    assert.strictEqual(importRosterRes.json.insertedCount, 1);

    const delClassRes = await httpReq(port, '/api/admin/classes/9.z', {
      method: 'DELETE',
      headers: { Cookie: adminCookie3 }
    });
    assert.strictEqual(delClassRes.status, 200);
    assert.strictEqual(delClassRes.json.success, true);
    assert.strictEqual(delClassRes.json.deletedCount, 1);
    console.log('✓ authRoutes és rosterRoutes összes végpontja, fejléce és jogosultsága igazolt.');

    // -------------------------------------------------------------------------
    // 9. TESZT: Leválasztott quizRoutes és systemRoutes végpontok, sorrend és jogosultságok
    // -------------------------------------------------------------------------
    console.log('\n--- 9. TESZT: quizRoutes és systemRoutes (URL, sorrend, no-store, jogosultság) ---');
    const unauthQuizzes = await httpReq(port, '/api/admin/quizzes');
    assert.strictEqual(unauthQuizzes.status, 401);
    const unauthSettings = await httpReq(port, '/api/admin/settings');
    assert.strictEqual(unauthSettings.status, 401);
    const unauthDiag = await httpReq(port, '/api/admin/diagnostics/status');
    assert.strictEqual(unauthDiag.status, 401);

    const quizzesRes = await httpReq(port, '/api/admin/quizzes', { headers: { Cookie: adminCookie3 } });
    assert.strictEqual(quizzesRes.status, 200);
    assert.ok(Array.isArray(quizzesRes.json));
    assert.ok((quizzesRes.headers['cache-control'] || '').includes('no-store'), 'quizRoutes megkapja a no-store fejlécet!');

    // Útvonalsorrend ellenőrzés: /reorder megelőzi /:id-t (hiányzó expectedOrderIds -> 400 INVALID_EXPECTED_ORDER)
    const reorderFolderBad = await httpReq(port, '/api/admin/quiz-folders/reorder', {
      method: 'PUT',
      headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
      body: { folderIds: [] }
    });
    assert.strictEqual(reorderFolderBad.status, 400);
    assert.strictEqual(reorderFolderBad.json.code, 'INVALID_EXPECTED_ORDER');

    const reorderQuizBad = await httpReq(port, '/api/admin/quizzes/reorder', {
      method: 'PUT',
      headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
      body: { quizIds: [] }
    });
    assert.strictEqual(reorderQuizBad.status, 400);
    assert.strictEqual(reorderQuizBad.json.code, 'INVALID_EXPECTED_ORDER');

    // systemRoutes: beállítások és diagnosztika
    const settingsRes = await httpReq(port, '/api/admin/settings', { headers: { Cookie: adminCookie3 } });
    assert.strictEqual(settingsRes.status, 200);
    assert.strictEqual(settingsRes.json.success, true);
    assert.ok(settingsRes.json.settings && typeof settingsRes.json.settings === 'object');
    assert.ok((settingsRes.headers['cache-control'] || '').includes('no-store'), 'systemRoutes megkapja a no-store fejlécet!');

    const diagStatusRes = await httpReq(port, '/api/admin/diagnostics/status', { headers: { Cookie: adminCookie3 } });
    assert.strictEqual(diagStatusRes.status, 200);
    assert.strictEqual(diagStatusRes.json.success, true);
    console.log('✓ quizRoutes és systemRoutes végpontjai, útvonalsorrendje és jogosultságai igazoltak.');

    // -------------------------------------------------------------------------
    // 10. TESZT: imageStorage – sikertelen mentés után a régi kép megmarad, temp fájl kezelhető
    // -------------------------------------------------------------------------
    console.log('\n--- 10. TESZT: imageStorage rollback és ideiglenes fájlok kezelhetősége ---');
    const tempImgDir = path.join(config.uploadsDir, 'quizzes', 'temp');
    fs.mkdirSync(tempImgDir, { recursive: true });
    const oldTempName = `old_img_${Date.now()}.png`;
    const newTempName = `new_img_${Date.now()}.png`;
    const oldTempFull = path.join(tempImgDir, oldTempName);
    const newTempFull = path.join(tempImgDir, newTempName);
    fs.writeFileSync(oldTempFull, Buffer.from('OLD_IMAGE_BYTES_V1'));
    fs.writeFileSync(newTempFull, Buffer.from('NEW_IMAGE_BYTES_V2'));

    const imgQuiz = quizRepo.createQuiz({
      subject_id: 1,
      title: 'Kép rollback próba',
      subject_grade: '6',
      questions: [{
        question_type: 'SHORT',
        question_text: 'Eredeti képes kérdés',
        image_path: `/uploads/quizzes/temp/${oldTempName}`,
        correct_answer: 'ok',
        points: 1
      }]
    });
    const oldPermRel = imgQuiz.questions[0].image_path;
    assert.strictEqual(oldPermRel, `/uploads/quizzes/quiz-${imgQuiz.id}/${oldTempName}`);
    const oldPermFull = path.join(config.uploadsDir, 'quizzes', `quiz-${imgQuiz.id}`, oldTempName);
    assert.strictEqual(fs.existsSync(oldPermFull), true, 'Az eredeti kép publikálva lett!');
    assert.strictEqual(fs.existsSync(oldTempFull), false, 'A felhasznált régi temp fájl kitakarítva!');

    // Szimulált DB-hiba updateQuiz közben (érvénytelen subject_id idegenkulcs-hiba -> tx rollback!)
    let failedUpdate = false;
    try {
      quizRepo.updateQuiz(imgQuiz.id, {
        subject_id: 999999,
        title: 'Kép rollback próba (elbukó)',
        subject_grade: '6',
        default_time_limit_min: 0,
        questions: [{
          id: imgQuiz.questions[0].id,
          question_type: 'SHORT',
          question_text: 'Új képes kérdés',
          image_path: `/uploads/quizzes/temp/${newTempName}`,
          correct_answer: 'ok',
          points: 1
        }]
      });
    } catch {
      failedUpdate = true;
    }
    assert.strictEqual(failedUpdate, true, 'Az érvénytelen subject_id miatti mentésnek el kell buknia!');

    // 1. A régi kép fizikailag és DB-ben is sértetlenül megmaradt
    const afterFailQuiz = quizRepo.getQuizById(imgQuiz.id, false);
    assert.strictEqual(afterFailQuiz.questions[0].image_path, oldPermRel, 'Sikertelen mentés után a DB hivatkozás a régi képen marad!');
    assert.strictEqual(fs.existsSync(oldPermFull), true, 'Sikertelen mentés után a régi képfájl használható marad!');
    assert.strictEqual(fs.readFileSync(oldPermFull, 'utf8'), 'OLD_IMAGE_BYTES_V1');

    // 2. Az újonnan másolt célfájl vissza lett törölve a kvízmappából
    const newPermFull = path.join(config.uploadsDir, 'quizzes', `quiz-${imgQuiz.id}`, newTempName);
    assert.strictEqual(fs.existsSync(newPermFull), false, 'A félbeszakadt mentés célfájlja vissza lett törölve!');

    // 3. A forrás temp fájl megmaradt és továbbra is kezelhető (újrapróbálható, vagy takarítható)
    assert.strictEqual(fs.existsSync(newTempFull), true, 'A forrás ideiglenes fájl megmaradt újrapróbáláshoz!');
    quizRepo.cleanExpiredTempImages(0);
    assert.strictEqual(fs.existsSync(newTempFull), false, 'Az elvetett ideiglenes fájl a temp-takarítóval eltávolítható!');

    quizRepo.deleteQuiz(imgQuiz.id);
    console.log('✓ imageStorage rollback: sikertelen mentés után a régi kép sértetlen, az új célfájl visszatörölve, a temp fájl kezelhető.');

    // -------------------------------------------------------------------------
    // 11. TESZT: answer.failed diagnosztikai httpStatus (500) és check_server.ps1 Node-minimum
    // -------------------------------------------------------------------------
    console.log('\n--- 11. TESZT: answer.failed httpStatus (500) és check_server.ps1 Node-minimum ---');
    const origGetPartByToken = sessionRepo.getParticipantByToken;
    const origSubmitAnswer = sessionRepo.submitAnswer;
    const origLogEvent = diagnosticsService.logEvent;
    const loggedEvents = [];
    let submit500Res;
    try {
      sessionRepo.getParticipantByToken = () => ({ id: 999, session_id: 999, max_points: 1 });
      sessionRepo.submitAnswer = () => {
        throw new Error('BELSO_SUBMIT_PERSIST_HIBA_888');
      };
      diagnosticsService.logEvent = (ev) => {
        loggedEvents.push(ev);
        return origLogEvent.call(diagnosticsService, ev);
      };
      submit500Res = await httpReq(port, '/api/student/submit-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': 'dummy-token' },
        body: { question_id: 1, submitted_answer: 'A' }
      });
    } finally {
      sessionRepo.getParticipantByToken = origGetPartByToken;
      sessionRepo.submitAnswer = origSubmitAnswer;
      diagnosticsService.logEvent = origLogEvent;
    }
    assert.strictEqual(submit500Res.status, 500, 'Váratlan submitAnswer hiba 500-at adjon!');
    const failedEv = loggedEvents.find(e => e && e.event === 'answer.failed' && e.reasonCode === 'PERSISTENCE_CALL_FAILED');
    assert.ok(failedEv, 'Az answer.failed diagnosztikai esemény naplózódjon!');
    assert.strictEqual(failedEv.httpStatus, 500, 'Az answer.failed esemény httpStatus értéke 500 legyen (ne 400)!');

    // check_server.ps1: elavult Node jelzése [HIBA]-val (package.json engines.node >=99.0.0 szimuláció)
    const fakeSrvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'okoskodo_chk_node_'));
    try {
      fs.writeFileSync(path.join(fakeSrvDir, 'package.json'), JSON.stringify({
        name: 'fake-srv',
        version: '1.0.0',
        engines: { node: '>=99.0.0' }
      }));
      const chkOut = spawnSync('powershell', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(__dirname, '..', 'src', 'scripts', 'check_server.ps1'),
        '-RootDir', fakeSrvDir
      ], { encoding: 'utf8' });
      assert.ok((chkOut.stdout || '').includes('[HIBA] Telepitett Node.js:'), 'A check_server.ps1 [HIBA]-t írjon ki elavult Node-verzióra!');
      assert.ok((chkOut.stdout || '').includes('>=99.0.0'), 'A check_server.ps1 jelezze a package.json követelményét!');
    } finally {
      fs.rmSync(fakeSrvDir, { recursive: true, force: true });
    }
    console.log('✓ answer.failed diagnosztikai httpStatus (500) és check_server.ps1 Node-minimum ellenőrzés igazolt.');

    // -------------------------------------------------------------------------
    // 12. TESZT: badges:changed (adat nélkül) + GET /api/sessions/active és active-by-channel szűkítés
    // -------------------------------------------------------------------------
    console.log('\n--- 12. TESZT: badges:changed és nyilvános/tanári aktív dolgozat végpontok ---');
    // Hitelesítés nélkül a tanári /api/admin/sessions/active 401-et ad
    const unauthActiveAdmin = await httpReq(port, '/api/admin/sessions/active');
    assert.strictEqual(unauthActiveAdmin.status, 401, 'Hitelesítés nélkül a /api/admin/sessions/active 401-et adjon!');

    // Nem létező csatorna -> null
    const emptyChannelRes = await httpReq(port, '/api/sessions/active-by-channel?subjectId=1&gradeLevel=8&className=8.z');
    assert.strictEqual(emptyChannelRes.status, 200);
    assert.strictEqual(emptyChannelRes.json, null, 'Inaktív csatornára null válasz érkezzen!');

    // Teszt kvíz indítása és socket események megfigyelése
    const badgeQuiz = quizRepo.createQuiz({
      subject_id: 1,
      title: 'Badges szűkítés teszt',
      subject_grade: '8',
      questions: [{
        question_type: 'SHORT',
        question_text: 'Mi a főváros?',
        correct_answer: 'Budapest',
        points: 1
      }]
    });

    const emittedBadgeEvents = [];
    const origIoEmit = io.emit.bind(io);
    let startedSessId = null;
    try {
      io.emit = (eventName, ...args) => {
        emittedBadgeEvents.push({ eventName, args });
        return origIoEmit(eventName, ...args);
      };

      const startRes = await httpReq(port, '/api/admin/sessions/start', {
        method: 'POST',
        headers: { Cookie: adminCookie3, 'Content-Type': 'application/json' },
        body: {
          subject_id: 1,
          grade_level: '8',
          quiz_id: badgeQuiz.id,
          class_name: '8.z',
          mode: 'STUDENT_PACED'
        }
      });
      assert.strictEqual(startRes.status, 200);
      assert.strictEqual(startRes.json.success, true);
      startedSessId = startRes.json.session.id;

      // 1. Nyilvános GET /api/sessions/active: pontosan 3 mező (subject_id, grade_level, class_name)
      const pubActiveRes = await httpReq(port, '/api/sessions/active');
      assert.strictEqual(pubActiveRes.status, 200);
      assert.ok(Array.isArray(pubActiveRes.json) && pubActiveRes.json.length >= 1);
      const pubItem = pubActiveRes.json.find(s => s.class_name === '8.z');
      assert.ok(pubItem, 'Az új 8.z dolgozat megjelenik a diák osztályválasztó aktív listájában!');
      assert.deepStrictEqual(Object.keys(pubItem).sort(), ['class_name', 'grade_level', 'subject_id']);

      // 2. Nyilvános GET /api/sessions/active-by-channel: pontosan 3 mező (id, mode, quiz_title)
      const pubChanRes = await httpReq(port, '/api/sessions/active-by-channel?subjectId=1&gradeLevel=8&className=8.z');
      assert.strictEqual(pubChanRes.status, 200);
      assert.ok(pubChanRes.json && typeof pubChanRes.json === 'object');
      assert.deepStrictEqual(Object.keys(pubChanRes.json).sort(), ['id', 'mode', 'quiz_title']);
      assert.strictEqual(pubChanRes.json.id, startedSessId);
      assert.strictEqual(pubChanRes.json.quiz_title, 'Badges szűkítés teszt');
      assert.strictEqual(pubChanRes.json.mode, 'STUDENT_PACED');

      // 3. Tanári GET /api/admin/sessions/active: teljes lista (admin és kivetítő)
      const admActiveRes = await httpReq(port, '/api/admin/sessions/active', { headers: { Cookie: adminCookie3 } });
      assert.strictEqual(admActiveRes.status, 200);
      const admItem = admActiveRes.json.find(s => s.id === startedSessId);
      assert.ok(admItem && admItem.quiz_title === 'Badges szűkítés teszt' && typeof admItem.participant_count === 'number');

      // 4. Dolgozat lezárása -> mindkét végpontról eltűnik, badges:changed újabb jelzés érkezik
      const finRes = await httpReq(port, `/api/admin/sessions/${startedSessId}/finish`, {
        method: 'POST',
        headers: { Cookie: adminCookie3 }
      });
      assert.strictEqual(finRes.status, 200);

      const pubAfterFin = await httpReq(port, '/api/sessions/active');
      assert.strictEqual(pubAfterFin.json.some(s => s.class_name === '8.z'), false, 'Lezárás után eltűnik a nyilvános listából!');
      const chanAfterFin = await httpReq(port, '/api/sessions/active-by-channel?subjectId=1&gradeLevel=8&className=8.z');
      assert.strictEqual(chanAfterFin.json, null, 'Lezárás után a csatorna-végpont null-t ad!');
      const admAfterFin = await httpReq(port, '/api/admin/sessions/active', { headers: { Cookie: adminCookie3 } });
      assert.strictEqual(admAfterFin.json.some(s => s.id === startedSessId), false, 'Lezárás után eltűnik a tanári listából!');

      // 5. Globális socket események ellenőrzése: kizárólag adat nélküli badges:changed (2x: indítás + lezárás), 0 session:started, 0 badges:updated
      assert.strictEqual(emittedBadgeEvents.some(e => e.eventName === 'session:started'), false, 'Globális session:started esemény ne menjen ki!');
      assert.strictEqual(emittedBadgeEvents.some(e => e.eventName === 'badges:updated'), false, 'badges:updated teljes lista ne menjen ki!');
      assert.strictEqual(emittedBadgeEvents.length, 2, 'Indításkor és lezáráskor összesen pontosan 2 globális jelzés (badges:changed) menjen ki!');
      assert.ok(emittedBadgeEvents.every(e => e.eventName === 'badges:changed' && e.args.length === 0), 'Minden globális jelzés adat nélküli badges:changed legyen!');
    } finally {
      io.emit = origIoEmit;
      if (startedSessId) {
        try { sessionRepo.deleteSession(startedSessId); } catch {}
      }
      try { quizRepo.deleteQuiz(badgeQuiz.id); } catch {}
    }
    console.log('✓ badges:changed (adat nélkül), 401-es admin védelem és nyilvános végpontok pontos mezőkészlete igazolt.');

    // -------------------------------------------------------------------------
    // 13. TESZT: Valós magyar ABC-sorrend (MTA 12.) a mátrixban, névsorban és exportokban
    // -------------------------------------------------------------------------
    console.log('\n--- 13. TESZT: Magyar ABC-sorrend (Pálffy, Pap, Pászti, Polgár) mátrixban és exportban ---');
    const abcClass = '5.hu';
    const rawAbcNames = ['Polgár Péter', 'Pászti Milán', 'Pap Lili', 'Pálffy Noel'];
    const expectedAbcOrder = ['Pálffy Noel', 'Pap Lili', 'Pászti Milán', 'Polgár Péter'];
    rosterRepo.saveClassRoster(abcClass, rawAbcNames);

    const allRoster = rosterRepo.getAllStudentsWithClass().filter(s => s.class_name === abcClass).map(s => s.student_name);
    assert.deepStrictEqual(allRoster, expectedAbcOrder, 'A névsor-export magyar ABC sorrendben legyen!');

    const abcStudents = rosterRepo.getStudentsByClass(abcClass);
    const abcQuiz = quizRepo.createQuiz({
      subject_id: 1,
      title: 'Magyar ABC teszt',
      subject_grade: '5',
      questions: [{ question_type: 'SHORT', question_text: 'Teszt kérdés', correct_answer: 'ok', points: 1 }]
    });
    const abcSession = sessionRepo.startSession({
      subject_id: 1,
      grade_level: '5',
      quiz_id: abcQuiz.id,
      class_name: abcClass,
      mode: 'STUDENT_PACED'
    });
    try {
      // Kevert sorrendben léptetjük be a 4 diákot
      for (const name of rawAbcNames) {
        const st = abcStudents.find(s => s.student_name === name);
        sessionRepo.joinSession({
          session_id: abcSession.id,
          student_id: st.id,
          student_name: st.student_name,
          pc_number: 1
        });
      }
      const matrixData = sessionRepo.getLiveMatrixData(abcSession.id);
      assert.deepStrictEqual(
        matrixData.participants.map(p => p.student_name),
        expectedAbcOrder,
        'A mátrix és az exportok alapadatai magyar ABC sorrendben legyenek!'
      );

      // Interaktív HTML export sorrendjének ellenőrzése
      const htmlOut = exporter.generateInteractiveHtml(abcSession.id);
      const htmlPositions = expectedAbcOrder.map(n => htmlOut.indexOf(n));
      assert.ok(htmlPositions.every(pos => pos > 0), 'Minden név szerepeljen az interaktív HTML exportban!');
      for (let i = 1; i < htmlPositions.length; i++) {
        assert.ok(htmlPositions[i - 1] < htmlPositions[i], 'Az interaktív HTML export sorrendje magyar ABC legyen!');
      }

      // Excel export sorrendjének ellenőrzése
      const ExcelJS = require('exceljs');
      const xlsxBuf = await exporter.generateExcelReport(abcSession.id);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsxBuf);
      const ws = wb.worksheets[0];
      const xlsxNames = [];
      ws.eachRow((row) => {
        const val = String(row.getCell(1).text || '').trim();
        if (expectedAbcOrder.includes(val)) xlsxNames.push(val);
      });
      assert.deepStrictEqual(xlsxNames, expectedAbcOrder, 'Az Excel export sorrendje magyar ABC legyen!');
    } finally {
      try { sessionRepo.finishSession(abcSession.id); } catch {}
      try { sessionRepo.deleteSession(abcSession.id); } catch {}
      try { quizRepo.deleteQuiz(abcQuiz.id); } catch {}
      try { rosterRepo.deleteClass(abcClass); } catch {}
    }
    console.log('✓ Magyar ABC-sorrend igazolt a mátrixban, a névsor-exportban, a HTML- és az Excel-exportban is.');

    // -------------------------------------------------------------------------
    // 14. TESZT: Osztály-elsőbbségi párhuzamos dolgozatindítás (A szabály: Összes + 2.c + 2.a)
    // -------------------------------------------------------------------------
    console.log('\n--- 14. TESZT: Párhuzamos osztály-dolgozatok (Összes + konkrét osztály elsőbbsége) ---');
    const parQuiz1 = quizRepo.createQuiz({
      subject_id: 1,
      title: '2. évfolyam Félévi (Összes)',
      subject_grade: '2',
      questions: [{ question_type: 'SHORT', question_text: 'K1', correct_answer: 'a', points: 1 }]
    });
    const parQuiz2 = quizRepo.createQuiz({
      subject_id: 1,
      title: '2.c Mai teszt',
      subject_grade: '2',
      questions: [{ question_type: 'SHORT', question_text: 'K2', correct_answer: 'b', points: 1 }]
    });
    const parQuiz3 = quizRepo.createQuiz({
      subject_id: 1,
      title: '2.a Külön teszt',
      subject_grade: '2',
      questions: [{ question_type: 'SHORT', question_text: 'K3', correct_answer: 'c', points: 1 }]
    });
    const createdParSessions = [];
    try {
      const sAll = sessionRepo.startSession({ subject_id: 1, grade_level: '2', quiz_id: parQuiz1.id, class_name: '' });
      createdParSessions.push(sAll.id);

      // Második Összes tiltva
      assert.throws(
        () => sessionRepo.startSession({ subject_id: 1, grade_level: '2', quiz_id: parQuiz2.id, class_name: '' }),
        /már fut egy aktív dolgozat/
      );

      // Összes mellé 2.c és 2.a elindítható párhuzamosan
      const s2c = sessionRepo.startSession({ subject_id: 1, grade_level: '2', quiz_id: parQuiz2.id, class_name: '2.c' });
      createdParSessions.push(s2c.id);
      const s2a = sessionRepo.startSession({ subject_id: 1, grade_level: '2', quiz_id: parQuiz3.id, class_name: '2.a' });
      createdParSessions.push(s2a.id);

      // Átfedő osztály (2.a, 2.c) tiltva
      assert.throws(
        () => sessionRepo.startSession({ subject_id: 1, grade_level: '2', quiz_id: parQuiz2.id, class_name: '2.b, 2.c' }),
        /2\.c/
      );

      // Diák belépési feloldás: 2.c -> saját 2.c, 2.a -> saját 2.a, 2.b -> Összes
      const res2c = await httpReq(port, '/api/sessions/active-by-channel?subjectId=1&gradeLevel=2&className=2.c');
      assert.strictEqual(res2c.status, 200);
      assert.strictEqual(res2c.json.id, s2c.id, 'A 2.c a saját 2.c dolgozatát kapja!');

      const res2a = await httpReq(port, '/api/sessions/active-by-channel?subjectId=1&gradeLevel=2&className=2.a');
      assert.strictEqual(res2a.status, 200);
      assert.strictEqual(res2a.json.id, s2a.id, 'A 2.a a saját 2.a dolgozatát kapja!');

      const res2b = await httpReq(port, '/api/sessions/active-by-channel?subjectId=1&gradeLevel=2&className=2.b');
      assert.strictEqual(res2b.status, 200);
      assert.strictEqual(res2b.json.id, sAll.id, 'A 2.b az Összes dolgozatot kapja!');

      // A 2.c lezárása után a 2.c is visszakapja a még aktív Összes dolgozatot
      sessionRepo.finishSession(s2c.id);
      const res2cAfter = await httpReq(port, '/api/sessions/active-by-channel?subjectId=1&gradeLevel=2&className=2.c');
      assert.strictEqual(res2cAfter.status, 200);
      assert.strictEqual(res2cAfter.json.id, sAll.id, 'A 2.c lezárása után a 2.c újra látja az Összes dolgozatot!');
    } finally {
      for (const sid of createdParSessions) {
        try { sessionRepo.finishSession(sid); } catch {}
        try { sessionRepo.deleteSession(sid); } catch {}
      }
      try { quizRepo.deleteQuiz(parQuiz1.id); } catch {}
      try { quizRepo.deleteQuiz(parQuiz2.id); } catch {}
      try { quizRepo.deleteQuiz(parQuiz3.id); } catch {}
    }
    console.log('✓ Párhuzamos osztály-dolgozatok (Összes + 2.c + 2.a, átfedés-tiltás, lezárás utáni visszaállás) igazolva.');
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
