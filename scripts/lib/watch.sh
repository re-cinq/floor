# Helpers for scripts that run several watching processes in one terminal.

# Runs a command in the background with each line of its output named, so several processes in one terminal stay readable.
named() {
  local name="$1"
  shift
  "$@" 2>&1 | sed -u "s/^/[${name}] /" &
}

# Recompiles a package on save.
watch_build() {
  named "$1" npx --no-install tsc --watch --preserveWatchOutput -p "$2/tsconfig.build.json"
}
