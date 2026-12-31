#!/usr/bin/env bash
# Checks the models under specs/: the generated index, the lint, the links of every statement to its spec.md, and the
# check of every model. A check that finds a contradiction in the specs' own words does not fail by itself: the findings
# of all checks together must be exactly the ones specs/open-findings.txt lists, so a new one fails and so does one that
# went away without its line being removed.
# Needs Maude: the binary MAUDE points at, or `maude` on the path.
set -euo pipefail
cd "$(dirname "$0")/.."

npx spec-proof index --check specs

found="$(mktemp)"
trap 'rm -f "${found}"' EXIT

for check in specs/*/check.maude; do
  folder="$(dirname "${check}")"
  module="$(basename "${folder}" | tr '[:lower:]' '[:upper:]')-CHECK"
  mapfile -t models < <(find "${folder}" -name '*.maude' ! -name 'check.maude' | sort)

  npx spec-proof lint --load "${check}" specs/vocabulary/*.maude "${folder}"/*.maude
  npx spec-proof links "${models[@]}"
  report="$(npx spec-proof check "${check}" "${module}" || true)"
  echo "${report}"
  grep -qE '(nothing to settle|[0-9]+ to settle)$' <<<"${report}" || { echo "${check}: the check did not end" >&2; exit 1; }
  ! grep -qE 'walked .*: 0 states' <<<"${report}" || { echo "${check}: a start walked no state, so Maude did not finish its search" >&2; exit 1; }
  ! grep -qE '^ +(dead|FAILS|UNNEEDED) ' <<<"${report}" || { echo "${check}: a rule is dead, an example fails or an amendment is unneeded" >&2; exit 1; }
  { grep -oE '^ +(HOLE|BREAKS|CONFLICT) +[^ ]+' <<<"${report}" || true; } | awk '{print $1, $2}' >> "${found}"
done

diff <(grep -v '^#' specs/open-findings.txt | sort) <(sort "${found}") \
  || { echo "the findings of the checks are not the ones specs/open-findings.txt lists" >&2; exit 1; }
