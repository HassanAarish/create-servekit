# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.5] - 2026-12-31

### Changed

- Route files only wire routes together: validation schemas and rate limiters now live in their own files, and every limiter is made with one factory, `createRateLimiter`, so they all send the same headers and the same `429`. ([#17](https://github.com/HassanAarish/create-servekit/issues/17))
  - Basic template: schemas in `src/validations/` (`<feature>.validations.js`, shared pieces in `common.validations.js`), limiters in `src/middlewares/rateLimiters/` (`<feature>.limiters.js`). The README's "Adding a feature" steps include both.
  - Microservices template: `createRateLimiter` is in the shared package; each service keeps its schemas in `src/validations.js` and its limiters in `src/limiters.js`.

### Fixed

- Microservices template: a request blocked by the gateway's or the auth service's rate limit got express-rate-limit's plain-text `429`. It now gets the usual error shape with `code: "TOO_MANY_REQUESTS"`, as the basic template does since 0.3.4. ([#17](https://github.com/HassanAarish/create-servekit/issues/17))

## [0.3.4] - 2026-12-31

### Security

- Docker Compose no longer publishes MongoDB (and, in the microservices template, RabbitMQ and Kafka) on every network interface. They had no password, and Docker's published ports bypass host firewalls such as ufw, so `docker compose up` on a server exposed the database. They're now bound to `127.0.0.1`, which keeps `npm run dev` against the Compose database working. ([#14](https://github.com/HassanAarish/create-servekit/issues/14))
- Basic template with auth: `POST /auth/change-password` is now rate-limited, 5 attempts per 15 minutes per user (counted by user, after login, so switching IPs doesn't reset it). Before, someone holding a stolen token could guess the current password as fast as bcrypt allowed. ([#15](https://github.com/HassanAarish/create-servekit/issues/15))

### Fixed

- Generated `npm test` failed on Windows with `'NODE_ENV' is not recognized`: the test scripts no longer use the POSIX `NODE_ENV=test` prefix. The tests already set it themselves. CI now also generates a project of each template on Windows and runs its tests. ([#13](https://github.com/HassanAarish/create-servekit/issues/13))
- Generated tests failed on Windows 10 with `mongodb-memory-server` 12, whose default MongoDB 8.3 binary doesn't start there. The tests now pin MongoDB 8.2.11, and the README says where and why. ([#19](https://github.com/HassanAarish/create-servekit/issues/19))
- Basic template: route files in subfolders of `src/routes` were silently never mounted. They're now mounted with the folder in the path: `src/routes/admin/users.routes.js` → `/api/v1/admin/users`. ([#18](https://github.com/HassanAarish/create-servekit/issues/18))

### Changed

- Basic template: a rate-limited request now gets a `429` in the API's usual error shape (`code: "TOO_MANY_REQUESTS"`) instead of express-rate-limit's plain-text answer. (Part of [#17](https://github.com/HassanAarish/create-servekit/issues/17).)
- Templates: Helmet 9 and `mongodb-memory-server` 12.

## [0.3.3] - 2026-12-15

### Fixed

- On a Node.js older than both the template's and the broker's minimum (for example 22.12 with `--broker kafka`), the CLI now warns with the higher version (22.22), not only the template's (22.15).
- The microservices README of a Kafka project now asks for Node.js 22.22+, as its `engines` does, instead of 22.15+.
- Microservices `scripts/dev.js`: when it's started without a package manager (`node scripts/dev.js`), it now finds the project's one from the `packageManager` field in `package.json` or the lock file, instead of always using npm.
- Microservices template with Kafka: when creating the topics fails because another service created them at the same moment, the service no longer depends on the error's exact shape to notice. It lists the topics again and carries on if they all exist, instead of logging "Kafka unavailable; retrying". The logic is now `createMissingTopics()` in `packages/shared/src/kafka.js`, with tests.

## [0.3.2] - 2026-12-15

### Fixed

- Microservices template with Kafka: if the consumer stream ended without an error (for example, after the consumer left its group), the service stopped processing events silently, while its health check still passed. It now exits, as it already did when the stream failed, so Docker or the platform restarts it. The loop is now `consumeKafkaStream()` in `packages/shared/src/kafka.js`, with tests.

## [0.3.1] - 2026-12-08

### Changed

- The npm description and keywords now mention the microservices template, Kafka, and pnpm and Yarn support, so the package can be found by them.

## [0.3.0] - 2026-12-08

### Added

- **Kafka** as the second message broker for the microservices template (`--broker kafka`):
  - A topic per event (created on startup), a consumer group per service, and an idempotent producer.
  - Offsets are committed only after the handler succeeds. Failed handlers are retried 3 times, then the event goes to a dead-letter topic (`<event>.<service>.dead`).
  - Events are keyed (auth uses the user's ID), so one user's events stay in order.
  - Docker Compose runs a single Kafka node in KRaft mode, reachable from containers and from your machine.
  - Uses [`@platformatic/kafka`](https://www.npmjs.com/package/@platformatic/kafka), a maintained, pure JavaScript client, so it needs Node.js 22.22 or newer.
- **pnpm and Yarn 4 for the microservices template.** Workspaces link with `workspace:*`, pnpm gets a `pnpm-workspace.yaml`, the root `test` script runs every workspace with the chosen tool, `npm run dev` starts the services with it, and the Dockerfile installs only what each service needs.
- CI runs the generated microservices in Docker with RabbitMQ + npm, Kafka + npm, RabbitMQ + pnpm and Kafka + Yarn, and checks that events flow from auth to notes each time.

### Changed

- Services only use `createBroker` from the shared package, which exports the chosen broker. Projects only contain the chosen broker's code, settings and Docker service.
- After installing dependencies, the CLI formats the new project with its own Prettier settings, so `format:check` passes whatever the project is called (line lengths depend on the name). With `--no-install`, the next steps include the format command.

### Maintenance

- Dependabot waits 3 days before proposing new versions of the templates' dependencies. Yarn 4 won't install versions released in the last day, and it gives time to spot a bad release.

## [0.2.0] - 2026-12-08

### Added

- **Microservices template** (`--template microservices`): an API gateway, an auth service and an example notes service, a shared package, MongoDB and RabbitMQ, run with `docker compose up --build`.
  - The **gateway** is the only public service. It checks the login token once and passes the user on in headers that clients can't fake, forwards each path to its service, rate limits, and combines every service's health.
  - **RabbitMQ events** on a durable topic exchange, with persistent, confirmed messages and a queue per service and event. Failed handlers are retried 3 times, then parked in a dead-letter queue. Services reconnect by themselves when RabbitMQ restarts.
  - Example of an event between services: auth publishes `user.registered`, and notes creates a welcome note, idempotently (an upsert backed by a unique index).
  - npm workspaces, `npm run dev` for all services with live reload and labelled logs, and tests for every service with an in-memory MongoDB and broker.
- A **message broker** question for the microservices template (`--broker`): RabbitMQ now, Kafka coming soon.
- CI starts a generated microservices project with Docker Compose and checks that a signup through the gateway creates the welcome note through RabbitMQ.

### Fixed

- The basic template's CI workflow is valid YAML as a file (it had three `cache:` keys, one per package manager, of which the CLI kept one). A test now checks every template YAML and JSON file.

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

[Unreleased]: https://github.com/HassanAarish/create-servekit/compare/v0.3.5...HEAD
[0.3.5]: https://github.com/HassanAarish/create-servekit/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/HassanAarish/create-servekit/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/HassanAarish/create-servekit/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/HassanAarish/create-servekit/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/HassanAarish/create-servekit/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/HassanAarish/create-servekit/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/HassanAarish/create-servekit/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/HassanAarish/create-servekit/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/HassanAarish/create-servekit/releases/tag/v0.1.0
