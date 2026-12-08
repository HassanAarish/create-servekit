# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-08

### Added

- **pnpm and Yarn 4 support.** The project uses the package manager you ran the CLI with (`pnpm create servekit`, `yarn create servekit`), or the one given with the new `--package-manager` option. Its install, lock file, `packageManager` version, Dockerfile, CI workflow and README commands all follow. With Yarn 1, which is in maintenance mode, the CLI explains how to switch and uses npm.
- CI now builds and starts a generated project with Docker Compose for npm, pnpm and Yarn, and checks its health endpoint.
- Tests for the interactive questions, including cancelling with Ctrl+C.
- End-to-end tests that start a generated project with its own `.env` and call it, the way a user would: once normally and once with production dependencies only, like the Docker image.

### Fixed

- **Generated projects crashed at startup with their own `.env`** ("LOG_LEVEL: Invalid option"), because `.env` has empty settings like `LOG_LEVEL=` and empty values were rejected. Empty values now count as not set, so the defaults apply. To fix a project generated with 0.1.0, delete the empty `LOG_LEVEL=` and `TRUST_PROXY=` lines from `.env`, or update `loadEnv` in `src/config/env.js` the same way.
- **`docker compose up` crashed the API** ("unable to determine transport target for pino-pretty"): `.env` set `NODE_ENV=development`, so the logger asked for `pino-pretty`, a development-only package that isn't in the Docker image. Docker Compose now runs the API with `NODE_ENV=production`, and the logger only uses `pino-pretty` when it's installed.
- **`npm test` in a generated project could fail the first time on a new machine** ("Cannot unlock file …/mongodb-binaries/….lock"): the test files ran in parallel and all downloaded MongoDB at the same moment. Test files now run one at a time.
- With Yarn 4 in a CI environment, the first install of a new project no longer fails with "The lockfile would have been created by this install".
- In Docker Compose, the API now waits until MongoDB accepts connections (a MongoDB health check), instead of crashing and restarting until it's ready.
- With pnpm, installing a generated project with tests no longer stops at "Ignored build scripts: mongodb-memory-server": the project records that the script isn't needed (`pnpm-workspace.yaml`).

## [0.1.0] - 2026-12-08

### Added

- First release: `npm create servekit@latest` creates a Node.js backend after asking a few questions, or without questions with `--yes` and flags.
- **Basic (monolith) template:** Express 5 and MongoDB (Mongoose), validated config, consistent JSON responses and errors, pino logging with request IDs, Helmet, CORS, health check, graceful shutdown, ESLint, Prettier and GitHub Actions CI.
- **Optional features:** `auth` (signup, login, JWT, roles, change password), `docker` (Dockerfile and Docker Compose with MongoDB) and `tests` (Node's test runner, Supertest and an in-memory MongoDB).
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue forms and a pull request template.
- A `.env` is created with a random `JWT_SECRET`, dependencies are installed and a git repository is created with a first commit (`--no-install` and `--no-git` turn these off).

[Unreleased]: https://github.com/HassanAarish/create-servekit/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/HassanAarish/create-servekit/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/HassanAarish/create-servekit/releases/tag/v0.1.0
