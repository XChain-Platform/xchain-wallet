// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §35 Settings, Step 5: Language & Region panel.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const sectionPath = join(wsRoot, 'packages', 'core', 'src', 'shared', 'components', 'settings', 'LanguageRegionSection.jsx');
const settingsPath = join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'Settings.jsx');
const englishPath = join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'screens', 'g02a.js');

const src = readFileSync(sectionPath, 'utf8');
const englishSrc = readFileSync(englishPath, 'utf8');

// useSettings + write paths
assert.match(src, /import \{ useSettings \}/, 'imports useSettings');
assert.match(src, /update\(\{\s*language:\s*next\s*\}\)/, 'language write through update({ language })');
assert.match(src, /update\(\{\s*fiatCurrency:\s*next\s*\}\)/, 'currency picker write through update({ fiatCurrency })');

// Language picker (Cluster R FOLLOWUP 4): dynamic from availableLocales()
assert.match(src, /import \{ availableLocales, setLocale as setI18nLocale \} from '\.\.\/\.\.\/\.\.\/i18n\/index\.js'/,
    'imports availableLocales + setLocale from the core i18n module');
assert.match(src, /buildLanguageOptions\(settings\.developerMode === true\)/,
    'derives language options with the developer-mode gate');
assert.match(src, /const codes = availableLocales\(\);[\s\S]*?return codes[\s\S]*?\.map/,
    'buildLanguageOptions reads availableLocales() then maps each code');
assert.match(src, /filter\(\(code\) => developerMode \|\| code !== 'pseudo-rtl'\)/,
    'hides pseudo-rtl unless developer mode is enabled');
assert.match(src, /en:\s*t\('screen\.LanguageRegionSection\.english'/,
    'LANGUAGE_LABELS map uses the English display-name translation key');
assert.match(englishSrc, /"screen\.LanguageRegionSection\.english": "English"/,
    'English dictionary carries the language display name');
assert.match(src, /availableLocales\(\)\.includes\(next\)/,
    'onLanguageChange guards setLocale against unknown locale codes');
assert.match(src, /setI18nLocale\(next\)/, 'onLanguageChange flips the live i18n locale');

// Currency picker covers a sensible breadth of common codes
for (const code of ['USD', 'EUR', 'GBP', 'JPY']) {
    assert.ok(src.includes(`code: '${code}'`), `FIAT_CURRENCIES has '${code}'`);
}
assert.match(src, /placeholder=(?:\{t\('settings\.languageRegion\.searchByCodeOrName'\)\}|"Search by code or name")/, 'currency picker advertises both search fields');
assert.match(src, /currencyDisplay:\s*'symbol'/, 'currency labels derive symbols from Intl');
assert.match(src, /(?:t\('settings\.languageRegion\.noSupportedCurrenciesMatch'\)|No supported currencies match\.)/, 'unsupported searches produce no selectable currency');
assert.doesNotMatch(src, /__custom__|Custom currency code/, 'arbitrary unsupported currencies are not offered');

// Loading / error guards
assert.match(src, /loading\)\s*return\s*<Status/, 'loading state renders Status');
assert.match(src, /error\)\s*return\s*<SettingsLoadError/, 'error state renders the shared settings error');

// Settings.jsx wiring
const settingsSrc = readFileSync(settingsPath, 'utf8');
// The row pages also import the language and currency summary helpers.
assert.match(settingsSrc, /import \{ LanguageRegionSection\b[^}]*\}/, 'Settings.jsx imports LanguageRegionSection');
const idx = settingsSrc.indexOf("id: 'language-region'");
assert.ok(idx >= 0, 'language-region section literal present');
const block = settingsSrc.slice(idx, idx + 600);
assert.match(block, /kind:\s*'panel'/, 'flipped to panel');
assert.match(block, /Component:\s*LanguageRegionSection/, 'wires LanguageRegionSection');

console.log('settings-language-region smoke OK');
