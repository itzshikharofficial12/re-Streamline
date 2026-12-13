# syntax=docker/dockerfile:1
# Production images for the StreamLine monorepo (build context = repo root).
#   docker build -f infrastructure/docker/Dockerfile --target api      -t streamline/api .
#   docker build -f infrastructure/docker/Dockerfile --target realtime -t streamline/realtime .
#   docker build -f infrastructure/docker/Dockerfile --target web      -t streamline/web .
#   docker build -f infrastructure/docker/Dockerfile --target migrate  -t streamline/migrate .

FROM node:24-alpine AS base
RUN apk add --no-cache openssl libc6-compat && corepack enable
ENV TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo

# ---- build everything once --------------------------------------------------
FROM base AS builder
COPY . .
# NEXT_PUBLIC_* values are inlined into the browser bundle at build time.
ARG NEXT_PUBLIC_API_URL=http://localhost/api
ARG NEXT_PUBLIC_REALTIME_URL=http://localhost
ARG NEXT_PUBLIC_MEDIA_RTMP_URL=rtmp://localhost:1935
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_REALTIME_URL=$NEXT_PUBLIC_REALTIME_URL \
    NEXT_PUBLIC_MEDIA_RTMP_URL=$NEXT_PUBLIC_MEDIA_RTMP_URL
# Install, generate and build in one layer: Prisma touches files in its engine cache, which
# fails with EIO across layers on some Docker storage drivers (seen on Docker Desktop).
RUN pnpm install --frozen-lockfile \
 && pnpm --filter @streamline/database exec prisma generate \
 && pnpm build

# ---- one-off: apply database migrations (needs the Prisma CLI) ---------------
FROM builder AS migrate
CMD ["pnpm", "--filter", "@streamline/database", "exec", "prisma", "migrate", "deploy"]

# ---- production node_modules (no dev dependencies) ---------------------------
FROM builder AS pruned
RUN pnpm prune --prod --ignore-scripts && rm -rf apps/web/.next/cache

FROM base AS node-runtime
ENV NODE_ENV=production
COPY --from=pruned /repo /repo
USER node

FROM node-runtime AS api
EXPOSE 4000
CMD ["node", "apps/api/dist/index.js"]

FROM node-runtime AS realtime
EXPOSE 4002
CMD ["node", "services/realtime/dist/index.js"]

# ---- web: Next.js standalone server -------------------------------------------
FROM node:24-alpine AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=builder /repo/apps/web/.next/standalone ./
COPY --from=builder /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
