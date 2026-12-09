# flywheel-ci

Shared CI for the flywheel products. A product's `.github/workflows/ci.yml` calls the gate
here, so a fix made in this repo (a new Ubuntu image, a Playwright step, a scanner) reaches
every product on its next run.

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
concurrency:
  group: ci-${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}
jobs:
  gate:
    uses: Chartres/flywheel-ci/.github/workflows/web-gate.yml@v1
    secrets: inherit
    # with:
    #   working-directory: app   # if package.json is not at the root
```

Each product also carries `.github/dependabot.yml` with the `github-actions` ecosystem (see
"Pins and upgrades").

## What the gate runs

One pipeline with a fast merge gate (decided 9 Dec 2026). A pull request runs the secret scan,
`npm ci`, typecheck, test and build: about a minute. Everything slower runs on the push to main
after merge (and on `workflow_dispatch`). A red main run is caught by lake's red alert
(`actions/redalert.py`, every 5 minutes: a product's main red for 60 minutes with nothing newer
green pushes one message) and fixed forward. A product's own jobs with `needs: gate` (a deploy)
still wait for the whole gate on main, so a red e2e there holds that deploy.

| Step | Blocks? | Runs when |
|---|---|---|
| Secrets (gitleaks 8.30.1): the tree, plus every commit of a pull request | yes | always, before `npm ci` |
| `npm ci`, `typecheck`, `test`, `build` | yes | each script the product defines |
| Analytics guard | yes | on main, if `scripts/check-analytics.mjs` exists |
| Playwright e2e | the main run (alert, fix forward) | after merge, if `playwright.config.*` exists |
| Accessibility (axe-core 4.14.1, WCAG 2.2 A/AA) on the built index route | no (v1) | after merge, after a passing build and e2e, if `dist/index.html` and `@playwright/test` exist |
| Trivy 0.77.0 filesystem scan: dependency vulnerabilities (dev included) and licences | no (v1) | after merge |
| Semgrep CE 1.188.0, `p/default` rules | no (v1) | after merge |
| zizmor 1.33.1 on workflow and action files, offline | no (v1) | after merge |

Report-only scanners write their findings to the job summary of the run. If a scanner cannot
run, its step turns orange (failed, allowed) and the product still passes. Trivy (its database
unpacks to about 1.8 GB) needs 6 GB free on the runner and Semgrep 2 GB; below that they skip
and say so, so the scans cannot fill the mini's shared disk under a product's blocking steps.

Product-specific jobs (deploy, data checks) stay in the product's workflow with `needs: gate`.

### Secrets

gitleaks runs before any dependency code. It first scans a token it generated a moment
earlier in a temp folder and fails the gate if it misses it, so a broken scanner cannot pass
quietly. On a pull request it also scans each commit the PR adds, because a secret added and
removed again inside a PR stays readable in `refs/pull/N/head`. Pushes straight to main get the
tree scan only.

A finding fails the gate. The summary names the rule, file, line, commit and fingerprint, never
the value. Remove the secret and rotate it. A false positive goes in `.gitleaksignore` at the
repo root (one fingerprint per line), or as a `gitleaks:allow` comment on the line.

### Accessibility: why a gate-side check

Two designs were on the table: run axe only in products that already have
`@axe-core/playwright` in their e2e, or check the built index route from the gate. The gate
check was chosen because it covers every product with Playwright without per-product work, and
a product that adds `@axe-core/playwright` to its own specs still gets those as part of its
blocking e2e. The gate serves `dist/` on localhost (unknown paths fall back to `index.html`),
opens `/` in the Chromium the e2e step installed, injects axe-core and lists violated rules. It
needs no new npm dependency in the product. It checks one route; deeper flows belong in the
product's own e2e.

### No tokens near the scanners

The checkout keeps no credentials in `.git/config`. The only step that sees the job token is
the fetch of the pull request's commits, and it passes it through the environment for that
one `git fetch`. Trivy fetches its database anonymously from `mirror.gcr.io`, Semgrep runs with
metrics off and no login, zizmor runs `--offline`.

## Pins and upgrades

- **Products pin `@v1`.** `v1` is a moving tag on the latest `v1.x.y` release. A `v1.x.y` tag
  never moves. Anything that could turn a green product red, such as making Trivy or Semgrep
  blocking, ships as `v2`.
- **Dependabot (`github-actions` ecosystem) in each product** opens a PR when `v2` exists;
  that PR runs the new gate on the product before it merges.
- **Inside this repo** every action is pinned by commit SHA with the version in a comment, and
  the composite actions call each other with `$/` (the running commit of this repo), so `@v1`
  runs one consistent set of files. Dependabot here bumps the action SHAs and the Semgrep
  lockfile weekly.
- **Scanner binaries** (`.github/actions/lib/install.sh`) are pinned by version and SHA-256 and
  bumped by hand: change the version and both hashes. Take Trivy's hashes from its
  `checksums.txt` after `sigstore verify identity --bundle trivy_X_checksums.txt.sigstore.json
  --cert-identity https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/vX
  --cert-oidc-issuer https://token.actions.githubusercontent.com`, zizmor's after
  `gh attestation verify <file> -R zizmorcore/zizmor` (uv: `-R astral-sh/uv`), gitleaks' from
  its `checksums.txt`.
  The Trivy GitHub Action and setup-trivy are not used: 76 of their 77 tags were hijacked in
  March 2026.
- **Semgrep** installs from `.github/actions/scan/semgrep-requirements.txt` with
  `uv pip install --require-hashes` into a standalone CPython 3.13 that the pinned uv fetches
  and checks itself (no setup-python: it cannot write `/Users/runner` on the mini). The file's
  header has the command that regenerates it.

### Release

After a change merges on green:

```bash
git tag -a v1.2.3 -m "v1.2.3: <what changed>" origin/main
git tag -f v1 v1.2.3
git push origin v1.2.3 && git push -f origin v1
```

## Self-test

Changes land through a pull request. `self-test` runs two jobs:

- `fixture` runs the gate on `fixture/` exactly as a product calls it; it must pass.
- `scanners` plants a freshly generated token in `fixture/` and requires the secret scan to
  fail, then requires each report-only scanner to find what `fixture/` plants on purpose:
  `lodash 4.17.20` (Trivy), `src/planted.mjs` (Semgrep), `planted-action/` (zizmor), and an
  image without alt text on a page without `lang` (axe, from the fixture's build script).
