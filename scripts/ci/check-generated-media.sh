#!/usr/bin/env bash
# Catch a force-add or a new ignore rule that left generated media in the index.
set -eu
cd "$(git rev-parse --show-toplevel)"
tracked=$(git ls-files --cached --ignored --exclude-per-directory=.gitignore -- \
  '*.webp' '*.png' '*.jpg' '*.jpeg' '*.avif' '*.gif' '*.mp4' '*.webm' '*.mov' '*.mp3' '*.ogg' '*.wav' '*.glb')
if [[ -n "$tracked" ]]; then
  printf 'Generated media is still tracked. Remove the listed outputs from the Git index:\n%s\n' "$tracked" >&2
  exit 1
fi
