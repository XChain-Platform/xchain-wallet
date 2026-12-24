#!/usr/bin/env bash
# Copyright © 2025-2026 Dankest, LLC
# SPDX-License-Identifier: AGPL-3.0-or-later

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"
sdk="${XCHAIN_ANDROID_SDK:-/opt/homebrew/share/android-commandlinetools}"
adb="$sdk/platform-tools/adb"
emulator="$sdk/emulator/emulator"
sdkmanager="$sdk/cmdline-tools/latest/bin/sdkmanager"
avdmanager="$sdk/cmdline-tools/latest/bin/avdmanager"
pid_dir="$root/tmp/watch-sim"
phone_avd=xc-phone-play
watch_avd=xc-wear-large-round
phone_serial=emulator-5560
watch_serial=emulator-5570
image='system-images;android-36;google_apis_playstore;arm64-v8a'

die() { echo "wear-pair: $*" >&2; exit 1; }
usage() { echo 'usage: packages/mobile/scripts/wear-pair.sh [--device|--stop]' >&2; exit 2; }
adb_for() { "$adb" -s "$1" "${@:2}"; }

install_apk() {
    local serial="$1" package="$2" apk="$3" output
    if output="$(adb_for "$serial" install -r "$apk" 2>&1)"; then return; fi
    printf '%s\n' "$output" >&2
    [[ "$output" == *INSTALL_FAILED_UPDATE_INCOMPATIBLE* ]] \
        || die "failed to install $package"
    adb_for "$serial" uninstall "$package" >/dev/null \
        || die "failed to uninstall $package before install retry"
    if output="$(adb_for "$serial" install -r "$apk" 2>&1)"; then return; fi
    printf '%s\n' "$output" >&2
    die "failed to install $package after uninstall retry"
}

stop_started() {
    local file pid avd command
    for avd in "$phone_avd" "$watch_avd"; do
        file="$pid_dir/wear-pair-$avd.pid"
        [ -f "$file" ] || continue
        pid="$(tr -dc '0-9' < "$file")"
        command="$(ps -p "$pid" -o command= 2>/dev/null || true)"
        if [ -n "$pid" ] && [[ "$command" == *emulator*"-avd $avd"* ]]; then
            kill "$pid" 2>/dev/null || true
        fi
        rm -f "$file"
    done
}

[ "$#" -le 1 ] || usage
if [ "${1:-}" = --stop ]; then stop_started; exit 0; fi
[ "$#" -eq 0 ] || [ "$1" = --device ] || usage
mkdir -p "$pid_dir"

boot_avd() {
    local avd="$1" serial="$2" port="$3" pid_file="$pid_dir/wear-pair-$1.pid" avd_name
    shift 3
    if avd_name="$(adb_for "$serial" emu avd name 2>/dev/null | tr -d '\r')" \
        && grep -Fx "$avd" <<< "$avd_name" >/dev/null; then return; fi
    "$emulator" -avd "$avd" -port "$port" -no-window -no-audio "$@" >"$pid_dir/wear-pair-$avd.log" 2>&1 &
    printf '%s\n' "$!" > "$pid_file"
    "$adb" -s "$serial" wait-for-device
    local deadline=$((SECONDS + 300))
    until [ "$(adb_for "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do
        [ "$SECONDS" -lt "$deadline" ] || die "$avd did not boot"
        sleep 2
    done
}

if [ "${1:-}" = --device ]; then
    phone_serial="$("$adb" -d get-serialno 2>/dev/null)" || die 'attached LG K500 not found'
    model="$(adb_for "$phone_serial" shell getprop ro.product.model | tr -d '\r')"
    [[ "$model" == *K500* ]] || die "attached device is not the LG K500: ${model:-unknown}"
else
    export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}"
    # Here-strings, not pipes: a tool that exits without reading its answer
    # would fail a pipe with SIGPIPE under pipefail.
    "$sdkmanager" --install "$image" >/dev/null <<< y
    avd_list="$("$avdmanager" list avd 2>/dev/null)" || avd_list=
    if ! grep "Name: $phone_avd\$" <<< "$avd_list" >/dev/null; then
        "$avdmanager" create avd -n "$phone_avd" -k "$image" -d pixel_6 >/dev/null <<< no
    fi
    boot_avd "$phone_avd" "$phone_serial" 5560
fi
boot_avd "$watch_avd" "$watch_serial" 5570 -no-snapshot

companion_package=
for package in com.google.android.apps.wear.companion com.google.android.wearable.app; do
    if adb_for "$phone_serial" shell pm path "$package" >/dev/null 2>&1; then
        companion_package="$package"
        break
    fi
done
[ -n "$companion_package" ] \
    || die 'missing companion app: com.google.android.apps.wear.companion or com.google.android.wearable.app'
# Reads to the end of the dump: leaving early would fail adb with SIGPIPE.
adb_for "$phone_serial" shell dumpsys account 2>/dev/null | awk '
    closed { next }
    /^[[:space:]]*Accounts: [0-9]+/ { accounts = 1; next }
    accounts && /^[[:space:]]+/ {
        entry = $0
        sub(/^[[:space:]]+/, "", entry)
        if (index(entry, "Account {") != 1) { closed = 1; next }
        if ($0 ~ /type=com[.]google[},]/) found = 1
        next
    }
    accounts { closed = 1 }
    END { exit !found }
' || die "missing Google sign-in on $phone_serial"
adb_for "$phone_serial" shell monkey -p "$companion_package" --pct-syskeys 0 -c android.intent.category.LAUNCHER 1 >/dev/null

companion_screen() {
    local xml screen
    adb_for "$phone_serial" shell uiautomator dump /sdcard/xchain-wear-pair.xml >/dev/null \
        || die 'failed to dump companion app UI'
    xml="$(adb_for "$phone_serial" shell cat /sdcard/xchain-wear-pair.xml)" \
        || die 'failed to read companion app UI dump'
    for screen in 'Set up watch' 'Get the new watch' 'Accessibility'; do
        if [[ "$xml" == *"text=\"$screen\""* ]] || [[ "$xml" == *"content-desc=\"$screen\""* ]]; then
            printf '%s\n' "$screen"
            return
        fi
    done
    printf '%s\n' 'unknown'
}

tap_text() {
    local point
    adb_for "$phone_serial" shell uiautomator dump /sdcard/xchain-wear-pair.xml >/dev/null
    point="$(adb_for "$phone_serial" shell cat /sdcard/xchain-wear-pair.xml \
        | node packages/mobile/scripts/ui-dump.js tap --text "$1")" || die "companion app missing $1"
    read -r x y <<< "$point"
    adb_for "$phone_serial" shell input tap "$x" "$y"
}

tap_content_desc() {
    local point xml
    adb_for "$phone_serial" shell uiautomator dump /sdcard/xchain-wear-pair.xml >/dev/null \
        || die 'failed to dump companion app UI'
    xml="$(adb_for "$phone_serial" shell cat /sdcard/xchain-wear-pair.xml)" \
        || die 'failed to read companion app UI dump'
    point="$(printf '%s\n' "$xml" \
        | sed -E 's/ text="[^"]*"/ text=""/g; s/ content-desc=/ text=/g' \
        | node packages/mobile/scripts/ui-dump.js tap --text "$1")" || return 1
    read -r x y <<< "$point"
    adb_for "$phone_serial" shell input tap "$x" "$y"
}

pairing_screen=
if [ "$companion_package" = com.google.android.apps.wear.companion ]; then
    pairing_screen="$(companion_screen)"
    [ "$pairing_screen" = 'Set up watch' ] \
        || die "Pixel Watch companion reached $pairing_screen screen; expected Set up watch"
    bridge_port="$(adb_for "$phone_serial" forward tcp:0 tcp:5601 | tr -d '\r')" \
        || die "Pixel Watch pairing failed from $pairing_screen screen: phone bridge"
    [[ "$bridge_port" =~ ^[0-9]+$ ]] \
        || die "Pixel Watch pairing failed from $pairing_screen screen: invalid bridge port ${bridge_port:-missing}"
    adb_for "$watch_serial" reverse tcp:5601 "tcp:$bridge_port" \
        || die "Pixel Watch pairing failed from $pairing_screen screen: watch bridge"
    adb_for "$watch_serial" shell am broadcast \
        -a com.google.android.gms.wearable.EMULATOR \
        --es operation refresh-emulator-connection >/dev/null \
        || die "Pixel Watch pairing failed from $pairing_screen screen: connection refresh"
    adb_for "$phone_serial" shell pm grant "$companion_package" android.permission.BLUETOOTH_CONNECT \
        || die "Pixel Watch pairing failed from $pairing_screen screen: Nearby devices permission"
else
    adb_for "$phone_serial" forward tcp:5601 tcp:5601
    if ! tap_content_desc 'More options'; then
        adb_for "$phone_serial" shell input keyevent KEYCODE_MENU
    fi
    tap_text 'Pair with emulator'
    sleep 2
    tap_text 'Pair'
    pairing_screen='Pair with emulator'
fi
bash packages/mobile/scripts/watch-test.sh gradle :app:assembleDebug :app:assembleDebugAndroidTest :wear:assembleDebug
install_apk "$phone_serial" io.xchain.wallet.android.debug \
    packages/mobile/android/app/build/outputs/apk/debug/app-debug.apk
install_apk "$phone_serial" io.xchain.wallet.android.debug.test \
    packages/mobile/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
install_apk "$watch_serial" io.xchain.wallet.android.debug \
    packages/mobile/android/wear/build/outputs/apk/debug/wear-debug.apk
if ! instrument_output="$(adb_for "$phone_serial" shell am instrument -w -e class \
        io.xchain.wallet.android.watch.WatchPairedTest \
        io.xchain.wallet.android.debug.test/androidx.test.runner.AndroidJUnitRunner \
        | tr -d '\r' | tee "$pid_dir/watch-paired-test.log")"; then
    die "pairing verification failed from $pairing_screen screen"
fi
if ! grep -E '^OK \(1 test\)$' <<< "$instrument_output" >/dev/null; then
    die "pairing verification failed from $pairing_screen screen"
fi
