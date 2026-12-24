FROM node:24-slim

ARG VERSION=0.1.0
LABEL org.opencontainers.image.title="Ansvisor Server"
LABEL org.opencontainers.image.version=$VERSION
LABEL org.opencontainers.image.source="https://github.com/ansvisor/ansvisor"
LABEL org.opencontainers.image.licenses="MIT"

WORKDIR /ansvisor-server

# Production default — keeps prod log level at info and enables the socket
# origin check. Note: an env_file that sets NODE_ENV overrides this, so
# deployment .env files must not pin NODE_ENV=development.
ENV NODE_ENV=production

# Production dependencies only, from the lockfile. pm2 is one of them, so no
# global install is needed. No dependency builds native code, so the slim
# image needs no compilers.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# .dockerignore keeps node_modules, .env files and tests out of this copy.
# The files stay owned by root, so the app can read them but not change them.
COPY . .

# Runs as the image's built-in non-root `node` user (uid 1000); pm2 keeps its
# state in /home/node/.pm2. Port 80 still works: Docker (20.10+) lets
# non-root processes in a container bind low ports. On a runtime that
# doesn't, set PORT (e.g. 8080) and map the host port to it.
USER node

EXPOSE 80

CMD ["./node_modules/.bin/pm2-runtime", "start", "src/server.js"]
