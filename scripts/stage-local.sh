#!/bin/sh
# Stage an isolated pair of tarballs. Activation is a separate, reversible step.
set -eu
cd "$(dirname "$0")/.."
host=../OpenCLI
rev=$(git -C "$host" rev-parse HEAD)
test "$rev" = 17a47b99e53f8fddb535183b03fae81252b0695a || { echo "Expected OpenCLI #3052 at 17a47b9" >&2; exit 1; }
git -C "$host" diff --quiet HEAD
test ! -f "$host/src/browser/ego.ts"
(cd "$host" && npm run build) >&2
npm run typecheck >&2
npm run build >&2
base="$HOME/.local/share/opencli-ego"
mkdir -p "$base"
release=$(mktemp -d "$base/v1-17a47b9-XXXXXX")
hostPkg=$(cd "$host" && npm pack --silent --ignore-scripts --pack-destination "$release")
backendPkg=$(npm pack --silent --ignore-scripts --pack-destination "$release")
modules="$release/node_modules"
cli="$modules/@jackwener/opencli"
backend="$modules/opencli-backend-ego"
mkdir -p "$cli" "$backend"
tar -xzf "$release/$hostPkg" -C "$cli" --strip-components=1
tar -xzf "$release/$backendPkg" -C "$backend" --strip-components=1
cp "$host/package-lock.json" "$cli/"
(cd "$cli" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline) >&2
test ! -f "$cli/dist/src/browser/ego.js"
ln -s "$(command -v node)" "$release/node"
ln -s "$(command -v ego-browser)" "$release/ego-browser"
cat > "$release/opencli" <<'LAUNCH'
#!/bin/sh
set -eu
base=$(dirname "$(realpath "$0")")
export OPENCLI_BACKEND_MODULE="$base/node_modules/opencli-backend-ego/dist/ego.js"
export OPENCLI_EGO_BROWSER="$base/ego-browser"
exec "$base/node" "$base/node_modules/@jackwener/opencli/dist/src/main.js" "$@"
LAUNCH
chmod +x "$release/opencli"
(cd "$release" && ./node --input-type=module -e 'import Backend from "opencli-backend-ego"; if (Backend.apiVersion !== 1) throw Error("Expected v1")')
"$release/opencli" doctor --strict >&2
echo "$release/opencli"
