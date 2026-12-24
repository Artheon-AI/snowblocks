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

bun scripts/local-settings.ts

echo "Setup complete. Run just fresh to start Snowblocks with example data, just dev to start it with what it has, or just verify to check the workspace."
