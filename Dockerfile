# syntax=docker/dockerfile:1.7
# One Dockerfile, three images:  --target api | worker | web
#   docker build --target api -t tokenflow-api .

ARG NODE_IMAGE=node:22-bookworm-slim

# ---------- dependencies (cached until a package.json changes) ----------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund

# ---------- build ----------
FROM deps AS build
# Next.js bakes rewrites and NEXT_PUBLIC_* into the build.
ARG API_INTERNAL_URL=http://api:4100
ARG NEXT_PUBLIC_SOCKET_URL=http://localhost:4100
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_PUBLIC_SOCKET_URL=$NEXT_PUBLIC_SOCKET_URL NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npx prisma generate --schema packages/db/prisma/schema.prisma
RUN npm run build -w @tokenflow/api -w @tokenflow/worker
RUN npm run build -w @tokenflow/web

# ---------- runtime base for api / worker ----------
FROM ${NODE_IMAGE} AS node-runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/db/prisma ./prisma
COPY --from=build /app/package.json ./package.json

FROM node-runtime AS api
COPY --from=build /app/apps/api/dist ./dist
USER node
EXPOSE 4100
# Apply pending migrations, then start. (Safe to run on every boot.)
CMD ["sh", "-c", "npx prisma migrate deploy --schema prisma/schema.prisma && node dist/index.js"]

FROM node-runtime AS worker
COPY --from=build /app/apps/worker/dist ./dist
USER node
CMD ["node", "dist/index.js"]

# ---------- web: Next.js standalone output ----------
FROM ${NODE_IMAGE} AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3100 HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3100
CMD ["node", "apps/web/server.js"]
