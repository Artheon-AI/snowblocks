#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

read_toml_pin() {
  local file="$1"
  local key="$2"
  awk -v k="$key" '
    {
      line = $0
      sub(/#.*$/, "", line)
      if (match(line, "^[[:space:]]*\"?" k "\"?[[:space:]]*=[[:space:]]*\"([^\"]+)\"")) {
        val = substr(line, RSTART, RLENGTH)
        sub(/^[^=]*=[[:space:]]*"/, "", val)
        sub(/"$/, "", val)
        print val
        exit
      }
    }
  ' "$file"
}

extract_semver() {
  printf '%s\n' "$1" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true
}

# Checks whether `found` is an equivalent compatible version for `pinned`:
# - mode "exact-minor": same major.minor and patch >= pinned patch (for Rust toolchain & 0.y.z tools)
# - mode "same-major":  same major and version >= pinned (for 1.x+ CLI tools like node, bun, just)
version_compatible() {
  local found="$1"
  local pinned="$2"
  local mode="$3"

  local f_maj f_min f_pat p_maj p_min p_pat
  IFS='.' read -r f_maj f_min f_pat <<< "$found"
  IFS='.' read -r p_maj p_min p_pat <<< "$pinned"

  if [ -z "${f_maj:-}" ] || [ -z "${f_min:-}" ] || [ -z "${f_pat:-}" ]; then
    return 1
  fi
  if [ -z "${p_maj:-}" ] || [ -z "${p_min:-}" ] || [ -z "${p_pat:-}" ]; then
    return 1
  fi

  case "$mode" in
    exact-minor)
      [ "$f_maj" -eq "$p_maj" ] && [ "$f_min" -eq "$p_min" ] && [ "$f_pat" -ge "$p_pat" ]
      ;;
    same-major)
      if [ "$f_maj" -ne "$p_maj" ]; then
        return 1
      fi
      if [ "$f_min" -gt "$p_min" ]; then
        return 0
      fi
      if [ "$f_min" -eq "$p_min" ] && [ "$f_pat" -ge "$p_pat" ]; then
        return 0
      fi
      return 1
      ;;
    *)
      return 1
      ;;
  esac
}

rust_pin="$(read_toml_pin "$repo_root/rust-toolchain.toml" "channel")"
bun_pin="$(read_toml_pin "$repo_root/mise.toml" "bun")"
just_pin="$(read_toml_pin "$repo_root/mise.toml" "just")"
node_pin="$(read_toml_pin "$repo_root/mise.toml" "node")"
cargo_deny_pin="$(read_toml_pin "$repo_root/mise.toml" "cargo-deny")"
cargo_nextest_pin="$(read_toml_pin "$repo_root/mise.toml" "aqua:nextest-rs/nextest/cargo-nextest")"

for var_name in rust_pin bun_pin just_pin node_pin cargo_deny_pin cargo_nextest_pin; do
  if [ -z "${!var_name}" ]; then
    echo "Internal error: failed to read pinned tool version ($var_name) from rust-toolchain.toml or mise.toml." >&2
    exit 1
  fi
done

failures=()
hints=()
summary=()

record_failure() {
  local detail="$1"
  local hint="$2"
  failures+=("$detail")
  hints+=("$hint")
}

# Rust toolchain (rustc, cargo, rustfmt, clippy)
if ! command -v rustc >/dev/null 2>&1 || ! command -v cargo >/dev/null 2>&1; then
  record_failure \
    "rustc/cargo: missing (pinned $rust_pin in rust-toolchain.toml)" \
    "  - Rust ($rust_pin + rustfmt + clippy): install rustup from https://rustup.rs/ (auto-activates rust-toolchain.toml)"
else
  rustc_raw="$(rustc --version 2>&1 || true)"
  cargo_raw="$(cargo --version 2>&1 || true)"
  rustc_ver="$(extract_semver "$rustc_raw")"
  cargo_ver="$(extract_semver "$cargo_raw")"

  if ! version_compatible "$rustc_ver" "$rust_pin" "exact-minor"; then
    record_failure \
      "rustc: found ${rustc_ver:-unknown} (requires $rust_pin / ${rust_pin%.*}.x >= $rust_pin from rust-toolchain.toml)" \
      "  - Rust ($rust_pin): install via rustup (https://rustup.rs/) or remove overriding RUSTUP_TOOLCHAIN"
  fi
  if ! version_compatible "$cargo_ver" "$rust_pin" "exact-minor"; then
    record_failure \
      "cargo: found ${cargo_ver:-unknown} (requires $rust_pin / ${rust_pin%.*}.x >= $rust_pin from rust-toolchain.toml)" \
      "  - Cargo ($rust_pin): install via rustup (https://rustup.rs/) so Cargo 1.100+ lints match rust-toolchain.toml"
  fi

  rustfmt_raw="$(cargo fmt --version 2>&1 || true)"
  if ! cargo fmt --version >/dev/null 2>&1; then
    record_failure \
      "rustfmt: missing (required by rust-toolchain.toml)" \
      "  - rustfmt: run 'rustup component add rustfmt --toolchain $rust_pin'"
  fi

  clippy_raw="$(cargo clippy --version 2>&1 || true)"
  if ! cargo clippy --version >/dev/null 2>&1; then
    record_failure \
      "clippy: missing (required by rust-toolchain.toml)" \
      "  - clippy: run 'rustup component add clippy --toolchain $rust_pin'"
  fi

  if [ -n "$rustc_ver" ] && [ -n "$cargo_ver" ]; then
    summary+=("  rustc         : $rustc_raw")
    summary+=("  cargo         : $cargo_raw")
    if [ -n "$rustfmt_raw" ]; then
      summary+=("  rustfmt       : $rustfmt_raw")
    fi
    if [ -n "$clippy_raw" ]; then
      summary+=("  clippy        : $clippy_raw")
    fi
  fi
fi

check_cli_tool() {
  local label="$1"
  local cmd_name="$2"
  local pinned="$3"
  local mode="$4"
  local hint="$5"
  shift 5

  if ! command -v "$cmd_name" >/dev/null 2>&1; then
    record_failure "$label: missing (pinned $pinned in mise.toml)" "$hint"
    return
  fi

  local raw ver
  if ! raw="$("$@" 2>&1)"; then
    record_failure "$label: failed to run '$*' (pinned $pinned in mise.toml)" "$hint"
    return
  fi

  local first_line
  first_line="$(printf '%s\n' "$raw" | head -n 1)"
  ver="$(extract_semver "$first_line")"

  if ! version_compatible "$ver" "$pinned" "$mode"; then
    local constraint
    if [ "$mode" = "exact-minor" ]; then
      constraint="${pinned%.*}.x >= $pinned"
    else
      constraint="${pinned%%.*}.x >= $pinned"
    fi
    record_failure \
      "$label: found ${ver:-unknown} from '$first_line' (requires $constraint; pinned $pinned in mise.toml)" \
      "$hint"
    return
  fi

  summary+=("$(printf '  %-13s : %s' "$label" "$first_line")")
}

check_cli_tool \
  "cargo-nextest" \
  "cargo-nextest" \
  "$cargo_nextest_pin" \
  "exact-minor" \
  "  - cargo-nextest ($cargo_nextest_pin): install via 'mise install aqua:nextest-rs/nextest/cargo-nextest' or https://nexte.st/" \
  cargo nextest --version

check_cli_tool \
  "cargo-deny" \
  "cargo-deny" \
  "$cargo_deny_pin" \
  "exact-minor" \
  "  - cargo-deny ($cargo_deny_pin): install via 'mise install cargo-deny' or https://embarkstudios.github.io/cargo-deny/" \
  cargo deny --version

check_cli_tool \
  "bun" \
  "bun" \
  "$bun_pin" \
  "same-major" \
  "  - bun ($bun_pin): install via 'mise install bun' or https://bun.sh/" \
  bun --version

check_cli_tool \
  "node" \
  "node" \
  "$node_pin" \
  "same-major" \
  "  - node ($node_pin): install via 'mise install node' or https://nodejs.org/" \
  node --version

check_cli_tool \
  "just" \
  "just" \
  "$just_pin" \
  "same-major" \
  "  - just ($just_pin): install via 'mise install just' or https://just.systems/" \
  just --version

if [ "${#failures[@]}" -gt 0 ]; then
  echo "" >&2
  echo "Prerequisite check failed:" >&2
  for item in "${failures[@]}"; do
    echo "  - $item" >&2
  done
  echo "" >&2
  echo "Browser and server verification do not require native desktop (Tauri) SDKs." >&2
  echo "Next actions:" >&2
  echo "  With Mise (recommended, no global shell edits required):" >&2
  echo "    mise trust mise.toml" >&2
  echo "    mise install bun cargo-deny aqua:nextest-rs/nextest/cargo-nextest just node" >&2
  echo "    eval \"\$(mise env -s bash)\"   # or: eval \"\$(mise env -s zsh)\"" >&2
  echo "  Or install equivalent preinstalled versions directly:" >&2
  for hint in "${hints[@]}"; do
    echo "$hint" >&2
  done
  echo "Then rerun: ./scripts/setup.sh (or just verify)" >&2
  exit 1
fi

echo "Verified prerequisites:"
if command -v rustup >/dev/null 2>&1; then
  echo "  rustup        : $(rustup --version 2>/dev/null | head -n 1)"
fi
for line in "${summary[@]}"; do
  echo "$line"
done
