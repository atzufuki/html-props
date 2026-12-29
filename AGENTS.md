# AGENTS.md

Repository guidance for AI coding agents and orchestrators working on `atzufuki/html-props`.

## Release Publishing Workflow (JSR OIDC)

JSR validates that the GitHub Actions workflow `actor` triggering a publish is a member of the `@html-props` JSR scope.
Releases created by a bot integration (e.g., `gh release create` via a GitHub App token) fail with
`actorNotScopeMember`.

When preparing a release:

1. Cut `release/<version>` from `develop`, synchronize versions with `deno task version:sync <version>`, run all release
   checks (`deno fmt --check`, `deno lint`, `deno task version:sync --check`, `deno task check`, `deno task test`, and
   per-package `deno publish --dry-run`), and open a Release PR targeting `main`.
2. Merge the Release PR into `main` using a **merge commit** (preserving Git Flow history) after checks pass and the
   user approves.
3. **Never** run `gh release create` as a bot to publish the GitHub Release.
4. Instead, generate and send the user a properly URL-encoded, pre-filled GitHub **New Release** link containing `tag`,
   `target=main`, `title`, `body` (concise highlights), and `prerelease=1` for pre-releases:
   `https://github.com/atzufuki/html-props/releases/new?tag=v<version>&target=main&title=v<version>&prerelease=1&body=<url-encoded>`
5. Provide clickable links for every manual step (the pre-filled New Release link, the
   [Publish workflow](https://github.com/atzufuki/html-props/actions/workflows/publish.yml) to approve `jsr-production`,
   and [RELEASE.md](RELEASE.md)). The user publishes the release under their own GitHub account (`atzufuki`) and
   approves the `jsr-production` deployment gate.
6. After publishing completes, verify all 6 packages (`signals`, `jsx`, `core`, `built-ins`, `create`, `layout`) are
   live on JSR at `<version>` and that `main` back-merged cleanly into `develop`.

## General Rules

- Write all repository artifacts (code, commits, PRs, issues, docs) in English.
- Always include direct clickable links in user-facing step-by-step instructions.
- Target `develop` for ongoing feature/fix PRs (`<!-- vb:base=develop -->` in issues); only `release/*` and hotfix PRs
  target `main`.
- Keep `src/core/deno.json` free of third-party runtime dependencies.
- Run `deno fmt --check`, `deno lint`, `deno task version:sync --check`, `deno task check`, `deno task test`, and
  per-package `deno publish --dry-run` before merging PRs.
