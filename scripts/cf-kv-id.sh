#!/usr/bin/env bash
# Gibt die ID des KV-Speichers "courtedge-data" aus und legt ihn an, falls es ihn noch nicht gibt.
# Braucht CLOUDFLARE_API_TOKEN und CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
TITLE="courtedge-data"
API="https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces"
AUTH="Authorization: Bearer ${CLOUDFLARE_API_TOKEN}"

ID=$(curl -fsS -H "$AUTH" "${API}?per_page=100" | jq -r --arg t "$TITLE" '.result[] | select(.title==$t) | .id' | head -n1)
if [ -z "$ID" ]; then
  ID=$(curl -fsS -X POST -H "$AUTH" -H "Content-Type: application/json" \
    --data "{\"title\":\"${TITLE}\"}" "$API" | jq -r '.result.id')
fi
if [ -z "$ID" ] || [ "$ID" = "null" ]; then
  echo "KV-Speicher konnte nicht gefunden oder angelegt werden." >&2
  exit 1
fi
echo "$ID"
