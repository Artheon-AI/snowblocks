#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

echo "Snowblocks setup on $(uname -smr)"
if [ "${SNOWBLOCKS_SKIP_MISE:-0}" != "1" ] && command -v mise >/dev/null; then
  mise_env="$(mise env -s bash)"
  eval "$mise_env"
fi

./scripts/check-tools.sh
just check-locked

if [ ! -f "$repo_root/.env" ]; then
  cp "$repo_root/.env.example" "$repo_root/.env"
  echo "Created .env from .env.example."
else
  echo "Kept existing .env (local changes preserved)."
fi

echo "Setup complete. Run just dev to start Snowblocks or just verify to check the workspace."
