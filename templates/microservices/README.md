# microservices-backend

Node.js microservices: an **API gateway**, an **auth** service and an example **notes** service, each with its own MongoDB database, talking through **RabbitMQ** events.

```
                    ┌──────────────┐  /api/v1/auth/*   ┌──────────┐
 client ──HTTP────▶ │   gateway    │ ────────────────▶ │   auth   │──▶ MongoDB (auth)
   :3000            │ JWT, CORS,   │                   └────┬─────┘
                    │ rate limits  │  /api/v1/notes/*  ┌────┴─────┐
                    └──────────────┘ ────────────────▶ │  notes   │──▶ MongoDB (notes)
                                                       └────▲─────┘
                       auth ── "user.registered" ──▶ RabbitMQ ─┘
```

## Quick start

Requires Node.js 22.15+ and Docker.

```bash
docker compose up --build       # everything: gateway, services, MongoDB and RabbitMQ
```

Then try it:

```bash
curl -s localhost:3000/api/v1/auth/signup -H 'content-type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"password123"}'
# copy the "token", then:
curl -s localhost:3000/api/v1/notes -H "authorization: Bearer <token>"
# → a "Welcome, Ada!" note, created by the notes service from the user.registered event
```

RabbitMQ's management UI is at http://localhost:15672 (guest / guest): you'll see the `events` exchange and each service's queues.

### Developing

```bash
npm install
cp .env.example .env            # only if there's no .env yet; set JWT_SECRET
npm run infra                   # MongoDB and RabbitMQ in Docker
npm run dev                     # all services, restarting on changes, with labelled logs
```
<!-- @feature tests -->

```bash
npm test                        # every service's tests: no MongoDB or RabbitMQ needed
```
<!-- @end -->

## How it fits together

- **The gateway is the only public service.** It checks CORS, rate limits and the login token once, then forwards the request to the service that owns the path (`services/gateway/src/services.js`). It passes the signed-in user on in the `x-user-id` and `x-user-role` headers, and always removes those headers from incoming requests, so clients can't fake them. In Docker Compose, the other services have no public ports.
- **Each service owns its data.** auth and notes have separate databases. Services never read each other's databases: they call each other's APIs, or react to events.
- **Events, not direct calls, for side effects.** When someone signs up, auth publishes `user.registered`. notes reacts by creating a welcome note. auth doesn't know or care who listens, so new services can react to the same event without changing auth.
- **One request ID end to end.** The gateway gives every request an ID (`X-Request-Id`) and passes it on, so you can follow a request through every service's logs.

## RabbitMQ: what happens to an event

- Events go to one durable topic exchange, `events`, with the event name as the routing key. Messages are persistent and confirmed by RabbitMQ before `publish()` returns.
- Each subscribing service has its own queue per event (`notes.user.registered`), so every service gets every event, and several instances of one service share the work.
- **If a handler fails, it's retried** after 5 seconds, up to 3 attempts in all. Then the message is moved to a **dead-letter queue** (`notes.user.registered.dead`) to look at later, instead of being lost or retried forever.
- Delivery is **at least once**: a handler can see an event twice, so handlers must be idempotent. The welcome note uses an upsert, backed by a unique index.
- If RabbitMQ restarts, services reconnect by themselves and set their queues and consumers up again.

The code is in `packages/shared/src/broker.js`. Event names and payloads are listed in `packages/shared/src/events.js`.

## Project structure

```
packages/shared/      used by every service: config, logging, errors, MongoDB, RabbitMQ, app setup
services/gateway/     routing, login tokens, CORS, rate limits, combined health check
services/auth/        users, signup, login; publishes user.registered
services/notes/       example service: notes CRUD; consumes user.registered
scripts/dev.js        npm run dev
docker-compose.yml    all services, MongoDB and RabbitMQ
Dockerfile            builds any service: --build-arg SERVICE=<name>
```

## Adding a service

1. Copy `services/notes` to `services/orders`, and rename it in its `package.json`.
2. Give it a port and database in `src/env.js` and `.env.example` (`ORDERS_PORT`, `ORDERS_MONGO_URI`).
3. Route to it from the gateway: add `ORDERS_URL` to `services/gateway/src/env.js`, and a line to `services/gateway/src/services.js`.
4. Add it to `docker-compose.yml` (copy the `notes` block) and copy its `package.json` in the `Dockerfile`.
5. To publish or react to events, add them to `packages/shared/src/events.js`, then use `broker.publish(...)` or `broker.subscribe(...)`.

## API

Through the gateway, on port 3000. Every response has the same shape: `{ success, message, data }`, and errors include a stable `data.code`.

| Method | Path | Auth | |
| :-- | :-- | :-- | :-- |
| `GET` | `/api/v1/health` | – | the gateway and each service: `up` / `down` |
| `POST` | `/api/v1/auth/signup` | – | `{ name, email, password }` → `{ user, token }` |
| `POST` | `/api/v1/auth/login` | – | `{ email, password }` → `{ user, token }` |
| `GET` | `/api/v1/auth/me` | 🔒 | → `{ user }` |
| `GET` | `/api/v1/notes` | 🔒 | your notes |
| `POST` | `/api/v1/notes` | 🔒 | `{ title, body }` |
| `GET` | `/api/v1/notes/:id` | 🔒 | |
| `DELETE` | `/api/v1/notes/:id` | 🔒 | |

🔒 = `Authorization: Bearer <token>`.

## Going further

- **Guaranteed events:** if RabbitMQ is down at the moment someone signs up, the account is created but `user.registered` is only logged as an error. For guaranteed delivery, save events in the same database transaction as the change and publish them afterwards (the "transactional outbox" pattern).
- **Dead letters:** look at `*.dead` queues in the management UI. Once the cause is fixed, move the messages back to the main queue (the UI's "Move messages" needs the shovel plugin).
- **Production:** run each service with several instances behind the gateway, give each service its own database server when it needs one, and use a managed RabbitMQ (or a cluster).

## Environment variables

See [`.env.example`](.env.example).
