# microservices-backend

<!-- @feature broker-rabbitmq -->
Node.js microservices: an **API gateway**, an **auth** service and an example **notes** service, each with its own MongoDB database, talking through **RabbitMQ** events.
<!-- @end -->
<!-- @feature broker-kafka -->
Node.js microservices: an **API gateway**, an **auth** service and an example **notes** service, each with its own MongoDB database, talking through **Kafka** events.
<!-- @end -->

```
                    ┌──────────────┐  /api/v1/auth/*   ┌──────────┐
 client ──HTTP────▶ │   gateway    │ ────────────────▶ │   auth   │──▶ MongoDB (auth)
   :3000            │ JWT, CORS,   │                   └────┬─────┘
                    │ rate limits  │  /api/v1/notes/*  ┌────┴─────┐
                    └──────────────┘ ────────────────▶ │  notes   │──▶ MongoDB (notes)
                                                       └────▲─────┘
                       auth ── "user.registered" ──▶  broker  ─┘
```

## Quick start

<!-- @feature broker-rabbitmq -->
Requires Node.js 22.15+ and Docker.
<!-- @end -->
<!-- @feature broker-kafka -->
Requires Node.js 22.22+ and Docker.
<!-- @end -->

```bash
docker compose up --build       # everything: gateway, services, MongoDB and the broker
```

Then try it:

```bash
curl -s localhost:3000/api/v1/auth/signup -H 'content-type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"password123"}'
# copy the "token", then:
curl -s localhost:3000/api/v1/notes -H "authorization: Bearer <token>"
# → a "Welcome, Ada!" note, created by the notes service from the user.registered event
```

<!-- @feature broker-rabbitmq -->
RabbitMQ's management UI is at http://localhost:15672 (guest / guest): you'll see the `events` exchange and each service's queues.
<!-- @end -->
<!-- @feature broker-kafka -->
Kafka is reachable from your machine on `localhost:9094`. Its data starts fresh after `docker compose down`.
<!-- @end -->

### Developing

```bash
npm install
cp .env.example .env            # only if there's no .env yet; set JWT_SECRET
npm run infra                   # MongoDB and the message broker in Docker
npm run dev                     # all services, restarting on changes, with labelled logs
```
<!-- @feature tests -->

```bash
npm test                        # every service's tests: no MongoDB or broker needed
```

The auth and notes tests run MongoDB 8.2.11 in memory (downloaded on the first run, then cached). The version is pinned at the top of their test files because MongoDB 8.3+, the default of `mongodb-memory-server` 12, doesn't start on Windows 10. Raise it on purpose rather than through a dependency update.
<!-- @end -->

`npm run infra` publishes MongoDB and the broker on `127.0.0.1` only. They have no passwords here, so keep it that way (or add authentication) before running Compose on a server.

## How it fits together

- **The gateway is the only public service.** It checks CORS, rate limits and the login token once, then forwards the request to the service that owns the path (`services/gateway/src/services.js`). It passes the signed-in user on in the `x-user-id` and `x-user-role` headers, and always removes those headers from incoming requests, so clients can't fake them. In Docker Compose, the other services have no public ports.
- **Each service owns its data.** auth and notes have separate databases. Services never read each other's databases: they call each other's APIs, or react to events.
- **Events, not direct calls, for side effects.** When someone signs up, auth publishes `user.registered`. notes reacts by creating a welcome note. auth doesn't know or care who listens, so new services can react to the same event without changing auth.
- **One request ID end to end.** The gateway gives every request an ID (`X-Request-Id`) and passes it on, so you can follow a request through every service's logs.

<!-- @feature broker-rabbitmq -->

## RabbitMQ: what happens to an event

- Events go to one durable topic exchange, `events`, with the event name as the routing key. Messages are persistent and confirmed by RabbitMQ before `publish()` returns.
- Each subscribing service has its own queue per event (`notes.user.registered`), so every service gets every event, and several instances of one service share the work.
- **If a handler fails, it's retried** after 5 seconds, up to 3 attempts in all. Then the message is moved to a **dead-letter queue** (`notes.user.registered.dead`) to look at later, instead of being lost or retried forever.
- Delivery is **at least once**: a handler can see an event twice, so handlers must be idempotent. The welcome note uses an upsert, backed by a unique index.
- If RabbitMQ restarts, services reconnect by themselves and set their queues and consumers up again.

The code is in `packages/shared/src/broker.js`. Event names and payloads are listed in `packages/shared/src/events.js`.

<!-- @end -->
<!-- @feature broker-kafka -->

## Kafka: what happens to an event

- Each event has its own topic, named after it (`user.registered`). Topics for every event in `packages/shared/src/events.js` are created on startup.
- Each service is its own consumer group, so every service gets every event, and several instances of one service share the topic's partitions. Events published with the same key (auth uses the user's ID) stay in order.
- The producer is idempotent and waits for Kafka to store each event before `publish()` returns.
- Offsets are committed only after the handler succeeds. **If a handler fails, it's retried** after 5 seconds, up to 3 attempts in all. Then the event is written to a **dead-letter topic** (`user.registered.notes.dead`) and the service moves on. While an event is being retried, later events on the same partition wait, which keeps them in order.
- Delivery is **at least once**: a handler can see an event twice, so handlers must be idempotent. The welcome note uses an upsert, backed by a unique index.
- A new service starts from the oldest event the first time it runs, then continues where it left off.

The code is in `packages/shared/src/kafka.js`. Event names and payloads are listed in `packages/shared/src/events.js`.

<!-- @end -->

## Project structure

```
packages/shared/      used by every service: config, logging, errors, MongoDB, the broker client, app setup
services/gateway/     routing, login tokens, CORS, rate limits, combined health check
services/auth/        users, signup, login; publishes user.registered
services/notes/       example service: notes CRUD; consumes user.registered
scripts/dev.js        npm run dev
docker-compose.yml    all services, MongoDB and the message broker
Dockerfile            builds any service: --build-arg SERVICE=<name>
```

## Adding a service

1. Copy `services/notes` to `services/orders`, and rename it in its `package.json`.
2. Give it a port and database in `src/env.js` and `.env.example` (`ORDERS_PORT`, `ORDERS_MONGO_URI`).
3. Route to it from the gateway: add `ORDERS_URL` to `services/gateway/src/env.js`, and a line to `services/gateway/src/services.js`.
4. Add it to `docker-compose.yml` (copy the `notes` block) and copy its `package.json` in the `Dockerfile`.
5. To publish or react to events, add them to `packages/shared/src/events.js`, then use `broker.publish(...)` or `broker.subscribe(...)`.

Inside a service, `src/routes.js` only wires routes together: the zod schemas go in `src/validations.js`, and rate limiters in `src/limiters.js`, made with `createRateLimiter` from the shared package (see `services/auth`). Every limiter then sends the same headers, and a blocked request gets a `429` with `code: "TOO_MANY_REQUESTS"`, in the same shape as other errors.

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

- **Guaranteed events:** if the broker is down at the moment someone signs up, the account is created but `user.registered` is only logged as an error. For guaranteed delivery, save events in the same database transaction as the change and publish them afterwards (the "transactional outbox" pattern).
<!-- @feature broker-rabbitmq -->
- **Dead letters:** look at `*.dead` queues in the management UI. Once the cause is fixed, move the messages back to the main queue (the UI's "Move messages" needs the shovel plugin).
<!-- @end -->
<!-- @feature broker-kafka -->
- **Dead letters:** read `*.dead` topics with any Kafka tool. Once the cause is fixed, publish the events again to their original topic.
<!-- @end -->
<!-- @feature broker-rabbitmq -->
- **Production:** run each service with several instances behind the gateway, give each service its own database server when it needs one, and use a managed RabbitMQ (or a cluster).
<!-- @end -->
<!-- @feature broker-kafka -->
- **Production:** run each service with several instances behind the gateway (up to the number of partitions, 3 by default), give each service its own database server when it needs one, and use a managed Kafka (or a cluster with a replication factor of 3).
<!-- @end -->

## Environment variables

See [`.env.example`](.env.example).
