#!/usr/bin/env bash
# Runs once when the Dev Container (or Codespace) is created.
# Installs the app, starts the local database with the demo data and starts
# the app, all through scripts/quickstart.sh, so a Codespace and a laptop set
# up the same way.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Yarn for web/ (the image ships it; corepack is the fallback the quickstart uses).
command -v yarn >/dev/null || corepack enable

# The docker-in-docker daemon can take a few seconds to come up.
for _ in $(seq 1 30); do
  docker info >/dev/null 2>&1 && break
  sleep 2
done

bash scripts/quickstart.sh --detach
