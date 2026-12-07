#!/usr/bin/env bash
# Copyright © 2025-2026 Dankest, LLC
# SPDX-License-Identifier: AGPL-3.0-or-later

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"

die() { echo "contacts-permission-check: $*" >&2; exit 2; }
usage() { die "usage: packages/mobile/scripts/contacts-permission-check.sh [--apk <path>] [--aapt2 <path>]"; }

apk=""
aapt2=""
while [ "$#" -gt 0 ]; do
    case "$1" in
        --apk)
            [ "$#" -ge 2 ] && [ -n "$2" ] || usage
            apk="$2"
            shift 2
            ;;
        --aapt2)
            [ "$#" -ge 2 ] && [ -n "$2" ] || usage
            aapt2="$2"
            shift 2
            ;;
        *) usage ;;
    esac
done

if [ -n "$apk" ]; then
    [ -f "$apk" ] || die "APK not found: $apk"
else
    bash packages/mobile/scripts/watch-test.sh gradle :app:assembleDebug
    apk="packages/mobile/android/app/build/outputs/apk/debug/app-debug.apk"
    [ -f "$apk" ] || die "APK not found: $apk"
fi

if [ -n "$aapt2" ]; then
    [ -x "$aapt2" ] || die "aapt2 not found: $aapt2"
else
    android_sdk="${XCHAIN_ANDROID_SDK:-/opt/homebrew/share/android-commandlinetools}"
    aapt2="$(node --input-type=module - "$android_sdk/build-tools" <<'NODE'
import { accessSync, constants, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const buildTools = process.argv[2];
if (existsSync(buildTools)) {
    const versions = readdirSync(buildTools, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((version) => {
            try {
                accessSync(join(buildTools, version, 'aapt2'), constants.X_OK);
                return true;
            } catch {
                return false;
            }
        })
        .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
    if (versions.length > 0) process.stdout.write(join(buildTools, versions.at(-1), 'aapt2'));
}
NODE
)"
    [ -n "$aapt2" ] || aapt2="$android_sdk/build-tools/*/aapt2"
    [ -x "$aapt2" ] || die "aapt2 not found: $aapt2"
fi

output_dir="$root/tmp/contacts-pick-check"
permissions_file="$output_dir/apk-permissions.txt"
mkdir -p "$output_dir"
"$aapt2" dump permissions "$apk" > "$permissions_file"

if node --input-type=module - "$permissions_file" "$root/packages/mobile/scripts/contacts-pick-fixture.js" <<'NODE'
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [permissionsFile, fixtureModule] = process.argv.slice(2);
const { hasReadContactsPermission } = await import(pathToFileURL(fixtureModule));
process.exit(hasReadContactsPermission(readFileSync(permissionsFile, 'utf8')) ? 0 : 1);
NODE
then
    echo "contacts permission: PRESENT"
    exit 1
fi

echo "contacts permission: ABSENT"
