# syntax=docker/dockerfile:1
# One Dockerfile for every service: docker build --build-arg SERVICE=notes .
FROM node:22-alpine
ARG SERVICE
WORKDIR /app
ENV NODE_ENV=production

# Every workspace's package.json is needed for npm ci to match the lock file.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/gateway/package.json services/gateway/
COPY services/auth/package.json services/auth/
COPY services/notes/package.json services/notes/
RUN npm ci --omit=dev --no-audit --no-fund

COPY packages/shared/src packages/shared/src
COPY services/${SERVICE}/src services/${SERVICE}/src

WORKDIR /app/services/${SERVICE}
USER node
CMD ["node", "src/server.js"]
