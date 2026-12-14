#!/bin/bash
set -e

VERSION="$1"
if [[ -z "$VERSION" ]]; then
  echo "Usage: ./release.sh v1.6.1"
  exit 1
fi

if [[ ! "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Error: Version must match semver format vX.Y.Z (e.g. v1.6.1)"
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Error: Working tree is not clean. Commit or stash changes first."
  exit 1
fi

if git rev-parse "$VERSION" >/dev/null 2>&1; then
  echo "Error: Tag $VERSION already exists locally."
  exit 1
fi

echo "==> Running Go unit tests..."
go test -count=1 ./internal/...

echo "==> Building frontend..."
(cd frontend && npm run build)

echo "==> Creating annotated tag ${VERSION}..."
git tag -a "${VERSION}" -m "Release ${VERSION}"

echo "==> Pushing main and tag ${VERSION} to origin..."
git push origin main
git push origin "${VERSION}"

echo ""
echo "✅ Tag ${VERSION} pushed! GitHub Actions will build and publish the release."
