# One image runs the API, the migration Job and the report CronJob (different commands).

# ---- build: compile TypeScript ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ---- runtime: only what's needed to run ----
FROM node:22-alpine
ENV NODE_ENV=production
# Patch OS packages, and remove npm/yarn/corepack: the app never needs them at runtime,
# and their bundled dependencies are what image scanners flag.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations

# Non-root user (uid 1000, built into the node image). The app writes nothing to disk,
# so the container can run with a read-only root filesystem.
USER node
EXPOSE 3000

# API:        (default)
# Migrations: node dist/db/migrate.js
# Report job: node --require ./dist/telemetry.js dist/jobs/nightlyReport.js
CMD ["node", "--require", "./dist/telemetry.js", "dist/server.js"]
