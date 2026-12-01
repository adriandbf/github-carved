#!/usr/bin/env bash
# Releases the Action at the version in packages/action/package.json, once:
# tags vX.Y.Z, creates a GitHub release from that version's changelog section, and
# moves the vX major tag that users pin to. Does nothing if vX.Y.Z already exists.
set -euo pipefail

version=$(node -p "require('./packages/action/package.json').version")
tag="v${version}"
major="v${version%%.*}"

if [ "${version}" = "0.0.0" ]; then
  echo "The Action has not been versioned yet; nothing to release."
  exit 0
fi
if git ls-remote --exit-code --tags origin "refs/tags/${tag}" >/dev/null; then
  echo "${tag} is already released."
  exit 0
fi

notes=$(awk -v heading="## ${version}" '
  $0 == heading { found = 1; next }
  found && /^## / { exit }
  found { print }
' packages/action/CHANGELOG.md)

git tag "${tag}"
git push origin "${tag}"
gh release create "${tag}" --title "${tag}" --notes "${notes:-Release ${tag}}"
git tag --force "${major}" "${tag}"
git push --force origin "refs/tags/${major}"
echo "Released ${tag} and moved ${major}."
