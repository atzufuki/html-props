# Release Process & v1 Support Contract

This document describes how the `@html-props/*` monorepo is versioned, released to [JSR](https://jsr.io/@html-props),
and supported across the `v1.x` lifecycle.

## 1. Monorepo Package Layout & Dependency Topology

All 6 publishable packages share a single synchronized version declared in the root [`deno.json`](deno.json) and kept in
sync via `deno task version:sync` ([`scripts/sync-versions.ts`](scripts/sync-versions.ts)).

| Layer | Package                 | Path            | Internal `@html-props/*` Dependencies                           |
| ----- | ----------------------- | --------------- | --------------------------------------------------------------- |
| 0     | `@html-props/signals`   | `src/signals`   | None                                                            |
| 0     | `@html-props/jsx`       | `src/jsx`       | None                                                            |
| 1     | `@html-props/core`      | `src/core`      | `@html-props/signals`                                           |
| 2     | `@html-props/built-ins` | `src/built-ins` | `@html-props/core`                                              |
| 2     | `@html-props/layout`    | `src/layout`    | `@html-props/core`, `@html-props/signals`                       |
| 2     | `@html-props/create`    | `src/create`    | None at CLI runtime (scaffolds `src/create/template/deno.json`) |

Non-published workspace/template manifests, generated files, and docs also kept synchronized by
`deno task version:sync`:

- `src/create/template/deno.json` (bundled inside `@html-props/create` as the scaffolded project template)
- `src/landing/deno.json` (documentation and landing site app)
- `src/landing/version.ts` (generated version module consumed by `src/landing/views/LandingPage.ts`)
- Markdown install specifiers (`jsr:@html-props/<pkg>@^<semver>` and `@html-props/<pkg>@^<semver>`) in `README.md`,
  `docs/{built-ins,create,getting-started,jsx,layout,signals}.md`, and `src/{create,jsx,signals}/README.md`
- `deno.lock` (workspace lockfile)

All 6 publishable packages declare `"license": "MIT"`, `"strict": true`, consistent compiler options, and pass
`deno lint` (including JSR `no-slow-types`) and `deno publish --dry-run`.

## 2. Synchronized Versioning (`deno task version:sync`)

Use [`scripts/sync-versions.ts`](scripts/sync-versions.ts) instead of editing package manifests by hand:

```bash
# Bump root deno.json, all 6 packages, internal jsr:@html-props/* ranges,
# src/create/template/deno.json, src/landing/deno.json, src/landing/version.ts,
# markdown install commands, and deno.lock
deno task version:sync 1.0.0

# Verify everything matches root deno.json (used in CI)
deno task version:sync --check

# Verify everything matches an explicit release version (used in publish.yml)
deno task version:sync --check 1.0.0
```

Versions must be strict SemVer (`MAJOR.MINOR.PATCH` with optional `-prerelease`, e.g. `1.0.0` or `1.0.0-rc.1`) without a
leading `v`. Git tags and GitHub Releases use the `v<semver>` prefix (e.g. `v1.0.0`).

## 3. Git Flow & Automated Release Workflow

This repository uses Git Flow with two long-lived branches:

- **`develop`**: Default integration branch for all feature, bugfix, and maintenance PRs.
- **`main`**: Protected production branch representing the latest released state. Only release PRs (`release/*`) or
  emergency hotfix PRs merge into `main`.

### Step-by-Step Release Procedure

1. **Ensure `develop` is green:** Verify that the **Test** workflow
   ([`.github/workflows/test.yml`](.github/workflows/test.yml)) passes on `develop` (`deno fmt --check`, `deno lint`,
   `deno task version:sync --check`, `deno task check`, Playwright test suite, and all-6-package
   `deno publish --dry-run`).
2. **Prepare the release branch & PR:** Trigger the **Prepare Release** workflow
   ([`.github/workflows/release-prepare.yml`](.github/workflows/release-prepare.yml)) via **Actions → Prepare Release →
   Run workflow**:
   - `version`: Target SemVer without leading `v` (e.g. `1.0.0` or `1.0.0-rc.1`).
   - `base_branch`: Defaults to `develop` (set to `main` for hotfix releases).
   - The workflow validates SemVer and verifies `v<version>` / `release/<version>` do not already exist, cuts
     `release/<version>`, runs `deno task version:sync <version>`, executes full fmt/lint/typecheck/test/dry-run
     verification, commits, pushes `release/<version>`, and opens a Release PR targeting `main`.
3. **Review and merge the Release PR into `main`:** Wait for CI checks on the PR to pass, review the diff, and merge
   `release/<version>` into `main` (prefer a merge commit so `main` history back-merges cleanly into `develop`).
4. **Publish a GitHub Release:** Create and publish a GitHub Release on `main` with tag `v<version>` (matching the
   version in `deno.json`). **Must be published by a `@html-props` JSR scope member (e.g. `atzufuki`), not a bot** —
   otherwise JSR OIDC rejects publishing with `actorNotScopeMember`. When using an assistant/orchestrator, have it
   prepare a pre-filled `/releases/new?...` URL and publish the release manually. Publishing the release triggers the
   **Publish** workflow ([`.github/workflows/publish.yml`](.github/workflows/publish.yml)):
   - **`verify` job:** Validates the `v<semver>` tag, checks that the tagged commit is an ancestor of `origin/main`,
     verifies synchronized versions (`deno task version:sync --check`), and runs fmt, lint, typecheck, Playwright tests,
     and all-6-package `deno publish --dry-run`.
   - **`publish` job:** Pauses for manual approval on the `jsr-production` GitHub Environment, then publishes all 6
     packages via JSR OIDC (`id-token: write`) in topological order (Layer 0 → Layer 1 → Layer 2), polling
     `https://jsr.io/@html-props/<pkg>/meta.json` between layers so dependent packages always resolve newly published
     upstream versions. Re-running the job after a partial failure skips already-published packages safely.
   - **`sync-develop` job:** Automatically back-merges `main` into `develop`. If direct push to `develop` is blocked by
     branch protection or encounters conflicts, it automatically opens a back-merge PR targeting `develop`.

### Post-Release Smoke Check

After **Publish** completes, verify the published packages from a clean temporary directory (passing
`--minimum-dependency-age=0` when checking immediately after publishing to bypass Deno's default 24-hour supply-chain
cooldown):

```bash
# 1. Verify CLI scaffolding from JSR
deno run --minimum-dependency-age=0 --reload -A jsr:@html-props/create@<version> smoke-app
cd smoke-app

# 2. Verify CLI-safe packages at runtime in Deno
deno eval --minimum-dependency-age=0 --reload "import '@html-props/signals'; import '@html-props/core'; import 'jsr:@html-props/jsx@<version>/jsx-runtime'; console.log('OK')"

# 3. Verify browser packages via typecheck (DOM globals are not defined in Deno CLI runtime)
deno check --minimum-dependency-age=0 --reload src/main.ts
deno check --minimum-dependency-age=0 --reload jsr:@html-props/built-ins@<version> jsr:@html-props/layout@<version>
```

## 4. One-Time GitHub & JSR Repository Setup

Before cutting the first automated release, configure the following once:

### 4.1 GitHub Environment (`jsr-production`)

1. Open **Repository Settings → Environments → New environment** and name it `jsr-production`.
2. Enable **Required reviewers** and add repository maintainers who can approve production publishes.
3. Under **Deployment branches and tags**, restrict deployments to protected branches / `v*` release tags.

### 4.2 Branch Protection Rules

Configure branch protection (or rulesets) for both `main` and `develop`:

- **`main`:**
  - Require pull requests before merging (no direct pushes).
  - Require status check `test` (from `.github/workflows/test.yml`) to pass.
  - Restrict force pushes and branch deletion.
- **`develop`:**
  - Require pull requests before merging (or allow only maintainer/automation back-merges).
  - Require status check `test` to pass.
  - Restrict force pushes and branch deletion.
- Under **Settings → Actions → General → Workflow permissions**, enable **Allow GitHub Actions to create and approve
  pull requests** so `release-prepare.yml` and `publish.yml` (`sync-develop`) can open PRs.

### 4.3 JSR OIDC Links (GitHub Actions Publishing)

No long-lived JSR tokens are stored in GitHub Secrets. Instead, link all 6 JSR packages to this GitHub repository for
OIDC publishing (`id-token: write`):

1. In JSR (`https://jsr.io/@html-props/<pkg>/settings`), link the GitHub repository `atzufuki/html-props` for each of
   the 6 packages:
   - `@html-props/signals`
   - `@html-props/jsx`
   - `@html-props/core`
   - `@html-props/built-ins`
   - `@html-props/create`
   - `@html-props/layout`
2. If any package has not been created on JSR yet, create the package under the `@html-props` scope first and attach the
   GitHub OIDC link before running `publish.yml`.

## 5. v1 Support Contract

### 5.1 Semantic Versioning Guarantees

Starting with `v1.0.0`, all 6 `@html-props/*` packages follow [Semantic Versioning 2.0.0](https://semver.org/) under a
lockstep version number:

- **Patch (`1.0.x`):** Bug fixes, performance improvements, and documentation updates with no breaking API or runtime
  behavior changes.
- **Minor (`1.x.0`):** Backward-compatible new features, new prop options, new built-in/layout components, and
  deprecations (deprecated APIs remain functional through the `1.x` line).
- **Major (`2.0.0`):** Breaking changes to public exports, TypeScript contracts, DOM/reconciliation semantics, or
  minimum runtime/browser support.

Public API stability applies to documented package entrypoints (`mod.ts`, `jsx-runtime.ts`, `jsx-dev-runtime.ts`).
Internal implementation files not re-exported from package entrypoints are private and may change in any release.

### 5.2 Runtime & Tooling Support

- **Deno:** Deno `2.x` (tested in CI on `v2.x`).
- **npm / Node / Bundlers:** Consumable via `npx jsr add @html-props/<pkg>` or standard ESM CDNs (e.g. `esm.sh`).

### 5.3 Browser Support Matrix

| Package / Feature                                                               | Chromium (Chrome, Edge) | Firefox | Safari / WebKit (macOS & iOS)                              |
| ------------------------------------------------------------------------------- | ----------------------- | ------- | ---------------------------------------------------------- |
| `@html-props/signals`                                                           | Native                  | Native  | Native                                                     |
| `@html-props/core` (autonomous custom elements extending `HTMLElement`)         | Native                  | Native  | Native                                                     |
| `@html-props/layout`                                                            | Native                  | Native  | Native                                                     |
| `@html-props/jsx` (autonomous custom elements & native intrinsic HTML elements) | Native                  | Native  | Native                                                     |
| `@html-props/built-ins` & customized built-in elements (`{ extends: '...' }`)   | Native                  | Native  | Requires Customized Built-in Elements polyfill (see below) |

**Safari / WebKit Polyfill Contract for Customized Built-in Elements:**

Safari/WebKit does not natively implement the W3C Customized Built-in Elements specification (`is="..."` /
`{ extends: '...' }`). Applications using `@html-props/built-ins` (or calling `define(tag, { extends })`) on Safari
**must** load a Customized Built-in Elements polyfill such as
[`@ungap/custom-elements`](https://github.com/ungap/custom-elements) **before** importing `@html-props/built-ins`. See
[`docs/built-ins.md`](docs/built-ins.md#browser-support--safari-compatibility) for `<script>` and ESM setup examples.
Applications that only use autonomous custom elements (`HTMLPropsMixin(HTMLElement)`) and intrinsic JSX elements work
natively across all evergreen browsers without any polyfill.
