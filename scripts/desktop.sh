#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

# shellcheck source=scripts/desktop-prereqs.sh
source "$repo_root/scripts/desktop-prereqs.sh"

echo "Snowblocks desktop"
echo "Platform: $(detect_desktop_platform)"
check_desktop_prereqs

echo "Building shared web client (apps/web/dist)..."
bun run --cwd apps/web build

echo "Launching Snowblocks Tauri desktop host (close the window or press Ctrl-C to stop)..."
exec cargo run --locked --package snowblocks-desktop --bin snowblocks-desktop
