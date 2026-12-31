#!/bin/sh
# Installs Commander, and Claude Code if it is missing. Works on Mac and Linux.
#   curl -fsSL https://github.com/OWNER/REPO/releases/latest/download/install.sh | sh
set -eu
FROM="${COMMANDER_FROM:-https://github.com/OWNER/REPO/releases/latest/download}"

say() { printf '%s\n' "$*"; }
fail() { say "$*" >&2; exit 1; }
# Runs a command as administrator. The computer asks for the password when it is needed.
admin() { if [ "$(id -u)" = 0 ]; then "$@"; else command -v sudo >/dev/null || fail 'This needs administrator rights, and "sudo" is missing on this computer.'; sudo "$@"; fi; }

main() {
  case "$(uname -m)" in
    x86_64|amd64) arch=x64 ;;
    arm64|aarch64) arch=arm64 ;;
    *) fail "Commander doesn't run on this type of computer ($(uname -m))." ;;
  esac
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT; chmod 755 "$tmp"

  case "$(uname -s)" in
    Darwin)
      [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ] && arch=arm64
      get "Commander-mac-$arch.zip"
      apps=/Applications; [ -w "$apps" ] || { apps="$HOME/Applications"; mkdir -p "$apps"; }
      ditto -xk "$tmp/$file" "$tmp/new"
      rm -rf "$apps/Commander.app"; mv "$tmp/new/Commander.app" "$apps/"
      ;;
    Linux)
      if command -v apt-get >/dev/null; then kind=deb
      elif command -v dnf >/dev/null || command -v zypper >/dev/null; then kind=rpm
      elif command -v pacman >/dev/null; then kind=pacman
      else fail "This type of Linux isn't supported yet. Commander needs apt, dnf, zypper or pacman."; fi
      case "$kind-$arch" in deb-x64) arch=amd64 ;; rpm-x64) arch=x86_64 ;; rpm-arm64|pacman-arm64) arch=aarch64 ;; esac
      get "Commander-linux-$arch.$kind"
      say 'Installing. You may be asked for your password.'
      case $kind in
        deb) admin apt-get update -qq || true; admin apt-get install -y "$tmp/$file" ;;
        rpm) if command -v dnf >/dev/null; then admin dnf install -y "$tmp/$file"; else admin zypper --non-interactive install --allow-unsigned-rpm "$tmp/$file"; fi ;;
        pacman) admin pacman -U --noconfirm "$tmp/$file" ;;
      esac
      ;;
    *) fail 'Commander works on Mac and Linux.' ;;
  esac

  if ! command -v claude >/dev/null && [ ! -x "$HOME/.local/bin/claude" ] && [ "$(id -u)" != 0 ]; then
    say 'Installing Claude Code…'
    curl -fsSL https://claude.ai/install.sh | bash || say "Claude Code couldn't be installed now. Commander will offer to do it."
  fi
  say 'Done. Open Commander from your apps.'
  if [ "$(uname -s)" = Darwin ]; then open "$apps/Commander.app"; fi
}
get() { file=$1; say 'Downloading Commander…'; curl -fL --progress-bar -o "$tmp/$file" "$FROM/$file" || fail "The download didn't work. Check your internet connection and try again."; }

main
