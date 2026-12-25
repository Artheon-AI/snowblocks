#!/bin/sh
# Installs snowblocks, the command line of Snowblocks, for the user who runs it.
#
#   curl -fsSL ADDRESS/install.sh | sh
#
# It needs no administrator rights and changes no other files than its own:
#   ~/.local/share/snowblocks/versions/VERSION   the program and its licenses
#   ~/.local/bin/snowblocks                      a link to the program
# Run it again to get a newer version.

set -eu

# Each release has a script of its own, which installs exactly this version.
version="@VERSION@"
releases="${SNOWBLOCKS_RELEASES:-https://github.com/Artheon-AI/snowblocks/releases}"
# The checksum, the system and the file of each package.
packages="@PACKAGES@"

say() { printf '%s\n' "$*"; }
stop() {
  printf '\n  %s\n' "$1" >&2
  shift
  for line; do printf '  %s\n' "$line" >&2; done
  printf '\n' >&2
  exit 1
}
has() { command -v "$1" >/dev/null 2>&1; }

find_system() {
  kernel=$(uname -s)
  processor=$(uname -m)
  # A terminal that imitates an Intel processor says so, also on Apple silicon.
  if [ "$kernel" = Darwin ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then
    processor=arm64
  fi
  case "$kernel" in Linux) kernel=linux ;; Darwin) kernel=macos ;; esac
  case "$processor" in amd64) processor=x86_64 ;; aarch64) processor=arm64 ;; esac
  printf '%s-%s' "$kernel" "$processor"
}

download() {
  if has curl; then
    curl -fsSL --retry 2 -o "$2" "$1"
  else
    wget -q -O "$2" "$1"
  fi
}

checksum() {
  if has sha256sum; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

# Whether version $1 is newer than $2. Both are like 0.12.3.
is_newer() {
  [ "$1" != "$2" ] || return 1
  highest=$(printf '%s\n%s\n' "$1" "$2" | sort -t . -k 1,1n -k 2,2n -k 3,3n | tail -n 1)
  [ "$highest" = "$1" ]
}

main() {
  [ -n "${HOME:-}" ] || stop "HOME is not set, so there is no place to install to."
  system=$(find_system)
  package=$(printf '%s\n' "$packages" | grep " $system " || true)
  if [ -z "$package" ]; then
    stop "There is no Snowblocks for this system ($system)." \
      "It runs on Linux on x86-64 and ARM (64 bit), and on a Mac with Apple silicon." \
      "Nothing was changed."
  fi
  has curl || has wget || stop "This needs curl or wget to download Snowblocks." "Install one of them and run this again."
  has sha256sum || has shasum ||
    stop "This needs sha256sum or shasum to check the download." "Install one of them and run this again."
  has tar || stop "This needs tar to unpack the download." "Install it and run this again."
  expected=${package%% *}
  name=${package##* }

  versions="$HOME/.local/share/snowblocks/versions"
  link="$HOME/.local/bin/snowblocks"
  if [ -e "$link" ] && [ ! -L "$link" ]; then
    stop "$link exists and is not from this script." "Move it away and run this again. Nothing was changed."
  fi
  installed=$(readlink "$link" 2>/dev/null || true)
  case "$installed" in
    "" | "$versions"/*/snowblocks) ;;
    *) stop "$link leads to $installed, which is not from this script." \
      "Move it away and run this again. Nothing was changed." ;;
  esac
  installed=${installed#"$versions"/}
  installed=${installed%/snowblocks}
  if [ -n "$installed" ] && is_newer "$installed" "$version"; then
    stop "Snowblocks $installed is installed, which is newer than $version." "Nothing was changed."
  fi

  # All work is in one folder, so that nothing stays after a refusal. It is not in /tmp, because a
  # server may let nothing run there, and only from a folder beside it is moving a single step.
  work=$(mktemp -d "$HOME/.snowblocks.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM

  download "$releases/download/v$version/$name" "$work/package" ||
    stop "Snowblocks could not be downloaded." "Check the connection and run this again. Nothing was changed."
  if [ "$(checksum "$work/package")" != "$expected" ]; then
    stop "The download is not the file that was released. It was changed or damaged." \
      "It is deleted, and nothing was changed."
  fi
  mkdir "$work/files"
  tar -xzf "$work/package" -C "$work/files" ||
    stop "The download could not be unpacked. Is the disk full?" "Nothing was changed."
  # Try it before anything leads to it.
  "$work/files/snowblocks" --version >/dev/null 2>&1 ||
    stop "Snowblocks does not start on this system." "Nothing was changed."

  mkdir -p "$versions" "$HOME/.local/bin"
  rm -rf "${versions:?}/$version"
  mv "$work/files" "$versions/$version"
  ln -s "$versions/$version/snowblocks" "$work/link"
  # Over the old link in one step, so that there always is one.
  mv -f "$work/link" "$link"
  for old in "$versions"/*; do
    [ "$old" = "$versions/$version" ] || rm -rf "$old"
  done

  say
  say "  ✓ Installed snowblocks $version"
  say

  # A person needs the short name later. Everything here works without it.
  command=snowblocks
  found=$(command -v snowblocks 2>/dev/null || true)
  if [ -n "$found" ] && [ "$found" != "$link" ]; then
    command="$link"
    say "  Another snowblocks comes first in your PATH: $found"
    say "  This one is $link"
    say
  elif [ -z "$found" ]; then
    command="$link"
    say "  To run it by its name, add this line to the settings of your shell:"
    # shellcheck disable=SC2016
    say '    export PATH="$HOME/.local/bin:$PATH"'
    say
  fi

  # A server runs on Linux.
  if [ "${system%%-*}" != linux ] || ! "$link" setup --help >/dev/null 2>&1; then
    say "  Next, see what it can do:"
    say "    $command --help"
    say
  elif [ -t 1 ] && (: </dev/tty) 2>/dev/null; then
    rm -rf "$work"
    # The script itself comes in on the usual input, so ask the terminal.
    exec "$link" setup </dev/tty
  else
    say "  Next, set up a server on this machine:"
    say "    $command setup"
    say
  fi
}

# On the last line, so that a script that arrives only in part does nothing.
main
