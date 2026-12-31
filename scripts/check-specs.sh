#!/usr/bin/env bash
# Checks the models under specs/: the generated index, the lint, the links of every statement to its spec.md, and the check of every model.
# Needs Maude: the binary MAUDE points at, or `maude` on the path.
set -euo pipefail
cd "$(dirname "$0")/.."

npx spec-proof index --check specs

for check in specs/*/check.maude; do
  folder="$(dirname "${check}")"
  module="$(basename "${folder}" | tr '[:lower:]-' '[:upper:]-')-CHECK"
  mapfile -t models < <(find "${folder}" -name '*.maude' ! -name 'check.maude' | sort)

  npx spec-proof lint --load "${check}" specs/vocabulary/*.maude "${folder}"/*.maude
  npx spec-proof links "${models[@]}"
  npx spec-proof check "${check}" "${module}"
done
