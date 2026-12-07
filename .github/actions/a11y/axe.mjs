// Gate-side accessibility check: serves the built dist/ on localhost, opens the index route in
// the product's own Playwright Chromium, injects axe-core (pinned by SHA-256 in install.sh) and
// reports WCAG 2.x A/AA violations to the job summary. Report-only: findings exit 0.
// Skips with a note when the product has no dist/index.html, no playwright.config.* or no
// @playwright/test.
//   node axe.mjs <axe.min.js>      (run from the product's working directory)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { appendFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, extname, resolve, sep } from 'node:path';

const axePath = process.argv[2];
const root = resolve('dist');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const summary = (text) => {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
  console.log(text);
};
const output = (k, v) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);

if (!existsSync(join(root, 'index.html'))) {
  summary('### Accessibility (axe): skipped, no dist/index.html after the build.');
  process.exit(0);
}
// The gate's e2e step installs Chromium only when a playwright.config.* exists.
if (!readdirSync('.').some((f) => f.startsWith('playwright.config.'))) {
  summary('### Accessibility (axe): skipped, no playwright.config (no browser installed to run axe in).');
  process.exit(0);
}
let chromium;
try {
  ({ chromium } = createRequire(resolve('package.json'))('@playwright/test'));
} catch {
  summary('### Accessibility (axe): skipped, the product has no @playwright/test (no browser to run axe in).');
  process.exit(0);
}

// Static server with an SPA fallback: unknown paths without a file extension get index.html.
const server = createServer(async (req, res) => {
  let file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
  } catch {
    if (!extname(file)) file = join(root, 'index.html');
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
try {
  // bypassCSP: the product's CSP would otherwise block the injected axe script.
  const page = await (await browser.newContext({ bypassCSP: true })).newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.addScriptTag({ path: axePath });
  const result = await page.evaluate((tags) => window.axe.run(document, { runOnly: { type: 'tag', values: tags } }), TAGS);
  const v = result.violations;
  output('violations', v.length);
  const lines = [`### Accessibility (axe ${result.testEngine.version}, index route, WCAG 2.2 A/AA): ${v.length} rule${v.length === 1 ? '' : 's'} violated`, ''];
  if (v.length) {
    lines.push('| Impact | Rule | Elements | What to fix |', '|---|---|---|---|');
    for (const x of v) lines.push(`| ${x.impact} | [${x.id}](${x.helpUrl}) | ${x.nodes.length} | ${x.help.replace(/\|/g, '\\|')} |`);
  }
  summary(lines.join('\n'));
} finally {
  await browser.close();
  server.close();
}
