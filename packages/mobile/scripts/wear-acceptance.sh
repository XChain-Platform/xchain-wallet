#!/usr/bin/env bash
# Copyright © 2025-2026 Dankest, LLC
# SPDX-License-Identifier: AGPL-3.0-or-later

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"
mkdir -p tmp
case_name="${1:-}"
[[ "$case_name" =~ ^(balances|alerts|privacy)$ ]] || {
    echo "wear-acceptance: usage: packages/mobile/scripts/wear-acceptance.sh {balances|alerts|privacy}" >&2
    exit 1
}

die() { echo "wear-acceptance: missing $1" >&2; exit 1; }
adb_for() { adb -s "$1" "${@:2}"; }
serial_for() {
    local role="$1" serial characteristics
    serial="${!role:-}"
    [ -n "$serial" ] && { printf '%s' "$serial"; return; }
    while read -r serial state _; do
        [ "$state" = device ] || continue
        characteristics="$(adb_for "$serial" shell getprop ro.build.characteristics </dev/null 2>/dev/null || true)"
        if { [ "$role" = WEAR_WATCH_SERIAL ] && [[ "$characteristics" == *watch* ]]; } \
            || { [ "$role" = WEAR_PHONE_SERIAL ] && [[ "$characteristics" != *watch* ]]; }; then
            printf '%s' "$serial"
            return
        fi
    done < <(adb devices -l | tail -n +2)
    die "${role,,}"
}
dump_ui() {
    adb_for "$watch" shell uiautomator dump /sdcard/xchain-wear.xml >/dev/null
    adb_for "$watch" shell cat /sdcard/xchain-wear.xml
}
launch_watch_app() {
    adb_for "$watch" shell am force-stop io.xchain.wallet.android.debug
    adb_for "$watch" shell am start -W -n io.xchain.wallet.android.debug/io.xchain.wallet.android.wear.MainActivity >/dev/null
}
require_dump() {
    local label="$1" pattern="$2" dump
    dump="$(dump_ui)"
    printf '%s' "$dump" | grep -Eiq "$pattern" || die "$label"
}

phone="$(serial_for WEAR_PHONE_SERIAL)"
watch="$(serial_for WEAR_WATCH_SERIAL)"
bash packages/mobile/scripts/watch-test.sh gradle :app:assembleDebug :app:assembleDebugAndroidTest :wear:assembleDebug
adb_for "$phone" install -r packages/mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb_for "$phone" install -r packages/mobile/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb_for "$watch" install -r packages/mobile/android/wear/build/outputs/apk/debug/wear-debug.apk
if [ "$case_name" = alerts ]; then
    adb_for "$phone" shell am force-stop io.xchain.wallet.android.debug
fi
adb_for "$phone" shell am instrument -w -e class \
    "io.xchain.wallet.android.watch.WatchAcceptanceDriverTest#$case_name" \
    io.xchain.wallet.android.debug.test/androidx.test.runner.AndroidJUnitRunner
if [ "$case_name" != alerts ]; then
    launch_watch_app
fi

if [ "$case_name" = balances ]; then
    screen_size="$(adb_for "$watch" shell wm size)"
    inset_top=''
    inset_bottom=''
    if [ -z "$screen_size" ]; then
        screen_size='450x400'
        inset_top=0
        inset_bottom=400
    fi
    screen_size="${screen_size##*$'\n'}"
    [[ "$screen_size" =~ ([0-9]+)x([0-9]+) ]] || die "watch screen size"
    screen_width="${BASH_REMATCH[1]}"
    screen_height="${BASH_REMATCH[2]}"
    drag_x=$((screen_width / 2))
    drag_top=$((screen_height * 10 / 100))
    drag_bottom=$((screen_height * 88 / 100))
    inset_top="${inset_top:-$drag_top}"
    inset_bottom="${inset_bottom:-$drag_bottom}"
    slow_drag_up() {
        adb_for "$watch" shell input swipe "$drag_x" "$drag_bottom" "$drag_x" "$drag_top" 1000
    }
    slow_drag_down() {
        adb_for "$watch" shell input swipe "$drag_x" "$drag_top" "$drag_x" "$drag_bottom" 1000
    }
    fling_to_top() {
        adb_for "$watch" shell input swipe "$drag_x" "$drag_top" "$drag_x" "$drag_bottom" 100
    }
    expected="tmp/wear-acceptance-expected.$$"
    seen="tmp/wear-acceptance-seen.$$"
    trap 'rm -f "$expected" "$seen"' EXIT
    node --input-type=module - test/fixtures/watch/expected/balances.json > "$expected" <<'NODE'
import { readFileSync } from 'node:fs';
const model = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const entry = model['snapshot-rows50'] ?? model.rows50;
if (!entry?.fiat) process.exit(1);
const lines = [
    entry.fiat.header?.text,
    ...entry.fiat.lines.flatMap(({ name, primary, secondary }) => [
        name,
        primary?.text,
        secondary?.text,
    ]),
].filter(Boolean);
process.stdout.write(`${[...new Set(lines)].join('\n')}\n`);
NODE
    : > "$seen"
    deadline=$((SECONDS + ${WEAR_ACCEPTANCE_TIMEOUT_SECONDS:-180}))
    while :; do
        dump_ui >> "$seen"
        missing="$(while IFS= read -r line; do grep -Fq -- "$line" "$seen" || { printf '%s' "$line"; break; }; done < "$expected")"
        [ -z "$missing" ] && break
        [ "$SECONDS" -ge "$deadline" ] && die "$missing"
        slow_drag_up
    done
    fling_to_top
    deadline=$((SECONDS + ${WEAR_ACCEPTANCE_TIMEOUT_SECONDS:-180}))
    while :; do
        dump="$(dump_ui)"
        if point="$(printf '%s' "$dump" | node packages/mobile/scripts/ui-dump.js tap \
            --text 'Token 01' --inset "$inset_top" "$inset_bottom")"; then
            read -r tap_x tap_y <<< "$point"
            adb_for "$watch" shell input tap "$tap_x" "$tap_y"
            break
        fi
        [ "$SECONDS" -ge "$deadline" ] && die "Token 01"
        slow_drag_down
    done
    # The W2 wait can be shortened on its own so a test of this one refusal leaves the earlier waits their full time.
    deadline=$((SECONDS + ${WEAR_ACCEPTANCE_W2_TIMEOUT_SECONDS:-${WEAR_ACCEPTANCE_TIMEOUT_SECONDS:-180}}))
    while :; do
        dump="$(dump_ui)"
        printf '%s' "$dump" | grep -Eiq '<node[^>]+(text|content-desc)="7-day price line"' && break
        [ "$SECONDS" -ge "$deadline" ] && die "detail-native W2 price line node"
        slow_drag_up
    done
    adb_for "$watch" shell input keyevent KEYCODE_BACK
    fling_to_top
    deadline=$((SECONDS + ${WEAR_ACCEPTANCE_TIMEOUT_SECONDS:-180}))
    while :; do
        dump="$(dump_ui)"
        if point="$(printf '%s' "$dump" | node packages/mobile/scripts/ui-dump.js tap \
            --text 'Receive' --inset "$inset_top" "$inset_bottom")"; then
            read -r tap_x tap_y <<< "$point"
            adb_for "$watch" shell input tap "$tap_x" "$tap_y"
            break
        fi
        [ "$SECONDS" -ge "$deadline" ] && die "Receive"
        slow_drag_down
    done
    address="$(node --input-type=module - test/fixtures/watch/receive-chains.json <<'NODE'
import { readFileSync } from 'node:fs';
const chains = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (typeof chains[0]?.address !== 'string') process.exit(1);
process.stdout.write(chains[0].address);
NODE
)"
    dump="$(dump_ui)"
    printf '%s' "$dump" | node packages/mobile/scripts/ui-dump.js tap --text "$address" >/dev/null \
        || die "$address"
elif [ "$case_name" = alerts ]; then
    adb_for "$watch" shell input keyevent KEYCODE_HOME
    deadline=$((SECONDS + ${WEAR_ACCEPTANCE_TIMEOUT_SECONDS:-180}))
    while :; do
        dump="$(dump_ui)"
        printf '%s' "$dump" | grep -Eiq '<node[^>]+content-desc="Watch face' && break
        [ "$SECONDS" -ge "$deadline" ] && die "Watch face"
    done
    screen_size="$(adb_for "$watch" shell wm size)"
    screen_size="${screen_size##*$'\n'}"
    [[ "$screen_size" =~ ([0-9]+)x([0-9]+) ]] || die "watch screen size"
    swipe_x=$((BASH_REMATCH[1] / 2))
    screen_height="${BASH_REMATCH[2]}"
    swipe_top=$((screen_height * 10 / 100))
    swipe_bottom=$((screen_height - 1))
    deadline=$((SECONDS + ${WEAR_ACCEPTANCE_TIMEOUT_SECONDS:-180}))
    while :; do
        dump="$(dump_ui)"
        if printf '%s' "$dump" \
            | grep -Eiq '<hierarchy[^>]*>[[:space:]]*<node[^>]+content-desc="Notifications"'; then
            break
        fi
        [ "$SECONDS" -ge "$deadline" ] && die "Notifications"
        adb_for "$watch" shell input swipe "$swipe_x" "$swipe_bottom" "$swipe_x" "$swipe_top" 1000
    done
    printf '%s' "$dump" | grep -Fq 'Watch acceptance alert' || die "Watch acceptance alert"
    printf '%s' "$dump" | grep -Fq 'Payment due' || die "Payment due"
    payment_point="$(printf '%s' "$dump" | node packages/mobile/scripts/ui-dump.js tap --text 'Payment due')" \
        || die "Payment due"
    read -r payment_x payment_y <<< "$payment_point"
    adb_for "$watch" shell input tap "$payment_x" "$payment_y"
    require_dump "Open on phone" 'Open on phone'
    launch_watch_app
    alerts_point="$(dump_ui | node packages/mobile/scripts/ui-dump.js tap --text 'Alerts')" \
        || die "W3 Alerts button"
    read -r alerts_x alerts_y <<< "$alerts_point"
    adb_for "$watch" shell input tap "$alerts_x" "$alerts_y"
    require_dump "W3 Watch acceptance alert" 'Watch acceptance alert'
    adb_for "$watch" shell am broadcast -a io.xchain.wallet.android.wear.DEBUG_SURFACE --es surface complication >/dev/null
    require_dump "complication text" 'complication.{0,40}(text|alert|\$|[0-9])'
    adb_for "$watch" shell am broadcast -a io.xchain.wallet.android.wear.DEBUG_SURFACE --es surface tile >/dev/null
    require_dump "Tile text" 'tile.{0,40}(text|alert|\$|[0-9])'
else
    require_dump "hidden dots" '••••|&#8226;&#8226;&#8226;&#8226;'
    adb_for "$phone" shell am instrument -w -e class \
        "io.xchain.wallet.android.watch.WatchAcceptanceDriverTest#privacyDisabled" \
        io.xchain.wallet.android.debug.test/androidx.test.runner.AndroidJUnitRunner
    launch_watch_app
    require_dump 'Show wallet on watch is off on your phone' 'Show wallet on watch is off on your phone'
fi
