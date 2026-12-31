#!/usr/bin/env bash
set -euo pipefail

cd "$RUNNER_TEMP"
archive=nvim-linux-x86_64.tar.gz
curl -fsSL --retry 3 -o "$archive" "https://github.com/neovim/neovim/releases/download/v0.11.5/$archive"
echo "b2f91117be5b5ea39edd7297156dc2a4a8df4add6c95a90809a8df19e7ab6f52  $archive" | sha256sum --check
tar -xzf "$archive"
echo "$RUNNER_TEMP/nvim-linux-x86_64/bin" >> "$GITHUB_PATH"
