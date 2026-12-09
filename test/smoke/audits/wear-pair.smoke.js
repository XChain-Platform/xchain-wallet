// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const script = readFileSync(
    new URL('../../../packages/mobile/scripts/wear-pair.sh', import.meta.url),
    'utf8',
);

assert.match(script, /com\.google\.android\.apps\.wear\.companion/);
assert.match(script, /com\.google\.android\.wearable\.app/);
assert.match(
    script,
    /for package in com\.google\.android\.apps\.wear\.companion com\.google\.android\.wearable\.app; do/,
);
assert.match(script, /shell monkey -p "\$companion_package" --pct-syskeys 0/);
assert.match(
    script,
    /if \[ "\$companion_package" = com\.google\.android\.apps\.wear\.companion \]; then/,
);
assert.match(script, /companion_screen.*'Set up watch'/s);
assert.match(script, /forward tcp:0 tcp:5601/);
assert.match(script, /reverse tcp:5601 "tcp:\$bridge_port"/);
assert.match(
    script,
    /com\.google\.android\.gms\.wearable\.EMULATOR[\s\S]*refresh-emulator-connection/,
);
assert.match(script, /pm grant "\$companion_package" android\.permission\.BLUETOOTH_CONNECT/);
assert.match(script, /pairing verification failed from \$pairing_screen screen/);
assert.match(
    script,
    /else\n\s+adb_for "\$phone_serial" forward tcp:5601 tcp:5601\n\s+if ! tap_content_desc 'More options'; then[\s\S]*tap_text 'Pair with emulator'[\s\S]*tap_text 'Pair'\n/,
);
assert.match(script, /content-desc=\/ text=\/.*ui-dump\.js tap --text/s);
assert.match(script, /if \[ "\$\{1:-\}" = --stop ]; then stop_started; exit 0; fi/);
assert.match(script, /if \[ "\$\{1:-\}" = --device ]; then/);
assert.doesNotMatch(script, /\|\s*grep\s+-[A-Za-z]*q[A-Za-z]*/);

assert.match(
    script,
    /install_apk\(\).*INSTALL_FAILED_UPDATE_INCOMPATIBLE.*uninstall "\$package".*install -r "\$apk".*failed to install \$package after uninstall retry/s,
);
assert.match(
    script,
    /install_apk "\$phone_serial" io\.xchain\.wallet\.android\.debug \\\n\s+packages\/mobile\/android\/app\/build\/outputs\/apk\/debug\/app-debug\.apk/,
);
assert.match(
    script,
    /install_apk "\$phone_serial" io\.xchain\.wallet\.android\.debug\.test \\\n\s+packages\/mobile\/android\/app\/build\/outputs\/apk\/androidTest\/debug\/app-debug-androidTest\.apk/,
);
assert.match(
    script,
    /install_apk "\$watch_serial" io\.xchain\.wallet\.android\.debug \\\n\s+packages\/mobile\/android\/wear\/build\/outputs\/apk\/debug\/wear-debug\.apk/,
);
assert.equal(script.match(/^install_apk "\$(?:phone|watch)_serial"/gm)?.length, 3);

console.log('wear-pair: 21 checks passed');
