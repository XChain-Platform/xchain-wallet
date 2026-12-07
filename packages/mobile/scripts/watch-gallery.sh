#!/usr/bin/env bash
# Copyright © 2025-2026 Dankest, LLC
# SPDX-License-Identifier: AGPL-3.0-or-later

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
gallery_base="${WATCH_GALLERY_DIR:-$root/tmp/watch-gallery}"
gallery_dir="$gallery_base"
work="$root/tmp/watch-gallery-work"
bundle_id="io.xchain.wallet.ios.watch"
node_bin="$(command -v node || true)"

die() { echo "watch-gallery: $*" >&2; exit 1; }
[ -n "$node_bin" ] || die "Node.js 22 is required"
[ "$("$node_bin" -p 'process.versions.node.split(".")[0]')" = 22 ] \
    || die "Node.js 22 is required"

design=0
original_arguments=("$@")
while [ "$#" -gt 0 ]; do
    case "$1" in
        --design)
            [ "$#" -ge 2 ] || die "--design requires a non-negative integer"
            [[ "$2" =~ ^[0-9]+$ ]] || die "--design requires a non-negative integer"
            design="$("$node_bin" -e '
const value = Number(process.argv[1]);
if (!Number.isSafeInteger(value)) process.exit(1);
process.stdout.write(String(value));
' "$2")" || die "--design requires a non-negative integer"
            shift 2
            ;;
        *)
            die "unknown argument: $1"
            ;;
    esac
done

if [ "${XCHAIN_WATCH_SIM_LOCK_HELD:-0}" != 1 ]; then
    lock_file="${TMPDIR:-/tmp}/xchain-watch-simulators.lock"
    if ! /usr/bin/lockf -s -t 0 "$lock_file" true; then
        echo "watch-gallery: waiting for the watch simulator lock" >&2
    fi
    export XCHAIN_WATCH_SIM_LOCK_HELD=1
    exec /usr/bin/lockf -k -t 3600 "$lock_file" \
        "$root/packages/mobile/scripts/watch-gallery.sh" "${original_arguments[@]}"
fi

if [ "$design" != 0 ]; then
    gallery_dir="$gallery_base/design-$design"
    work="$work/design-$design"
fi

mkdir -p "$gallery_dir" "$work"
gallery_dir="$(cd "$gallery_dir" && pwd)"
cd "$root"

version_config="packages/mobile/ios/App/Version.xcconfig"
remove_version_config=0
if [ ! -f "$version_config" ]; then
    "$node_bin" --input-type=module - "$root" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2];
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const { versionXcconfigFor } = await import(pathToFileURL(
    join(root, 'packages/mobile/scripts/version.js')
));
writeFileSync(
    join(root, 'packages/mobile/ios/App/Version.xcconfig'),
    versionXcconfigFor(`v${pkg.version}`)
);
NODE
    remove_version_config=1
fi
cleanup() {
    if [ "$remove_version_config" -eq 1 ]; then
        rm -f "$version_config"
    fi
}
trap cleanup EXIT

screen_numbers=(
    01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 22
)
screen_names=(
    balances-fiat balances-units balances-capped balances-empty menu menu-request
    receive receive-empty alerts alerts-empty alert-detail requests status token-detail
    not-set-up locked unreachable hidden-amounts loading request-long-look
)

resolve_destination() {
    local wanted="$1" selection
    xcrun simctl list pairs -j > "$work/pairs.json"
    xcrun simctl list devices -j > "$work/devices.json"
    selection="$("$node_bin" --input-type=module - \
        "$work/pairs.json" "$work/devices.json" "$wanted" <<'NODE'
import { readFileSync } from 'node:fs';

const [pairsFile, devicesFile, wanted] = process.argv.slice(2);
const pairs = Object.values(JSON.parse(readFileSync(pairsFile, 'utf8')).pairs || {});
const devices = JSON.parse(readFileSync(devicesFile, 'utf8')).devices || {};
const runtimeByUdid = new Map(Object.entries(devices).flatMap(([runtime, entries]) =>
    entries.map((entry) => [entry.udid, runtime])));
const matches = pairs.filter((pair) => pair.phone?.name === 'XC iPhone 17'
    && pair.watch?.name === wanted);
const active = matches.filter((pair) => String(pair.state).toLowerCase() === 'active');
const choices = active.length ? active : matches;

function runtimeParts(pair) {
    const runtime = runtimeByUdid.get(pair.watch?.udid) || pair.watch?.runtime || '';
    return [...String(runtime).matchAll(/\d+/g)].map((match) => Number(match[0]));
}
choices.sort((left, right) => {
    const a = runtimeParts(left);
    const b = runtimeParts(right);
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
        const difference = (b[index] || 0) - (a[index] || 0);
        if (difference) return difference;
    }
    return left.watch.udid.localeCompare(right.watch.udid);
});
const watch = choices[0]?.watch;
if (!watch?.udid) process.exit(1);
process.stdout.write(watch.udid);
NODE
)" || die "no paired simulator for $wanted with XC iPhone 17"
    printf '%s' "$selection"
}

capture_settled_screen() {
    local screen="$1" device="$2" udid="$3" file="$4" previous_file="$5"
    local prior_capture="$work/capture-$device-prior.png"
    local current_capture="$work/capture-$device-current.png"
    local started="$SECONDS"

    rm -f "$prior_capture" "$current_capture"
    while [ "$((SECONDS - started))" -lt 20 ]; do
        xcrun simctl io "$udid" screenshot "$current_capture"
        if [ -f "$prior_capture" ] && cmp -s "$prior_capture" "$current_capture"; then
            if [ -z "$previous_file" ] || ! cmp -s "$current_capture" "$previous_file"; then
                mv "$current_capture" "$file"
                rm -f "$prior_capture"
                return
            fi
        fi
        mv "$current_capture" "$prior_capture"
        sleep 1
    done

    rm -f "$prior_capture" "$current_capture"
    die "screen $screen did not settle within 20 seconds on $device"
}

for destination in watch49 watch41; do
    device="49mm"
    device_name="XC Watch 49mm"
    if [ "$destination" = watch41 ]; then
        device="41mm"
        device_name="XC Watch 41mm"
    fi
    udid="$(resolve_destination "$device_name")"
    derived="$work/DerivedData-$device"
    result="$work/WatchGallery-$device.xcresult"
    app="$derived/Build/Products/Debug-watchsimulator/WatchApp.app"

    for index in "${!screen_names[@]}"; do
        rm -f "$gallery_dir/${screen_numbers[$index]}-${screen_names[$index]}-$device.png"
    done
    rm -f "$gallery_dir/20-alert-long-look-$device.png" \
        "$gallery_dir/21-alert-long-look-always-on-$device.png" \
        "$gallery_dir/23-complication-circular-$device.png" \
        "$gallery_dir/24-complication-corner-$device.png" \
        "$gallery_dir/25-complication-inline-$device.png" \
        "$gallery_dir/26-complication-rectangular-$device.png" \
        "$gallery_dir/gallery-$device.png"
    rm -rf "$derived" "$result"

    xcrun simctl boot "$udid" >/dev/null 2>&1 || true
    xcrun simctl bootstatus "$udid" -b
    xcodebuild build -project packages/mobile/ios/App/App.xcodeproj \
        -scheme WatchApp -configuration Debug -destination "id=$udid" \
        -derivedDataPath "$derived" 2>&1 | tee "$work/build-$device.log"
    [ -d "$app" ] || die "WatchApp was not built at $app"
    xcrun simctl install "$udid" "$app"

    launch_arguments=(-WatchGalleryScreen "${screen_names[0]}")
    if [ "$design" != 0 ]; then
        launch_arguments+=(-WatchGalleryDesign "$design")
    fi
    xcrun simctl launch --terminate-running-process "$udid" "$bundle_id" \
        "${launch_arguments[@]}" >/dev/null
    sleep "${WATCH_GALLERY_SETTLE_SECONDS:-3}"
    xcrun simctl terminate "$udid" "$bundle_id"

    for index in "${!screen_names[@]}"; do
        name="${screen_names[$index]}"
        file="$gallery_dir/${screen_numbers[$index]}-$name-$device.png"
        previous_file=""
        if [ "$index" -gt 0 ]; then
            previous_index="$((index - 1))"
            previous_file="$gallery_dir/${screen_numbers[$previous_index]}-${screen_names[$previous_index]}-$device.png"
        fi
        launch_arguments=(-WatchGalleryScreen "$name")
        if [ "$design" != 0 ]; then
            launch_arguments+=(-WatchGalleryDesign "$design")
        fi
        xcrun simctl launch --terminate-running-process "$udid" "$bundle_id" \
            "${launch_arguments[@]}" >/dev/null
        capture_settled_screen "$name" "$device_name" "$udid" "$file" "$previous_file"
    done

    TEST_RUNNER_WATCH_GALLERY_DIR="$gallery_dir" \
        TEST_RUNNER_WATCH_GALLERY_DESIGN="$design" \
        xcodebuild test -project packages/mobile/ios/App/App.xcodeproj \
            -scheme WatchApp -configuration Debug -destination "id=$udid" \
            -derivedDataPath "$derived" \
            -only-testing:WatchAppTests/WatchScreenGalleryTests/testWritesGallery \
            -resultBundlePath "$result" 2>&1 | tee "$work/test-$device.log"
done

echo "watch-gallery: files written to $gallery_dir"
for file in "$gallery_dir"/*.png; do
    [ -e "$file" ] || continue
    echo "$file"
done
