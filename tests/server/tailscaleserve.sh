#!/bin/bash
# Apps in HTTPS through Tailscale Serve: one port each from 8443 up, only with HTTPS on in the tailnet,
# only Atrio's own entries changed, and gone when the app is uninstalled.
. "$(dirname "$0")/lib.sh"
sandbox
TS="$FAKE_DOCKER/tailscale.json"
page() { python3 -c 'import json, sys; d = json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$ATRIO_STATE/tailscale.json" "$1"; }
config() { python3 -c 'import json, sys; d = json.load(open(sys.argv[1])).get("serve") or {}; print(eval(sys.argv[2]))' "$TS" "$1"; }
share() { request ACTION=tailscale "APP=$1" OP=serve-on "PORT=$2" ${3:+"SCHEME=$3"}; }
unshare() { request ACTION=tailscale "APP=$1" OP=serve-off; }
add_app vault vaultwarden/server:1.0 sha256:bbbb
docker_state "state['pages'] = {'8080': '200', '8081': '200'}"

printf '{"backend":"Stopped","auth":""}\n' > "$TS"
share web 8080
check "not connected: nothing is shared" is "$STATE_ $MESSAGE" "error Tailscale is not connected"
printf '{"backend":"Running","auth":""}\n' > "$TS"
share web 8080
check "without HTTPS in the tailnet it says so" is "$STATE_ $MESSAGE" "error HTTPS is not turned on in your tailnet"
printf '{"backend":"Running","auth":"","https":true}\n' > "$TS"
share web 9999
check "an app that does not answer is not shared" is "$STATE_ $MESSAGE" "error The app does not answer on its port: start it and try again"

share web 8080
check "an app is shared" is "$STATE_" done
check "on 8443" is "$(config 'd["Web"]["atrio-demo.tail0000.ts.net:8443"]["Handlers"]["/"]["Proxy"]')" "http://127.0.0.1:8080"
check "in the background, so it stays after a restart" has "$FAKE_DOCKER/calls.log" "tailscale serve --bg --https=8443 http://127.0.0.1:8080"
check "never on the internet" lacks "$FAKE_DOCKER/calls.log" "funnel"
check "the page sees it" is "$(page 'd["serve"]')" "[{'app': 'web', 'port': 8443, 'target': 'http://127.0.0.1:8080', 'active': True}]"
check "it is logged with its port" has "$ATRIO_STATE/activity.log" "tailscale	ok	web	serve-on 8443"

# The user's own Serve entry on 8444, and something else listening on 8445
python3 - "$TS" <<'PY'
import json, sys
s = json.load(open(sys.argv[1]))
s['serve']['TCP']['8444'] = {'HTTPS': True}
s['serve']['Web']['atrio-demo.tail0000.ts.net:8444'] = {'Handlers': {'/': {'Proxy': 'http://127.0.0.1:3000'}}}
json.dump(s, open(sys.argv[1], 'w'))
PY
echo "LISTEN 0 4096 0.0.0.0:8445 0.0.0.0:*" > "$FAKE_DOCKER/listening"
share vault 8081 https
check "a second app gets the next free port" is "$STATE_ $(page '[e["port"] for e in d["serve"]]')" "done [8443, 8446]"
check "an app in https is reached without checking its certificate" is "$(config 'd["Web"]["atrio-demo.tail0000.ts.net:8446"]["Handlers"]["/"]["Proxy"]')" "https+insecure://127.0.0.1:8081"
share web 8080
check "sharing again keeps the same address" is "$(page '[e["port"] for e in d["serve"] if e["app"] == "web"]')" "[8443]"

# The app's port changes: the same address, to the new port
docker_state "state['pages']['8090'] = '200'"
share web 8090
check "a new port of the app: same address" is "$(config 'd["Web"]["atrio-demo.tail0000.ts.net:8443"]["Handlers"]["/"]["Proxy"]')" "http://127.0.0.1:8090"

# Removed by hand with tailscale serve: shown as no longer active
python3 - "$TS" <<'PY'
import json, sys
s = json.load(open(sys.argv[1]))
del s['serve']['TCP']['8446']; del s['serve']['Web']['atrio-demo.tail0000.ts.net:8446']
json.dump(s, open(sys.argv[1], 'w'))
PY
request ACTION=tailscale APP=atrio OP=status
check "an entry removed by hand shows as off" is "$(page '[e["active"] for e in d["serve"] if e["app"] == "vault"]')" "[False]"

unshare web
check "an app stops being shared" is "$STATE_ $(config 'sorted(d["TCP"])')" "done ['8444']"
check "the user's own entry stays" is "$(config 'd["Web"]["atrio-demo.tail0000.ts.net:8444"]["Handlers"]["/"]["Proxy"]')" "http://127.0.0.1:3000"
unshare vault
check "one removed by hand is only forgotten" is "$STATE_ $(page 'd["serve"]') $(config 'sorted(d["TCP"])')" "done [] ['8444']"
check "without touching the user's port" lacks "$FAKE_DOCKER/calls.log" "serve --https=8444 off"

# Uninstalled: no longer shared
share vault 8081
rm -rf "$ATRIO_APPS/vault"
bash "$SCRIPTS/atrio-backup" --scheduled >/dev/null 2>&1
check "an uninstalled app stops being shared" is "$(config 'sorted(d["TCP"])')" "['8444']"
check "and is forgotten" test ! -s "$ATRIO_STATE/tailscale-serve"

# Atrio itself uninstalled: its shares go, the user's own stay
uninstall_atrio() {
	rm -rf "$SB/root"
	mkdir -p "$SB/root/var/lib/casaos/www" "$SB/root/etc/systemd/system"
	cp -a "$ATRIO_STATE" "$SB/root/var/lib/casaos/atrio"
	mkdir -p "$SB/root/var/lib/casaos/atrio/casaos-ui-original"
	echo CasaOS > "$SB/root/var/lib/casaos/atrio/casaos-ui-original/index.html"
	ATRIO_ROOT="$SB/root" bash "$SCRIPTS/uninstall.sh" > "$SB/uninstall.log" 2>&1
}
share web 8080
# One of Atrio's list whose port the user has since given to something else
echo "old 8444 http://127.0.0.1:8099" >> "$ATRIO_STATE/tailscale-serve"
touch "$FAKE_DOCKER/ts-serve-fails"
uninstall_atrio
check "uninstalling goes on when Tailscale refuses" has "$SB/root/var/lib/casaos/www/index.html" CasaOS
check "and says how to stop the share by hand" has "$SB/uninstall.log" "sudo tailscale serve --https=8443 off"
rm "$FAKE_DOCKER/ts-serve-fails"
uninstall_atrio
check "uninstalling Atrio stops its shares, not the user's own" is "$(config 'sorted(d["TCP"])')" "['8444']"
check "and finishes" has "$SB/uninstall.log" "CasaOS UI restored"
unshare web
unshare old

# Failures and bad requests
touch "$FAKE_DOCKER/ts-serve-fails"
share web 8080
check "Tailscale refusing says so" is "$STATE_ $MESSAGE" "error Tailscale did not share the app"
rm "$FAKE_DOCKER/ts-serve-fails"
request ACTION=tailscale APP=web OP=serve-on PORT=99999
check "a port must be a port" is "$STATE_ $MESSAGE" "error Unknown request"
request ACTION=tailscale APP=atrio OP=serve-on PORT=8080
check "Atrio itself is not an app to share" is "$STATE_ $MESSAGE" "error Unknown request"
finish
