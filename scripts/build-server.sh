#!/usr/bin/env bash
# Builds, packs and checks the server build of tarkon-cli for Linux x64.
# Usage: scripts/build-server.sh <output folder>
# Needs: Rust with the target below, Node.js 24, and Ubuntu's musl-tools.
set -euo pipefail

target=x86_64-unknown-linux-musl
name=tarkon-server-linux-x64
mkdir -p "$1"
out=$(realpath "$1")
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cargo build --locked --release --manifest-path src-tauri/Cargo.toml \
  --no-default-features --bin tarkon-cli --target "$target"
node scripts/package-server.mjs --out "$work/$name" \
  --binary "src-tauri/target/$target/release/tarkon-cli" \
  --musl-copyright /usr/share/doc/musl/copyright
chmod -R u=rwX,go=rX "$work/$name"
chmod 755 "$work/$name/bin/tarkon-cli"
tar --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$(git log -1 --format=%ct)" \
  -C "$work/$name" -cf - bin legal | gzip -n > "$out/$name.tar.gz"

# Checks the archive itself, not the files it was made from.
mkdir "$work/check"
tar -xzf "$out/$name.tar.gz" -C "$work/check"
cd "$work/check"
version=$(node -p 'JSON.parse(fs.readFileSync("legal/sbom.cdx.json", "utf8")).metadata.component.version')
test "$(env -i bin/tarkon-cli --version | head -n 1)" = "$version"
if readelf -d bin/tarkon-cli | grep NEEDED; then
  echo "ERROR: the server build needs libraries of the system" >&2
  exit 1
fi
test -s legal/LICENSE
test -s legal/RUST_STANDARD_LIBRARY.html
grep -q '^tokio ' legal/NOTICES
if grep -qiE '^(tauri|wry|openssl|native-tls) ' legal/NOTICES; then
  echo "ERROR: the server build contains desktop or TLS libraries" >&2
  exit 1
fi

cd "$out"
sha256sum "$name.tar.gz" > SHA256SUMS-Linux-Server.txt
sha256sum -c SHA256SUMS-Linux-Server.txt
ls -l "$name.tar.gz"
