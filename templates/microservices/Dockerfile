# syntax=docker/dockerfile:1
# One Dockerfile for every service: docker build --build-arg SERVICE=notes .
FROM node:22-alpine
ARG SERVICE
WORKDIR /app
ENV NODE_ENV=production

# Every workspace's package.json is needed to match the lock file.
COPY packages/shared/package.json packages/shared/
COPY services/gateway/package.json services/gateway/
COPY services/auth/package.json services/auth/
COPY services/notes/package.json services/notes/
# @feature pm-npm
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
# @end
# @feature pm-pnpm
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Only this service and the packages it depends on (a path needs braces to take "...")
RUN pnpm install --prod --frozen-lockfile --filter "{./services/${SERVICE}}..."
# @end
# @feature pm-yarn
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json yarn.lock .yarnrc.yml ./
# Only this service and the packages it depends on
RUN yarn workspaces focus "@microservices-backend/${SERVICE}" --production
# @end

COPY packages/shared/src packages/shared/src
COPY services/${SERVICE}/src services/${SERVICE}/src

WORKDIR /app/services/${SERVICE}
USER node
CMD ["node", "src/server.js"]
