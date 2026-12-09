#!/usr/bin/env bash
# Copyright © 2025-2026 Dankest, LLC
# SPDX-License-Identifier: AGPL-3.0-or-later

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"
logs="$root/tmp/watch-device-test"
mkdir -p "$logs"

die() { echo "watch-device-test: $*" >&2; exit 1; }
usage() { die "usage: packages/mobile/scripts/watch-device-test.sh [--device <udid>] <case>"; }

device=""
if [ "${1:-}" = --device ]; then
    [ "$#" -ge 2 ] && [ -n "$2" ] || usage
    device="$2"
    shift 2
fi
[ "$#" -eq 1 ] && [[ "$1" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || usage
test_case="$1"

if [ -z "$device" ]; then
    devices="$logs/devices.json"
    xcrun devicectl list devices --json-output "$devices" || die "could not list devices"
    set +e
    selection="$(node --input-type=module - "$devices" <<'NODE'
import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const matches = (data.result?.devices || data.devices || []).filter((item) =>
    item.hardwareProperties?.reality === 'physical'
    && item.hardwareProperties?.platform === 'iOS'
    && item.hardwareProperties?.deviceType === 'iPhone'
    && item.connectionProperties?.tunnelState !== 'unavailable');
if (matches.length !== 1) {
    for (const item of matches) console.log(`${item.deviceProperties?.name || item.name || 'iPhone'} ${item.hardwareProperties.udid}`);
    process.exit(matches.length ? 2 : 1);
}
process.stdout.write(matches[0].hardwareProperties.udid);
NODE
)"
    selection_status=$?
    set -e
    [ "$selection_status" -ne 1 ] || die "no connected iPhone"
    if [ "$selection_status" -ne 0 ]; then
        printf '%s\n' "$selection" >&2
        exit 1
    fi
    device="$selection"
fi

xcconfig="packages/mobile/ios/App/Version.xcconfig"
if [ ! -f "$xcconfig" ]; then
    node --input-type=module - "$root" <<'NODE'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const { versionXcconfigFor } = await import(pathToFileURL(join(root, 'packages/mobile/scripts/version.js')));
const output = join(root, 'packages/mobile/ios/App/Version.xcconfig');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, versionXcconfigFor(`v${pkg.version}`));
NODE
fi

keyfile="${APPLE_API_KEY_PATH:-}"
if [ -n "$keyfile" ]; then
    [ -f "$keyfile" ] || { echo "ios-archive: APPLE_API_KEY_PATH does not exist: $keyfile" >&2; exit 1; }
else
    key_search_dir="${APPLE_API_KEY_DIR:-$HOME/.appstoreconnect/private_keys}"
    key_matches=()
    for candidate in "$key_search_dir"/AuthKey_*.p8; do [ -f "$candidate" ] && key_matches+=("$candidate"); done
    [ "${#key_matches[@]}" -eq 1 ] || { echo "ios-archive: expected exactly one AuthKey_*.p8 in $key_search_dir; found ${#key_matches[@]}" >&2; exit 1; }
    keyfile="${key_matches[0]}"
    key_name="$(basename "$keyfile")"
    APPLE_API_KEY_ID="${key_name#AuthKey_}"
    APPLE_API_KEY_ID="${APPLE_API_KEY_ID%.p8}"
fi
: "${APPLE_API_KEY_ID:?APPLE_API_KEY_ID is required}"
if [ -z "${APPLE_API_ISSUER:-}" ]; then
    issuer_file="${XCHAIN_RELEASE_DIR:-$HOME/.xchain-release}/asc-issuer.txt"
    [ -f "$issuer_file" ] || { echo "ios-archive: APPLE_API_ISSUER is unset and $issuer_file does not exist" >&2; exit 1; }
    APPLE_API_ISSUER="$(<"$issuer_file")"
fi
: "${APPLE_API_ISSUER:?APPLE_API_ISSUER is required or asc-issuer.txt must be non-empty}"
project="packages/mobile/ios/App/App.xcodeproj"
if [ -z "${APPLE_TEAM_ID:-}" ] && [ -f "$project/project.pbxproj" ]; then
    APPLE_TEAM_ID="$(awk '/DEVELOPMENT_TEAM = [^;]+;/ { value=$0; sub(/^.*DEVELOPMENT_TEAM = /, "", value); sub(/;.*/, "", value); print value; exit }' "$project/project.pbxproj")"
fi
: "${APPLE_TEAM_ID:?APPLE_TEAM_ID is required or the Xcode project must set DEVELOPMENT_TEAM}"

result="$logs/$test_case.xcresult"
summary="$logs/$test_case-summary.json"
rm -rf "$result"
set +e
xcodebuild test -project "$project" -scheme App -destination "id=$device" \
    -only-testing:"AppTests/$test_case" -allowProvisioningUpdates \
    -authenticationKeyPath "$keyfile" -authenticationKeyID "$APPLE_API_KEY_ID" \
    -authenticationKeyIssuerID "$APPLE_API_ISSUER" DEVELOPMENT_TEAM="$APPLE_TEAM_ID" \
    -resultBundlePath "$result" 2>&1 | tee "$logs/$test_case.log"
xcode_status=${PIPESTATUS[0]}
set -e
echo "reinstall XChain Wallet from TestFlight before the readings: this run installed a development build"
[ "$xcode_status" -eq 0 ] || exit "$xcode_status"
xcrun xcresulttool get test-results summary --path "$result" > "$summary"
node - "$summary" <<'NODE' || exit 1
const result = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'));
const passed = Number(result.passedTests || 0);
const failed = Number(result.failedTests || 0);
const skipped = Number(result.skippedTests || 0);
if (passed < 1 || failed !== 0 || skipped !== 0) {
  console.error(`watch-device-test: passed ${passed}, failed ${failed}, skipped ${skipped}`);
  process.exit(1);
}
NODE
