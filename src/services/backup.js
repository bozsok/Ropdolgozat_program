const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const Database = require('better-sqlite3');
const archiver = require('archiver');
const db = require('../db/init');
const config = require('../../config');

/**
 * backup.js - Teljes offline rendszermentés (.db + feltöltött képek -> .zip)
 * Használja az SQLite Online Backup API-t a garantáltan konzisztens pillanatképhez (Report 14 / 41.)
 */
async function createSystemBackupStream() {
  const tempSnapshotPath = path.join(path.dirname(config.dbPath), `backup_snapshot_${Date.now()}.db`);

  // 1. Konzisztens pillanatkép készítése (SQLite Online Backup API vagy WAL checkpoint)
  try {
    if (typeof db.backup === 'function') {
      await db.backup(tempSnapshotPath);
    } else {
      try {
        db.pragma('wal_checkpoint(TRUNCATE)');
      } catch {}
      fs.copyFileSync(config.dbPath, tempSnapshotPath);
    }
  } catch (err) {
    console.warn('Figyelmeztetés az SQLite Online Backup során, fallback checkpoint:', err.message);
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {}
    fs.copyFileSync(config.dbPath, tempSnapshotPath);
  }

  const archive = archiver('zip', { zlib: { level: 9 } });

  // 2. ropdolgozat.db hozzáadása a konzisztens snapshotból
  if (fs.existsSync(tempSnapshotPath)) {
    archive.file(tempSnapshotPath, { name: 'data/ropdolgozat.db' });
  } else if (fs.existsSync(config.dbPath)) {
    archive.file(config.dbPath, { name: 'data/ropdolgozat.db' });
  }

  // 3. Kizárólag a kvízek véglegesített képeinek (quizzes mappa) hozzáadása
  const quizzesDir = path.join(config.uploadsDir, 'quizzes');
  if (fs.existsSync(quizzesDir)) {
    archive.directory(quizzesDir, 'data/uploads/quizzes');
  }

  // Takarítás a stream befejeződésekor vagy hibájakor
  const cleanupSnapshot = () => {
    try {
      if (fs.existsSync(tempSnapshotPath)) fs.unlinkSync(tempSnapshotPath);
    } catch {}
  };

  archive.on('end', cleanupSnapshot);
  archive.on('close', cleanupSnapshot);
  archive.on('error', cleanupSnapshot);

  return archive;
}

/**
 * Mappastruktúra rekurzív másolása platformfüggetlenül
 */
function copyRecursiveSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyRecursiveSync(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

const MAX_RESTORE_ENTRIES = 20000;
const MAX_RESTORE_BYTES = 1024 * 1024 * 1024; // 1 GiB

function getMaxRestoreBytes() {
  const override = Number(process.env.RESTORE_MAX_BYTES);
  return Number.isFinite(override) && override > 0 ? Math.floor(override) : MAX_RESTORE_BYTES;
}

/**
 * Kicsomagolt könyvtárfa méret-, darabszám- és symlink-ellenőrzése (védelmi másodvonal)
 */
function validateExtractedTree(rootDir, maxBytes = getMaxRestoreBytes()) {
  const state = { files: 0, totalBytes: 0 };
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`A mentésfájl nem megengedett szimbolikus hivatkozást tartalmaz: ${entry.name}`);
      }
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        state.files += 1;
        if (state.files > MAX_RESTORE_ENTRIES) {
          throw new Error(`A mentésfájl túl sok állományt tartalmaz (maximum ${MAX_RESTORE_ENTRIES} engedélyezett)!`);
        }
        const stat = fs.statSync(fullPath);
        state.totalBytes += stat.size;
        if (state.totalBytes > maxBytes) {
          throw new Error('A mentésfájl kicsomagolt mérete meghaladja a megengedett korlátot!');
        }
      }
    }
  };
  walk(rootDir);
}

/**
 * Biztonsági mentés visszaállítása (.zip vagy .okoskodobackup)
 */
function restoreSystemBackup(zipFilePath) {
  if (!fs.existsSync(zipFilePath)) {
    throw new Error('A megadott mentésfájl nem található!');
  }

  // 0. Aktív, folyamatban lévő dolgozat melletti visszaállítás szigorú tiltása
  const activeSessionRow = db.prepare("SELECT COUNT(*) AS cnt FROM sessions WHERE status = 'ACTIVE'").get();
  if (activeSessionRow && activeSessionRow.cnt > 0) {
    const activeErr = new Error('Aktív, folyamatban lévő dolgozat mellett nem állítható vissza a rendszermentés! Előbb zárd le az aktív dolgozatokat.');
    activeErr.status = 409;
    throw activeErr;
  }

  const maxBytes = getMaxRestoreBytes();
  const tempExtractDir = path.join(path.dirname(config.dbPath), `temp_restore_${Date.now()}`);
  fs.mkdirSync(tempExtractDir, { recursive: true });

  try {
    // 1. Egységes, kibontás előtti és írás közbeni ellenőrzéssel védett ZIP kicsomagolás
    // (.NET ZipArchive: Windows Server 2016+ kompatibilis, fájlmegosztás-tűrő, streamelt bájtszámlálással)
    const safeZip = String(zipFilePath).replace(/'/g, "''");
    const safeDest = String(tempExtractDir).replace(/'/g, "''");
    const psScript = [
      'Add-Type -AssemblyName System.IO.Compression',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      `$src = '${safeZip}'`,
      `$dst = [System.IO.Path]::GetFullPath('${safeDest}')`,
      '$dstPrefix = $dst.TrimEnd("\\") + "\\"',
      `$maxEntries = ${MAX_RESTORE_ENTRIES}`,
      `$maxBytes = [int64]${maxBytes}`,
      '$delays = @(150, 300, 500, 800, 1200)',
      '$done = $false',
      '$lastErr = $null',
      '$warnedNoExtAttr = $false',
      'for ($i = 0; $i -le $delays.Length; $i++) {',
      '  try {',
      '    if (Test-Path -LiteralPath $dst) { Remove-Item -LiteralPath $dst -Recurse -Force }',
      '    New-Item -ItemType Directory -Path $dst -Force | Out-Null',
      '    $share = [System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete',
      '    $fs = [System.IO.File]::Open($src, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, $share)',
      '    try {',
      '      $za = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Read)',
      '      try {',
      '        if ($za.Entries.Count -gt $maxEntries) { throw "SECURITY_ERROR: A mentesfajl tul sok allomanyt tartalmaz!" }',
      '        [int64]$declaredTotal = 0',
      '        $validatedEntries = New-Object System.Collections.ArrayList',
      '        foreach ($entry in $za.Entries) {',
      '          $rawName = [string]$entry.FullName',
      '          $norm = $rawName.Replace("\\", "/")',
      '          if ($norm.StartsWith("/") -or ($norm -match "^[a-zA-Z]:")) { throw ("SECURITY_ERROR: Ervenytelen abszolut utvonal a mentesfajlban: " + $rawName) }',
      '          if (($norm -split "/") -contains "..") { throw ("SECURITY_ERROR: Ervenytelen utvonal a mentesfajlban: " + $rawName) }',
      '          $extProp = $entry.PSObject.Properties["ExternalAttributes"]',
      '          if ($null -ne $extProp) {',
      '            $unixMode = ([int64]$extProp.Value -shr 16) -band 0xF000',
      '            if ($unixMode -eq 0xA000) { throw ("SECURITY_ERROR: A mentesfajl nem megengedett szimbolikus hivatkozast tartalmaz: " + $rawName) }',
      '          } elseif (-not $warnedNoExtAttr) {',
      '            $warnedNoExtAttr = $true',
      '            [Console]::Error.WriteLine("WARN_NO_EXT_ATTR: .NET ExternalAttributes nem elerheto (frissits .NET Framework 4.7.2+ verziora).")',
      '          }',
      '          $target = [System.IO.Path]::GetFullPath((Join-Path $dst $rawName))',
      '          if (-not $target.StartsWith($dstPrefix, [System.StringComparison]::OrdinalIgnoreCase)) { throw ("SECURITY_ERROR: Ervenytelen utvonal a mentesfajlban: " + $rawName) }',
      '          $declaredTotal += [int64]$entry.Length',
      '          if ($declaredTotal -gt $maxBytes) { throw "SECURITY_SIZE_LIMIT: A mentesfajl kicsomagolt merete meghaladja a megengedett korlatot!" }',
      '          [void]$validatedEntries.Add(@{ Entry = $entry; Target = $target; RawName = $rawName })',
      '        }',
      '        [byte[]]$buf = New-Object byte[] 65536',
      '        [int64]$writtenBytes = 0',
      '        foreach ($item in $validatedEntries) {',
      '          $entry = $item.Entry',
      '          $target = $item.Target',
      '          $rawName = $item.RawName',
      '          if ($rawName.EndsWith("/") -or $rawName.EndsWith("\\")) {',
      '            New-Item -ItemType Directory -Path $target -Force | Out-Null',
      '          } else {',
      '            $parent = [System.IO.Path]::GetDirectoryName($target)',
      '            if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }',
      '            $inStream = $entry.Open()',
      '            try {',
      '              $outStream = [System.IO.File]::Create($target)',
      '              try {',
      '                while (($read = $inStream.Read($buf, 0, $buf.Length)) -gt 0) {',
      '                  $writtenBytes += [int64]$read',
      '                  if ($writtenBytes -gt $maxBytes) { throw "SECURITY_SIZE_LIMIT: A mentesfajl kicsomagolasa kozben tullepte a megengedett meretkorlatot!" }',
      '                  $outStream.Write($buf, 0, $read)',
      '                }',
      '              } finally { $outStream.Dispose() }',
      '            } finally { $inStream.Dispose() }',
      '          }',
      '        }',
      '      } finally { $za.Dispose() }',
      '    } finally { $fs.Dispose() }',
      '    $done = $true',
      '    break',
      '  } catch {',
      '    $lastErr = $_',
      '    $msg = [string]$_.Exception.Message',
      '    $isSecurityErr = ($msg.IndexOf("SECURITY_ERROR:", [System.StringComparison]::Ordinal) -ge 0) -or ($msg.IndexOf("SECURITY_SIZE_LIMIT:", [System.StringComparison]::Ordinal) -ge 0)',
      '    $isInvalidZip = $false',
      '    $curEx = $_.Exception',
      '    while ($null -ne $curEx) {',
      '      if (($curEx -is [System.IO.InvalidDataException]) -or ($curEx -is [System.IO.EndOfStreamException])) { $isInvalidZip = $true; break }',
      '      $curEx = $curEx.InnerException',
      '    }',
      '    if ($isSecurityErr) { throw $lastErr }',
      '    if ($isInvalidZip) { throw "INVALID_ZIP: Serult vagy csonkolt ZIP mentesfajl!" }',
      '    if ($i -lt $delays.Length) { Start-Sleep -Milliseconds $delays[$i] }',
      '  }',
      '}',
      'if (-not $done) { throw $lastErr }'
    ].join('; ');
    const psResult = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
      encoding: 'utf8',
      windowsHide: true
    });

    const stderrText = String(psResult.stderr || '');
    for (const line of stderrText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.startsWith('WARN_NO_EXT_ATTR:')) {
        console.warn('[Backup]', trimmed);
      }
    }

    if (psResult.error || psResult.status !== 0) {
      const combinedErr = stderrText || String(psResult.stdout || '') || String(psResult.error && psResult.error.message ? psResult.error.message : '');
      if (combinedErr.includes('SECURITY_SIZE_LIMIT:')) {
        const sizeErr = new Error('A mentésfájl kicsomagolt mérete meghaladja a megengedett korlátot!');
        sizeErr.statusCode = 413;
        throw sizeErr;
      }
      if (combinedErr.includes('SECURITY_ERROR:')) {
        const secErr = new Error('Érvénytelen vagy nem biztonságos mentésfájl (tiltott útvonal, szimbolikus hivatkozás vagy túl sok állomány)!');
        secErr.statusCode = 400;
        throw secErr;
      }
      if (combinedErr.includes('INVALID_ZIP:')) {
        const badZipErr = new Error('Sérült vagy érvénytelen ZIP mentésfájl!');
        badZipErr.statusCode = 400;
        throw badZipErr;
      }
      const extractErr = new Error('A mentésfájl kicsomagolása sikertelen!');
      extractErr.statusCode = 500;
      throw extractErr;
    }

    validateExtractedTree(tempExtractDir, maxBytes);

    // 2. ropdolgozat.db felderítése a kicsomagolt állományban
    let extractedDbPath = path.join(tempExtractDir, 'data', 'ropdolgozat.db');
    if (!fs.existsSync(extractedDbPath)) {
      extractedDbPath = path.join(tempExtractDir, 'ropdolgozat.db');
    }
    if (!fs.existsSync(extractedDbPath)) {
      throw new Error('Érvénytelen mentésfájl: a csomag nem tartalmazza a ropdolgozat.db adatbázist!');
    }

    // 3. Előzetes alkalmazás- és formátumkompatibilitás-ellenőrzés a migráció ELŐTT (Report 19, 20 & 21)
    const preCheckDb = new Database(extractedDbPath, { readonly: true });
    try {
      db.validateDatabaseCompatibility(preCheckDb, { context: 'mentés visszaállítása', allowEmpty: false });
    } finally {
      preCheckDb.close();
    }

    // 4. Automatikus sémamigráció és triggermegújítás a korábbi mentésekhez az ideiglenes könyvtárban (Report 15, 17 & Report 18 / 1. pont)
    const migrateDb = new Database(extractedDbPath);
    try {
      db.applyPragmas(migrateDb);
      db.migrateDatabase(migrateDb);
      migrateDb.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      migrateDb.close();
    }

    // 5. Integritás- és sémakompatibilitás-ellenőrzés a kicsomagolt adatbázison (Report 14, 17, 18, 20 & Report 21 / 1. pont)
    const testDb = new Database(extractedDbPath, { readonly: true });
    try {
      const integrity = testDb.prepare('PRAGMA integrity_check').get();
      if (!integrity || integrity.integrity_check !== 'ok') {
        throw new Error('A mentésben lévő adatbázis integritása sérült (PRAGMA integrity_check failed)!');
      }
      const fkCheck = testDb.prepare('PRAGMA foreign_key_check').all();
      if (fkCheck.length > 0) {
        throw new Error('A mentésben lévő adatbázis idegen kulcsai sérültek (PRAGMA foreign_key_check failed)!');
      }
      const requiredTables = ['quizzes', 'questions', 'students', 'sessions', 'participants', 'answers', 'answer_drafts'];
      const existingTables = testDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name);
      for (const t of requiredTables) {
        if (!existingTables.includes(t)) {
          throw new Error(`Inkompatibilis mentés: a kötelező '${t}' tábla hiányzik az adatbázisból!`);
        }
      }
      // Valódi tanári és diák lekérdezések futtatása a migrált sémán (Report 21 / 1. pont)
      testDb.prepare(`
        SELECT 
          q.id, q.subject_id, q.folder_id, f.name AS folder_name, s.name AS subject_name,
          q.title, q.subject_grade, q.default_time_limit_min, q.locked_at, q.created_at, q.updated_at,
          COUNT(qst.id) AS question_count, COALESCE(SUM(qst.points), 0.0) AS total_points
        FROM quizzes q
        JOIN subjects s ON s.id = q.subject_id
        LEFT JOIN quiz_folders f ON f.id = q.folder_id
        LEFT JOIN questions qst ON qst.quiz_id = q.id
        WHERE COALESCE(q.is_deleted, 0) = 0
        GROUP BY q.id
        LIMIT 1
      `).all();

      testDb.prepare(`
        SELECT a.id, a.session_id, a.participant_id, a.question_id, a.submitted_answer,
               a.eval_status, a.is_correct, a.points_earned, a.original_points_earned,
               a.is_manually_overridden, a.overridden_at, a.time_spent_sec, a.answered_at
        FROM answers a
        LIMIT 1
      `).all();

      testDb.prepare(`
        SELECT p.id, p.session_id, p.student_id, p.pc_number, p.student_name, p.session_token,
               p.question_order_json, p.team_color, p.focus_lost_count, p.is_finished,
               p.joined_at, p.deadline_at, p.finished_at
        FROM participants p
        LIMIT 1
      `).all();

      const existingTriggers = testDb.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all().map(t => t.name);
      const requiredTriggers = [
        'trg_validate_answer_points_limit',
        'trg_validate_answer_points_limit_update',
        'trg_validate_answer_question',
        'trg_prevent_finished_session_update',
        'trg_prevent_finished_participant_update',
        'trg_prevent_answer_update_when_session_finished'
      ];
      for (const trg of requiredTriggers) {
        if (!existingTriggers.includes(trg)) {
          throw new Error(`Inkompatibilis mentés: a kötelező '${trg}' trigger hiányzik az adatbázisból!`);
        }
      }

      // Verzió ellenőrzése a sikeres migráció után (Report 20)
      const postAppId = testDb.pragma('application_id', { simple: true });
      const postUserVer = testDb.pragma('user_version', { simple: true });
      if (postAppId !== db.OKOS_APPLICATION_ID || postUserVer !== db.CURRENT_SCHEMA_VERSION) {
        throw new Error(`Inkompatibilis mentés: a migráció utáni alkalmazásazonosító vagy sémaverzió érvénytelen (appId: ${postAppId}, userVersion: ${postUserVer})!`);
      }
    } finally {
      testDb.close();
    }

    // 5. Jelenlegi adatbázis és uploads képek biztonsági snapshotjának elkészítése műveletenként egyedi könyvtárba (Report 18 / 2. pont)
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch (e) {
      console.warn('Figyelmeztetés a WAL checkpoint során mentés előtt:', e.message);
    }

    const restoreOpId = `restore_op_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const backupSnapshotDir = path.join(path.dirname(config.dbPath), '_restore_snapshots', restoreOpId);
    fs.mkdirSync(backupSnapshotDir, { recursive: true });

    const backupDbPath = path.join(backupSnapshotDir, 'ropdolgozat_backup.db');
    let backupDbCreated = false;
    if (fs.existsSync(config.dbPath)) {
      fs.copyFileSync(config.dbPath, backupDbPath);
      backupDbCreated = true;
    }

    const backupUploadsDir = path.join(backupSnapshotDir, 'uploads');
    let backupUploadsCreated = false;
    if (fs.existsSync(config.uploadsDir)) {
      fs.mkdirSync(backupUploadsDir, { recursive: true });
      copyRecursiveSync(config.uploadsDir, backupUploadsDir);
      backupUploadsCreated = true;
    }

    let restoreSuccess = false;
    try {
      // 6. Adatbáziskapcsolat lezárása a fájlcsere idejére
      db.__close();

      // 7. Új adatbázisfájl élesítése és elavult WAL/SHM takarítása
      fs.copyFileSync(extractedDbPath, config.dbPath);
      const walPath = config.dbPath + '-wal';
      const shmPath = config.dbPath + '-shm';
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);

      // 8. Feltöltött képek tiszta visszaállítása (a mentés utáni későbbi képek eltávolításával)
      let extractedUploads = path.join(tempExtractDir, 'data', 'uploads');
      if (!fs.existsSync(extractedUploads)) {
        extractedUploads = path.join(tempExtractDir, 'uploads');
      }
      const liveQuizzesUploadsDir = path.join(config.uploadsDir, 'quizzes');
      if (fs.existsSync(liveQuizzesUploadsDir)) {
        fs.rmSync(liveQuizzesUploadsDir, { recursive: true, force: true });
      }
      fs.mkdirSync(config.uploadsDir, { recursive: true });
      if (fs.existsSync(extractedUploads)) {
        copyRecursiveSync(extractedUploads, config.uploadsDir);
      }

      // 9. Adatbázis újranyitása a Proxy-n keresztül (Hot-Reload)
      db.__reopen();

      restoreSuccess = true;
      return { success: true };
    } catch (restoreErr) {
      // Automatikus atomi visszagörgetés mindkét komponensre (Adatbázis + Képek - Report 16-18)
      console.error('Hiba a restore végrehajtása közben, atomi visszagörgetés az eredeti állapotra:', restoreErr.message);
      let dbRollbackOk = false;
      let uploadsRollbackOk = false;
      let dbReopenOk = false;

      // 1. Adatbázis visszagörgetése
      if (backupDbCreated && fs.existsSync(backupDbPath)) {
        try {
          fs.copyFileSync(backupDbPath, config.dbPath);
          const walPath = config.dbPath + '-wal';
          const shmPath = config.dbPath + '-shm';
          if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
          if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
          dbRollbackOk = true;
        } catch (dbErr) {
          console.error('Kritikus hiba az adatbázis visszagörgetésekor:', dbErr);
        }
      } else {
        dbRollbackOk = true;
      }

      // 2. Képek visszagörgetése
      if (backupUploadsCreated && fs.existsSync(backupUploadsDir)) {
        try {
          if (fs.existsSync(config.uploadsDir)) {
            fs.rmSync(config.uploadsDir, { recursive: true, force: true });
          }
          fs.mkdirSync(config.uploadsDir, { recursive: true });
          copyRecursiveSync(backupUploadsDir, config.uploadsDir);
          uploadsRollbackOk = true;
        } catch (uErr) {
          console.error('Kritikus hiba a képek visszagörgetésekor:', uErr);
        }
      } else {
        uploadsRollbackOk = true;
      }

      // 3. Adatbázis újranyitása
      try {
        db.__reopen();
        dbReopenOk = true;
      } catch (openErr) {
        console.error('Hiba az adatbázis újranyitásakor rollback után:', openErr);
      }

      const isFullyRecovered = dbRollbackOk && uploadsRollbackOk && dbReopenOk;

      if (isFullyRecovered) {
        // Csak akkor takarítjuk a mentést, ha a visszagörgetés 100%-ban sikeres volt!
        try { fs.rmSync(backupSnapshotDir, { recursive: true, force: true }); } catch {}
        throw new Error(`A rendszer-visszaállítás meghiúsult, az eredeti állapot (adatbázis és feltöltött képek) sikeresen visszaállítva: ${restoreErr.message}`);
      } else {
        // Ha a visszagörgetés is hibát szenvedett, a biztonsági mentési könyvtárat SZIGORÚAN MEGŐRIZZÜK a lemezen!
        try {
          fs.writeFileSync(path.join(backupSnapshotDir, 'recovery_meta.json'), JSON.stringify({
            restoreOpId,
            failedAt: new Date().toISOString(),
            error: restoreErr.message,
            dbPreserved: backupDbCreated,
            uploadsPreserved: backupUploadsCreated
          }, null, 2));
        } catch {}

        const preservedInfo = [];
        if (backupDbCreated && fs.existsSync(backupDbPath)) preservedInfo.push(`Adatbázis: ${backupDbPath}`);
        if (backupUploadsCreated && fs.existsSync(backupUploadsDir)) preservedInfo.push(`Képek: ${backupUploadsDir}`);
        
        throw new Error(`Kritikus hiba: A rendszer-visszaállítás és a visszagörgetés is meghiúsult! A biztonsági másolatok megőrizve a lemezen (${preservedInfo.join(', ')}). Hiba: ${restoreErr.message}`);
      }
    } finally {
      if (restoreSuccess) {
        // Sikeres művelet esetén kizárólag a saját mentési könyvtárat takarítjuk el (Report 18 / 2. pont)
        try {
          fs.rmSync(backupSnapshotDir, { recursive: true, force: true });
        } catch {}
      }
    }
  } finally {
    try {
      fs.rmSync(tempExtractDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * Automatikus napi rendszermentés (.zip) atomi fájlírással és rotációval.
 * Aktív dolgozat alatt kihagyja a mentést, hogy ne terhelje az élő órát.
 */
async function createScheduledBackupFile(targetDir, { keepCount = 14 } = {}) {
  const activeRow = db.prepare("SELECT COUNT(*) AS cnt FROM sessions WHERE status = 'ACTIVE'").get();
  if (activeRow && activeRow.cnt > 0) {
    return { skipped: true, reason: 'active_session' };
  }

  const resolvedDir = targetDir || path.join(path.dirname(config.dbPath), 'auto_backups');
  fs.mkdirSync(resolvedDir, { recursive: true });

  const now = new Date();
  const dateTag = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const finalName = `okoskodo_auto_backup_${dateTag}.zip`;
  const finalPath = path.join(resolvedDir, finalName);

  if (fs.existsSync(finalPath)) {
    return { skipped: true, reason: 'already_exists_today', path: finalPath };
  }

  const tempPath = `${finalPath}.tmp_${Date.now()}`;
  try {
    const archive = await createSystemBackupStream();
    await new Promise((resolve, reject) => {
      const ws = fs.createWriteStream(tempPath);
      ws.on('close', resolve);
      ws.on('error', reject);
      archive.on('error', reject);
      archive.pipe(ws);
      archive.finalize();
    });
    fs.renameSync(tempPath, finalPath);
  } catch (err) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch {}
    throw err;
  }

  // Rotáció: csak a legutóbbi keepCount darab napi mentés megőrzése
  const maxKeep = Math.max(1, Number(keepCount) || 14);
  try {
    const files = fs.readdirSync(resolvedDir)
      .filter(f => /^okoskodo_auto_backup_\d{4}-\d{2}-\d{2}\.zip$/.test(f))
      .sort();
    while (files.length > maxKeep) {
      const oldest = files.shift();
      try { fs.unlinkSync(path.join(resolvedDir, oldest)); } catch {}
    }
  } catch {}

  return { skipped: false, path: finalPath };
}

module.exports = {
  createSystemBackupStream,
  restoreSystemBackup,
  createScheduledBackupFile
};

