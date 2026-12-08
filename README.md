# create-servekit

[![npm version](https://img.shields.io/npm/v/create-servekit.svg)](https://www.npmjs.com/package/create-servekit)
[![CI](https://github.com/HassanAarish/create-servekit/actions/workflows/ci.yml/badge.svg)](https://github.com/HassanAarish/create-servekit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://github.com/HassanAarish/create-servekit/blob/main/LICENSE)

**Create a production-ready Node.js backend in seconds.** Answer a few questions and get either an Express 5 + MongoDB API, or a set of microservices with an API gateway and RabbitMQ or Kafka events, with validated config, consistent errors, structured logging, Docker and tests.

```bash
npm create servekit@latest
# or
pnpm create servekit
yarn create servekit      # Yarn 4
```

The project uses the package manager you ran it with: its install, lock file, scripts, Dockerfile and CI all follow.

```
┌   create-servekit
│
◇  Project name
│  my-api
│
◇  Project type
│  Basic (monolith)
│
◇  Features (space to toggle, enter to confirm)
│  Auth, Docker, Tests
│
◇  Install dependencies with npm?
│  Yes
│
◇  Create a git repository?
│  Yes
│
◇  Created my-api with auth, docker, tests
◇  Dependencies installed
◆  Git repository created with an initial commit
```

Then:

```bash
cd my-api
npm run dev     # http://localhost:3000/api/v1/health
npm test        # no database needed: the tests use an in-memory MongoDB
```

## Templates

| Template | What you get |
| :-- | :-- |
| **Basic (monolith)** | One Express 5 + MongoDB app, with optional auth, Docker and tests (below). |
| **Microservices** | An API gateway, an auth service and an example notes service, each with its own MongoDB database, talking through RabbitMQ or Kafka events. Details below. |

## What you get (basic)

Every project:

- **Express 5 + MongoDB (Mongoose)** in a layered structure: routes → controllers → services → models.
- **Validated config:** every environment variable is checked at startup, with one clear message listing all problems.
- **Consistent responses and errors:** `{ success, message, data }` everywhere, stable error codes, Mongoose and JSON errors turned into proper 4xx responses, internals hidden in production.
- **Logging:** pino JSON logs (pretty in development) with a request ID on every request, and secrets redacted.
- **Security and operations:** Helmet, CORS allow-list, body limits, health check with database status, graceful shutdown.
- **Routes mounted automatically:** add `src/routes/posts.routes.js` and it's live at `/api/v1/posts`.
- ESLint, Prettier, GitHub Actions CI, and a README for the generated project.

Optional features:

| Feature | What it adds |
| :-- | :-- |
| `auth` | Signup, login, `/me` and change password. bcrypt, JWT, `requireAuth` and `requireRole` middleware, rate-limited auth routes, sign-out of other sessions on password change. A random `JWT_SECRET` is generated in `.env`. |
| `docker` | A Dockerfile with a health check, and Docker Compose with MongoDB: `docker compose up --build`. |
| `tests` | Node's built-in test runner, Supertest and an in-memory MongoDB, with tests for everything that was generated. |

## Microservices

```bash
npm create servekit@latest my-platform -- --template microservices
cd my-platform && docker compose up --build
```

```
packages/shared/     config, logging, errors, MongoDB and the broker client: one copy for every service
services/gateway/    the only public service: routing, JWT check, CORS, rate limits, combined health check
services/auth/       signup, login, me; publishes "user.registered"
services/notes/      example service to copy: CRUD, its own database, consumes "user.registered"
docker-compose.yml   all services, MongoDB and RabbitMQ or Kafka
```

- **Gateway:** checks the login token once and passes the user to services in headers, which clients can't fake. Only the gateway has a public port.
- **Your choice of broker:**
  - **RabbitMQ:** persistent, confirmed messages on a topic exchange; a queue per service and event; **failed handlers retried 3 times, then parked in a dead-letter queue**; automatic reconnection when RabbitMQ restarts.
  - **Kafka:** a topic per event, a consumer group per service, an idempotent producer, offsets committed only after the handler succeeds; **failed handlers retried 3 times, then written to a dead-letter topic**. Runs as a single KRaft node in Docker Compose (no ZooKeeper).
- **Idempotent handlers:** the welcome note uses an upsert backed by a unique index, so a redelivered event can't create a duplicate.
- **One request ID** from the gateway through every service's logs.
- `npm run dev` runs every service with live reload and labelled logs; `npm test` runs every service's tests with an in-memory MongoDB and broker.
- CI starts the whole stack with Docker Compose for both brokers, and with npm, pnpm and Yarn, and checks that a signup through the gateway creates the welcome note through the broker.

The microservices template uses workspaces with npm, pnpm or Yarn 4, and needs Node.js 22.15+ (22.22+ with Kafka, for its client library).

## Without questions

```bash
npm create servekit@latest my-api -- --yes                               # all defaults
npm create servekit@latest my-api -- --features auth,tests --no-install  # pick features
npm create servekit@latest my-api -- --features none --no-git            # the bare minimum
```

| Option | |
| :-- | :-- |
| `-t, --template <name>` | `basic` or `microservices` |
| `-f, --features <list>` | comma-separated `auth,docker,tests`, or `none` |
| `-p, --package-manager <name>` | `npm`, `pnpm` or `yarn` (default: the one you ran it with) |
| `-b, --broker <name>` | microservices: `rabbitmq` or `kafka` |
| `-y, --yes` | use the defaults for anything not given, without asking |
| `--no-install` | don't install dependencies |
| `--no-git` | don't create a git repository |

## Roadmap

- More features: email verification, Stripe subscriptions (with [stripe-webhook-kit](https://www.npmjs.com/package/stripe-webhook-kit)) and file uploads.
- TypeScript.

Requires Node.js 22.12 or newer. Supports npm, pnpm and Yarn 4. Yarn 1 is in maintenance mode, so with it the project uses npm (switch with `corepack install -g yarn@stable`).

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](https://github.com/HassanAarish/create-servekit/blob/main/CONTRIBUTING.md) for the setup and guidelines, and please follow the [Code of Conduct](https://github.com/HassanAarish/create-servekit/blob/main/CODE_OF_CONDUCT.md). Security problems: see [SECURITY.md](https://github.com/HassanAarish/create-servekit/blob/main/SECURITY.md).

Templates live in [`templates/`](https://github.com/HassanAarish/create-servekit/tree/main/templates). Each is a complete, working project. Lines that belong to an optional feature are wrapped in markers, and `template.json` lists each feature's files and dependencies:

```js
// @feature auth
JWT_SECRET: z.string().min(32),
// @end
```

`npm test` generates every feature combination and checks it; `npm run test:e2e` installs generated projects with npm, pnpm and Yarn and runs their own tests. CI also builds and starts a generated project in Docker with each package manager.

## License

[MIT](https://github.com/HassanAarish/create-servekit/blob/main/LICENSE) © 2026 [Aarish Jafri](https://aarishjafri-dev.vercel.app/)
