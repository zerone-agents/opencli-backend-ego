#!/bin/sh
# Build the adjacent pinned checkout and the local provider without activation.
set -eu
exec node "$(dirname "$0")/install.mjs" --local
