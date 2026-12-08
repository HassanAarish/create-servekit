# Contributing

Thanks for helping improve create-servekit. Bug reports, ideas for features and templates, and fixes are all welcome.

## Reporting a problem

Use the forms, which ask for everything needed:

- [**Bug report**](https://github.com/HassanAarish/create-servekit/issues/new?template=bug_report.yml): the CLI fails, or a generated project doesn't install, start or pass its tests.
- [**Feature request**](https://github.com/HassanAarish/create-servekit/issues/new?template=feature_request.yml): a new feature, template or option.

Never paste the contents of a generated project's `.env`: it contains a secret (`JWT_SECRET`) and your database address. Security problems go through [SECURITY.md](SECURITY.md), not public issues.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

```bash
git clone https://github.com/HassanAarish/create-servekit.git
cd create-servekit
npm install
node bin/create-servekit.js          # try the CLI (creates a folder where you run it)
npm test                             # fast: generates every feature combination and checks it
npm run test:e2e                     # slow: installs generated projects (npm, pnpm, yarn) and runs their tests
```

Requires Node.js 22.12 or newer (the repository has an `.nvmrc`, so `nvm use` picks a suitable version).

## Where things live

| Path | What it is |
| :-- | :-- |
| `bin/create-servekit.js` | The command that `npm create servekit` runs |
| `src/cli.js` | Options, questions and the steps after generating (install, git) |
| `src/scaffold.js` | Copies a template, applies the chosen features, writes `package.json` and `.env` |
| `src/markers.js` | Processes the `@feature` markers in template files |
| `src/package-manager.js` | Detects npm, pnpm or yarn and rewrites commands for it |
| `templates/<name>/` | Each template: a complete, working project |
| `templates/<name>/template.json` | The template's features: their files, dependencies, scripts and secrets |
| `tests/` | Fast tests of the CLI and of every feature combination |
| `tests/e2e/` | Installs generated projects and runs their lint, format check and tests |

## How templates work

A template is a **complete project with every feature switched on**. You can `cd` into it, `npm install` and run it like any other project. Feature-specific lines are wrapped in markers, in whatever comment style the file uses:

```js
// @feature auth
JWT_SECRET: z.string().min(32),
// @end
```

```markdown
<!-- @feature docker -->
Run everything with `docker compose up --build`.
<!-- @end -->
```

When a feature is switched off, its blocks are removed; the marker lines are always removed. Blocks can't be nested.

Whole files, dependencies and scripts that belong to a feature are listed in `template.json`:

```json
"auth": {
  "files": ["src/routes/auth.routes.js", "tests/auth.test.js"],
  "dependencies": ["jsonwebtoken"],
  "secrets": { "JWT_SECRET": 48 }
}
```

Lines that depend on the package manager (the Dockerfile's install step, CI setup) use the same markers with `pm-npm`, `pm-pnpm` and `pm-yarn`. Exactly one of them is kept. `npm run`, `npm test`, `npm start` and `npm install` in generated text (like the README) are rewritten for pnpm and yarn automatically.

If a feature adds a dependency with an install script, decide whether it may run for pnpm (which stops the install otherwise) with `pnpmAllowBuilds` in `template.json`, e.g. `"pnpmAllowBuilds": { "mongodb-memory-server": false }`.

`*` in a path matches one folder, e.g. `"services/*/tests/"`. Every `package.json` in the project (including npm workspaces) has switched-off features' dependencies and scripts removed.

Template-wide settings in `template.json`:

- `minNode`: the CLI warns about older Node.js versions.
- `packageManagers`: if not all are supported.
- `brokers` (microservices): each broker is an optional part like a feature, with its own `files`, `dependencies`, `minNode` and `rootScripts` (scripts it overrides in the root `package.json`, e.g. `infra`). Blocks marked `@feature broker-<name>` are kept for the chosen broker.
- `packageManagerScripts`: root scripts that differ per package manager, e.g. running every workspace's tests.
- `secrets`: always generated into `.env`.

For pnpm and Yarn, dependencies between workspaces become `workspace:*`, and for pnpm the workspaces are listed in `pnpm-workspace.yaml`.

A file listed under two features (like `tests/auth.test.js`, which is in `tests/`) is only kept when both are on. `secrets` are filled into the generated `.env` with random values. The template's name (e.g. `basic-backend`) is replaced by the project's name everywhere. `.gitignore` is stored as `_gitignore`, because npm won't publish a file called `.gitignore`.

### Adding a feature

1. Add its files and code to the template, with markers where it touches shared files.
2. List it in `template.json`: label, hint, default, files, dependencies, scripts, secrets.
3. Add tests for it inside the template (in `tests/`), so generated projects test it too.
4. Run `npm test` and `npm run test:e2e`. The fast tests check every combination automatically; add the new feature to the combinations in `tests/e2e/generated.test.js` if it changes how projects install or run.

### Adding a template

Create `templates/<name>/` with a `template.json`, add it to `TEMPLATE_CHOICES` in `src/cli.js`, and extend the tests to cover it.

## Guidelines

- **Generated projects must work for every combination of features.** They must install, pass lint and format checks, and pass their own tests. CI checks this.
- **Keep generated code generic.** No product, company or client names, and no business logic beyond the examples.
- **Keep the CLI light.** It has two dependencies (`@clack/prompts` and `picocolors`). Prefer Node's built-ins (`util.parseArgs`, `fs`, `node:test`) to adding packages.
- **Write code people will learn from.** Generated projects are read by developers starting out: clear names, small functions, and comments that explain *why*.

## Pull requests

1. Fork the repository and create a branch from `main` (`fix/…`, `feat/…`, `docs/…`).
2. Make your change, with tests.
3. Run `npm run lint`, `npm run format:check`, `npm test` and `npm run test:e2e`.
4. Add a line under **[Unreleased]** in `CHANGELOG.md`.
5. Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages, e.g. `feat(template): add an email feature`.
6. Open the pull request and fill in the template.

CI runs everything above for every pull request, and it must pass before merging.

## Releasing (maintainers)

1. Move the **[Unreleased]** notes in `CHANGELOG.md` under the new version with today's date, and update the links at the bottom.
2. `npm version patch` (or `minor` / `major`), then `git push --follow-tags`.
3. On GitHub, create a release for the `vX.Y.Z` tag with that version's changelog notes, and click **Publish release**.

That starts the [Publish to npm](.github/workflows/publish.yml) workflow. It checks that the tag matches `package.json`, runs all the tests (including the end-to-end ones), and publishes through [trusted publishing](https://docs.npmjs.com/trusted-publishers) with provenance, so no npm token is needed.

Dependabot opens weekly pull requests for the CLI's dependencies and, separately, for the template's. Merge them once CI is green: the end-to-end tests check that generated projects still work with the new versions.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE) of this project.
