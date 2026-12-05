#!/bin/bash
# atrio-update keeps the assets of the build it replaces for a while; the release's own files stay,
# however old the release is (a month without releases, then a new install or a CasaOS update)
. "$(dirname "$0")/lib.sh"
sandbox
mkdir -p "$SB/rel" "$SB/build/assets" "$ATRIO_WWW/assets"
echo '<html>Atrio<script src="assets/index-new.js"></script></html>' > "$SB/build/index.html"
echo '{"version":"9.9.9"}' > "$SB/build/atrio-version.json"
echo 'new' > "$SB/build/assets/index-new.js"
# Built 40 days ago: tar keeps that time
find "$SB/build" -exec touch -d '40 days ago' {} +
tar -czf "$SB/rel/atrio.tar.gz" -C "$SB/build" .
(cd "$SB/rel" && sha256sum atrio.tar.gz > atrio.tar.gz.sha256)
export ATRIO_DOWNLOAD="file://$SB/rel" ATRIO_RELEASE_KEY="$SB/no-key.gpg"
echo '<html>CasaOS</html>' > "$ATRIO_WWW/index.html"
echo 'old' > "$ATRIO_WWW/assets/index-old.js"
touch -d '40 days ago' "$ATRIO_WWW/assets/index-old.js"
echo 'recent' > "$ATRIO_WWW/assets/index-recent.js"
bash "$SCRIPTS/atrio-update" --force >/dev/null 2>&1
check "the release is installed" has "$ATRIO_WWW/atrio-version.json" 9.9.9
check "with its own assets, even when it was built long ago" test -f "$ATRIO_WWW/assets/index-new.js"
check "the recent assets of before are kept" test -f "$ATRIO_WWW/assets/index-recent.js"
check "the old ones of before go" test ! -e "$ATRIO_WWW/assets/index-old.js"
finish
