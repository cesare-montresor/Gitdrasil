#!/usr/bin/env bash
set -euo pipefail

# Build and stage native Gitdrasil desktop installers for the current host OS
# Output directory: dist-releases/

OUT_DIR="dist-releases"
mkdir -p "$OUT_DIR"

OS_NAME="$(uname -s)"
ARCH_RAW="$(uname -m)"
case "$ARCH_RAW" in
  x86_64|amd64) ARCH="x64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) ARCH="$ARCH_RAW" ;;
esac

echo "[Gitdrasil] Installing dependencies & building web bundle..."
npm install
npm run build

if [ "$OS_NAME" = "Darwin" ]; then
  echo "[Gitdrasil] Building macOS Universal (.dmg + .app)..."
  npx @tauri-apps/cli build --target universal-apple-darwin --bundles dmg,app
  BUNDLE_DIR="src-tauri/target/universal-apple-darwin/release/bundle"
  cp "$BUNDLE_DIR/dmg/"*.dmg "$OUT_DIR/Gitdrasil-macos-universal.dmg" 2>/dev/null || true
elif [ "$OS_NAME" = "Linux" ]; then
  echo "[Gitdrasil] Building Linux $ARCH (.deb + .rpm + .AppImage + .flatpak)..."
  npx @tauri-apps/cli build --bundles deb,rpm,appimage
  BUNDLE_DIR="src-tauri/target/release/bundle"
  cp "$BUNDLE_DIR/deb/"*.deb "$OUT_DIR/Gitdrasil-linux-${ARCH}.deb" 2>/dev/null || true
  cp "$BUNDLE_DIR/rpm/"*.rpm "$OUT_DIR/Gitdrasil-linux-${ARCH}.rpm" 2>/dev/null || true
  cp "$BUNDLE_DIR/appimage/"*.AppImage "$OUT_DIR/Gitdrasil-linux-${ARCH}.AppImage" 2>/dev/null || true
  chmod +x "$OUT_DIR/Gitdrasil-linux-${ARCH}.AppImage" 2>/dev/null || true

  if command -v flatpak-builder >/dev/null 2>&1 && command -v flatpak >/dev/null 2>&1; then
    echo "[Gitdrasil] Bundling Linux $ARCH Flatpak (.flatpak)..."
    flatpak-builder --user --force-clean --repo=flatpak-repo flatpak-build flatpak/dev.gitdrasil.app.yml
    flatpak build-bundle flatpak-repo "$OUT_DIR/Gitdrasil-linux-${ARCH}.flatpak" dev.gitdrasil.app
  else
    echo "[Gitdrasil] Skipping .flatpak bundle (install flatpak and flatpak-builder to enable)."
  fi
else
  echo "[Gitdrasil] On Windows, run: npm run tauri:build:win"
  exit 0
fi

if [ -d "vscode-extension" ]; then
  echo "[Gitdrasil] Packaging VS Code extension (.vsix)..."
  (cd vscode-extension && npm install && npm run build && npx @vscode/vsce package --allow-missing-repository --out "../$OUT_DIR/gitdrasil-vscode.vsix") || true
fi

(cd "$OUT_DIR" && sha256sum * > SHA256SUMS.txt 2>/dev/null || shasum -a 256 * > SHA256SUMS.txt)
echo "[Gitdrasil] Staged release files in $OUT_DIR/:"
ls -lh "$OUT_DIR"
