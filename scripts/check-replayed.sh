#!/usr/bin/env bash
# Fails when a rule or a fact of the models under specs/ is neither replayed against the code nor left out with a reason.
# Without an argument it runs every replay itself. With one, the folder of the records that shards of the replays wrote
# (SPEC_PROOF_REPLAYED_TO), it judges those and runs nothing.
set -euo pipefail

records="${1:-}"
[ -z "${records}" ] || records="$(realpath "${records}")"
cd "$(dirname "$0")/.."

mapfile -t models < <(find specs -mindepth 2 -name '*.maude' ! -name 'check.maude' | sort)

if [ -n "${records}" ]; then
  export records
  exec npx spec-proof replayed "${models[@]}" -- bash -c 'cp "${records}"/*.json "${SPEC_PROOF_REPLAYED_TO}"'
fi
exec npx spec-proof replayed "${models[@]}" -- npm run specs:replay
