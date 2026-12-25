#!/usr/bin/env bash
# Every worktree of this clone shares one folder of Dynamo level previews (run by `npm ci` through `prepare`).
# A set is a few minutes of software WebGL on every core, and its folder is named by a hash of everything that draws it,
# so two checkouts only meet in a folder when they would draw the same pictures. Files land there by rename.
# CI keeps a plain folder (its cache action saves that path), and so does a checkout that already has pictures of its own.
set -euo pipefail
[ -z "${CI:-}" ] || exit 0
cd "$(git rev-parse --show-toplevel)"
link=.cache/td-previews
shared=$(realpath -m "$(git rev-parse --git-common-dir)")/wattcade-cache/td-previews
mkdir -p "$shared" .cache
[ -L "$link" ] || rmdir "$link" 2>/dev/null || true # an empty folder makes way
[ -e "$link" ] || ln -sfn "$shared" "$link"
