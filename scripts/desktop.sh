#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

# shellcheck source=scripts/desktop-prereqs.sh
source "$repo_root/scripts/desktop-prereqs.sh"

echo "Snowblocks desktop"
echo "Platform: $(detect_desktop_platform)"
check_desktop_prereqs

if [ -n "${SNOWBLOCKS_API_URL:-}" ]; then
  target_display="$SNOWBLOCKS_API_URL"
else
  host="${SNOWBLOCKS_HOST:-127.0.0.1}"
  port="${SNOWBLOCKS_PORT:-3001}"
  if [[ "$host" == *:* && "$host" != \[*\] ]]; then
    target_display="http://[$host]:$port"
  else
    target_display="http://$host:$port"
  fi
fi

echo "Target instance: $target_display (standalone server is managed separately via \`just server\` or \`just dev\`)"
echo "Building shared web client (apps/web/dist)..."
bun run --cwd apps/web build

echo "Launching Snowblocks Tauri desktop host (close the window or press Ctrl-C to stop)..."
exec cargo run --locked --package snowblocks-desktop --bin snowblocks-desktop
