#!/usr/bin/env bash
# npm run studio:dev -- <collection folder>
#
# Studio on a collection, reloading on save: the page on the Vite dev server, the backend bundle
# rebuilt on save and the backend restarted when it changes. Ctrl-C stops everything.
#
#   STUDIO_DEV_TOKEN=...          the token the page presents; default: a fresh one made once per run,
#                                 so a restarted backend keeps an open tab working (32 characters or more)
#   STUDIO_DEV_SOCKET_PORT=5198   the backend's socket port
#   STUDIO_DEV_PAGE_PORT=5173     the Vite dev server's port, the one origin the backend lets in besides its own
set -euo pipefail

# shellcheck source=lib/minikube.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/minikube.sh"
# shellcheck source=lib/watch.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/watch.sh"

COLLECTION_ARGUMENT="${1:-}"
if [ -z "${COLLECTION_ARGUMENT}" ] || [ ! -d "${COLLECTION_ARGUMENT}" ]; then
  fail "usage: npm run studio:dev -- <collection folder>"
fi
COLLECTION="$(cd "${COLLECTION_ARGUMENT}" && pwd)"

cd "${ROOT}"

SOCKET_PORT="${STUDIO_DEV_SOCKET_PORT:-5198}"
PAGE_PORT="${STUDIO_DEV_PAGE_PORT:-5173}"
TOKEN="${STUDIO_DEV_TOKEN:-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')}"

# Everything started below, stopped together, however this script ends.
trap 'trap - INT TERM EXIT; kill 0 2>/dev/null' INT TERM EXIT

# The backend bundle inlines the private @floor/* packages from their dist, so a save in one rebuilds the bundle.
watch_bundle() {
  cd packages/studio
  npx --no-install vite build --watch --config vite.node.config.ts
}

watch_backend() {
  FLOOR_STUDIO_TOKEN="${TOKEN}" node --watch-preserve-output --watch-path=packages/studio/dist \
    packages/studio/dist/cli.js "${COLLECTION}" --no-open --port "${SOCKET_PORT}" --origin "http://localhost:${PAGE_PORT}"
}

log "Building once"
npm run --silent build:studio

watch_build agent-runner packages/agent-runner
watch_build store packages/store
watch_build api apps/api
named bundle watch_bundle
named backend watch_backend
named page npm run dev:web -w @re-cinq/floor-studio -- --port "${PAGE_PORT}" --strictPort

log "Studio is at http://localhost:${PAGE_PORT}/#socket=ws%3A%2F%2F127.0.0.1%3A${SOCKET_PORT}&token=${TOKEN}. Ctrl-C stops it."
wait
