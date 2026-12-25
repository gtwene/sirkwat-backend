# syntax=docker/dockerfile:1.7
# Sirkwat Digitals API — Node.js + Express + Prisma (PostgreSQL)
# NOTE: No secrets are baked into this image. DATABASE_URL, JWT_SECRET, etc.
# are injected at runtime by Render (Environment tab).

############################
# Stage 1: install deps + generate Prisma client
############################
FROM node:20-bookworm-slim AS build
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY prisma ./prisma
# prisma generate does not need a database connection; the URL below is a
# throwaway placeholder only so the schema validates. It is NOT a real secret.
RUN DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" npx prisma generate

COPY tsconfig.json ./
COPY src ./src

############################
# Stage 2: runtime
############################
FROM node:20-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=10000
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/uploads && chown node:node /app/uploads

USER node
EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||10000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
# Starts the API only. It does NOT run `prisma db push` or the seed, so your
# production database is never altered by a deploy.
CMD ["npx", "tsx", "src/index.ts"]
