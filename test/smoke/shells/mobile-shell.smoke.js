// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for the Capacitor mobile shell scaffold (§11 stage S1).
//
// Everything here is a claim the Android build makes that NOTHING ELSE in
// this repo's CI can check: the native build needs a JDK and the Android SDK,
// which the test lane does not have, so these files would otherwise be
// reviewed once and then drift silently. Each assertion below is a decision
// with a paper trail, not a style preference:
//
//   1. Layout: the scaffold's files exist, and the native project is the one
//      Capacitor generates (gradlew, settings.gradle, manifest).
//   2. capacitor.config.json: applicationId = D1, webDir = the staged copy of
//      the web build, androidScheme = https. That last one is load-bearing:
//      it satisfies the wallet's origin policy and keeps camera, clipboard
//      and hardware-signer APIs available.
//   3. minSdkVersion = 26 (D2).
//   4. versionCode/versionName come from the generated version.properties,
//      never a literal and never a counter (§7).
//   5. Exactly one exported component (§1 deep-link invariant): a second
//      exported activity, receiver or service is an entry point into a wallet
//      that no unlock screen guards.
//   6. No Firebase or FCM wiring (§1, §9: push is a non-goal; play-services-wearable is the one Play Services dependency).
//   7. Keystores and the generated version file are ignored by git (K9/K10
//      custody, §4).
//   8. When both trees exist, the staged webDir is byte-identical to
//      packages/web/dist: the mobile shell ships the web shell's bytes or it
//      is not the same wallet.
//   9. Native launch screens have light and dark backgrounds, keep their mark
//      bounded on tablets, and hand off through the platform readiness path.

import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { docsAvailable, readDoc, WALLET_DOCS } from '../_docs-repo.js';
import { withEnglishCopy } from '../_localized-source.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const mobile = join(wsRoot, 'packages', 'mobile');
const android = join(mobile, 'android');

// --- 1. Layout --------------------------------------------------------

for (const rel of [
    'package.json',
    'capacitor.config.json',
    'README.md',
    'scripts/build.js',
    'scripts/version.js',
    'android/gradlew',
    'android/settings.gradle',
    'android/variables.gradle',
    'android/build.gradle',
    'android/app/build.gradle',
    'android/app/src/main/AndroidManifest.xml',
]) {
    assert.ok(existsSync(join(mobile, rel)), `mobile scaffold has ${rel}`);
}

const pkg = JSON.parse(readFileSync(join(mobile, 'package.json'), 'utf8'));
assert.equal(pkg.name, '@xchain-wallet/mobile');
assert.equal(pkg.private, true, 'mobile package is private (never published to npm)');
// The dependency is what orders `pnpm -r build`: web's dist has to exist
// before this package can stage it.
assert.ok(
    pkg.dependencies['@xchain-wallet/web'],
    'mobile depends on the web shell so the SPA is built first',
);

// --- 2. Capacitor config ----------------------------------------------

const capConfig = JSON.parse(readFileSync(join(mobile, 'capacitor.config.json'), 'utf8'));
assert.equal(capConfig.appId, 'io.xchain.wallet.android',
    'D1 (revised 2026-07-31): every shell carries its own suffix under the io.xchain.wallet parent');
assert.equal(capConfig.webDir, 'www', 'webDir is the staged copy of the web build');
assert.equal(
    capConfig.server?.androidScheme,
    'https',
    'androidScheme https: the wallet and device APIs require a secure context',
);
assert.deepEqual(
    capConfig.server?.allowNavigation,
    [],
    'remote origins stay in the system browser instead of entering the wallet WebView',
);
assert.equal(
    capConfig.android?.allowMixedContent,
    false,
    'mixed content refused in the WebView',
);
assert.equal(
    capConfig.plugins?.SystemBars?.style,
    'DEFAULT',
    'native system bars start with content that contrasts with the active splash appearance',
);

// --- 2a. Native splash configuration ---------------------------------

// Android's SplashScreen theme owns the handoff to the post-splash theme.
// Keeping the artwork in the animated-icon slot gives it a bounded box on
// phones and tablets; a window background bitmap instead scales to the whole
// viewport. The night override uses the same two page-background tokens as
// the SPA, so the native and web frames meet without a color flash.
const lightSplashStyles = readFileSync(
    join(android, 'app', 'src', 'main', 'res', 'values', 'styles.xml'),
    'utf8',
);
const darkSplashStyles = readFileSync(
    join(android, 'app', 'src', 'main', 'res', 'values-night', 'styles.xml'),
    'utf8',
);
for (const [mode, styles, background, lightBars] of [
    ['light', lightSplashStyles, '#FFFFFF', 'true'],
    ['dark', darkSplashStyles, '#0B0F17', 'false'],
]) {
    assert.match(
        styles,
        new RegExp(`<item name="windowSplashScreenBackground">${background}</item>`),
        `${mode} Android splash background matches the SPA theme token`,
    );
    assert.match(
        styles,
        /<item name="windowSplashScreenAnimatedIcon">@mipmap\/ic_launcher_foreground<\/item>/,
        `${mode} Android splash keeps its mark in the platform's bounded icon slot`,
    );
    assert.match(
        styles,
        /<item name="postSplashScreenTheme">@style\/AppTheme\.NoActionBar<\/item>/,
        `${mode} Android splash hands off when the shell content is ready`,
    );
    assert.match(
        styles,
        new RegExp(`<item name="android:windowLightStatusBar">${lightBars}</item>`),
        `${mode} Android splash keeps system-bar content legible`,
    );
    assert.doesNotMatch(
        styles,
        /<item name="android:background">@drawable\/splash<\/item>/,
        `${mode} Android splash must not stretch a viewport-sized bitmap`,
    );
}

const iosLaunch = readFileSync(
    join(mobile, 'ios', 'App', 'App', 'Base.lproj', 'LaunchScreen.storyboard'),
    'utf8',
);
assert.match(
    iosLaunch,
    /<color key="backgroundColor" systemColor="systemBackgroundColor"\/>/,
    'iOS launch background follows the active light or dark system appearance',
);
assert.match(
    iosLaunch,
    /<color key="textColor" systemColor="labelColor"\/>/,
    'iOS launch mark stays legible in both appearances',
);
assert.doesNotMatch(
    iosLaunch,
    /image="Splash"|contentMode="scaleAspectFill"/,
    'iOS launch view must not scale a square bitmap across iPad windows',
);

// --- 3 + 4. Gradle: SDK floor and tag-derived version -----------------

const variables = readFileSync(join(android, 'variables.gradle'), 'utf8');
assert.match(variables, /minSdkVersion\s*=\s*26\b/, 'D2: minSdkVersion is 26');

const appGradle = readFileSync(join(android, 'app', 'build.gradle'), 'utf8');
assert.match(
    appGradle,
    /applicationId "io\.xchain\.wallet\.android"/,
    'D1 in the Gradle config too',
);
assert.match(
    appGradle,
    /namespace = "io\.xchain\.wallet\.android"/,
    'the Java namespace tracks the applicationId; Capacitor generates the two'
    + ' together and a half-renamed project still compiles',
);
// The rename has to reach the source tree too, not just the Gradle strings: a
// stale package directory is exactly the kind of leftover that builds fine
// until an intent filter or a FileProvider authority stops resolving.
assert.ok(
    existsSync(join(
        android, 'app', 'src', 'main', 'java', 'io', 'xchain', 'wallet', 'android',
        'MainActivity.java',
    )),
    'MainActivity lives under the io.xchain.wallet.android package directory',
);
assert.ok(
    !existsSync(join(
        android, 'app', 'src', 'main', 'java', 'io', 'xchain', 'wallet', 'MainActivity.java',
    )),
    'no MainActivity left behind at the pre-rename package path',
);
// BridgeActivity (via AppCompatActivity) declares onStart public, and Java
// refuses an override that narrows it to protected, so the APK fails to compile.
const mainActivityJava = readFileSync(join(
    android, 'app', 'src', 'main', 'java', 'io', 'xchain', 'wallet', 'android',
    'MainActivity.java',
), 'utf8');
for (const hook of ['onStart', 'onResume', 'onPause', 'onStop', 'onDestroy', 'onRestart']) {
    assert.doesNotMatch(
        mainActivityJava,
        new RegExp(`\\b(?:protected|private)\\s+void\\s+${hook}\\s*\\(`),
        `MainActivity keeps ${hook} public, as BridgeActivity declares it`,
    );
}
assert.match(
    appGradle,
    /versionCode versionProps\['versionCode'\]/,
    'versionCode is read from version.properties',
);
assert.match(
    appGradle,
    /versionName versionProps\['versionName'\]/,
    'versionName is read from version.properties',
);
assert.doesNotMatch(
    appGradle,
    /^\s*versionCode\s+\d/m,
    'no literal versionCode: a number uploaded once is spent for the life of the app',
);
assert.match(
    appGradle,
    /throw new GradleException/,
    'a missing version.properties fails the build instead of defaulting',
);

// The formula is the contract between the tag and the store listing; assert it
// here as well as in the unit suite so the smoke lane alone would catch a
// change to it.
const { versionCodeFromTag } = await import(
    pathToFileURL(join(mobile, 'scripts', 'version.js')).href
);
// Stable sits at build 50, not 0: betas occupy 1-49 below it so a closed-track
// tester can be promoted to production, and respins 51-99 above (rails §2,
// Which superseded this spec's original stable-at-0 formula).
assert.equal(versionCodeFromTag('v0.333.1'), 3330150, 'rails §2 worked example');
assert.ok(
    versionCodeFromTag('v0.333.1-beta.1') < versionCodeFromTag('v0.333.1'),
    'a beta sorts below the stable it precedes',
);

// --- 5. Exported components -------------------------------------------

const manifest = readFileSync(
    join(android, 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf8',
);
const exportedTrue = manifest.match(/android:exported="true"/g) || [];
assert.equal(
    exportedTrue.length,
    1,
    'exactly one exported component (the launcher activity); every other'
    + ' activity, receiver, provider and service stays internal',
);
assert.match(manifest, /android:name="\.MainActivity"[\s\S]*?android:exported="true"/);
assert.match(
    manifest,
    /androidx\.core\.content\.FileProvider[\s\S]*?android:exported="false"/,
    'the FileProvider is not exported',
);
for (const component of manifest.matchAll(/<(activity|receiver|provider)\b([\s\S]*?)\/?>(?:\s*<\/\1>)?/g)) {
    assert.match(
        component[2],
        /android:exported="(?:true|false)"/,
        `every ${component[1]} declares android:exported explicitly`,
    );
}

// --- 6. No Firebase or FCM --------------------------------------------

const rootGradle = readFileSync(join(android, 'build.gradle'), 'utf8');
for (const [name, text] of [['app/build.gradle', appGradle], ['build.gradle', rootGradle]]) {
    assert.doesNotMatch(
        text,
        /^\s*(classpath|apply plugin:).*google-services/m,
        `${name} does not wire google-services (push/FCM is a non-goal)`,
    );
}

const wearGradle = readFileSync(join(android, 'wear', 'build.gradle'), 'utf8');
assert.match(
    readFileSync(join(android, 'settings.gradle'), 'utf8'),
    /include ':wear'/,
    'the Android project includes the Wear application module',
);
assert.match(wearGradle, /applicationId 'io\.xchain\.wallet\.android'/);
assert.match(wearGradle, /applicationIdSuffix '\.debug'/);
assert.match(wearGradle, /minSdk = 30\b/);
assert.match(wearGradle, /compileSdk = rootProject\.ext\.compileSdkVersion/);
assert.match(wearGradle, /targetSdk = rootProject\.ext\.targetSdkVersion/);
assert.match(
    wearGradle,
    /test\/fixtures\/watch/,
    'Wear unit tests read the shared cross-platform watch fixtures',
);
assert.match(
    wearGradle,
    /com\.google\.android\.gms:play-services-wearable:\$wearPlayServicesVersion/,
    'Wear uses the one allowed Play Services dependency at its central pin',
);
assert.doesNotMatch(
    wearGradle,
    /^\s*(classpath|apply plugin:).*google-services/m,
    'wear/build.gradle does not wire google-services',
);

// --- 7. Ignore rules for key material and generated files -------------

const androidIgnore = readFileSync(join(android, '.gitignore'), 'utf8');
for (const pattern of ['*.jks', '*.keystore', 'version.properties']) {
    assert.ok(
        androidIgnore.split('\n').some((line) => line.trim() === pattern),
        `android/.gitignore ignores ${pattern}`,
    );
}
const rootIgnore = readFileSync(join(wsRoot, '.gitignore'), 'utf8');
assert.ok(
    rootIgnore.split('\n').some((line) => line.trim() === '/packages/mobile/www'),
    'the staged webDir is not committed',
);

// --- 8. Staged assets are the web shell's bytes -----------------------

function hashTree(root) {
    const out = new Map();
    const walk = (dir) => {
        for (const name of readdirSync(dir).sort()) {
            const full = join(dir, name);
            if (statSync(full).isDirectory()) walk(full);
            else {
                out.set(
                    relative(root, full),
                    createHash('sha256').update(readFileSync(full)).digest('hex'),
                );
            }
        }
    };
    walk(root);
    return out;
}

const webDist = join(wsRoot, 'packages', 'web', 'dist');
const www = join(mobile, 'www');
const WEBDIR_STAMP_FILE = 'webdir-stamp.txt';
if (existsSync(webDist) && existsSync(www)) {
    const distHashes = hashTree(webDist);
    const wwwHashes = hashTree(www);
    // The one file the staging step adds rather than copies: a content hash of
    // everything else, so Gradle can refuse to package a bundle that is not
    // this one (see below). Excluded here rather than the assertion loosened,
    // so any OTHER extra file still fails.
    assert.ok(wwwHashes.delete(WEBDIR_STAMP_FILE), 'the staged webDir carries its stamp');
    assert.deepEqual(
        [...wwwHashes.entries()].sort(),
        [...distHashes.entries()].sort(),
        'the staged webDir is otherwise byte-identical to packages/web/dist',
    );
    // The stamp is only a guard if both halves of it agree on the filename,
    // and Gradle cannot import the JS that writes it.
    const buildJs = readFileSync(join(mobile, 'scripts', 'build.js'), 'utf8');
    const appGradle = readFileSync(join(mobile, 'android', 'app', 'build.gradle'), 'utf8');
    assert.match(buildJs, new RegExp(`WEBDIR_STAMP_FILE = '${WEBDIR_STAMP_FILE}'`));
    assert.ok(
        appGradle.includes(`../../www/${WEBDIR_STAMP_FILE}`)
        && appGradle.includes(`src/main/assets/public/${WEBDIR_STAMP_FILE}`),
        'Gradle compares the staged stamp against the packaged one, by the same name',
    );
    assert.match(
        appGradle,
        /NOT the one staged/,
        'and refuses the build rather than warning: a stale bundle looks like a working one',
    );
} else {
    // Not a skip that hides a failure: without a web build there is nothing to
    // compare, and the build script itself refuses to stage in that state.
    console.log('  (web dist or staged www absent: asset-parity check not applicable)');
}

// --- 9. S2: the native vault plugin -----------------------------------
//
// The Java below is compiled by nothing on this machine (no JDK, no Android
// SDK), so these checks are the only thing standing between a rename on one
// side of the bridge and a wallet that silently falls back to WebView storage.
// The contract is a set of method names shared by two languages; assert it.

const vaultDir = join(
    android, 'app', 'src', 'main', 'java', 'io', 'xchain', 'wallet', 'android', 'vault',
);
for (const rel of [
    'XChainVaultPlugin.java',
    'VaultStore.java',
    'VaultBiometricSidecar.java',
    'VaultReadResult.java',
]) {
    assert.ok(existsSync(join(vaultDir, rel)), `native vault has ${rel}`);
}

const pluginJava = readFileSync(join(vaultDir, 'XChainVaultPlugin.java'), 'utf8');
const nativeVaultJs = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'storage', 'nativeVault.js'), 'utf8',
);
const pluginNameJs = /PLUGIN_NAME = '([^']+)'/.exec(nativeVaultJs)?.[1];
assert.equal(pluginNameJs, 'XChainVault', 'JS names the plugin XChainVault');
assert.match(
    pluginJava,
    new RegExp(`@CapacitorPlugin\\(name = "${pluginNameJs}"\\)`),
    'the Java plugin registers under the name the JS looks up',
);

// Every method the JS calls must exist natively. A missing one is not a
// compile error on either side: it surfaces at runtime as an unavailable
// vault, on a device holding the only copy of someone's wallet.
const declaredNatively = new Set(
    [...pluginJava.matchAll(/@PluginMethod\s+public void (\w+)\(/g)].map((m) => m[1]),
);
const jsSources = [
    nativeVaultJs,
    readFileSync(join(wsRoot, 'packages', 'web', 'src', 'storage', 'CapacitorStorageBackend.js'), 'utf8'),
    readFileSync(join(wsRoot, 'packages', 'web', 'src', 'storage', 'backends.js'), 'utf8'),
    readFileSync(join(wsRoot, 'packages', 'web', 'src', 'storage', 'nativeBiometricProvider.js'), 'utf8'),
    readFileSync(join(wsRoot, 'packages', 'web', 'src', 'update', 'installOrigin.js'), 'utf8'),
    readFileSync(join(wsRoot, 'packages', 'web', 'src', 'update', 'directUpdateCheck.js'), 'utf8'),
].join('\n');
const calledFromJs = new Set(
    [...jsSources.matchAll(/callNativeVault\(\s*'(\w+)'/g)].map((m) => m[1]),
);
assert.ok(calledFromJs.size >= 8, `expected the full method surface, saw ${calledFromJs.size}`);
for (const method of calledFromJs) {
    assert.ok(
        declaredNatively.has(method),
        `XChainVaultPlugin.java implements ${method}() (called from the web shell)`,
    );
}

// Registration ordering is the failure that looks like nothing: a plugin
// registered after super.onCreate() is absent from the bridge map, so the
// wallet quietly uses IndexedDB in an app whose backup posture assumes it
// does not.
const mainActivity = readFileSync(
    join(android, 'app', 'src', 'main', 'java', 'io', 'xchain', 'wallet', 'android', 'MainActivity.java'),
    'utf8',
);
function assertRelativeOrder(source, first, second, firstShouldPrecede, message) {
    const firstPosition = source.indexOf(first);
    const secondPosition = source.indexOf(second);
    assert.ok(firstPosition >= 0, `missing ${first}`);
    assert.ok(secondPosition >= 0, `missing ${second}`);
    assert.ok(firstShouldPrecede
        ? firstPosition < secondPosition
        : firstPosition > secondPosition, message);
}

for (const plugin of [
    'XChainVaultPlugin',
    'XChainLinksPlugin',
    'XChainSplashPlugin',
    'XChainAppPlugin',
    'XChainClipboardPlugin',
    'XChainWatchPlugin',
    'XChainNotifyPlugin',
    'XChainActivityPlugin',
]) {
    const registration = `registerPlugin(${plugin}.class)`;
    assert.ok(mainActivity.includes(registration), `${plugin} is registered`);
    assertRelativeOrder(
        mainActivity,
        registration,
        'super.onCreate(',
        true,
        `${plugin} is registered before super.onCreate builds the bridge`,
    );
}
const contactsDir = join(
    android, 'app', 'src', 'main', 'java', 'io', 'xchain', 'wallet', 'android', 'contacts',
);
const contactsBase = readFileSync(join(contactsDir, 'XChainContactsPlugin.java'), 'utf8');
const contactsPick = readFileSync(join(contactsDir, 'XChainContactsPickPlugin.java'), 'utf8');
assert.match(contactsBase, /@CapacitorPlugin\(name = "XChainContacts"\)/, 'base contacts plugin names XChainContacts');
assert.match(contactsBase, /@PluginMethod\s+public void saveCard\(PluginCall call\)/, 'base contacts plugin exposes saveCard');
assert.match(contactsBase, /new Intent\(Intent\.ACTION_CREATE_DOCUMENT\)/, 'saveCard opens the document creator');
assert.match(contactsBase, /setType\("text\/vcard"\)/, 'saveCard identifies vCard content');
assert.match(contactsBase, /addCategory\(Intent\.CATEGORY_OPENABLE\)/, 'saveCard requests an openable document');
assert.match(contactsBase, /putExtra\(Intent\.EXTRA_TITLE, call\.getString\("fileName"\)\)/, 'saveCard supplies the file name');
assertRelativeOrder(
    contactsBase,
    'call.getData().remove("text")',
    'startActivityForResult(call, intent, "saveCardResult")',
    true,
    'saveCard removes text from restorable call data before launching the document creator',
);
assert.match(contactsPick, /@CapacitorPlugin\(name = "XChainContacts"\)/, 'the subclass repeats the annotation, which is not inherited');
assert.match(contactsPick, /class XChainContactsPickPlugin extends XChainContactsPlugin/, 'pick plugin extends the base');
assert.match(contactsPick, /static final boolean RELEASE_PROVEN = false;/, 'release proof flag starts false');
assert.match(contactsPick, /startActivityForResult\(call, intent, "pickResult"\)/, 'pick goes through the activity result callback');
assert.match(contactsPick, /catch \(SecurityException error\)[\s\S]{0,80}?call\.reject\("UNREADABLE", "UNREADABLE"\)/, 'unreadable rejects with a valueless code');
assert.match(contactsPick, /put\("cancelled", true\)/, 'cancel resolves cancelled');
assert.match(
    mainActivity,
    /FLAG_DEBUGGABLE\) != 0;\s*if \(debuggable \|\| XChainContactsPickPlugin\.RELEASE_PROVEN\) \{\s*registerPlugin\(XChainContactsPickPlugin\.class\);\s*\} else \{\s*registerPlugin\(XChainContactsPlugin\.class\);/,
    'the pick plugin registers only when debuggable or release-proven, else the base',
);
assertRelativeOrder(
    mainActivity,
    'registerPlugin(XChainContactsPlugin.class)',
    'super.onCreate(',
    true,
    'contacts plugin registers before the bridge is built',
);
assert.ok(!/READ_CONTACTS/.test(manifest), 'no contacts permission');
assert.match(
    mainActivity,
    /BackgroundActivityWorker\.enqueue\(this\)/,
    'the background activity worker is enqueued after startup',
);

// SSC-1: the plugins Capacitor registers FOR us, which the rule about
// registering only what we use does not otherwise reach.
//
// Measured on an API 36 emulator (2026-08-01): before this removal, ordinary
// page script could call `Capacitor.Plugins.CapacitorHttp.request(...)` and
// get an HTTP 200 body back from a third-party origin. That request is made
// by the NATIVE stack, so the WebView's CSP - which §1 calls one of the two
// real boundaries - does not constrain it at all.
assert.match(
    mainActivity,
    /dropUnusedCapacitorPlugins\(\)/,
    'SSC-1: CapacitorHttp/CapacitorCookies must be dropped from the bridge registry',
);
assertRelativeOrder(
    mainActivity,
    'dropUnusedCapacitorPlugins()',
    'super.onCreate(',
    false,
    'the removal runs AFTER super.onCreate: the bridge (and its registry) does'
    + ' not exist before it',
);
for (const unused of ['CapacitorHttp', 'CapacitorCookies']) {
    assert.match(
        mainActivity,
        new RegExp(`"${unused}"`),
        `SSC-1: ${unused} is a general-purpose native capability this app never uses`,
    );
}
assert.match(
    mainActivity,
    /getBridge\(\)\.getPlugin\(name\) != null[\s\S]{0,200}?throw new IllegalStateException/,
    'the removal is asserted through the same lookup the bridge dispatches with:'
    + ' removing from the wrong map would otherwise look exactly like success',
);
assert.match(
    mainActivity,
    /catch \(NoSuchFieldException \| IllegalAccessException e\) \{[\s\S]{0,300}?throw new IllegalStateException/,
    'a Capacitor upgrade that moves Bridge.plugins must FAIL LOUDLY: a security'
    + ' control that silently stops applying is worse than one never added,'
    + ' because the spec still claims it',
);

// SSC-1 door 2: the native HTTP proxy, which does NOT go through the
// plugin registry, so everything above leaves it wide open.
//
// Measured on an API 36 emulator (2026-08-01), before the block:
//   fetch('/_capacitor_http_interceptor_?u=<any url>')
//   -> status 200, 559 bytes, the target's real body, from a fresh iframe
//      realm as well as the main one.
//
// That is a genuine CSP bypass rather than a surface the CSP misses: the URL
// requested is https://localhost/... - the app's OWN origin - so
// `connect-src 'self'` permits it and the cross-origin fetch happens natively
// afterwards. `WebViewLocalServer.shouldInterceptRequest` checks that prefix
// before its own URI matcher and reads the target from the `u` parameter.
// Comments stripped for the assertions below. This file's javadoc quotes the
// very strings and status codes being asserted, so matching the raw text
// passes on prose alone: a draft of this guard let "refusal downgraded to a
// null return" through, because the word 403 still appeared in a comment
// explaining why a 403 was used.
const proxyClient = readFileSync(
    join(
        android,
        'app/src/main/java/io/xchain/wallet/android/security/NoNativeHttpProxyWebViewClient.java',
    ),
    'utf8',
)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

// Assert the CALL from inside onCreate, not merely that a method by this name
// exists: deleting the call site while leaving the definition is what a bad
// merge does, and the iOS twin's first guard passed exactly that case.
const onCreateBody = mainActivity.match(
    /public void onCreate\(Bundle savedInstanceState\) \{([\s\S]*?)\n    \}/,
);
assert.ok(onCreateBody, 'MainActivity still overrides onCreate');
assert.match(
    onCreateBody[1],
    /blockNativeHttpProxy\(\)/,
    'SSC-1 door 2: onCreate must install the WebViewClient that refuses'
    + ' /_capacitor_http_interceptor_',
);
assertRelativeOrder(
    mainActivity,
    'blockNativeHttpProxy()',
    'super.onCreate(',
    false,
    'the swap runs AFTER super.onCreate: the bridge does not exist before it',
);
for (const proxyPath of ['/_capacitor_http_interceptor_', '/_capacitor_https_interceptor_']) {
    assert.ok(
        proxyClient.includes(`"${proxyPath}"`),
        `SSC-1: ${proxyPath} must be refused (the two are NOT prefixes of each other,`
        + ' so covering only the live name silently drops the alias)',
    );
}
assert.match(
    proxyClient,
    /403/,
    'the refusal must be an ANSWER, not a null return: null means "not handled" and'
    + ' hands the request straight back to the loader',
);
assert.match(
    proxyClient,
    /extends BridgeWebViewClient[\s\S]*?shouldInterceptRequest/,
    'the refusal must sit in shouldInterceptRequest, the same call the proxy would'
    + ' have been served from - a JS-layer patch is not a control, because'
    + " frame-src 'self' yields a fresh unpatched fetch from an iframe realm",
);
assert.match(
    mainActivity,
    /getWebViewClient\(\) instanceof NoNativeHttpProxyWebViewClient[\s\S]{0,300}?throw new IllegalStateException/,
    'the swap must be asserted and FAIL LOUDLY: a client something later replaces'
    + ' would look exactly like success',
);

// Biometric lifecycle: the three properties that make the sidecar safe. Each
// has a convenient wrong version (a validity window, weak biometrics, a key
// that survives re-enrollment), so assert the right ones are present.
const sidecarJava = readFileSync(join(vaultDir, 'VaultBiometricSidecar.java'), 'utf8');
assert.match(
    sidecarJava,
    /setUserAuthenticationParameters\(0, KeyProperties\.AUTH_BIOMETRIC_STRONG\)/,
    'auth-per-use (0 seconds), not a validity window',
);
assert.match(
    sidecarJava,
    /setInvalidatedByBiometricEnrollment\(true\)/,
    'enrolling a new biometric destroys the wrap',
);
assert.match(
    sidecarJava,
    /setAllowedAuthenticators\(BiometricManager\.Authenticators\.BIOMETRIC_STRONG\)/,
    'Class 3 only',
);
assert.doesNotMatch(
    sidecarJava,
    /setDeviceCredentialAllowed\(true\)|DEVICE_CREDENTIAL/,
    'no device-credential fallback: the PIN must not stand in for the biometric',
);
assert.match(
    sidecarJava,
    /new BiometricPrompt\.CryptoObject\(cipher\)/,
    'the prompt is bound to the cipher it authorizes',
);

// The vault blob's write discipline (§1): fsync before publish, and never
// overwrite something that could not be read.
const storeJava = readFileSync(join(vaultDir, 'VaultStore.java'), 'utf8');
assert.match(storeJava, /getFD\(\)\.sync\(\)/, 'payload is fsynced before the rename');
assert.match(storeJava, /renameTo\(live\)/, 'published by rename, not by writing in place');
assert.match(
    storeJava,
    /if \(!read\(\)\.isReadable\(\)\)/,
    'a save is refused when the current vault cannot be read',
);
assert.match(storeJava, /setUnlockedDeviceRequired\(true\)/, 'ciphertext unreadable while locked');

// Permissions stay at exactly what ships (§5 review surface).
const permissions = [...manifest.matchAll(/uses-permission[\s\S]*?android:name="([\w.]+)"/g)]
    .map((m) => m[1])
    .sort();
assert.deepEqual(
    permissions,
    [
        'android.permission.CAMERA',
        'android.permission.INTERNET',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.USE_BIOMETRIC',
        'android.permission.USE_FINGERPRINT',
        'android.permission.VIBRATE',
    ],
    'exactly six permissions: internet, vibrate (haptics), camera (QR), notifications, and the'
    + ' two spellings of biometric. Every addition here is store-review surface (§5) and has to'
    + ' earn its place against a shipped feature.',
);
assert.doesNotMatch(
    manifest,
    /android\.permission\.(?:READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|MANAGE_EXTERNAL_STORAGE)/,
    'legacy and broad storage permissions stay out of the manifest',
);
assert.match(
    manifest,
    /USE_FINGERPRINT"\s*\n?\s*android:maxSdkVersion="27"/,
    'the legacy fingerprint permission is capped at API 27',
);
// The rationale copy lives in the English dictionary; reading it in place keeps
// the check true when the smoke runs without the runner's English-copy loader.
const qrScanner = withEnglishCopy(
    readFileSync(join(wsRoot, 'packages', 'core', 'src', 'ui', 'QrScanner.jsx'), 'utf8'),
);
assert.match(
    qrScanner,
    /data-testid="qr-scanner-camera-rationale"[\s\S]*?uses the camera only to scan QR codes[\s\S]*?paste the code instead/,
    'the JS shell explains camera use and the paste alternative before Android prompts',
);
assert.match(
    qrScanner,
    /cameraRationaleAccepted[\s\S]*?!cameraRationaleAccepted[\s\S]*?getUserMedia/,
    'the Android rationale gate runs before getUserMedia requests camera permission',
);

// --- 10. S3: deep links, camera, ceremony -----------------------------

// One exported component still, now carrying three intent filters. A deep
// link that arrives at a second exported activity is an entry point no
// unlock screen guards, which is why the count above is asserted at 1 and
// the filters are asserted to live on the launcher activity.
assert.match(
    manifest,
    /android:autoVerify="true"/,
    'App Links are auto-verified against assetlinks.json',
);
// THE CLAIM IS A PREFIX, AND THE PREFIX IS THE WHOLE SCOPE.
// assetlinks.json carries no paths, so nothing outside this one attribute
// narrows what Android hands the app. It read `/wallet`, which also matches
// `https://xchain.io/wallet/privacy/` and `/wallet/support/` - the privacy and
// support URLs the Play and App Store listings publish - so a reviewer or a
// user tapping either from the listing opened the wallet instead of the page,
// and the parser (rightly) refused the path, leaving the app on its default
// view and the document unread. The assertions below check the RELATIONSHIPS
// rather than the literal string: what Android claims, what the shared parser
// unwraps, and what the store listings publish are three files that have to
// agree, and each was individually defensible while they disagreed.
const httpsFilter = /<data android:scheme="https" android:host="xchain\.io" android:pathPrefix="([^"]+)" \/>/
    .exec(manifest);
assert.ok(httpsFilter, 'no https App Link data element with a pathPrefix on xchain.io');
const [, claimedPrefix] = httpsFilter;

// The parser is the other half: a path Android claims but `unwrapWebLink`
// refuses is a link taken from the browser and then dropped, which is worse
// than never claiming it. Read out of the source the way the iOS smoke reads
// the plugin name, because the constant is module-private.
const uriSource = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'uri', 'xchainUri.js'), 'utf8',
);
const parserPrefix = /WEB_LINK_PREFIX\s*=\s*'([^']+)'/.exec(uriSource)?.[1];
assert.ok(parserPrefix, 'xchainUri.js no longer states its web-link prefix');
assert.equal(
    claimedPrefix, parserPrefix,
    'the manifest claims a different path range than the parser accepts: every URL in the gap is'
    + ' taken from the browser and then discarded on arrival',
);

// Android's own matching rule, applied to the URLs that actually matter. A
// pathPrefix match is a literal startsWith on the path.
const claims = (url) => new URL(url).pathname.startsWith(claimedPrefix);
assert.ok(
    claims('https://xchain.io/wallet/link/?uri=xchain%3ATBTC%2Freceive'),
    'the canonical web link is not claimed at all, so App Links deliver nothing',
);
assert.ok(
    claims('https://xchain.io/wallet/link/v1/invoice/9'),
    'the claim is not a wildcard: the association file claims /wallet/link/* and deeper paths must reach the app',
);
for (const listingUrl of [
    'https://xchain.io/wallet/privacy/',
    'https://xchain.io/wallet/support/',
]) {
    assert.equal(
        claims(listingUrl), false,
        `${listingUrl} is claimed by the App Link filter. Both store listings publish it, so a reviewer`
        + ' tapping it gets the wallet rather than the document they are reviewing',
    );
}
// Not part of the store forms, but the same failure and the one users hit:
// the page that tells someone how to install the app must not need the app.
assert.equal(
    claims('https://xchain.io/wallet/download/'), false,
    'the download page is claimed by the App Link filter',
);
assert.match(
    manifest,
    /<data android:scheme="xchain" \/>/,
    'the xchain: scheme is accepted inbound',
);
for (const scheme of ['bitcoin', 'litecoin', 'dogecoin']) {
    assert.match(
        manifest,
        new RegExp(`<data android:scheme="${scheme}" \\/>`),
        `${scheme}: payment links are accepted inbound`,
    );
}
assert.doesNotMatch(
    manifest,
    /android:scheme="http"[^s]/,
    'no cleartext http filter: a downgrade is not a link we claim',
);

const linksJava = readFileSync(
    join(android, 'app', 'src', 'main', 'java', 'io', 'xchain', 'wallet', 'android', 'links',
        'XChainLinksPlugin.java'),
    'utf8',
);
assert.match(linksJava, /@CapacitorPlugin\(name = "XChainLinks"\)/);
for (const constant of ['SCHEME_BITCOIN', 'SCHEME_LITECOIN', 'SCHEME_DOGECOIN']) {
    assert.match(
        linksJava,
        new RegExp(`${constant}\\.equalsIgnoreCase\\(scheme\\)`),
        `${constant} is declared in the manifest but rejected by the native link inbox`,
    );
}
assert.match(
    linksJava,
    /public void takePendingLink\(PluginCall call\)/,
    'the cold-start link is queued natively and collected by the SPA;'
    + ' an event-only design drops the tap that launched the app',
);
assert.match(
    linksJava,
    /pending = null;/,
    'the queued link is cleared on read, so a reload cannot replay it',
);

// ONE INTENT, ONE DELIVERY. Both of these were found by running a cold-start
// link on an API 36 emulator (2026-08-01) and watching the SAME tap reach the
// SPA twice; neither is visible from reading the plugin alone.
assert.match(
    linksJava,
    /notifyListeners\(EVENT, payload, false\)/,
    'the event is NOT retained: a retained notify is replayed to the listener the'
    + ' SPA attaches straight after reading the queue, which delivers one tap twice'
    + ' and no amount of clearing the queue on read can stop it',
);
assert.match(
    linksJava,
    /if \(hasListeners\(EVENT\)\)[\s\S]{0,600}?\} else \{[\s\S]{0,200}?pending = url;/,
    'queue XOR notify: a warm tap that was delivered as an event must not ALSO'
    + ' be left in the queue, where the next SPA reload would replay it',
);
assert.match(
    linksJava,
    /getBooleanExtra\(EXTRA_CONSUMED, false\)\) return null;/,
    'an Intent is extracted once: Capacitor hands the launch intent to both load()'
    + ' and handleOnNewIntent, and getIntent() keeps returning it afterwards',
);
// The web half must agree with the native half on the plugin name and must
// still refuse the lookalike hosts.
const deepLinkJs = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'deeplinks', 'nativeDeepLinks.js'), 'utf8',
);
assert.match(deepLinkJs, /LINKS_PLUGIN = 'XChainLinks'/, 'JS looks up the name Java registers');
const { isAcceptableDeepLink } = await import(
    pathToFileURL(join(wsRoot, 'packages', 'web', 'src', 'deeplinks', 'nativeDeepLinks.js')).href
);
assert.equal(isAcceptableDeepLink('https://xchain.io/wallet/link/?uri=xchain%3ATBTC%2Freceive'), true);
assert.equal(isAcceptableDeepLink('https://xchain.io.evil.com/wallet/link/'), false);
assert.equal(isAcceptableDeepLink('http://xchain.io/wallet/link/'), false);
// The gate is the claim, not the whole /wallet tree: these are the store
// listing pages the pre-narrowing prefix swallowed.
assert.equal(isAcceptableDeepLink('https://xchain.io/wallet/privacy/'), false);

// assetlinks: a template, because the fingerprints do not exist until the
// operator generates K9/K10. Shipping it half-filled would be worse than
// shipping a template: App Link verification fails SILENTLY.
const assetlinks = JSON.parse(
    readFileSync(join(mobile, 'assetlinks.template.json'), 'utf8'),
);
assert.equal(assetlinks[0].target.package_name, 'io.xchain.wallet.android');
// The Play side is a LIST, and this assertion used to demand exactly 2 entries -
// one Play slot plus K10. That was the same defect the PUBLISHED file had: a
// key rotation was INEXPRESSIBLE, so no test and no diff could notice one.
// Google's app signing key carries a classical and a post-quantum certificate
// at once and can be rotated, which is how xchain.io came to serve a retired
// fingerprint for three days. The template must therefore SHOW a list, and the
// guard here is that it keeps showing one.
const fingerprints = assetlinks[0].target.sha256_cert_fingerprints;
const k10Fp = fingerprints[fingerprints.length - 1];
const playSlots = fingerprints.slice(0, -1);
assert.ok(
    playSlots.length >= 2,
    'the template must show MORE THAN ONE Play slot, or it teaches the single-value '
    + 'shape that made a key rotation impossible to express',
);
// K10 exists as of 2026-08-01, so its fingerprint is a real value here and
// must be the SAME value SECURITY.md publishes: those two disagreeing is the
// failure users cannot detect, because the file that authenticates the APK
// would name a key that did not sign it. Every other entry stays a placeholder
// on purpose - they are Google's app-signing certificates under Play App
// Signing, which do not exist until the first upload.
for (const playFp of playSlots) {
    assert.ok(
        playFp.startsWith('REPLACE_WITH_'),
        'every Play app-signing slot stays a placeholder until the first upload',
    );
}
// The shortcut that must be warned against by name, because Google offers it on
// the very page this template sends the operator to: the console's own
// `Digital Asset Links JSON` snippet publishes a SINGLE fingerprint and was
// measured naming a retired key, so pasting it drops both live Play
// certificates and K10 together.
assert.match(
    JSON.stringify(assetlinks[0].target),
    /Digital Asset Links JSON/,
    'the template must warn against pasting the console snippet',
);
assert.match(k10Fp, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/, 'K10 fingerprint is a real SHA-256, uppercase colon-separated');
const security = readFileSync(join(wsRoot, 'SECURITY.md'), 'utf8');
assert.ok(
    security.replace(/\s+/g, '').includes(k10Fp.replace(/\s+/g, '')),
    'the K10 fingerprint in assetlinks matches the canonical copy in SECURITY.md',
);

// Camera: declared, and NOT required, so the app still lists for devices
// without one.
assert.match(
    manifest,
    /<uses-feature android:name="android\.hardware\.camera" android:required="false" \/>/,
    'camera is optional hardware',
);

// The ceremony script: the two properties that keep keys off runners and
// off command lines.
const ceremony = readFileSync(join(wsRoot, 'tools', 'release', 'android-ceremony.sh'), 'utf8');
assert.match(ceremony, /refusing to run in CI/, 'the ceremony refuses to run unattended');
// The records/ writes (mkdir, write_provenance, DO-NOT-PUBLISH) come BEFORE the
// signed pair is moved into the output dir, so signed bytes never sit there
// without their provenance and rehearsal marker.
{
    const at = (re, what) => {
        const m = re.exec(ceremony);
        assert.ok(m, `the ceremony has ${what}`);
        return m.index;
    };
    const mvAab = at(/^mv "\$WORK_DIR\/\$AAB_NAME" "\$OUTPUT_DIR\/\$AAB_NAME"$/m, 'the AAB move');
    const mvApk = at(/^mv "\$WORK_DIR\/\$APK_NAME" "\$OUTPUT_DIR\/\$APK_NAME"$/m, 'the APK move');
    const mkRecords = at(/^mkdir -p "\$RECORDS_DIR"$/m, 'the records/ mkdir');
    const provCall = at(/^write_provenance store$/m, 'the store write_provenance call');
    const noPublish = at(/DO-NOT-PUBLISH\.txt"/, 'the DO-NOT-PUBLISH write');
    for (const [name, pos] of [['mkdir records/', mkRecords],
        ['write_provenance', provCall], ['DO-NOT-PUBLISH', noPublish]]) {
        assert.ok(pos < mvAab && pos < mvApk,
            `${name} precedes both mv lines that stage the signed pair`);
    }
}
// No password VALUE on a command line. A PATH to a 0600 file is not a secret,
// and reading one is what lets the ceremony run without a human typing two
// passphrases, so `-storepass:file <path>` and `--ks-pass file:<path>` are
// allowed while the value-carrying and environment-carrying forms are not.
// Comments are stripped first: the script EXPLAINS why --key-pass is absent,
// and prose naming a flag is not the same as passing one.
const ceremonyCode = ceremony
    .split('\n')
    .filter((l) => !/^\s*`?#/.test(l))
    .join('\n');
assert.doesNotMatch(
    ceremonyCode,
    /-storepass\s|-keypass\s|--ks-pass\s+(?!"?file:)|--key-pass\s+(?!"?file:)|:env\s|--ks-pass\s+"?pass:/,
    'no password VALUE ever reaches a command line or an environment variable',
);
// The ceremony may NAME the regeneration command in its failure message; it
// must never RUN one. A ceremony that rewrites its own trust anchors at
// signing time accepts whatever is on disk, which is the substitution the
// metadata exists to catch. (It used to run it, with `|| true`.)
assert.doesNotMatch(
    ceremonyCode.split('\n').filter((l) => !/^\s*echo\s/.test(l)).join('\n'),
    /--write-verification-metadata/,
    'the ceremony never executes --write-verification-metadata; regenerating is a separate reviewed step',
);
assert.match(
    ceremony,
    /do not paper over it here/,
    'a verification failure tells the operator how to regenerate deliberately, and to review the diff',
);
assert.match(ceremony, /XCHAIN_BUILD_PROFILE=store/, 'store artifacts are built with the store profile');
for (const guard of [
    /does not exist in this repository/,
    /is not \$\{?TAG|HEAD \(\$HEAD_SHA\) is not/,
    /uncommitted path\(s\) in the worktree/,
]) {
    assert.match(ceremony, guard, `the ceremony refuses to sign unprovenanced bytes (${guard})`);
}
assert.match(ceremony, /PROVENANCE\.txt/, 'every run records what it was built from, next to the bytes');

// A staging directory that already holds artifacts is evidence, not scratch
// space - and this is the one assertion in this file that RUNS the ceremony
// instead of reading it. v0.336.0 was built twice from one tag; the second run
// overwrote the first one's artifacts and its records/PROVENANCE.txt, and
// afterwards nothing on disk could say which of the two builds Google had
// received. A text match would not hold that: renaming the message keeps a
// text match green while the check itself is gone. So drive it, and require
// both that it refuses AND that it refuses HERE, before the keystore checks a
// removed guard would fall through to.
for (const [label, seed] of [
    ['artifacts', (dir) => writeFileSync(join(dir, 'xchain-wallet-android-v0.336.0.aab'), 'x')],
    // Artifacts already moved out for signing, leaving only the record. sign.sh
    // hard-fails on an undeclared file in the staging directory, which is why
    // the record lives in records/ - so this is the ordinary post-signing
    // shape, and the case where clobbering costs most.
    ['records only', (dir) => {
        mkdirSync(join(dir, 'records'), { recursive: true });
        writeFileSync(join(dir, 'records', 'PROVENANCE.txt'), 'tag:        v0.336.0\n');
    }],
]) {
    const staged = mkdtempSync(join(tmpdir(), 'xc999-ceremony-'));
    try {
        seed(staged);
        const run = spawnSync(
            'bash',
            [join(wsRoot, 'tools', 'release', 'android-ceremony.sh'),
                '--tag', 'v0.336.0', '--output', staged],
            { encoding: 'utf8', env: { ...process.env, CI: '', GITHUB_ACTIONS: '' } },
        );
        const err = run.stderr || '';
        assert.notEqual(run.status, 0, `the ceremony fails on a staged directory (${label})`);
        assert.match(
            err,
            /refusing to overwrite staged artifacts/,
            `the ceremony refuses to overwrite staged artifacts (${label})`,
        );
        assert.doesNotMatch(
            err,
            /XCHAIN_K9_KEYSTORE must be set/,
            `the refusal precedes the keystore checks, so a removed guard cannot pass as one (${label})`,
        );
    } finally {
        rmSync(staged, { recursive: true, force: true });
    }
}
// The optional passfile mode gate, DRIVEN under a stub `stat` that behaves
// the way GNU coreutils does. This is the second assertion in this file that
// runs the ceremony rather than reading it, and it has to be: the bug it
// guards was invisible on a macOS host, where both orderings happen to work.
// On GNU, `stat -f` is `--file-system`, so a BSD-first read printed a
// six-line filesystem dump with the real mode appended and the gate then
// killed the ceremony on a correctly-0600 file. sign.sh carries the same
// gate and the same recorded measurement; the two must not drift again.
{
    const work = mkdtempSync(join(tmpdir(), 'xc-ceremony-passfile-'));
    try {
        // A stub GNU stat: `-c` answers with the mode, `-f` dumps the
        // filesystem block and exits non-zero, exactly as coreutils does.
        const statBin = join(work, 'bin-stat');
        mkdirSync(statBin, { recursive: true });
        writeFileSync(join(statBin, 'stat'),
            '#!/bin/sh\n'
            + '# Stub: GNU coreutils stat, for mobile-shell.smoke.js.\n'
            + 'if [ "$1" = "-c" ]; then\n'
            + '  case "$3" in *ok600) echo 600 ;; *loose) echo 644 ;; *) echo 600 ;; esac\n'
            + '  exit 0\n'
            + 'fi\n'
            + 'cat <<\'EOF\'\n'
            + '  File: "/tmp"\n'
            + '    ID: 0        Namelen: 255     Type: tmpfs\n'
            + 'Block size: 4096       Fundamental block size: 4096\n'
            + 'Blocks: Total: 1024000    Free: 1023000    Available: 1023000\n'
            + 'Inodes: Total: 4096000    Free: 4095000\n'
            + 'EOF\n'
            + 'exit 1\n');
        chmodSync(join(statBin, 'stat'), 0o755);

        const keystore = join(work, 'k.jks');
        writeFileSync(keystore, 'not-a-real-keystore');
        const drivePassfile = (name) => {
            const passfile = join(work, name);
            writeFileSync(passfile, 'x');
            chmodSync(passfile, 0o600);
            const staged = mkdtempSync(join(tmpdir(), 'xc-ceremony-out-'));
            try {
                return spawnSync(
                    'bash',
                    [join(wsRoot, 'tools', 'release', 'android-ceremony.sh'),
                        '--tag', 'v0.336.0', '--output', staged],
                    {
                        encoding: 'utf8',
                        env: {
                            ...process.env,
                            CI: '',
                            GITHUB_ACTIONS: '',
                            PATH: `${statBin}:${process.env.PATH}`,
                            XCHAIN_K9_KEYSTORE: keystore,
                            XCHAIN_K9_ALIAS: 'k9',
                            XCHAIN_K10_KEYSTORE: keystore,
                            XCHAIN_K10_ALIAS: 'k10',
                            XCHAIN_K9_PASSFILE: passfile,
                        },
                    },
                );
            } finally {
                rmSync(staged, { recursive: true, force: true });
            }
        };

        const good = drivePassfile('pass-ok600');
        assert.doesNotMatch(good.stderr || '', /must be 0600/,
            'a 0600 passfile passes the mode gate on a GNU host: the BSD-first read this '
            + 'replaced captured a filesystem dump, so the comparison could never succeed '
            + 'and the ceremony died on a correct file');
        assert.doesNotMatch(good.stderr || '', /could not read the mode/,
            'and the mode it read is a mode, not a garbled block');

        const loose = drivePassfile('pass-loose');
        assert.match(loose.stderr || '', /XCHAIN_K9_PASSFILE must be 0600, found 644/,
            'a group-readable passfile is still refused, and the message names the real mode');
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

assert.match(ceremony, /--mode=universal/, 'the APK is derived from the AAB, not built again');

// The STORE APK is derived and must stay derived. The second, full-feature
// APK is a genuine second build, because the `default` profile
// compiles different code in and so there is no bundle to derive it from.
// What stops that eroding the rule above is that it is OPT-IN: an unset
// XCHAIN_BUILD_ANDROID_FULL leaves the ceremony exactly as it was. Its lane is
// SHIPPED since v0.341.3, so a release scoped to it needs the file, while a
// store-only `--lane android` release does not.
assert.match(ceremony, /if \[ -n "\$\{XCHAIN_BUILD_ANDROID_FULL:-\}" \]/,
    'the full-feature APK leg exists and is opt-in, leaving the store lane untouched');

// Both legs check the bundle's manifest before a key signs anything, read off
// the comment-stripped source so prose cannot satisfy it. K10 cannot be rotated.
{
    const fullAt = ceremonyCode.indexOf('if [ -n "${XCHAIN_BUILD_ANDROID_FULL:-}" ]');
    const fullLeg = ceremonyCode.slice(fullAt, ceremonyCode.indexOf('\nfi\n', fullAt));
    const storeCheck = ceremonyCode.indexOf('verify_bundle_manifest "$WORK_DIR/$AAB_NAME"');
    assert.ok(storeCheck > 0 && storeCheck < ceremonyCode.indexOf('jarsigner -verbose'),
        'the store bundle\'s manifest is checked before K9 signs it: a bundle that fails is never signed');
    const fullCheck = fullLeg.indexOf('verify_bundle_manifest "$WORK_DIR/full.aab"');
    assert.ok(fullCheck > 0, 'the full-profile bundle\'s manifest is checked too, since it is a '
        + 'second build with different code in and never derived from the verified store bundle');
    assert.ok(fullCheck < fullLeg.indexOf('--bundle="$WORK_DIR/full.aab"')
        && fullCheck < fullLeg.indexOf('apksigner sign'),
    'and that check runs before build-apks and before K10 signs anything derived from it');

    // Stage the signed store pair and its records before the full leg, because
    // WORK_DIR is deleted on exit and a re-run cannot reproduce the same bytes.
    for (const [what, needle] of [
        ['the store AAB', 'mv "$WORK_DIR/$AAB_NAME" "$OUTPUT_DIR/$AAB_NAME"'],
        ['the store APK', 'mv "$WORK_DIR/$APK_NAME" "$OUTPUT_DIR/$APK_NAME"'],
        ['the store-only provenance record', 'write_provenance store\n'],
        ['the rehearsal do-not-publish marker', 'DO-NOT-PUBLISH.txt'],
    ]) {
        const at = ceremonyCode.indexOf(needle);
        assert.ok(at > 0 && at < fullAt,
            `${what} is staged into OUTPUT_DIR before the optional full leg can fail`);
    }
    assert.doesNotMatch(ceremony, /intact in the work directory/,
        'no failure message claims signed artifacts survive in WORK_DIR, which the EXIT trap deletes');

    // The closing instruction. A rehearsal exits before any sign.sh command is
    // printed, and a set holding the full APK names both lanes it needs.
    const closing = ceremonyCode.slice(ceremonyCode.lastIndexOf('if [ "$REHEARSAL" -eq 1 ]; then'));
    const firstSign = closing.indexOf('tools/release/sign.sh');
    assert.ok(firstSign > closing.indexOf('exit 0') && closing.indexOf('exit 0') > 0,
        'a rehearsal exits before the closing block prints a sign.sh command for its bytes');
    assert.ok(closing.includes('--lane android,android-full')
        && closing.indexOf('--lane android,android-full') < closing.indexOf('--lane android \\\\"'),
    'a ceremony that staged the full APK prints both lanes, and the store-only path keeps --lane android');
    const failed = ceremonyCode.slice(ceremonyCode.indexOf('full_leg_failed() {'),
        ceremonyCode.indexOf('if [ -n "${XCHAIN_BUILD_ANDROID_FULL:-}" ]'));
    assert.ok(failed.indexOf('REHEARSAL') > 0
        && failed.indexOf('REHEARSAL') < failed.indexOf('tools/release/sign.sh'),
    'a rehearsal whose full leg fails is not told to sign the pair it staged');
}

const expectedArtifacts = readFileSync(
    join(wsRoot, 'tools', 'release', 'expected-artifacts.txt'), 'utf8',
);
for (const glob of ['xchain-wallet-android-v*.aab', 'xchain-wallet-v*[0-9].apk',
    'xchain-wallet-v*-full.apk']) {
    assert.ok(
        expectedArtifacts.includes(glob),
        `the release manifest declares ${glob} (undeclared artifacts hard-fail sign.sh)`,
    );
}

// --- 11. S4: hardening, update notice, listing pack --------------------

// Backup posture. The single most consequential attribute in the manifest:
// the default would put the vault ciphertext in Google's cloud backup and
// the address book there in the clear.
assert.match(manifest, /android:allowBackup="false"/, 'no cloud backup');
assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
assert.match(manifest, /android:fullBackupContent="@xml\/backup_rules"/, 'API 26-30 too');
assert.match(manifest, /android:usesCleartextTraffic="false"/);
assert.match(manifest, /android:networkSecurityConfig="@xml\/network_security_config"/);

const xmlDir = join(android, 'app', 'src', 'main', 'res', 'xml');
const extraction = readFileSync(join(xmlDir, 'data_extraction_rules.xml'), 'utf8');
for (const surface of ['cloud-backup', 'device-transfer']) {
    // BOTH surfaces: Android 12 split them, and excluding only one leaves the
    // vault flowing to a new phone during setup.
    assert.match(extraction, new RegExp(`<${surface}>`), `${surface} rules present`);
}
assert.equal(
    (extraction.match(/<exclude domain="root" \/>/g) || []).length,
    2,
    'both surfaces exclude everything',
);

const netConfig = readFileSync(join(xmlDir, 'network_security_config.xml'), 'utf8');
assert.match(netConfig, /cleartextTrafficPermitted="false"/, 'release refuses cleartext');
assert.doesNotMatch(
    netConfig,
    /certificates src="user"/,
    'release does not trust user-added CAs: a wallet whose traffic can be'
    + ' intercepted is a wallet whose balances can be lied to',
);
// The regtest exemption exists, and exists ONLY in the debug source set.
const debugNet = join(android, 'app', 'src', 'debug', 'res', 'xml', 'network_security_config.xml');
assert.ok(existsSync(debugNet), 'debug builds carry the regtest exemption');
assert.match(readFileSync(debugNet, 'utf8'), /cleartextTrafficPermitted="true"/);

// R8: a decision, pinned, with the reasoning attached.
//
// This assertion is also the only thing coupling that decision to its
// consequence at the store. Play warns at publish time that a bundle carries
// no deobfuscation file; today that warning is correct and harmless, because
// nothing is obfuscated and stack traces are already readable. The moment
// minification is turned on that stops being true, and an unreadable crash
// report is discovered at exactly the moment it matters. So whoever flips
// this flag has to come through here, and gets told what else the flip owes.
assert.match(appGradle, /minifyEnabled false/,
    'R8 off (pinned decision, §7). Turning it on is not a one-line change: it owes keep rules for '
    + 'the reflection Capacitor uses to find @PluginMethod (omitting them fails at runtime, in the '
    + 'WebView, silently), and it owes the mapping file being uploaded with every release, or every '
    + 'crash and ANR report from that build onward is unreadable.');
assert.match(appGradle, /R8 DECISION, PINNED/, 'and the reasoning is written down');
assert.equal(
    Object.hasOwn(capConfig.android, 'webContentsDebuggingEnabled'),
    false,
    'Capacitor follows the native debuggable flag instead of disabling DevTools in debug builds',
);
assert.match(
    appGradle,
    /release\s*\{\s*(?:\/\/[^\n]*\s*)*debuggable false/,
    'release clears FLAG_DEBUGGABLE so Capacitor disables WebView debugging',
);
assert.match(
    appGradle,
    /debug\s*\{\s*debuggable true/,
    'debug sets FLAG_DEBUGGABLE so Capacitor keeps WebView debugging available',
);
// Capacitor's debug-build logging writes every plugin call's arguments to
// logcat, and the argon2id and biometricEnroll calls carry the wallet
// password: a debug build then left it readable to anyone with USB
// debugging (seen on an LG K51, 2026-10-12). Android logs nothing from the
// bridge in any build; iOS keeps its debug-only console (ios-console.sh).
assert.equal(
    capConfig.android?.loggingBehavior,
    'none',
    'no Capacitor bridge logging on Android: plugin arguments include the wallet password',
);

// Screenshot protection: the switch is native, the policy is in core, and
// every screen that shows or accepts key material asks for it.
assert.match(pluginJava, /public void setScreenProtected\(PluginCall call\)/);
assert.match(pluginJava, /FLAG_SECURE/, 'the native switch really sets FLAG_SECURE');
assert.doesNotMatch(
    mainActivity,
    /LayoutParams\.FLAG_SECURE/,
    'FLAG_SECURE stays out of MainActivity so protection is not app-wide',
);
assert.match(
    mainActivity,
    /FLAG_SECURE stays out of the activity-wide setup/,
    'MainActivity documents why the secure flag is route-scoped',
);
for (const route of [
    'ViewPrivateKey.jsx',
    'CreateWallet.jsx',
    'ImportWallet.jsx',
    'MigrateToBip39.jsx',
    'Locked.jsx',
]) {
    const src = readFileSync(
        join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', route), 'utf8',
    );
    assert.match(
        src,
        /useProtectedScreen\(/,
        `${route} protects its screen (seed, key export, phrase entry, unlock)`,
    );
}
const addressListSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'AddressList.jsx'), 'utf8',
);
assert.match(
    addressListSrc,
    /useProtectedScreen\(showWifForm\)/,
    'the WIF private-key entry is protected without blocking capture on the address list',
);
const pairPartnerSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'PairPartnerWallet.jsx'), 'utf8',
);
assert.match(
    pairPartnerSrc,
    /useProtectedScreen\(stage === 'seed'\)/,
    'the shared recovery phrase is protected while public pairing codes stay capturable',
);
// And NOT on the screens where blocking screenshots would be user-hostile.
for (const route of ['Receive.jsx', 'Settings.jsx']) {
    const p = join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', route);
    if (!existsSync(p)) continue;
    assert.doesNotMatch(
        readFileSync(p, 'utf8'),
        /useProtectedScreen\(/,
        `${route} stays screenshottable: sharing your own receive QR is normal use`,
    );
}

// The update-notice LANE gate (§6, D4, wired 2026-08-02). The client below is
// hardened; this is the half that decides it is never called from a store
// build, and it is native because nothing at build time can tell the lanes
// apart - §6 derives the universal APK from the same bundle as the AAB.
assert.match(
    pluginJava,
    /@PluginMethod\s+public void getInstallOrigin\(PluginCall call\)/,
    'the lane question is answered natively, not guessed in JS',
);
assert.match(
    pluginJava,
    /case "com\.android\.vending":/,
    'Play is recognised as a store that keeps the install current',
);
assert.match(
    pluginJava,
    /isStoreInstaller\(installer\) \? "store" : "direct"/,
    'fail-closed is "direct": an installer we do not recognise is nobody updating this build',
);
// The API 26-29 path is not optional: the floor is 26 (D2) and
// InstallSourceInfo does not exist below API 30, so a build that only used the
// modern call would answer null - which is "direct" - on every Play install
// running Android 8 or 9.
assert.match(pluginJava, /getInstallSourceInfo\(/);
assert.match(pluginJava, /getInstallerPackageName\(/);

// Native Argon2id: same parameters as the JS derivation, off the UI thread,
// on an exactly pinned BouncyCastle whose checksums Gradle verifies.
assert.match(pluginJava, /@PluginMethod\s+public void argon2id\(final PluginCall call\)/,
    'XChainVault.argon2id is a plugin method');
assert.match(pluginJava, /kdfExecutor\.execute\(/, 'the derivation runs on its own executor, not the plugin thread');
assert.match(pluginJava, /catch \(OutOfMemoryError e\)[\s\S]*?call\.reject\(/,
    'running out of memory rejects (the JS falls back) instead of crashing the app');
const kdfJava = readFileSync(join(vaultDir, 'Argon2idKdf.java'), 'utf8');
assert.match(kdfJava, /Argon2Parameters\.ARGON2_id\)/, 'the variant is Argon2id');
assert.match(kdfJava, /ARGON2_VERSION_13/, 'the version is 0x13, the one existing wallets used');
const bcVersion = /bouncyCastleVersion = '(\d+(?:\.\d+)+)'/.exec(variables)?.[1];
assert.ok(bcVersion, 'BouncyCastle is pinned to an exact version in variables.gradle');
assert.match(appGradle, /implementation "org\.bouncycastle:bcprov-jdk18on:\$bouncyCastleVersion"/,
    'the app depends on bcprov alone, at the pinned version');
const verificationXml = readFileSync(join(android, 'gradle', 'verification-metadata.xml'), 'utf8');
assert.ok(
    verificationXml.includes(`<component group="org.bouncycastle" name="bcprov-jdk18on" version="${bcVersion}">`),
    `verification-metadata.xml carries checksums for bcprov-jdk18on ${bcVersion}`,
);
// And the banner has to be mounted somewhere, or the whole lane is inert.
const webApp = readFileSync(join(wsRoot, 'packages', 'web', 'src', 'App.jsx'), 'utf8');
assert.match(webApp, /<UpdateNoticeBanner \/>/, 'the notice is mounted in the shared shell');

// The update feed: one field, and the client renders none of it.
const updateClient = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'update', 'directUpdateCheck.js'), 'utf8',
);
assert.match(updateClient, /downloads\.xchain\.io\/wallet\/android\/latest\.json/);
assert.match(updateClient, /credentials: 'omit'/, 'the request identifies nobody');
assert.match(updateClient, /redirect: 'error'/, 'a redirect off our origin is not our feed');
assert.doesNotMatch(
    updateClient,
    /body\.(message|url|title|notes)|reply\.(message|url)/,
    'no field but `version` is ever read, let alone rendered',
);
const feedTemplate = JSON.parse(readFileSync(join(mobile, 'latest.json.template'), 'utf8'));
assert.match(feedTemplate.version, /^\d+\.\d+\.\d+$/, 'the feed carries a plain semver');
assert.deepEqual(
    Object.keys(feedTemplate).filter((k) => !k.startsWith('//')),
    ['version'],
    'exactly one meaningful field in the feed',
);

// WebView floor: hard tier feature-detected, soft tier version-based.
const floorSrc = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'platform', 'webviewFloor.js'), 'utf8',
);
for (const primitive of ['isSecureContext', 'crypto.getRandomValues', 'indexedDB']) {
    assert.ok(floorSrc.includes(primitive), `the floor checks for ${primitive}`);
}
assert.doesNotMatch(
    floorSrc,
    /missing\.push\(['"]crypto\.subtle['"]\)/,
    'the floor does not require SubtleCrypto',
);
const mainJsx = readFileSync(join(wsRoot, 'packages', 'web', 'src', 'main.jsx'), 'utf8');
assert.ok(
    mainJsx.indexOf('checkWebViewFloor()') < mainJsx.indexOf('createRoot(container).render'),
    'the floor is checked BEFORE React mounts, not from inside a component',
);

// The Play submission runbook and listing collateral moved to the sibling
// xchain-documentation checkout in (release/mobile/android-play.md),
// and were rewritten for a reader rather than for a maintainer: they no
// longer restate this repo's artifact names, script paths or lane files. The
// repo-side halves of those pairs stayed here and are still checked. The
// document-side halves that survived, which are the ordering facts an
// operator gets wrong at the console, are checked against the ported doc.
const declaredArtifacts = readFileSync(
    join(wsRoot, 'tools', 'release', 'expected-artifacts.txt'), 'utf8',
);
for (const pattern of ['xchain-wallet-android-v*.aab', 'xchain-wallet-v*[0-9].apk',
    'xchain-wallet-v*-full.apk']) {
    assert.ok(declaredArtifacts.includes(pattern), `expected-artifacts declares ${pattern}`);
}
assert.ok(existsSync(join(wsRoot, 'tools', 'release', 'android-ceremony.sh')),
    'the signing-ceremony script the runbook sends an operator to exists');

if (!docsAvailable()) {
    console.log('SKIP (partial): mobile-shell smoke - the shell half passed, but the Play '
        + `submission-doc half needs the sibling xchain-documentation checkout (${WALLET_DOCS}).`);
    process.exit(0);
}
const runbook = readDoc('release', 'mobile', 'android-play.md');
// Ordering, which is the whole reason Phase 6 is where it is: Google's app
// signing certificate does not exist until the first AAB is uploaded, so an
// assetlinks.json published before that carries a placeholder and App Link
// verification fails silently.
assert.ok(
    runbook.indexOf('internal testing') < runbook.indexOf('.well-known/assetlinks.json'),
    'the runbook reads Google\'s signing cert from the first upload BEFORE publishing assetlinks',
);
assert.match(
    runbook,
    /never hosted publicly/i,
    'the AAB is store-bound; only the K10-signed APK is ever downloaded',
);
// Release parity (§6). The first upload gives Android users, and
// nothing about it changes what the release gate demands: every mobile row in
// expected-artifacts.txt is `optional` and stays so. The flip that arms the
// requirement lives in shipped-lanes.txt, and the only place an operator will
// ever be standing when it becomes true is this runbook - so it has to be a
// step here, after the lane actually ships, rather than a note somewhere.
const shippedLanes = readFileSync(
    join(wsRoot, 'tools', 'release', 'shipped-lanes.txt'), 'utf8',
);
assert.match(
    shippedLanes,
    /^android\s+(SHIPPED|NOT-SHIPPED)\s+store-only\s+xchain-wallet-android-v\*\.aab\s+xchain-wallet-wear-v\*\.aab\s+xchain-wallet-v\*\[0-9\]\.apk\s*$/m,
    'shipped-lanes.txt declares the android lane with the phone AAB, Wear AAB, and direct APK',
);
// The feed column is asserted, not merely tolerated. Play is its
// own update channel, so this lane carries no electron-updater pointer and
// publish.sh waives the channel-pointer and §7.5 rehearsal checks for a
// partial release covering it. That waiver is safe only while the lane really
// is store-only: a mobile row that ever claimed `updater` would take the
// waiver with a feed nobody rehearsed, which is the substitution §7.5 exists
// to prevent.
// The full-feature direct APK is its OWN lane, and this pins that
// separation rather than merely that the lane exists. Hanging its glob off the
// android row above would arm the parity requirement for an artifact no
// ceremony builds by default, failing every release until one did; a lane of
// its own can be declared before the artifact exists, which is what let the
// declaration and the ceremony land together instead of in a forced order.
assert.match(
    shippedLanes,
    /^android-full\s+(SHIPPED|NOT-SHIPPED)\s+store-only\s+xchain-wallet-v\*-full\.apk\s*$/m,
    'the full-feature APK is declared as its own lane, not as a third android glob',
);
// The two assertions that used to sit here pinned the runbook's own mention
// of tools/release/shipped-lanes.txt, and the order it mentioned it in. The
// published doc names no repo file, so both lost their subject; the lane
// file's own shape is still pinned above, which is the half that can break a
// release. The runbook still has to publish the direct channel, so that is
// what is checked instead.
assert.match(runbook, /direct-download channel/i,
    'the runbook still covers the direct-download channel the release-parity flip depends on');

const dataSafety = readDoc('privacy', 'data-safety.md');
// The form is derived from an audit of the wire, not from intent: every
// first-party endpoint the app can call has to appear in it.
for (const host of [
    'explorer.xchain.io',
    'encoder.xchain.io',
    'hub.xchain.io',
    'downloads.xchain.io',
]) {
    assert.ok(dataSafety.includes(host), `the wire audit lists ${host}`);
}
// The listing collateral is now a section of the same document.
const listing = runbook;
assert.match(listing, /^### Country availability$/m,
    'the listing collateral records the country-availability decision');
assert.match(listing, /United Kingdom is excluded/,
    'the country-availability decision still names the UK exclusion it existed to record');
// The short description is a hard 80-character cap in the console, and this
// file is what an operator pastes from. It recommended an 85-character string
// while describing it as 84, so the value it told someone to paste would have
// been refused with no hint which of its two candidates to trim. Counted here
// rather than estimated in prose, because prose is what got it wrong.
{
    const block = listing.split(/^### Short description[^\n]*$/m)[1] ?? '';
    // The recommended value is the first blockquote line under the heading.
    const rec = (block.split('\n').find((l) => /^> \S/.test(l)) ?? '').replace(/^> /, '').trim();
    assert.ok(rec, 'the listing collateral offers a short description to paste');
    assert.ok(rec.length <= 80,
        `the recommended short description is ${rec.length} characters and Play caps it at 80. `
        + `Refused at the console, from the one document that exists so nobody improvises: "${rec}"`);
}
// K10 was generated 2026-08-01, so the slot now holds a real fingerprint and
// the honesty requirement moves: it must be a well-formed SHA-256 (never an
// invented or truncated one), and the file must still say plainly that a Play
// install carries a DIFFERENT signature, because Play App Signing means Google
// re-signs what it serves and a user checking that install against this value
// would otherwise conclude they had been given a forgery.
const securityMd = readFileSync(join(wsRoot, 'SECURITY.md'), 'utf8');
assert.match(
    securityMd.replace(/\s+/g, ''),
    /([0-9A-F]{2}:){31}[0-9A-F]{2}/,
    'the K10 fingerprint slot holds a full 32-byte SHA-256',
);
assert.doesNotMatch(securityMd, /PENDING K10 CEREMONY/, 'the placeholder is gone now that the key exists');
assert.match(
    securityMd,
    /Play[\s\S]{0,200}different[\s\S]{0,200}signature|different[\s\S]{0,120}signature/i,
    'SECURITY.md says a Play install cannot be checked against this fingerprint',
);
assert.match(
    readDoc('privacy', 'privacy-policy.md'),
    /## The Android app/,
    'the published policy has the mobile section the data-safety answers derive from',
);

// --- 12. The content rating declares what the STORE BUILD actually ships ----
//
// The Android twin of mobile-ios-shell.smoke.js §16, pointed at the Play
// runbook. The mechanism ports unchanged because HIDDEN_SURFACES is shared:
// the store profile is one profile, so a capability that survives it survives
// it on both stores, and only the form it has to be declared on differs.
//
// Why it is worth having twice. Play hands the questionnaire to IARC, and a
// rating that understates an app is a rejection class before publication and a
// removal class after it - the same stakes §16 records for the App Store. The
// Play form is sharper in one way: its user-interaction answer describes the
// same messaging capability the Data safety form describes, so two console
// forms can be filled in weeks apart and end up making opposite claims about
// one binary. That is the shape of the defect this whole family exists for:
// each of the two age-rating mismatches found on 2026-08-06 came from
// answering a form section by section against nobody's memory of the build.
//
// So this asserts a RELATIONSHIP, not a presence. A presence check ("the
// runbook has a content-rating section") is exactly what was green through
// both defects on the Apple side. What is checked is that for each capability
// the store profile does NOT compile out, the runbook's content rating says
// so.
//
// The link between the two halves is HIDDEN_SURFACES. A surface listed there
// for the `store` profile is genuinely absent from the artifact (vite swaps
// the module for an importing-nothing twin, and the build fails if anything
// else imports it), so hiding a surface is the ONE thing that legitimately
// lets its question stay NO.
const { HIDDEN_SURFACES: STORE_HIDDEN, SURFACES: ALL_SURFACES } = await import(
    pathToFileURL(join(wsRoot, 'packages', 'web', 'src', 'surfaces', 'registry.js')).href
);
const hiddenInStore = STORE_HIDDEN.store ?? [];

// Each row: the capability, the surface that would hide it, the routes that
// prove it ships, and what the runbook has to say while it does ship.
const RATED_CAPABILITIES = [
    {
        name: 'user-to-user messaging',
        surface: 'messaging',
        // Routed unconditionally in App.jsx; not owned by any hideable surface.
        evidence: join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'ComposeMessage.jsx'),
        // Answered YES on the Apple twin 2026-08-06 with the rating holding at
        // 4+, so honesty cost nothing there and the next person should not
        // re-litigate it here either.
        declares: /\|\s*\*\*Users can interact or exchange content\*\*\s*\|\s*\*\*Yes\.\*\*/,
        why: 'the wallet composes and sends address-to-address encrypted messages, which is exactly the'
            + ' "users can interact or exchange content" question',
    },
    {
        name: 'gambling',
        surface: 'betting',
        evidence: join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'BetFeedsList.jsx'),
        // Deliberately NOT a "declare it" assertion, matching the iOS twin.
        // The operator decided to ship the surface and leave the answer as it
        // stands, which is a decision and not an oversight - but a decision to
        // leave a known mismatch in place still needs a tripwire, or it reads
        // to the next session exactly like a resolved row. What is asserted is
        // that the runbook carries the re-read instruction for as long as the
        // surface ships, since the form and the binary are only asserted
        // together at the moment a release is sent for review.
        declares: /[Bb]efore you submit, re-read the gambling answers/,
        why: 'the parimutuel betting lane is compiled into the store build, and gambling has its own Play'
            + ' policy whose questions nobody has answered for what ships',
    },
];

for (const cap of RATED_CAPABILITIES) {
    // A capability can only be exempt if there is a mechanism that removes it
    // AND that mechanism is switched on for the store profile. Checking the
    // second without the first is how `bet-markets` came to be treated as
    // hideable for a year while no `betting` twin pair existed.
    const hideable = ALL_SURFACES.includes(cap.surface);
    const compiledOut = hideable && hiddenInStore.includes(cap.surface);
    if (compiledOut) continue;

    assert.ok(
        existsSync(cap.evidence),
        `${cap.name}: ${cap.evidence} is gone, so this guard is asserting against a capability that no longer`
        + ' exists - re-derive the row rather than deleting the assertion',
    );
    assert.match(
        runbook,
        cap.declares,
        `the store build ships ${cap.name} (${cap.why}), and the Play submission runbook's content rating does`
        + ` not account for it. Either compile the surface out - add '${cap.surface}' to SURFACES and to`
        + " HIDDEN_SURFACES.store with its twin pair - or make the runbook's content rating say what ships."
        + ' A rating that understates the app is a rejection class before publication and a removal class'
        + ' after it.',
    );
}

// The half of this that has no Apple equivalent: on Play the user-interaction
// answer describes the same capability as the Data safety form, which is
// documented in a DIFFERENT file. Two documents that answer one question can
// disagree, and nothing in either would show it - so the content rating is
// required to send its reader to the data-safety answers rather than to state
// the reconciliation on its own and let the pair drift apart.
const ratingSection = runbook.split(/^### Content rating[^\n]*$/m)[1] ?? '';
assert.ok(
    ratingSection,
    'the Play runbook has no content-rating section: the one console form whose Apple twin was measured'
    + ' wrong twice in a day is also the one that can contradict the Data safety form',
);
assert.match(
    ratingSection.split(/^### /m)[0],
    /data-safety\.md/,
    'the content rating declares messaging, and the Data safety form describes the same capability, so the'
    + ' section has to point at the data-safety answers: a reader who re-answers one form has to re-read'
    + ' the other in the same sitting or the two console forms end up making opposite claims about one'
    + ' binary',
);

console.log(
    'OK: mobile shell smoke (S1: Capacitor scaffold layout; appId io.xchain.wallet.android (D1 revised);'
    + ' webDir www; androidScheme https for wallet origin policy and device APIs; no mixed content;'
    + ' built-in SystemBars starts with splash-compatible contrast; native splash uses matching light/dark'
    + ' backgrounds, bounded artwork and platform-ready handoff; minSdkVersion 26 (D2);'
    + ' versionCode/versionName read from the'
    + ' tag-derived version.properties with no literal fallback and a hard failure when absent;'
    + ' exactly one exported component; no google-services wiring; keystores + generated version'
    + ' file + staged webDir all git-ignored; staged assets byte-identical to packages/web/dist.'
    + ' S2: every callNativeVault() method exists as a @PluginMethod under the plugin name the JS'
    + ' looks up; the plugin is registered before super.onCreate; biometric key is auth-per-use,'
    + ' Class 3 only, invalidated by enrollment, CryptoObject-bound, with no device-credential'
    + ' fallback; vault writes fsync before an atomic rename and refuse to overwrite an unreadable'
    + ' vault; ciphertext unreadable while the device is locked; permissions are exactly internet,'
    + ' vibrate, camera, notifications and the two biometric spellings, the legacy one capped at API 27.'
    + ' S3: auto-verified App Links scoped to the same xchain.io/wallet/link/ prefix the parser unwraps'
    + ' and the iOS association claims, leaving the listings\' own /wallet/privacy/ and /wallet/support/'
    + ' URLs to the browser, plus inbound xchain and payment schemes and no'
    + ' http downgrade, all on the one exported activity; XChainLinks queues the cold-start link and'
    + ' clears it on read; the JS half agrees on the plugin name and refuses lookalike hosts;'
    + ` assetlinks ships as a ${fingerprints.length}-fingerprint template (${playSlots.length} Play`
    + ' app-signing slots plus K10) rather than invented values; camera is optional'
    + ' hardware; the ceremony refuses to run in CI, passes no password VALUE on any command line (0600 files by path only), refuses to sign a dirty tree or a tag that is not HEAD, records provenance beside the bytes, and never regenerates its own dependency-verification metadata, derives'
    + ' the APK from the AAB, and both artifact names are declared in expected-artifacts.txt.'
    + ' S4: allowBackup=false with BOTH the cloud-backup and device-transfer surfaces excluded and'
    + ' the API 26-30 rules beside them; cleartext refused and user-added CAs untrusted in release,'
    + ' with the regtest exemption confined to the debug source set; R8 pinned off with its reasoning;'
    + ' WebView debugging follows the build type and is off in release; remote navigation denied;'
    + ' FLAG_SECURE wired to every route state that shows or accepts key material'
    + ' and deliberately not to receive/settings; the update feed carries one semver field and the'
    + ' client renders none of it, identifies nobody and refuses redirects; the capability floor is'
    + ' feature-detected before React mounts; and the listing pack, wire audit, privacy-policy mobile'
    + ' section and the real K10 fingerprint (key generated 2026-08-01) matching assetlinks and SECURITY.md are all in the repo;'
    + ' the Play content rating accounts for every rated capability the store profile does not compile out,'
    + ' and points at the data-safety answers the same capability is described in)',
);
