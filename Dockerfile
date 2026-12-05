# syntax=docker/dockerfile:1

# Charbarg in one image: the server, and the built web app that the
# server sends to the browser. There is nothing to compile: the server
# runs its TypeScript with Node itself.
#
# No setting and no secret is in the image. They come in when the
# container starts, from `.env` through docker-compose.yml.

FROM node:26-slim AS base
WORKDIR /app

# The list of packages of every part of the repo.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/protocol/package.json packages/protocol/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

# Build the web app. This step needs all packages, also the tools.
FROM manifests AS web
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
RUN npm run build -w @charbarg/web

# Only the packages the server needs when it runs.
FROM manifests AS packages
RUN npm ci --omit=dev --workspace @charbarg/server --no-audit --no-fund

FROM base
LABEL org.opencontainers.image.title="charbarg"

# The database is the file /data/charbarg.db, on a volume. Set
# DATABASE_URL for PostgreSQL.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_URL=sqlite:/data/charbarg.db \
    WEB_DIR=/app/apps/web/dist

COPY --from=packages /app ./
COPY packages/engine/src packages/engine/src
COPY packages/protocol/src packages/protocol/src
COPY apps/server/src apps/server/src
COPY --from=web /app/apps/web/dist apps/web/dist

# The server does not run as root. It may write only to /data.
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
WORKDIR /app/apps/server
EXPOSE 3000

# Asks for the front page. Page loads are not written to the log.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "src/main.ts"]
