#!/usr/bin/env bash
# End-to-end smoke test through the PUBLIC URL. Creates a test conversation, replies as admin, then deletes it
# (and removes its lines from data/new_messages.log and the ntfy retry queue).
cd "$(dirname "$0")/.." || exit 1
U=${1:-$(cat PUBLIC_URL.txt)}; J=$(mktemp); EMAIL="e2e-test-$RANDOM@example.com"
echo "Testing $U"
curl -s -o /tmp/kp_home.html -w "home page:            %{http_code}\n" "$U/"
curl -s -o /tmp/kp_list.html -w "listing page:         %{http_code}\n" "$U/property/pitsmoor-road-one-bed"
IMG=$(grep -oE '/img/pitsmoor-road-one-bed/01\.webp' /tmp/kp_list.html | head -1)
curl -s -o /dev/null -w "listing image:        %{http_code} %{content_type} ($IMG)\n" "$U$IMG"
R=$(curl -s -X POST "$U/api/conversations" -H 'Content-Type: application/json' -d "{\"property\":\"pitsmoor-road-one-bed\",\"name\":\"E2E Test\",\"email\":\"$EMAIL\",\"message\":\"Automated test, please ignore.\"}")
TOK=$(echo "$R" | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
echo "tenant message:       $( [ -n "$TOK" ] && echo created || echo FAILED) (ntfy publish status from server: $(echo "$R" | python3 -c "import sys,json;print(json.load(sys.stdin).get('ntfy'))"))"
curl -s -c "$J" -o /dev/null -w "admin login:          %{http_code} (303 = ok)\n" -X POST "$U/admin/login" --data-urlencode "password=$(cat ADMIN_PASSWORD.txt)"
CID=$(curl -s -b "$J" "$U/api/admin/inbox" | python3 -c "import sys,json;print([c['id'] for c in json.load(sys.stdin)['conversations'] if c['email']=='$EMAIL'][0])")
curl -s -b "$J" -o /dev/null -w "admin reply:          %{http_code}\n" -X POST "$U/api/admin/conversations/$CID/messages" -H 'Content-Type: application/json' -H 'X-Requested-With: kp' -d '{"message":"Automated test reply from landlord."}'
curl -s "$U/api/conversations/$TOK?peek=1" | python3 -c "import sys,json;d=json.load(sys.stdin);print('reply seen by tenant:', any(m['sender']=='landlord' for m in d['messages']))"
curl -s -b "$J" -o /dev/null -w "delete test conv:     %{http_code}\n" -X DELETE -H 'X-Requested-With: kp' "$U/api/admin/conversations/$CID"
curl -s -o /dev/null -w "tenant link after:    %{http_code} (404 = deleted)\n" "$U/chat/$TOK"
curl -s -b "$J" -o /dev/null -X POST "$U/admin/logout"; rm -f "$J"
[ -f data/new_messages.log ] && grep -v "$EMAIL" data/new_messages.log > data/.nm.tmp; mv -f data/.nm.tmp data/new_messages.log 2>/dev/null
[ -f data/ntfy_pending.jsonl ] && grep -v "E2E Test" data/ntfy_pending.jsonl > data/.np.tmp; mv -f data/.np.tmp data/ntfy_pending.jsonl 2>/dev/null; [ -s data/ntfy_pending.jsonl ] || rm -f data/ntfy_pending.jsonl
bash scripts/test-ntfy.sh
