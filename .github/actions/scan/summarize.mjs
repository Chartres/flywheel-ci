// Reads the Trivy, Semgrep and zizmor JSON reports from one folder, appends a job-summary
// section per scanner and sets counts as step outputs. Exit 1 only if a scanner left no
// readable report (it did not run); findings never change the exit code.
//   node summarize.mjs <folder>
import { readFileSync, existsSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const MAX_ROWS = 30;
// Trivy licence categories that need no action for a product that ships a web bundle.
const OK_LICENCES = new Set(['notice', 'permissive', 'unencumbered']);
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO', 'UNKNOWN'];

function load(name) {
  const skipped = join(dir, `${name}.skipped`);
  if (existsSync(skipped)) return { failed: readFileSync(skipped, 'utf8').trim() };
  try {
    return JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
  } catch (err) {
    return { failed: `no readable report (${err.code ?? err.message})` };
  }
}
const note = (name) => (existsSync(join(dir, `${name}.failed`)) ? ' The scanner exited with an error; the report may be partial.' : '');
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) => {
  const out = [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`];
  for (const r of rows.slice(0, MAX_ROWS)) out.push(`| ${r.map(cell).join(' | ')} |`);
  if (rows.length > MAX_ROWS) out.push(`\n${rows.length - MAX_ROWS} more not shown.`);
  return out.join('\n');
};
const bySeverity = (items, sev) =>
  SEVERITIES.map((s) => [s, items.filter((i) => sev(i) === s).length]).filter(([, n]) => n).map(([s, n]) => `${n} ${s.toLowerCase()}`).join(', ');

const md = ['## Scans (report-only in v1)', ''];
const outputs = {};
const broken = [];

// Trivy: vulnerabilities and licences.
const trivy = load('trivy');
if (trivy.failed) {
  broken.push('Trivy');
  md.push(`### Trivy: did not run (${trivy.failed})`, '');
} else {
  const results = trivy.Results ?? [];
  const vulns = results.flatMap((r) => (r.Vulnerabilities ?? []).map((v) => ({ ...v, Target: r.Target })));
  const licences = results.flatMap((r) => r.Licenses ?? []);
  const flagged = licences.filter((l) => !OK_LICENCES.has(l.Category));
  outputs['trivy-vulnerabilities'] = vulns.length;
  outputs['trivy-licences'] = licences.length;
  md.push(`### Trivy: ${vulns.length} vulnerabilit${vulns.length === 1 ? 'y' : 'ies'}${vulns.length ? ` (${bySeverity(vulns, (v) => v.Severity)})` : ''}, ${licences.length} licences checked, ${flagged.length} to review.${note('trivy')}`, '');
  if (vulns.length) {
    const order = (v) => SEVERITIES.indexOf(v.Severity);
    md.push(table(['Severity', 'Package', 'Installed', 'Fixed in', 'ID', 'Lockfile'],
      vulns.sort((a, b) => order(a) - order(b)).map((v) => [v.Severity, v.PkgName, v.InstalledVersion, v.FixedVersion || 'no fix', v.VulnerabilityID, v.Target])), '');
  }
  if (flagged.length) {
    md.push('Licences outside notice/permissive/unencumbered:', '');
    md.push(table(['Licence', 'Category', 'Package', 'File'], flagged.map((l) => [l.Name, l.Category, l.PkgName, l.FilePath])), '');
  }
}

// Semgrep CE.
const semgrep = load('semgrep');
if (semgrep.failed) {
  broken.push('Semgrep');
  md.push(`### Semgrep: did not run (${semgrep.failed})`, '');
} else {
  const res = semgrep.results ?? [];
  outputs['semgrep-findings'] = res.length;
  const parseErrors = (semgrep.errors ?? []).length;
  md.push(`### Semgrep (p/default): ${res.length} finding${res.length === 1 ? '' : 's'}${res.length ? ` (${bySeverity(res, (r) => ({ ERROR: 'HIGH', WARNING: 'MEDIUM', INFO: 'INFO' })[r.extra?.severity] ?? 'UNKNOWN')})` : ''}${parseErrors ? `, ${parseErrors} file(s) partly unparsed` : ''}.${note('semgrep')}`, '');
  if (res.length) {
    md.push(table(['Severity', 'Rule', 'Location'],
      res.map((r) => [r.extra?.severity, r.check_id.split('.').pop(), `${r.path}:${r.start?.line}`])), '');
  }
}

// zizmor: workflow and action files.
const zizmor = load('zizmor');
if (zizmor.failed || !Array.isArray(zizmor)) {
  broken.push('zizmor');
  md.push(`### zizmor: did not run (${zizmor.failed ?? 'unexpected report'})`, '');
} else {
  outputs['zizmor-findings'] = zizmor.length;
  const sev = (f) => ({ High: 'HIGH', Medium: 'MEDIUM', Low: 'LOW', Informational: 'INFO' })[f.determinations?.severity] ?? 'UNKNOWN';
  md.push(`### zizmor (workflows): ${zizmor.length} finding${zizmor.length === 1 ? '' : 's'}${zizmor.length ? ` (${bySeverity(zizmor, sev)})` : ''}.${note('zizmor')}`, '');
  if (zizmor.length) {
    md.push(table(['Severity', 'Audit', 'Location'], zizmor.map((f) => {
      const loc = f.locations?.find((l) => l.symbolic?.kind === 'Primary') ?? f.locations?.[0];
      const file = loc?.symbolic?.key?.Local?.given_path ?? loc?.symbolic?.key?.Local?.verbatim_path ?? '';
      const line = (loc?.concrete?.location?.start_point?.row ?? -1) + 1;
      return [f.determinations?.severity, f.ident, line > 0 ? `${file}:${line}` : file];
    })), '');
  }
}

if (broken.length) md.push(`**Did not run:** ${broken.join(', ')}. See the step log.`, '');
const text = md.join('\n') + '\n';
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([k, v]) => `${k}=${v}\n`).join(''));
console.log(text);
if (broken.length) {
  console.log(`::warning::Scanner(s) did not run: ${broken.join(', ')}`);
  process.exit(1);
}
