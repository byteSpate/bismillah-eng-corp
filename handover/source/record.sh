#!/bin/sh
# Films one app: sh handover/source/record.sh inventory|engineering   (about 7 minutes)
# Lends the film script to the app's Playwright setup, which starts the app with an empty in-memory database.
app=$1
cd "$(dirname "$0")/../.." || exit 1
e2e="$PWD/$app/client/e2e"
trap 'rm -f "$e2e/zz-demo.spec.ts" "$e2e/kit.ts"' EXIT
cp handover/source/kit.ts "$e2e/kit.ts" && cp "handover/source/$app.demo.ts" "$e2e/zz-demo.spec.ts" || exit 1
cd "$app/client" && pnpm exec playwright test zz-demo --reporter=line --trace=off
