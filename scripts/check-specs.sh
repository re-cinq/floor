#!/usr/bin/env bash
# Checks the models under specs/: the generated index, that every spec has a model, the lint, the links of every statement to its spec.md, and the
# check of every model. A check that finds a contradiction in the specs' own words does not fail by itself: the findings
# of all checks together must be exactly the ones specs/open-findings.txt lists, so a new one fails and so does one that
# went away without its line being removed.
# Needs Maude: the binary MAUDE points at, or `maude` on the path.
set -euo pipefail
cd "$(dirname "$0")/.."

npx spec-proof index --check specs

results="$(mktemp -d)"
trap 'rm -rf "${results}"' EXIT
export results

# One folder's checks: everything it says goes to <area>.log, its findings to <area>.found.
check_area() {
  set -euo pipefail
  local folder="$1" area module report models
  area="$(basename "${folder}")"
  module="$(tr '[:lower:]' '[:upper:]' <<<"${area}")-CHECK"
  mapfile -t models < <(find "${folder}" -name '*.maude' ! -name 'check.maude' | sort)

  {
    npx spec-proof lint --load "${folder}/check.maude" specs/vocabulary/*.maude "${folder}"/*.maude
    npx spec-proof links "${models[@]}"
    report="$(npx spec-proof check "${folder}/check.maude" "${module}" || true)"
    echo "${report}"
    grep -qE '(nothing to settle|[0-9]+ to settle)$' <<<"${report}" || { echo "${folder}: the check did not end"; exit 1; }
    ! grep -qE 'walked .*: 0 states' <<<"${report}" || { echo "${folder}: a start walked no state, so Maude did not finish its search"; exit 1; }
    ! grep -qE '^ +(dead|FAILS|UNNEEDED) ' <<<"${report}" || { echo "${folder}: a rule is dead, an example fails or an amendment is unneeded"; exit 1; }
  } > "${results}/${area}.log" 2>&1
  { grep -oE '^ +(HOLE|BREAKS|CONFLICT) +[^ ]+' <<<"${report}" || true; } | awk '{print $1, $2}' > "${results}/${area}.found"
}
export -f check_area

# Maude searches on one core, so a check per core. A folder whose checks fail leaves no .found.
printf '%s\n' specs/*/check.maude | xargs -n 1 dirname | xargs -P "$(nproc)" -I {} bash -c 'check_area "$1"' _ {} || true

failed=""
for check in specs/*/check.maude; do
  area="$(basename "$(dirname "${check}")")"
  cat "${results}/${area}.log"
  [ -f "${results}/${area}.found" ] || failed+=" ${area}"
done
[ -z "${failed}" ] || { echo "the checks of these specs failed:${failed}" >&2; exit 1; }

diff <(grep -v '^#' specs/open-findings.txt | sort) <(cat "${results}"/*.found | sort) \
  || { echo "the findings of the checks are not the ones specs/open-findings.txt lists" >&2; exit 1; }
