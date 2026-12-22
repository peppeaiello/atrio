#!/bin/bash
# App health in atrio-alerts: an app that keeps restarting, stopped on its own, is not healthy or
# whose page does not answer is shown on its tile and reported, twice in a row before it counts.
. "$(dirname "$0")/lib.sh"
sandbox
alerts() { bash "$SCRIPTS/atrio-alerts" >/dev/null 2>&1; }
health() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["apps"][sys.argv[2]]["state"])' "$ATRIO_STATE/health.json" "$1"; }
printf 'x-casaos:\n    main: web\n    port_map: "8080"\n' >> "$ATRIO_APPS/web/docker-compose.yml"
# The compose file has its x-casaos block already: keep only the last one
python3 - "$ATRIO_APPS/web/docker-compose.yml" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
head, _, tail = text.partition('x-casaos:\n    main: web\n')
open(path, 'w').write(head + tail)
PY
docker_state "state['pages'] = {'8080': '401'}; state['containers'][0]['ports'] = ['8080', '8080']"
printf 'ENABLED=1\nSERVICE=ntfy\nURL=https://ntfy.example\nTOPIC=t\nDISK=0\nHEALTH=0\nTEMP=0\nAPPS=0\nAPP_UPDATES=0\nUPDATES=0\n' > "$ATRIO_STATE/alerts.conf"

alerts
check "a running app whose page answers, even 401, is fine" is "$(health web)" ok

docker_state "state['pages'] = {}"
alerts
check "one check with no answer is not enough" is "$(health web)" ok
alerts
check "two in a row: its page does not answer" is "$(health web)" no-answer
check "an alert is sent" has "$FAKE_DOCKER/sent.log" "web is running but its page does not answer."
check "and it is in the activity log" has "$ATRIO_STATE/activity.log" "app-down	error	web	no-answer"
alerts
check "the alert is not sent again" is "$(grep -c "does not answer" "$FAKE_DOCKER/sent.log")" 1

docker_state "state['pages'] = {'8080': '200'}"
alerts
check "once it answers again it is fine" is "$(health web)" ok
check "and that is said too" has "$FAKE_DOCKER/sent.log" "web is working again."
check "and logged" has "$ATRIO_STATE/activity.log" "app-up	ok	web"

docker_state "state['containers'][0].update(state='restarting')"
alerts; alerts
check "a container that keeps restarting" is "$(health web)" restarting
docker_state "state['containers'][0].update(state='running', restarts=10)"
alerts
docker_state "state['containers'][0].update(restarts=14)"
alerts; docker_state "state['containers'][0].update(restarts=18)"; alerts
check "also when it restarts again and again between checks" is "$(health web)" restarting

docker_state "state['containers'][0].update(state='exited', exit=1)"
alerts; alerts
check "an app that stopped on its own" is "$(health web)" crashed
check "with its exit code" has "$FAKE_DOCKER/sent.log" "web stopped on its own (exit code 1)."

for code in 143 137 130; do
	docker_state "state['containers'][0].update(state='exited', exit=1)"
	alerts; alerts
	: > "$FAKE_DOCKER/sent.log"
	docker_state "state['containers'][0].update(state='exited', exit=$code)"
	alerts; alerts
	check "an app stopped by someone is not a problem ($code)" is "$(health web)" stopped
	check "and is not said to be working again ($code)" test ! -s "$FAKE_DOCKER/sent.log"
done
docker_state "state['containers'][0].update(state='running', health='unhealthy')"
alerts; alerts
check "an app whose own health check fails" is "$(health web)" unhealthy

# No checks while atrio-backup has stopped apps on purpose
docker_state "state['containers'][0].update(health='healthy', state='exited', exit=1)"
cp "$ATRIO_STATE/health.json" "$SB/before.json"
( exec 9>"$ATRIO_STATE/backup.lock"; flock 9; sleep 4 ) &
sleep 1
alerts; alerts
wait
check "nothing changes while a backup or an update runs" cmp -s "$SB/before.json" "$ATRIO_STATE/health.json"

# With alerts off, the tiles still know, and nothing is sent
sed -i 's/^ENABLED=1/ENABLED=0/' "$ATRIO_STATE/alerts.conf"
: > "$FAKE_DOCKER/sent.log"
alerts; alerts
check "with alerts off the state is still kept" is "$(health web)" crashed
check "and nothing is sent" test ! -s "$FAKE_DOCKER/sent.log"

# The dot of one app's name must not stand for any character of another's
add_app a.b nginx:1.0 sha256:aaaa
add_app aXb nginx:1.0 sha256:aaaa
docker_state "[c.update(state='exited', exit=1) for c in state['containers'] if c['project'] == 'aXb']"
alerts; alerts
check "an app with a dot in its name keeps its own state" is "$(health a.b)" ok
check "and the app with a similar name keeps its own" is "$(health aXb)" crashed
check "each has its own memory" is "$(grep -cE '^app_state_a(\.|X)b=' "$ATRIO_STATE/alerts-memory")" 2
# An app with no web page whose x-casaos block still names a port (issue #17): nothing publishes it,
# so its page is not tried and it is not reported as not answering
add_app tv ghcr.io/tv:1.0 sha256:tttt
printf '    port_map: "9090"\n' >> "$ATRIO_APPS/tv/docker-compose.yml"
alerts; alerts
check "an app whose web port nobody publishes is fine" is "$(health tv)" ok
check "its page is not even tried" lacks "$FAKE_DOCKER/calls.log" "127.0.0.1:9090"
check "while the page of an app that publishes its port is" has "$FAKE_DOCKER/calls.log" "127.0.0.1:8080"
docker_state "[c.update(mode='host') for c in state['containers'] if c['project'] == 'tv']"
alerts; alerts
check "on the host's network its page is tried, and not answering is reported" is "$(health tv)" no-answer
docker_state "[c.update(mode='bridge') for c in state['containers'] if c['project'] == 'tv']"
alerts
check "back on its own network it is fine again" is "$(health tv)" ok
add_app vpn ghcr.io/vpn:1.0 sha256:vvvv
docker_state "[c.update(ports=['9090']) for c in state['containers'] if c['project'] == 'vpn']"
alerts; alerts
check "a port published by another container, such as a VPN the app goes through, is tried" is "$(health tv)" no-answer
docker_state "[c.update(ports=[]) for c in state['containers'] if c['project'] == 'vpn']"
alerts
touch "$FAKE_DOCKER/inspect-fails"
alerts; alerts
check "when the ports cannot be read, every page is tried as before" is "$(health tv)" no-answer
rm "$FAKE_DOCKER/inspect-fails"
finish
