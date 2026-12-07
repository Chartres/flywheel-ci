import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { bundleHasAnalytics } from './check-analytics.mjs';

const execFileP = promisify(execFile);
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-analytics.mjs');

function dist(files) {
  const d = mkdtempSync(path.join(tmpdir(), 'dist-'));
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(d, p)), { recursive: true });
    writeFileSync(path.join(d, p), t);
  }
  return d;
}

test('bundleHasAnalytics: a built bundle carrying the Supabase URL passes', () => {
  const d = dist({ 'assets/index-abc.js': 'const u="https://chgwirzbpspoaoposuwg.supabase.co";' });
  assert.equal(bundleHasAnalytics(d).ok, true);
});

test('bundleHasAnalytics: a build without the env fails (zbrojni, Jul–Oct 2026)', () => {
  const d = dist({ 'assets/index-abc.js': 'const u=undefined;', 'index.html': '<html></html>' });
  const r = bundleHasAnalytics(d);
  assert.equal(r.ok, false);
  assert.match(r.reason, /VITE_SUPABASE_URL/);
});

test("bundleHasAnalytics: supabase-js's own '*.supabase.co' host list is not a config (autoskola, Oct 2026)", () => {
  const d = dist({ 'assets/vendor-abc.js': 'const hosts=["*.supabase.co","*.supabase.in"];const u=undefined;' })
  const r = bundleHasAnalytics(d)
  assert.equal(r.ok, false)
  assert.match(r.reason, /VITE_SUPABASE_URL/)
});

test('CLI: exits 1 on a bundle without analytics, 0 with', async () => {
  const bad = dist({ 'assets/a.js': 'x' });
  await assert.rejects(execFileP(process.execPath, [SCRIPT, bad]), (e) => e.code === 1);
  const good = dist({ 'assets/a.js': 'https://x.supabase.co' });
  const { stdout } = await execFileP(process.execPath, [SCRIPT, good]);
  assert.match(stdout, /ok/);
});
