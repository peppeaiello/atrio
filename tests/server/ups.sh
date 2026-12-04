#!/bin/bash
# A UPS through NUT in atrio-alerts: its state goes to ups.json for the hardware panel; going on
# battery, a low battery and the power coming back send one alert each; whether upsmon will shut
# the machine down is read from its settings; without NUT there is only a note.
. "$(dirname "$0")/lib.sh"
sandbox
alerts() { bash "$SCRIPTS/atrio-alerts" "$@" >/dev/null 2>&1; }
json="$ATRIO_STATE/ups.json"
conf() {
	printf 'ENABLED=1\nSERVICE=ntfy\nURL=https://ntfy.example\nTOPIC=t\nDISK=0\nHEALTH=0\nTEMP=0\nAPPS=0\nAPP_UPDATES=0\nUPDATES=0\nAPP_DOWN=0\nOS_UPDATES=0\nUPS=%s\n%s' "$1" "${2:-}" > "$ATRIO_STATE/alerts.conf"
}
sent() { awk -v p="$1" 'index($0, p) { n++ } END { print n + 0 }' "$FAKE_DOCKER/sent.log" 2>/dev/null || echo 0; }
get() { python3 -c 'import json, sys; d = json.load(open(sys.argv[1])); print(eval(sys.argv[2]))' "$json" "$1"; }
# ups STATUS [CHARGE]: what NUT reports for the UPS "eaton"
ups() {
	mkdir -p "$FAKE_DOCKER/ups"
	printf 'battery.charge: %s\nbattery.runtime: 1830\ndevice.mfr: EATON\ndevice.model: Ellipse ECO 650\nups.load: 23\nups.status: %s\n' "${2:-100}" "$1" > "$FAKE_DOCKER/ups/eaton"
}
conf 1

ATRIO_UPSC=/nonexistent/upsc alerts
check "without NUT there is only a note" is "$(get 'd["nut"]')" missing
check "and no UPS" is "$(get 'len(d["upses"])')" 0
alerts
check "NUT installed but upsd not answering" is "$(get 'd["nut"]')" unreachable
mkdir -p "$FAKE_DOCKER/ups"
alerts
check "NUT with no UPS set up" is "$(get 'd["nut"]')" none

ups "OL CHRG"
alerts
check "a UPS on mains" is "$(get 'd["upses"][0]["state"]')" online
check "with its model" is "$(get 'd["upses"][0]["model"]')" "Ellipse ECO 650"
check "charge, runtime and load" is "$(get 'd["upses"][0]["charge"] + "," + d["upses"][0]["runtime"] + "," + d["upses"][0]["load"]')" "100,1830,23"
check "the first look sends nothing" test ! -s "$FAKE_DOCKER/sent.log"
check "the panel can read it" is "$(stat -c %a "$json")" 644

ups "OB DISCHRG" 96
alerts
alerts
check "on battery is sent once" is "$(sent "is running on battery: the power is out. Charge: 96%.")" 1
check "and logged" has "$ATRIO_STATE/activity.log" "ups	error		battery Ellipse ECO 650"
ups "OB DISCHRG LB" 18
alerts
alerts
check "a low battery is sent once" is "$(sent "is almost out of battery (18%)")" 1
ups "OB DISCHRG" 21
alerts
check "a low battery that recovers a little does not say on battery again" is "$(sent "is running on battery")" 1
# Back on mains after a long cut, still charging a low battery: on mains, not about to shut down
ups "OL CHRG LB" 25
alerts
alerts
check "a low battery on mains is online" is "$(get 'd["upses"][0]["state"]')" online
check "the power back is sent once" is "$(sent "is back on mains power")" 1
check "a low battery is not sent again" is "$(sent "is almost out of battery")" 1
check "and logged" has "$ATRIO_STATE/activity.log" "ups	ok		online Ellipse ECO 650"

# A reading that says nothing changes nothing
ups "" 25
alerts
check "an empty status is unknown" is "$(get 'd["upses"][0]["state"]')" unknown
ups "OL" 25
alerts
check "and sends nothing when it comes back" is "$(sent "is back on mains power")" 1

# A power cut in quiet hours is sent at once
conf 1 "QUIET=1
QUIET_FROM=$(date -d '-1 hour' +%H:%M)
QUIET_TO=$(date -d '+1 hour' +%H:%M)
"
ups "OB" 90
alerts
check "on battery is urgent, also in quiet hours" is "$(sent "is running on battery")" 2
ups "OL" 90
alerts
check "the power back waits for the end of quiet hours" has "$ATRIO_STATE/alerts-queue" "is back on mains power"

# The category muted: nothing sent, the state still followed
rm -f "$ATRIO_STATE/alerts-queue"
conf 0
ups "OB" 80
alerts
check "muted, on battery is not sent" is "$(sent "is running on battery")" 2
check "but the panel shows it" is "$(get 'd["upses"][0]["state"]')" battery
conf 1
alerts
check "nor once unmuted while still on battery" is "$(sent "is running on battery")" 2

# Whether upsmon shuts the machine down
check "without upsmon settings it does not" is "$(get 'd["shutdown"]')" no
mkdir -p "$SB/nut"
printf 'MODE=standalone\n' > "$SB/nut/nut.conf"
printf '# MONITOR myups@localhost 1 upsmon pass primary\nSHUTDOWNCMD "/sbin/shutdown -h +0"\n' > "$SB/nut/upsmon.conf"
alerts
check "a MONITOR line commented out does not count" is "$(get 'd["shutdown"]')" no
printf '  MONITOR eaton@localhost 1 upsmon secret primary\n' >> "$SB/nut/upsmon.conf"
alerts
check "upsmon watching the UPS shuts it down" is "$(get 'd["shutdown"]')" yes
printf 'MODE="none"\n' > "$SB/nut/nut.conf"
alerts
check "not with NUT turned off" is "$(get 'd["shutdown"]')" no
check "Atrio never shuts anything down" lacks "$FAKE_DOCKER/calls.log" "shutdown"

# Alerts off: the panel is still up to date
printf 'ENABLED=0\n' > "$ATRIO_STATE/alerts.conf"
ups "OL" 100
alerts
check "with alerts off the panel is up to date" is "$(get 'd["upses"][0]["state"]')" online
check "and nothing is sent" is "$(sent "is back on mains power")" 1

# NUT writes the two flags next to each other when it says nothing else: "OB LB"
rm -f "$ATRIO_STATE/alerts-queue"
conf 1
ups "OL" 100
alerts
low_before=$(sent "is almost out of battery")
ups "OB LB" 7
alerts
check "OB LB with nothing between is a low battery" is "$(get 'd["upses"][0]["state"]')" low
check "and is sent as such" is "$(sent "is almost out of battery")" $((low_before + 1))
finish
