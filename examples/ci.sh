#!/bin/sh
# The CI owner provisions a trusted Berm copy and a clean integration checkout.
set -eu
: "${BERM_DIR:?set BERM_DIR to a trusted absolute installation path}"
: "${BERM_STATE:?set BERM_STATE to a fresh directory outside the checkout}"
node "$BERM_DIR/berm.mjs" run lock-sync --state "$BERM_STATE" --repo "$PWD" --config "$BERM_DIR/examples/lock.json"
