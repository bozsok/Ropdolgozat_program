const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const projectRoot = path.join(__dirname, '..');

const testFiles = [
  'test/test_full_system.js',
  'test/test_presence.js',
  'test/test_roster_archive_independence.js',
  'test/test_report09_fixes.js',
  'test/test_report10_fixes.js',
  'test/test_report11_fixes.js',
  'test/test_report12_fixes.js',
  'test/test_socrative_import.js',
  'test/test_merge_quizzes.js',
  'test/test_report14_fixes.js',
  'test/test_diagnostics.js',
  'test/test_teacher_paced.js',
  'test/test_open_navigation.js',
  'test/test_audit_fixes.js'
];

describe('Okoskodó integrációs és regressziós tesztcsomag', () => {
  let isolatedDir;
  let isolatedDbPath;
  let isolatedUploadsDir;

  before(() => {
    const testRunId = `okoskodo_test_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    isolatedDir = path.join(os.tmpdir(), testRunId);
    fs.mkdirSync(isolatedDir, { recursive: true });
    isolatedDbPath = path.join(isolatedDir, 'ropdolgozat_isolated.db');
    isolatedUploadsDir = path.join(isolatedDir, 'uploads_isolated');
    fs.mkdirSync(isolatedUploadsDir, { recursive: true });
  });

  after(() => {
    if (isolatedDir) {
      try {
        fs.rmSync(isolatedDir, { recursive: true, force: true });
      } catch {}
    }
  });

  for (const testFile of testFiles) {
    test(testFile, () => {
      const fullPath = path.join(projectRoot, testFile);
      const result = spawnSync(process.execPath, [fullPath], {
        cwd: projectRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          DB_PATH: isolatedDbPath,
          UPLOADS_DIR: isolatedUploadsDir
        }
      });

      if (result.status !== 0) {
        const details = [result.stdout, result.stderr].filter(Boolean).join('\n').slice(-4000);
        assert.fail(`A(z) ${testFile} hibakóddal lépett ki (${result.status}):\n${details}`);
      }
    });
  }
});
