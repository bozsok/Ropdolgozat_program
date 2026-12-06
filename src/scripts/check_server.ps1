param(
  [Parameter(Mandatory = $true)]
  [string]$RootDir
)

$ErrorActionPreference = 'Continue'
$root = (Get-Item -LiteralPath $RootDir).FullName.TrimEnd('\')

Write-Host '================================================================'
Write-Host '   OKOSKODO - ISKOLAI SZERVER KORNYEZET ELLENORZO               '
Write-Host '================================================================'
Write-Host ''

# 1. Node.js verzio (a package.json engines.node kovetelmenyevel osszevetve)
Write-Host '1. Node.js futtatokornyezet:'
$minNodeRaw = '>=22.13.0'
$minNodeVer = [version]'22.13.0'
$pkgPath = Join-Path $root 'package.json'
if (Test-Path -LiteralPath $pkgPath) {
  try {
    $pkgObj = Get-Content -LiteralPath $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($pkgObj -and $pkgObj.engines -and $pkgObj.engines.node) {
      $minNodeRaw = [string]$pkgObj.engines.node
      if ($minNodeRaw -match '(\d+\.\d+\.\d+)') {
        $minNodeVer = [version]$Matches[1]
      }
    }
  } catch {}
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host ('   [HIBA] A Node.js nem talalhato a PATH-ban! (Elvart: ' + $minNodeRaw + ')')
} else {
  $nodeVer = (& node -v 2>$null).Trim()
  $cleanVer = $nodeVer.TrimStart('v', 'V')
  $parsedVer = $null
  try { $parsedVer = [version]$cleanVer } catch {}
  if ($parsedVer -and $parsedVer -ge $minNodeVer) {
    Write-Host ('   [OK] Telepitett Node.js: ' + $nodeVer + ' (megfelel a package.json kovetelmenyenek: ' + $minNodeRaw + ')')
  } elseif ($parsedVer) {
    Write-Host ('   [HIBA] Telepitett Node.js: ' + $nodeVer + ' - elavult! A package.json kovetelmenye: ' + $minNodeRaw)
  } else {
    Write-Host ('   [FIGYELEM] Telepitett Node.js: ' + $nodeVer + ' (a verzioszam nem volt osszehasonlithato az elvarttal: ' + $minNodeRaw + ')')
  }
}

# 2. Windows es .NET Framework verzio (4.7.2+ -> Release >= 461808)
Write-Host ''
Write-Host '2. Operacios rendszer es .NET Framework (ZIP visszaallitas):'
try {
  $os = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
  Write-Host ('   OS: ' + $os.Caption + ' (' + $os.Version + ')')
} catch {
  Write-Host ('   OS: ' + [System.Environment]::OSVersion.VersionString)
}
try {
  $ndp = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' -ErrorAction Stop
  $rel = [int]$ndp.Release
  $verLabel = if ($rel -ge 533320) { '4.8.1+' } elseif ($rel -ge 528040) { '4.8' } elseif ($rel -ge 461808) { '4.7.2+' } elseif ($rel -ge 461308) { '4.7.1' } elseif ($rel -ge 460798) { '4.7' } elseif ($rel -ge 394802) { '4.6.2' } else { '4.6.1 vagy regebbi' }
  if ($rel -ge 461808) {
    Write-Host ('   [OK] .NET Framework ' + $verLabel + ' (Release: ' + $rel + ') - ExternalAttributes symlink-ellenorzes tamogatott.')
  } else {
    Write-Host ('   [FIGYELEM] .NET Framework ' + $verLabel + ' (Release: ' + $rel + ') - ExternalAttributes nem elerheto, utolagos faellenorzes fut.')
  }
} catch {
  Write-Host '   [FIGYELEM] A .NET Framework verzioja nem volt kiolvashato a Registry-bol.'
}

# 3. Alkalmazas, PIN, COOKIE_SECRET, SQLite es betoltott csomagverziok (Node-on belul, titkok kiirasa nelkul)
Write-Host ''
Write-Host '3. Konfiguracio, adatbazis es tenylegesen betoltott csomagverziok:'
$checkJs = @'
const fs = require('fs');
const path = require('path');

// A start_server.bat nem kikommentezett set VAR=VAL sorainak beolvasasa (hogy az inditaskori ertekeket lassa!)
const batPath = path.join(process.cwd(), 'start_server.bat');
const batEnv = {};
if (fs.existsSync(batPath)) {
  const lines = fs.readFileSync(batPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('::') || /^rem\b/i.test(line)) continue;
    const m = line.match(/^(if\s+not\s+defined\s+\w+\s+)?set\s+"?([A-Za-z_][A-Za-z0-9_]*)=(.*)"?$/i);
    if (m) {
      const isConditional = Boolean(m[1]);
      const k = m[2];
      let v = m[3];
      if (v.endsWith('"') && line.includes('set "')) v = v.slice(0, -1);
      if (!isConditional || process.env[k] === undefined || process.env[k] === '') {
        process.env[k] = v;
      }
      batEnv[k] = true;
    }
  }
}

const config = require('./config');
const pkg = require('./package.json');

console.log('   Programverzio (package.json): v' + pkg.version);
console.log('   Konfiguralt port:', config.port);
console.log('   Adatbazis utvonal:', config.dbPath);

// PIN ellenorzes a szerverrel azonos szigorral (ures / csak szokoz / gyari admin123, titok kiirasa nelkul!)
const rawPin = String(config.adminPin ?? '');
const trimmedPin = rawPin.trim();
if (!trimmedPin) {
  console.log('   [HIBA] Tanari PIN: ures vagy csak szokozokbol all! Indulas elott adj meg ervenyes egyedi ADMIN_PIN-t!');
} else if (rawPin === 'admin123') {
  console.log('   [FIGYELEM] Tanari PIN: alapertelmezett (admin123) aktiv! Allits be egyedi ADMIN_PIN-t a start_server.bat fajlban!');
} else {
  console.log('   [OK] Tanari PIN: egyedi, nem ures jelszo beallitva.');
}

console.log('   Szigoru PIN-mod (REQUIRE_CUSTOM_PIN):', process.env.REQUIRE_CUSTOM_PIN === 'true' ? 'BEKAPCSOLVA' : 'kikapcsolva');
console.log('   Automatikus napi mentes (AUTO_BACKUP_ENABLED):', process.env.AUTO_BACKUP_ENABLED === 'true' ? 'BEKAPCSOLVA' : 'kikapcsolva');

// COOKIE_SECRET fajl ellenorzes
const secretPath = path.join(path.dirname(config.dbPath), '.cookie_secret');
const hasCustomEnvSecret = typeof config.cookieSecret === 'string' && config.cookieSecret.trim() && config.cookieSecret.trim() !== 'ropdolgozat-titkos-kulcs-2026';
if (hasCustomEnvSecret) {
  console.log('   [OK] Alairo kulcs (COOKIE_SECRET): egyedi kornyezeti/config kulcs aktiv.');
} else if (fs.existsSync(secretPath)) {
  console.log('   [OK] Alairo kulcs: tartos helyi kulcsfajl letezik (' + secretPath + ').');
} else {
  console.log('   [INFO] Alairo kulcs: az elso inditaskor automatikusan letrejon itt: ' + secretPath);
}

// Nativ SQLite es adatbazis integritas (csak olvasasra!)
try {
  const Database = require('better-sqlite3');
  if (fs.existsSync(config.dbPath)) {
    const ro = new Database(config.dbPath, { readonly: true, fileMustExist: true });
    try {
      const ic = ro.pragma('integrity_check', { simple: true });
      const uv = ro.pragma('user_version', { simple: true });
      console.log('   [OK] better-sqlite3 mukodik | integrity_check:', ic, '| user_version:', uv);
    } finally {
      ro.close();
    }
  } else {
    console.log('   [OK] better-sqlite3 betoltve (az adatbazis meg nem letezik, inditaskor letrejon).');
  }
} catch (err) {
  console.log('   [HIBA] better-sqlite3 / adatbazis hiba:', err.message);
}

// Tenylegesen betoltott csomagverziok (kozvetlen + tranzitiv csomagok feloldasa exports-vedett csomagoknal is)
function readPkgVersion(name, fromPkg) {
  try {
    let searchPaths;
    if (fromPkg) {
      const parentEntry = require.resolve(fromPkg);
      searchPaths = [path.dirname(parentEntry)];
    }
    const entry = require.resolve(name, searchPaths ? { paths: searchPaths } : undefined);
    let dir = path.dirname(entry);
    for (let i = 0; i < 6; i++) {
      const candidate = path.join(dir, 'package.json');
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        if (parsed && parsed.name === name && parsed.version) return parsed.version;
      }
      const parentDir = path.dirname(dir);
      if (parentDir === dir) break;
      dir = parentDir;
    }
    return null;
  } catch {
    return null;
  }
}

const checks = [
  ['express', null],
  ['socket.io', null],
  ['engine.io', 'socket.io'],
  ['ws', 'engine.io'],
  ['better-sqlite3', null],
  ['multer', null],
  ['exceljs', null],
  ['archiver', null],
  ['cookie-parser', null]
];
console.log('   Tenylegesen betoltott node_modules verziok:');
for (const [name, parent] of checks) {
  const ver = readPkgVersion(name, parent) || readPkgVersion(name, null);
  console.log('     - ' + name + ': ' + (ver || '(nem talalhato)'));
}
'@

Push-Location -LiteralPath $root
try {
  $checkJs | & node
} finally {
  Pop-Location
}

Write-Host ''
Write-Host '4. Halozati IPv4 cimek:'
try {
  Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.PrefixOrigin -ne 'WellKnown' } | ForEach-Object {
    Write-Host ('   - ' + $_.IPAddress + ' (' + $_.InterfaceAlias + ')')
  }
} catch {
  Write-Host '   (IPv4 cimek lekerdezese nem tamogatott ezen a kornyezeten.)'
}

Write-Host ''
Write-Host '================================================================'
Write-Host '   ELLENORZES BEFEJEZVE                                         '
Write-Host '================================================================'
