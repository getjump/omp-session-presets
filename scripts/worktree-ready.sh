#!/usr/bin/env bash
# Prepare a fresh worktree. Run by .agent-fleet/ready.sh with the worktree path as $1.
# Idempotent; keep project-specific steps below the generic block.
set -euo pipefail
if [ -x "$HOME/Own/herdr/tools/bun/bin/bun" ]; then
  PATH="$HOME/Own/herdr/tools/bun/bin:$PATH"
fi
W="${1:-$PWD}"
cd "$W"

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo "ready: copied .env.example -> .env"
fi

if [ -f Makefile ] && grep -qE '^setup:' Makefile; then
  make setup
elif [ -f package.json ]; then
  if [ -f bun.lock ] || [ -f bun.lockb ]; then
    bun install --frozen-lockfile || bun install
  elif [ -f pnpm-lock.yaml ]; then
    pnpm install --frozen-lockfile
  elif [ -f yarn.lock ]; then
    yarn install --frozen-lockfile
  elif [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
elif [ -f Cargo.toml ]; then
  cargo fetch
elif [ -f uv.lock ]; then
  uv sync
elif [ -f go.mod ]; then
  go mod download
fi

echo "ready: done in $W"
