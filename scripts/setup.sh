#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

detect_platform() {
  local os arch
  os="$(uname -s)"
  arch="$(uname -m)"

  case "$os" in
    Darwin)
      local macos_version
      macos_version="$(sw_vers -productVersion 2>/dev/null || uname -r)"
      printf 'macOS %s (%s)\n' "$macos_version" "$arch"
      ;;
    Linux)
      local distro="Linux"
      if [ -r /etc/os-release ]; then
        # shellcheck disable=SC1091
        distro="$(. /etc/os-release && printf '%s' "${PRETTY_NAME:-Linux}")"
      fi
      printf '%s (%s %s, %s)\n' "$distro" "$os" "$(uname -r)" "$arch"
      ;;
    *)
      printf '%s %s (%s)\n' "$os" "$(uname -r)" "$arch"
      ;;
  esac
}

echo "Snowblocks setup"
echo "Platform: $(detect_platform)"

if [ "${SNOWBLOCKS_SKIP_MISE:-0}" != "1" ] && command -v mise >/dev/null 2>&1; then
  echo "Detected mise ($(mise --version)); installing pinned tools from mise.toml..."
  mise trust --quiet "$repo_root/mise.toml" >/dev/null 2>&1 || mise trust "$repo_root/mise.toml"
  mise install bun just node
  eval "$(mise env -s bash)"
fi

missing=()
hints=()

if ! command -v rustup >/dev/null 2>&1; then
  missing+=("rustup")
  hints+=("  - rustup: install from https://rustup.rs/ (provides the pinned Rust toolchain, rustfmt, and clippy from rust-toolchain.toml)")
fi

if ! command -v just >/dev/null 2>&1; then
  missing+=("just")
  hints+=("  - just: install via mise (https://mise.jdx.dev/) or https://just.systems/")
fi

if ! command -v bun >/dev/null 2>&1; then
  missing+=("bun")
  hints+=("  - bun: install via mise (https://mise.jdx.dev/) or https://bun.sh/")
fi

if ! command -v node >/dev/null 2>&1; then
  missing+=("node")
  hints+=("  - node: install via mise (https://mise.jdx.dev/) or https://nodejs.org/")
fi

if [ "${#missing[@]}" -gt 0 ]; then
  echo "" >&2
  echo "Missing required prerequisites: ${missing[*]}" >&2
  echo "Browser and server development do not require native desktop (Tauri) SDKs." >&2
  echo "Next actions:" >&2
  for hint in "${hints[@]}"; do
    echo "$hint" >&2
  done
  echo "Then rerun: just setup" >&2
  exit 1
fi

echo "Ensuring pinned Rust toolchain from rust-toolchain.toml..."
active_toolchain="$(rustup show active-toolchain)"
echo "Tools:"
echo "  rustup : $(rustup --version 2>/dev/null | head -n 1)"
echo "  rustc  : $(rustc --version) [$active_toolchain]"
echo "  cargo  : $(cargo --version)"
echo "  bun    : $(bun --version)"
echo "  node   : $(node --version)"
echo "  just   : $(just --version)"

if [ ! -f "$repo_root/.env" ]; then
  cp "$repo_root/.env.example" "$repo_root/.env"
  echo "Created .env from .env.example."
else
  echo "Kept existing .env (local changes preserved)."
fi

echo "Installing locked Bun workspace dependencies..."
bun install --frozen-lockfile

echo "Fetching locked Cargo workspace dependencies..."
cargo fetch --locked

echo ""
echo "Setup complete."
echo "Next commands:"
echo "  just dev           # start Rust server and Vite browser client on loopback (Ctrl-C to stop)"
echo "  just server        # start standalone Rust server only on loopback (Ctrl-C to stop)"
echo "  just desktop       # launch Tauri desktop app against the standalone server (requires native SDK)"
echo "  just desktop-check # run repeatable native Tauri check (requires native SDK)"
echo "  just check-health  # request GET /api/health via the generated TypeScript client"
echo "  just web-build     # build the shared production web client"
echo "  just generate-api  # regenerate OpenAPI schema and TypeScript client types"
echo "  just test          # run portable Rust, API client, and web client checks"
