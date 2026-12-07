// Turns gitleaks JSON reports into a job-summary table, one annotation per finding and the
// step's exit code. Prints rule, file, line and commit; never the secret (gitleaks runs with
// --redact, and the Secret/Match fields are not read here).
//   node report.mjs --token                  prints a random GitHub-token-shaped string (ghp_ + 36)
//   node report.mjs --canary canary.json     exits 1 unless the planted token was found
//   node report.mjs tree.json commits.json   exits 1 if any report has a finding
import { readFileSync, appendFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';

const args = process.argv.slice(2);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

// Not `tr -dc ... </dev/urandom | head`: on the mini runner SIGPIPE is ignored and tr never exits.
if (args[0] === '--token') {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  console.log('ghp_' + Array.from({ length: 36 }, () => abc[randomInt(abc.length)]).join(''));
  process.exit(0);
}

if (args[0] === '--canary') {
  const found = read(args[1]);
  if (!found.some((f) => f.RuleID === 'github-pat' && f.File.endsWith('canary.env'))) {
    console.log(`::error::gitleaks did not report the planted canary token (got ${found.length} findings): the secret scan is not working`);
    process.exit(1);
  }
  console.log('gitleaks canary: planted token caught');
  process.exit(0);
}

const findings = args.flatMap(read);
// The same secret in the tree and in a PR commit is one finding.
const seen = new Set();
const unique = findings.filter((f) => {
  const key = `${f.RuleID}|${f.File}|${f.StartLine}`;
  return seen.has(key) ? false : seen.add(key);
});

const lines = ['### Secrets (gitleaks, blocking)', ''];
if (unique.length === 0) {
  lines.push('No secrets found in the tree or in this pull request\'s commits.');
} else {
  lines.push(`${unique.length} finding(s). Remove the secret and rotate it; a false positive goes in \`.gitleaksignore\` (its fingerprint).`, '');
  lines.push('| Rule | File | Line | Commit | Fingerprint |', '|---|---|---|---|---|');
  for (const f of unique) {
    const commit = f.Commit ? f.Commit.slice(0, 12) : 'tree';
    lines.push(`| ${f.RuleID} | \`${f.File}\` | ${f.StartLine} | ${commit} | \`${f.Fingerprint}\` |`);
    console.log(`::error file=${f.File},line=${f.StartLine}::gitleaks ${f.RuleID}`);
  }
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n\n');
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `findings=${unique.length}\n`);
console.log(lines.join('\n'));
process.exit(unique.length ? 1 : 0);
