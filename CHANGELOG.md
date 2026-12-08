# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-08

### Added

- First release: `npm create servekit@latest` creates a Node.js backend after asking a few questions, or without questions with `--yes` and flags.
- **Basic (monolith) template:** Express 5 and MongoDB (Mongoose), validated config, consistent JSON responses and errors, pino logging with request IDs, Helmet, CORS, health check, graceful shutdown, ESLint, Prettier and GitHub Actions CI.
- **Optional features:** `auth` (signup, login, JWT, roles, change password), `docker` (Dockerfile and Docker Compose with MongoDB) and `tests` (Node's test runner, Supertest and an in-memory MongoDB).
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue forms and a pull request template.
- A `.env` is created with a random `JWT_SECRET`, dependencies are installed and a git repository is created with a first commit (`--no-install` and `--no-git` turn these off).

[Unreleased]: https://github.com/HassanAarish/create-servekit/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/HassanAarish/create-servekit/releases/tag/v0.1.0
