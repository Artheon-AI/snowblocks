#!/usr/bin/env bash
# Shared platform detection and native desktop (Tauri) prerequisite checks.
# Sourced by scripts/desktop.sh and scripts/desktop-check.sh.

detect_desktop_platform() {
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

check_desktop_prereqs() {
  local os missing=() hints=()
  os="$(uname -s)"

  if ! command -v bun >/dev/null 2>&1; then
    missing+=("bun")
    hints+=("  - bun: run \`just setup\` or install from https://bun.sh/")
  fi

  if ! command -v cargo >/dev/null 2>&1; then
    missing+=("cargo")
    hints+=("  - cargo: install rustup from https://rustup.rs/ and run \`just setup\`")
  fi

  case "$os" in
    Darwin)
      if ! xcode-select -p >/dev/null 2>&1; then
        missing+=("xcode-command-line-tools")
        hints+=("  - Xcode Command Line Tools: run \`xcode-select --install\`")
      fi
      ;;
    Linux)
      if ! command -v cc >/dev/null 2>&1 && ! command -v gcc >/dev/null 2>&1 && ! command -v clang >/dev/null 2>&1; then
        missing+=("c-compiler")
      fi

      if ! command -v pkg-config >/dev/null 2>&1; then
        missing+=("pkg-config")
      else
        for pkg in dbus-1 openssl webkit2gtk-4.1 gtk+-3.0 librsvg-2.0; do
          if ! pkg-config --exists "$pkg" >/dev/null 2>&1; then
            missing+=("$pkg")
          fi
        done
      fi

      if [ "${#missing[@]}" -gt 0 ]; then
        hints+=("  - Debian/Ubuntu: sudo apt-get update && sudo apt-get install -y build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev libdbus-1-dev librsvg2-dev libwebkit2gtk-4.1-dev libgtk-3-dev pkg-config")
        hints+=("  - Fedora: sudo dnf install -y webkit2gtk4.1-devel dbus-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel gtk3-devel pkgconf-pkg-config")
        hints+=("  - Arch: sudo pacman -S --needed webkit2gtk-4.1 dbus base-devel curl wget file openssl appmenu-gtk-module libappindicator-gtk3 librsvg gtk3 pkgconf")
      fi
      ;;
    *)
      echo "Unsupported OS for Snowblocks desktop checks: $os (supported: macOS and Linux)." >&2
      return 1
      ;;
  esac

  if [ "${#missing[@]}" -gt 0 ]; then
    echo "" >&2
    echo "Missing native desktop (Tauri) prerequisites: ${missing[*]}" >&2
    echo "Server and browser commands (\`just setup\`, \`just dev\`, \`just server\`, \`just check\`) do not require native desktop SDKs." >&2
    echo "Next actions:" >&2
    for hint in "${hints[@]}"; do
      echo "$hint" >&2
    done
    return 1
  fi
}
