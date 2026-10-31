# syntax=docker/dockerfile:1

# Debian-based, not Alpine: prisma/schema.prisma declares no `binaryTargets`, so
# the query engine `prisma generate` produces is the glibc one. Alpine would need
# `linux-musl-openssl-3.0.x` added to the generator block.
FROM node:22-slim AS builder

WORKDIR /app

# Without the openssl CLI, `prisma generate` cannot detect the platform and falls
# back to the openssl-1.1.x query engine, warning on every boot.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
# The `postinstall` hook runs `prisma generate`, which needs the schema on disk.
COPY prisma ./prisma
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build


FROM node:22-slim AS runtime

ENV NODE_ENV=production \
    PORT=4000 \
    UPLOAD_DIR=/app/uploads

WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
# `--ignore-scripts` because the `postinstall` hook needs the prisma CLI, which is
# a devDependency and therefore absent here. `--omit=optional` keeps the CLI out
# too: @prisma/client lists it as an optional peer, and migrations run from the
# builder stage instead.
RUN npm ci --omit=dev --omit=optional --ignore-scripts \
 && npm cache clean --force

# The generated client and its query engine live outside @prisma/client.
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/dist ./dist
COPY prisma ./prisma

# A fresh named volume is seeded from this directory, so the ownership set here is
# what the mounted uploads volume inherits — the process runs as `node`.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads

USER node
EXPOSE 4000

CMD ["node", "dist/src/server.js"]
