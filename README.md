# flywheel-ci

Shared CI for the flywheel products. A product's `.github/workflows/ci.yml` calls the gate
here, so a fix made in this repo (a new Ubuntu image, a Playwright step, a guard) reaches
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
    uses: Chartres/flywheel-ci/.github/workflows/web-gate.yml@main
    secrets: inherit
    # with:
    #   working-directory: app   # if package.json is not at the root
```

The gate runs `npm ci`, then `typecheck`, `test` and `build` if the product defines them,
the analytics guard on main if `scripts/check-analytics.mjs` exists, and Playwright if a
`playwright.config.*` exists. Product-specific jobs (deploy, data checks) stay in the
product's workflow with `needs: gate`.

Changes land through a pull request; `self-test` runs the gate on `fixture/` first.
