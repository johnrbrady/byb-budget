# ── Stage 1: Build the frontend ──────────────────────────────────────────────
FROM node:24-alpine AS build
# Not /app: the project has its own app/ folder (the iPhone app's page), and
# with the build run from /app, Vite took /app/index.html for that page and
# built it in place of the web app's, so the image served no page at all.
WORKDIR /build
# The commit this image is built from, shown in Settings next to the version.
# .git is excluded from the build context (.dockerignore), so the build cannot
# ask git itself; CI passes it in. Empty when built by hand, and the frontend
# build then falls back on its own.
ARG GIT_COMMIT=""
ENV GIT_COMMIT=${GIT_COMMIT}
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ── Stage 2: Production image ───────────────────────────────────────────────
FROM node:24-alpine
LABEL org.opencontainers.image.title="BYB! Budget"
LABEL org.opencontainers.image.description="Ban Yuh Belly Budgeting - personal household budget manager"
WORKDIR /app

# Only install production dependencies. React, ReactDOM and ExcelJS are build
# tools here: Vite bundles them into dist/, and the server never loads them.
COPY package*.json ./
RUN npm ci --omit=dev

# Copy server, money migration, owner recovery + built frontend.
# package.json (above) also supplies the version reported by /api/health.
COPY server.js reset-owner.js ./
COPY money-schema.js money-file.js migrate-money.js ./
COPY --from=build /build/dist ./dist

# Data volume — mount a TrueNAS dataset here for persistence
VOLUME /data
ENV BYB_DATA_DIR=/data
ENV BYB_PORT=3001

EXPOSE 3001

# The catalog app defines its own health check; this one is for plain Docker
# and compose users. busybox wget ships with Alpine, so nothing is installed.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${BYB_PORT}/api/health" || exit 1

# No USER line on purpose: existing installs have root-owned data folders that
# a non-root default would stop being able to write. Run as a chosen user from
# the outside instead (docker-compose.yml sets 568:568, as TrueNAS does).
CMD ["node", "server.js"]
