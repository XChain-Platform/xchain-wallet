#!/usr/bin/env bash
# Copyright © 2025-2026 Dankest, LLC
# SPDX-License-Identifier: AGPL-3.0-or-later

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"
out="$root/tmp/contacts-pick-check"
apk="packages/mobile/android/app/build/outputs/apk/debug/app-debug.apk"
ui="packages/mobile/scripts/ui-dump.js"
mkdir -p "$out"

die() { echo "contacts-pick-check: $*" >&2; exit 1; }
adb_run() { adb -e "$@"; }
dump_ui() {
    adb_run shell uiautomator dump /sdcard/xchain-contacts-pick.xml >/dev/null
    adb_run shell cat /sdcard/xchain-contacts-pick.xml | tee "$out/$1.xml"
}
tap_text() {
    local text="$1" file="$2" point deadline=$((SECONDS + 30))
    until point="$(dump_ui "$file" | node "$ui" tap --text "$text")"; do
        [ "$SECONDS" -ge "$deadline" ] && die "could not find $text"
        sleep 1
    done
    read -r x y <<< "$point"
    adb_run shell input tap "$x" "$y"
}

bash packages/mobile/scripts/watch-test.sh gradle :app:installDebug 2>&1 | tee "$out/install.log"
bash packages/mobile/scripts/contacts-permission-check.sh --apk "$apk" 2>&1 \
    | tee "$out/permissions-check.log"

raw_id="$(node --input-type=module - "$out/seed.log" <<'NODE'
import { spawnSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { seedPickContact } from './packages/mobile/scripts/contacts-pick-fixture.js';
const log = process.argv[2];
writeFileSync(log, '');
const run = async (args) => {
    const result = spawnSync('adb', ['-e', ...args], { encoding: 'utf8' });
    appendFileSync(log, `$ adb -e ${args.join(' ')}\n${result.stdout}${result.stderr}`);
    if (result.status !== 0) throw new Error(`adb exited ${result.status}`);
    return result.stdout;
};
process.stdout.write(String(await seedPickContact(run)));
NODE
)" || die "could not record the inserted raw contact id"
[[ "$raw_id" =~ ^[1-9][0-9]*$ ]] || die "unsafe raw contact id"
cleanup() {
    adb_run shell content delete --uri content://com.android.contacts/raw_contacts \
        --where "'_id=$raw_id'" > "$out/cleanup.log" 2>&1 || true
}
trap cleanup EXIT

adb_run logcat -c
adb_run shell am force-stop io.xchain.wallet.android.debug
adb_run shell am start -W -n io.xchain.wallet.android.debug/io.xchain.wallet.android.MainActivity \
    > "$out/start.log"
tap_text Contacts contacts
tap_text 'Add contact' add-contact
deadline=$((SECONDS + 30))
until point="$(dump_ui picker-icon | node --input-type=module --eval '
import { findNode, parseUiDump, tapPoint } from "./packages/mobile/scripts/ui-dump.js";
let xml = "";
for await (const chunk of process.stdin) xml += chunk;
const found = findNode(parseUiDump(xml), { contentDesc: process.argv[1] });
if (!found) process.exit(1);
process.stdout.write(tapPoint(found).join(" "));
' 'Choose from phone contacts')"; do
    [ "$SECONDS" -ge "$deadline" ] && die "could not find the contacts icon"
    sleep 1
done
read -r x y <<< "$point"
adb_run shell input tap "$x" "$y"
tap_text 'Pick Fixture' system-picker

printf '%s\n' '["Review Import","+1 555 0100","pick.fixture@example.com","Springfield"]' \
    > "$out/expected.json"
deadline=$((SECONDS + 30))
until dump_ui review | node "$ui" missing "$out/expected.json" > "$out/missing.txt"; do
    [ "$SECONDS" -ge "$deadline" ] \
        && die "review is missing $(cat "$out/missing.txt")"
    sleep 1
done
adb_run logcat -d > "$out/logcat.txt"
grep -Fq 'pluginId: XChainContacts, methodName: pick' "$out/logcat.txt" \
    || die "Capacitor pick call was not logged"
echo "contacts pick check: PASS"
