# Security Policy

## Supported versions

Security fixes are released for the latest published version only. Projects that were already generated don't update themselves: see below.

| Version | Supported |
| :-- | :-- |
| Latest `0.x` | Yes |
| Older versions | No |

## Reporting a vulnerability

**Please do not report security problems in a public issue.**

Report them privately through GitHub instead:

1. Go to the [Security tab](https://github.com/HassanAarish/create-servekit/security) of the repository.
2. Click **Report a vulnerability**.
3. Describe the problem, the affected version and template, and how to reproduce it.

This covers both the CLI and the code it generates (for example a weakness in the generated authentication). You should hear back within 7 days. Once the problem is confirmed, a fix will be released as soon as possible, and you'll be credited in the changelog unless you'd rather not be.

## If a problem is found in generated code

A generated project is your own code from that moment on: create-servekit can't update it. When a security fix is released, its changelog entry says which files changed and how to apply the fix to an existing project.

## Using generated projects safely

- **Keep `.env` private.** It contains `JWT_SECRET` and your database address. It's in `.gitignore`: don't commit it, share it, or paste it into issues.
- **Use a different `JWT_SECRET` in production.** Generate one with `openssl rand -base64 48`. Anyone who knows the secret can sign in as any user.
- **Set `CORS_ORIGINS` in production** to your frontend's address. When it's empty, production allows no browser origins.
- **Set `TRUST_PROXY`** when the app runs behind a load balancer or reverse proxy, so rate limiting sees real client addresses.
- **Keep dependencies up to date.** Run `npm audit` and update regularly, or turn on Dependabot for your repository.
