FROM node:20-alpine AS base

ARG VERSION=0.1.0
LABEL org.opencontainers.image.title="Ansvisor Web"
LABEL org.opencontainers.image.version=$VERSION
LABEL org.opencontainers.image.source="https://github.com/ansvisor/ansvisor"
LABEL org.opencontainers.image.licenses="MIT"

# Install dependencies
FROM base AS deps
WORKDIR /app
COPY package.json yarn.lock* package-lock.json* ./
RUN if [ -f yarn.lock ]; then yarn install --frozen-lockfile; \
    elif [ -f package-lock.json ]; then npm ci; \
    else npm install; fi

# Build
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# The runner stage below copies .next/standalone, which next.config.ts only
# writes when this is set.
ENV NEXT_OUTPUT=standalone

# Next.js inlines NEXT_PUBLIC_* values into the browser bundle at build time.
# Hosts that build the image themselves (Render, Railway) pass service env
# vars as build args, so accept them here. Empty args are dropped so a
# web/.env copied into the image (the docker compose flow) still applies.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_IS_CLOUD
RUN for v in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY NEXT_PUBLIC_API_URL NEXT_PUBLIC_APP_URL NEXT_PUBLIC_IS_CLOUD; do \
      if [ -z "$(printenv $v)" ]; then unset $v; fi; \
    done; \
    if [ -f yarn.lock ]; then yarn build; else npm run build; fi
# Next.js copies .env and .env.production into the standalone output. Drop
# them so no env file reaches the final image: the container gets its
# runtime values from env_file or the host instead.
RUN if [ -d .next/standalone ]; then \
      find .next/standalone -name '.env*' -not -path '*/node_modules/*' -type f -delete; \
    fi

# Production
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
ENV PORT=3000

CMD ["node", "server.js"]
