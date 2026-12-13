#!/bin/bash
set -e

PLATFORM="${1:-darwin/arm64}"
APP_NAME="Go DB Plus"
BIN_DIR="build/bin"
DMG_PATH="${BIN_DIR}/${APP_NAME}.dmg"
STAGING_DIR="build/dmg_staging"

echo "==> Building ${APP_NAME} for ${PLATFORM} via Wails..."
~/go/bin/wails build -platform "${PLATFORM}"

echo "==> Preparing DMG staging layout..."
rm -rf "${STAGING_DIR}" "${DMG_PATH}"
mkdir -p "${STAGING_DIR}"

cp -R "${BIN_DIR}/${APP_NAME}.app" "${STAGING_DIR}/"
ln -s /Applications "${STAGING_DIR}/Applications"

echo "==> Creating DMG installer..."
hdiutil create -volname "${APP_NAME}" -srcfolder "${STAGING_DIR}" -ov -format UDZO "${DMG_PATH}"

rm -rf "${STAGING_DIR}"

echo ""
echo "✅ DMG installer ready at: ${DMG_PATH}"
