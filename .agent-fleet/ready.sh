#!/bin/sh
# Fleet ready hook: run in each new worktree with its path as $1.
set -e
W="$1"
if [ -f "$W/scripts/worktree-ready.sh" ]; then
  cd "$W"
  sh "$W/scripts/worktree-ready.sh" "$W"
else
  echo "ready: no scripts/worktree-ready.sh; nothing to do"
fi
