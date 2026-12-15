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

used_mise=0
if [ "${SNOWBLOCKS_SKIP_MISE:-0}" != "1" ] && command -v mise >/dev/null 2>&1; then
  used_mise=1
  echo "Detected mise ($(mise --version)); installing Snowblocks pinned tools from mise.toml..."
  mise trust --quiet "$repo_root/mise.toml" >/dev/null 2>&1 || mise trust "$repo_root/mise.toml"
  mise install bun cargo-deny aqua:nextest-rs/nextest/cargo-nextest just node
  eval "$(mise env -s bash)"
fi

"$repo_root/scripts/check-tools.sh"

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
if [ "$used_mise" -eq 1 ]; then
  echo "If Mise shell activation is not enabled in your shell, activate the pinned tools first:"
  echo "  eval \"\$(mise env -s bash)\"   # or: eval \"\$(mise env -s zsh)\""
  echo "  # Or run a single command without modifying your shell: mise exec -- just verify"
  echo ""
fi
echo "Next commands:"
echo "  just verify        # run the full portable verification suite"
echo "  just dev           # start Rust server and Vite browser client on loopback (Ctrl-C to stop)"
echo "  just server        # start standalone Rust server only on loopback (Ctrl-C to stop)"
echo "  just desktop       # launch Tauri desktop app against the standalone server (requires native SDK)"
echo "  just desktop-check # run repeatable native Tauri check (requires native SDK)"
echo "  just check-health  # request GET /api/health via the generated TypeScript client"
echo "  just web-build     # build the shared production web client"
echo "  just generate-api  # regenerate OpenAPI schema and TypeScript client types"
echo "  just test          # run portable Rust, API client, and web client tests"
