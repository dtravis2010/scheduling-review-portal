// Proves the default (sample) build cannot reach live Firestore: it builds the
// site into a temp folder and checks that no Firebase code or config is in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const build = (env) => {
  const outDir = mkdtempSync(join(tmpdir(), 'portal-build-'));
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    env: { ...process.env, ...env },
    stdio: 'pipe',
  });
  const assets = join(outDir, 'assets');
  const code = readdirSync(assets)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(assets, f), 'utf8'))
    .join('\n');
  rmSync(outDir, { recursive: true, force: true });
  return code;
};

const FIREBASE_MARKERS = ['scheduling-review.firebaseapp.com', 'firestore.googleapis.com'];

test('sample build contains no Firebase code or config', () => {
  const code = build({ VITE_DATA_MODE: '' });
  for (const marker of FIREBASE_MARKERS) assert.ok(!code.includes(marker), `found ${marker}`);
});

test('live build reads real cards and keeps the Edit / Review tools and bot export', () => {
  const code = build({ VITE_DATA_MODE: 'live' });
  assert.ok(code.includes('scheduling-review.firebaseapp.com'));
  assert.ok(code.includes('Export for bot'), 'Export for bot button missing');
  assert.ok(code.includes('Load THR Scheduling Knowledge (upload JSON)'));
  assert.ok(code.includes('oosProcedures'));
  assert.ok(code.includes('Send approved card changes to SharePoint'), 'Send approved card changes to SharePoint action missing');
  assert.ok(code.includes('publishState'));
});

test('deploy workflow builds the live site', () => {
  const wf = readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  assert.match(wf, /VITE_DATA_MODE: live/);
});
