#!/usr/bin/env bash
# Refresh an expired OAuth token using its refresh_token
# Usage: ./refresh-token.sh <account-name>
set -euo pipefail

CLAUDE_MULTI_DIR="${CLAUDE_MULTI_DIR:-$HOME/.claude-power-user}"
CLIENT_ID="9d1c250a-e61b-44d9-88ed-5944d1962f5e"
TOKEN_URL="https://platform.claude.com/v1/oauth/token"

account="${1:?Usage: $0 <account-name>}"
src="$CLAUDE_MULTI_DIR/credentials-$account.json"

if [[ ! -f "$src" ]]; then
    echo "No credentials file: $src"
    exit 1
fi

REFRESH_TOKEN=$(python3 -c "import json; d=json.load(open('$src')); rt=d['claudeAiOauth'].get('refreshToken'); print(rt if rt else '')")
if [[ -z "$REFRESH_TOKEN" ]]; then
    echo "$account uses a long-lived token; no refresh needed"
    exit 0
fi

SCOPES=$(python3 -c "import json; d=json.load(open('$src')); print(' '.join(d['claudeAiOauth'].get('scopes', [])))")

echo "Refreshing token for $account..."
RESPONSE=$(curl -s -X POST "$TOKEN_URL" \
    -H "Content-Type: application/x-www-form-urlencoded" \
    -d "grant_type=refresh_token&refresh_token=${REFRESH_TOKEN}&client_id=${CLIENT_ID}&scope=${SCOPES}")

ACCESS_TOKEN=$(echo "$RESPONSE" | python3 -c "import json,sys; r=json.load(sys.stdin); print(r.get('access_token',''))" 2>/dev/null)

if [[ -z "$ACCESS_TOKEN" ]]; then
    echo "FAILED to refresh:"
    echo "$RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$RESPONSE"
    exit 1
fi

python3 -c "
import json, sys, time

response = json.loads('''$RESPONSE''')
creds = json.load(open('$src'))
oauth = creds['claudeAiOauth']

oauth['accessToken'] = response['access_token']
if 'refresh_token' in response:
    oauth['refreshToken'] = response['refresh_token']
if 'expires_in' in response:
    oauth['expiresAt'] = int(time.time() * 1000) + (response['expires_in'] * 1000)

json.dump(creds, open('$src', 'w'), indent=2)

import datetime
exp = datetime.datetime.fromtimestamp(oauth['expiresAt']/1000).strftime('%Y-%m-%d %H:%M')
print(f'Refreshed: {oauth.get(\"subscriptionType\",\"?\")} plan, expires {exp}')
"
