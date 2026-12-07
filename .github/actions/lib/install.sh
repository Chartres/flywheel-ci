#!/usr/bin/env bash
# Downloads one pinned scanner release, checks its SHA-256 against the value below, unpacks it
# into $RUNNER_TEMP/flywheel-tools and prints the binary's path. A mismatch stops the step.
# Pins: release binaries only, no setup-* actions (the Trivy action's tags were hijacked in
# March 2026). To bump a tool, change its version and both hashes; Trivy hashes come from its
# sigstore-signed checksums file, zizmor's and uv's from their GitHub attestations (README).
set -euo pipefail
tool=$1

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) plat=linux-x64 ;;
  Darwin-arm64) plat=darwin-arm64 ;;
  *) echo "::error::$tool: no pinned build for $(uname -s)-$(uname -m)"; exit 1 ;;
esac

case "$tool-$plat" in
  gitleaks-linux-x64)
    url=https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz
    sha=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  gitleaks-darwin-arm64)
    url=https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_darwin_arm64.tar.gz
    sha=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 ;;
  trivy-linux-x64)
    url=https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz
    sha=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 ;;
  trivy-darwin-arm64)
    url=https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_macOS-ARM64.tar.gz
    sha=83a0ed9b360e31c07b9bdfed3dadea01136f83fbe3b7f6f57112b2aa033783c5 ;;
  zizmor-linux-x64)
    url=https://github.com/zizmorcore/zizmor/releases/download/v1.33.1/zizmor-x86_64-unknown-linux-gnu.tar.gz
    sha=3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43 ;;
  zizmor-darwin-arm64)
    url=https://github.com/zizmorcore/zizmor/releases/download/v1.33.1/zizmor-aarch64-apple-darwin.tar.gz
    sha=68516d45723aac36e9c87c47d56e8418009fcb919c6ceb44514d85b9d0c1c011 ;;
  uv-linux-x64)
    url=https://github.com/astral-sh/uv/releases/download/0.13.13/uv-x86_64-unknown-linux-gnu.tar.gz
    sha=f5721ccf97321af0b405ca7d615a830a332848e3dfb293bcd93e95c829ab37a9 ;;
  uv-darwin-arm64)
    url=https://github.com/astral-sh/uv/releases/download/0.13.13/uv-aarch64-apple-darwin.tar.gz
    sha=9e859ab62a9ad9a37ad8f33bb6982fd1529f1d6cd166355b77eb30fec703a5e5 ;;
  axe-core-*) # platform-independent npm tarball; unpacks to package/axe.min.js
    url=https://registry.npmjs.org/axe-core/-/axe-core-4.14.1.tgz
    sha=e6b0ce02b84d892e2e33e403485e7f3d6c29e2be6df65daf44d89ba564139745 ;;
  *) echo "::error::install.sh: unknown tool $tool"; exit 1 ;;
esac

dir="${RUNNER_TEMP:?}/flywheel-tools/$tool"
mkdir -p "$dir"
archive="$dir/${url##*/}"
curl -fsSL --retry 3 -o "$archive" "$url"
if command -v sha256sum >/dev/null; then got=$(sha256sum "$archive"); else got=$(shasum -a 256 "$archive"); fi
got=${got%% *}
if [ "$got" != "$sha" ]; then
  echo "::error::$tool: SHA-256 mismatch for ${url##*/} (expected $sha, got $got)"
  exit 1
fi
tar -xzf "$archive" -C "$dir"
rm -f "$archive"
case "$tool" in
  axe-core) echo "$dir/package/axe.min.js" ;;
  uv) echo "$dir/${url##*/}" | sed 's/\.tar\.gz$/\/uv/' ;;
  *) echo "$dir/$tool" ;;
esac
