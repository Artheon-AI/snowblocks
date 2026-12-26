#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

# shellcheck source=scripts/desktop-prereqs.sh
source "$repo_root/scripts/desktop-prereqs.sh"

echo "Snowblocks desktop check"
echo "Platform: $(detect_desktop_platform)"
check_desktop_prereqs
export CARGO_BUILD_WARNINGS=deny

echo "1/4 Checking snowblocks-desktop formatting..."
cargo fmt --package snowblocks-desktop -- --check

echo "2/4 Running Clippy on snowblocks-desktop..."
cargo clippy --locked --package snowblocks-desktop --all-targets -- -D warnings

echo "3/4 Running snowblocks-desktop tests..."
cargo test --locked --package snowblocks-desktop

echo "4/4 Building native snowblocks-desktop binary..."
cargo build --locked --package snowblocks-desktop --bin snowblocks-desktop

echo ""
echo "Snowblocks desktop check passed on $(detect_desktop_platform)."
