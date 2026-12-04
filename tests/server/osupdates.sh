#!/bin/bash
# Operating system updates in atrio-alerts: what apt already knows is counted (security updates
# apart) without refreshing or installing anything, the age of the package lists and a restart
# needed are shown, and a restart or security updates left waiting send one alert each.
. "$(dirname "$0")/lib.sh"
sandbox
alerts() { bash "$SCRIPTS/atrio-alerts" "$@" >/dev/null 2>&1; }
json="$ATRIO_STATE/os-updates.json"
memory="$ATRIO_STATE/alerts-memory"
# conf OS_UPDATES: the settings, with every other check off
conf() {
	printf 'ENABLED=1\nSERVICE=ntfy\nURL=https://ntfy.example\nTOPIC=t\nDISK=0\nHEALTH=0\nTEMP=0\nAPPS=0\nAPP_UPDATES=0\nUPDATES=0\nAPP_DOWN=0\nUPS=0\nOS_UPDATES=%s\n' "$1" > "$ATRIO_STATE/alerts.conf"
}
sent() { awk -v p="$1" 'index($0, p) { n++ } END { print n + 0 }' "$FAKE_DOCKER/sent.log" 2>/dev/null || echo 0; }
field() { python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$json" "$1"; }
# The next run counts the packages again (otherwise once an hour)
recount() { sed -i '/^os_checked=/d' "$memory"; }

mkdir -p "$SB/apt/periodic" "$SB/apt/lists" "$SB/run"
touch "$SB/dpkg-status"
cat > "$FAKE_DOCKER/apt-upgradable" <<'APT'
openssl/noble-updates,noble-security 3.0.13-0ubuntu3.5 amd64 [upgradable from: 3.0.13-0ubuntu3.4]
libssl3t64/noble-updates,noble-security 3.0.13-0ubuntu3.5 amd64 [upgradable from: 3.0.13-0ubuntu3.4]
curl/stable-security 7.88.1-10+deb12u8 amd64 [upgradable from: 7.88.1-10+deb12u7]
distro-info/noble-updates 1.7ubuntu0.1 amd64 [upgradable from: 1.7build1]
WARNING: apt does not have a stable CLI interface. Use with caution in scripts.
APT
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "0";\n' > "$FAKE_DOCKER/apt-config"
touch -d '3 days ago' "$SB/apt/periodic/update-success-stamp"
conf 1
alerts
check "the updates are counted" is "$(field upgradable)" 4
check "the security ones apart, Ubuntu's and Debian's" is "$(field security)" 3
check "with their names" is "$(field security_pkgs)" "openssl,libssl3t64,curl"
check "apt is supported" is "$(field supported)" True
check "the age of the lists is the last successful refresh" is "$(field lists)" "$(stat -c %Y "$SB/apt/periodic/update-success-stamp")"
check "whether the lists refresh on their own" is "$(field auto_lists)" 1
check "and whether updates install on their own" is "$(field auto_upgrade)" 0
check "no restart needed" is "$(field reboot)" False
check "the panel can read it" is "$(stat -c %a "$json")" 644
check "apt is only asked what it knows" is "$(grep '^apt ' "$FAKE_DOCKER/calls.log" | sort -u)" "apt list --upgradable"
check "nothing is sent the first day" is "$(sent "Security updates for the operating system")" 0

# Without the stamp, the folder of the lists says when they last changed
rm "$SB/apt/periodic/update-success-stamp"
touch -d '10 days ago' "$SB/apt/lists"
alerts
check "the lists folder is the fallback" is "$(field lists)" "$(stat -c %Y "$SB/apt/lists")"

# Counted once an hour, and again as soon as packages were installed
printf 'distro-info/noble-updates 1.7ubuntu0.1 amd64 [upgradable from: 1.7build1]\n' > "$FAKE_DOCKER/apt-upgradable"
alerts
check "within the hour the count stays" is "$(field upgradable)" 4
touch -d '+1 minute' "$SB/dpkg-status"
alerts
check "packages installed are counted again at once" is "$(field upgradable)" 1
check "with no security updates left" is "$(field security)" 0
touch "$SB/dpkg-status"

# A restart needed: one alert, with the packages that ask for it
printf 'linux-image-6.8.0-50-generic\nlinux-base\nlinux-base\n' > "$SB/run/reboot-required.pkgs"
echo "*** System restart required ***" > "$SB/run/reboot-required"
alerts
alerts
check "a restart needed is sent" is "$(sent "needs a restart")" 1
check "naming the packages once each" has "$FAKE_DOCKER/sent.log" "(linux-image-6.8.0-50-generic, linux-base)"
check "the panel knows it" is "$(field reboot)" True
check "with the packages" is "$(field reboot_pkgs)" "linux-image-6.8.0-50-generic,linux-base"
rm "$SB/run/reboot-required" "$SB/run/reboot-required.pkgs"
alerts
check "after the restart the panel says so" is "$(field reboot)" False
touch "$SB/run/reboot-required"
alerts
check "a new restart needed is sent again" is "$(sent "needs a restart")" 2
rm "$SB/run/reboot-required"

# Security updates left waiting a week: one alert
printf 'openssl/noble-updates,noble-security 3.0.13-0ubuntu3.5 amd64 [upgradable from: 3.0.13-0ubuntu3.4]\n' > "$FAKE_DOCKER/apt-upgradable"
recount
alerts
check "Atrio notes since when security updates wait" test -n "$(field security_since)"
check "not sent before a week" is "$(sent "Security updates for the operating system")" 0
sed -i "s/^os_security_since=.*/os_security_since=$(date -d '8 days ago' +%s)/" "$memory"
alerts
alerts
check "security updates waiting a week are sent" is "$(sent "have been waiting for 8 days: 1 to install")" 1
check "once" is "$(sent "Security updates for the operating system")" 1
# apt not answering this time: what was counted before stays, and so does since when they wait
since_before=$(field security_since)
touch "$FAKE_DOCKER/apt-fails"
recount
alerts
check "apt not answering keeps the count" is "$(field security)" 1
check "and since when they wait" is "$(field security_since)" "$since_before"
check "without sending again" is "$(sent "Security updates for the operating system")" 1
rm "$FAKE_DOCKER/apt-fails"
check "apt is given less time than the service" grep -q 'timeout 45 "$APT_CMD" list --upgradable' "$SCRIPTS/atrio-alerts"
: > "$FAKE_DOCKER/apt-upgradable"
recount
alerts
check "installed, the wait is forgotten" is "$(field security_since)" ""

# The category muted: nothing sent, the panel still knows
conf 0
touch "$SB/run/reboot-required"
alerts
check "muted, a restart needed is not sent" is "$(sent "needs a restart")" 2
check "but shown" is "$(field reboot)" True
conf 1
alerts
check "nor later, once unmuted" is "$(sent "needs a restart")" 2

# Alerts off: the panel is still up to date; Italian alerts
rm "$SB/run/reboot-required"
printf 'ENABLED=0\n' > "$ATRIO_STATE/alerts.conf"
alerts
check "with alerts off the panel is up to date" is "$(field reboot)" False
printf 'ENABLED=1\nSERVICE=ntfy\nURL=https://ntfy.example\nTOPIC=t\nDISK=0\nHEALTH=0\nTEMP=0\nAPPS=0\nAPP_UPDATES=0\nUPDATES=0\nAPP_DOWN=0\nLANGUAGE=it\n' > "$ATRIO_STATE/alerts.conf"
touch "$SB/run/reboot-required"
alerts
check "in Italian too" has "$FAKE_DOCKER/sent.log" "Il server va riavviato per completare gli aggiornamenti del sistema."

# A system without apt: said so, the restart still read
ATRIO_APT=/nonexistent/apt alerts
check "without apt it is not supported" is "$(field supported)" False
check "the restart is still known" is "$(field reboot)" True
check "nothing was ever installed or refreshed" lacks "$FAKE_DOCKER/calls.log" "apt-get"

# apt not answering the very first time: nothing was counted, so the panel is not told "up to date"
sed -i '/^os_counts=/d; /^os_checked=/d' "$memory"
rm -f "$json"
touch "$FAKE_DOCKER/apt-fails"
alerts
check "apt not answering the first time writes no counts" test ! -e "$json"
rm "$FAKE_DOCKER/apt-fails"
alerts
check "they are read at the next run, without waiting an hour" is "$(field supported)" True
finish
