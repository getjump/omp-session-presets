#!/usr/bin/env bash
# The single project check: lint + typecheck + tests. Deterministic, under ~5 minutes.
# Executors run it before pushing; merge-gate.sh runs it on the merged result.
set -euo pipefail
if [ -x "$HOME/Own/herdr/tools/bun/bin/bun" ]; then
  PATH="$HOME/Own/herdr/tools/bun/bin:$PATH"
fi
cd "$(dirname "$0")/.."

if [ -f Makefile ] && grep -qE '^gate:' Makefile; then
  exec make gate
fi

ran=0

if [ -f package.json ]; then
  pm="npm"
  [ -f pnpm-lock.yaml ] && pm="pnpm"
  { [ -f bun.lock ] || [ -f bun.lockb ]; } && pm="bun"
  [ -f yarn.lock ] && pm="yarn"
  run_pkg() {
    case "$pm" in
      bun) bun run "$1" ;;
      pnpm) pnpm run "$1" ;;
      yarn) yarn "$1" ;;
      npm) npm run "$1" ;;
    esac
  }
  for s in lint typecheck test; do
    if grep -q "\"$s\"[[:space:]]*:" package.json; then
      echo "gate: $pm $s"
      run_pkg "$s"
      ran=1
    fi
  done
fi

if [ -f Cargo.toml ]; then
  echo "gate: cargo clippy"
  cargo clippy --all-targets -- -D warnings
  echo "gate: cargo test"
  cargo test
  ran=1
fi

if [ -f go.mod ]; then
  echo "gate: go vet + test"
  go vet ./...
  go test ./...
  ran=1
fi

if [ -f uv.lock ] && grep -q '\[tool.pytest' pyproject.toml 2>/dev/null; then
  echo "gate: uv run pytest"
  uv run pytest -q
  ran=1
fi

if [ "$ran" -eq 0 ]; then
  echo "gate: no checks detected; define a Makefile 'gate' target or edit scripts/gate.sh" >&2
  exit 1
fi

echo "gate: ok"
