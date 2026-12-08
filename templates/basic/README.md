# basic-backend

A production-ready Node.js backend: **Express 5 and MongoDB (Mongoose)**, with validated config, consistent errors and structured logging.

## Quick start

Requires Node.js 22.12+ and MongoDB (local, Docker or Atlas).

```bash
npm install                 # if it wasn't run for you
cp .env.example .env        # only if there's no .env yet; then fill it in
npm run dev                 # http://localhost:3000/api/v1, restarts on changes
```
<!-- @feature docker -->

Or run the API and MongoDB with Docker:

```bash
docker compose up --build
```
<!-- @end -->

## Scripts

| Script | What it does |
| :-- | :-- |
| `npm run dev` | Starts the API and restarts it when files change |
| `npm start` | Starts the API |
<!-- @feature tests -->
| `npm test` | Runs the tests (Node's test runner, Supertest, in-memory MongoDB: no database needed) |
<!-- @end -->
| `npm run lint` / `lint:fix` | ESLint |
| `npm run format` / `format:check` | Prettier |

## API

Every response has the same shape:

```json
{ "success": true, "message": "OK", "data": {} }
```

Errors too, with a stable `code` to branch on and the request ID to find them in the logs:

```json
{
  "success": false,
  "message": "Validation failed.",
  "data": { "code": "VALIDATION_ERROR", "details": { "email": ["Enter a valid email address."] } },
  "requestId": "…"
}
```

| Method | Path | Auth | Body |
| :-- | :-- | :-- | :-- |
| `GET` | `/api/v1/health` | – | – |
<!-- @feature auth -->
| `POST` | `/api/v1/auth/signup` | – | `{ name, email, password }` → `{ user, token }` |
| `POST` | `/api/v1/auth/login` | – | `{ email, password }` → `{ user, token }` |
| `GET` | `/api/v1/auth/me` | 🔒 | – → `{ user }` |
| `POST` | `/api/v1/auth/change-password` | 🔒 | `{ currentPassword, newPassword }` → `{ user, token }` |

🔒 = send `Authorization: Bearer <token>`. Changing the password signs out every other session.
<!-- @end -->

## Project structure

```
src/
  server.js        starts the server: connects MongoDB, graceful shutdown
  app.js           builds the Express app
  config/          env (validated), db, logger
  routes/          *.routes.js files, mounted automatically by file name
  controllers/     HTTP in, HTTP out
  services/        business logic, no req/res
  models/          Mongoose models
  middlewares/     validation and error handling (and auth, if included)
  utils/           ApiError, response helper
```

## Adding a feature

1. **Model:** `src/models/post.model.js`
2. **Service:** `src/services/post.service.js`: the logic, throwing `ApiError` for expected failures, e.g. `throw ApiError.notFound("Post not found.")`
3. **Controller:** `src/controllers/post.controller.js`: calls the service and responds with `send(res, { data })`
4. **Routes:** `src/routes/posts.routes.js`: mounted at `/api/v1/posts` automatically

```js
const router = Router();
router.get("/", posts.list);
router.post("/", validate(createPostSchema), posts.create);
export default router;
```
<!-- @feature auth -->

To require login, add `router.use(requireAuth)`; to limit a route to admins, add `requireRole("admin")` (both from `src/middlewares/auth.js`).
<!-- @end -->
<!-- @feature tests -->

5. **Test:** `tests/posts.test.js`, using `startTestApp()` from `tests/helpers.js`.
<!-- @end -->

No try/catch needed: Express 5 sends errors thrown in async handlers to the error middleware.

## What's built in

- **Config:** every environment variable is validated at startup, with one message listing all problems.
- **Errors:** `ApiError` for expected failures; Mongoose, duplicate-key and bad JSON errors become proper 4xx responses; unexpected errors are logged in full and hidden in production.
<!-- @feature auth -->
- **Auth:** bcrypt password hashing, JWT, role checks, rate-limited login and signup, the same answer for wrong passwords and unknown emails, sign-out of other sessions on password change.
<!-- @end -->
- **Security:** Helmet headers, CORS allow-list, body size limits, `trust proxy` setting.
- **Logging:** pino JSON logs (pretty in development), a request ID per request (`X-Request-Id`), secrets redacted.
- **Operations:** health check with database status, graceful shutdown, crash handlers, GitHub Actions CI.
<!-- @feature docker -->
- **Docker:** a Dockerfile with a health check, and Docker Compose with MongoDB.
<!-- @end -->

## Environment variables

See [`.env.example`](.env.example).
