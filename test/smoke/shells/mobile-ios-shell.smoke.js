// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for the iOS half of the Capacitor shell (§10 stage S1).
//
// The Android twin (mobile-shell.smoke.js) exists because no lane in this repo
// can run a Gradle build. This one exists for a sharper reason: the iOS project
// can only be built on a Mac with Xcode, so on every other machine these files
// are read by nobody until a release is being cut, and three of the four
// decisions they encode are IRREVERSIBLE or expensive to undo.
//
//   1. The bundle id is `io.xchain.wallet.ios` (D1) and is immutable after the
//      first App Store upload. **The trap this guard exists for:** Capacitor has
//      ONE `appId` in capacitor.config.json, it is the Android one, and
//      `cap add ios` seeds the Xcode project from it - so the generated project
//      arrived saying `io.xchain.wallet.android`, and anyone who regenerates the
//      platform gets that back. The two ids are asserted together, in opposite
//      directions, so the seam cannot quietly close.
//   2. Deployment target 16.0 (D5), in the project AND in Package.swift, which
//      are two separate places that mean the same thing.
//   3. Device family "1,2", universal (D6). iPad is a shipped surface, and the
//      listing needs iPad screenshots because of it.
//   4. Associated domains name xchain.io and claim `applinks` only. The paths
// themselves live in the association file, not here.
//
// And three postures that are cheap to lose in a template regeneration:
// default App Transport Security (the store build ships NO arbitrary-loads
// exception), usage strings that say what the hardware is used for, and the
// `xchain:` scheme registered as inbound compatibility only.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { docsAvailable, readDoc, WALLET_DOCS } from '../_docs-repo.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const mobile = join(wsRoot, 'packages', 'mobile');
const ios = join(mobile, 'ios');
const appDir = join(ios, 'App', 'App');

// --- 1. Layout --------------------------------------------------------

for (const rel of [
    'App/App.xcodeproj/project.pbxproj',
    'App/App/Info.plist',
    'App/App/App.entitlements',
    'App/App/watch/WatchSessionHost.swift',
    'App/App/notify/XChainNotifyPlugin.swift',
    'App/App/activity/ActivityCheckStore.swift',
    'App/App/fold/FoldPublisher.swift',
    'App/AppTests/Native/NativeSmokeTests.swift',
    'App/AppUITests/Native/NativeUISmokeTests.swift',
    'App/CapApp-SPM/Package.swift',
    '.gitignore',
]) {
    assert.ok(existsSync(join(ios, rel)), `missing from the iOS scaffold: ios/${rel}`);
}

const pbxproj = readFileSync(join(ios, 'App', 'App.xcodeproj', 'project.pbxproj'), 'utf8');
const infoPlist = readFileSync(join(appDir, 'Info.plist'), 'utf8');
const entitlements = readFileSync(join(appDir, 'App.entitlements'), 'utf8');
const packageSwift = readFileSync(join(ios, 'App', 'CapApp-SPM', 'Package.swift'), 'utf8');
const capConfig = JSON.parse(readFileSync(join(mobile, 'capacitor.config.json'), 'utf8'));
const watchScheme = readFileSync(
    join(ios, 'App', 'App.xcodeproj', 'xcshareddata', 'xcschemes', 'WatchApp.xcscheme'),
    'utf8',
);
const watchAppSource = readFileSync(join(ios, 'App', 'WatchApp', 'XChainWatchApp.swift'), 'utf8');
const watchRootSource = readFileSync(
    join(ios, 'App', 'WatchApp', 'Screens', 'RootView.swift'),
    'utf8',
);
const watchTestsSource = readFileSync(join(ios, 'App', 'WatchAppTests', 'SmokeTests.swift'), 'utf8');
const nativeTestsSource = readFileSync(join(ios, 'App', 'AppTests', 'Native', 'NativeSmokeTests.swift'), 'utf8');
const watchSharedSource = readFileSync(join(ios, 'App', 'WatchShared', 'WatchShared.swift'), 'utf8');
const watchWidgetsSource = readFileSync(join(ios, 'App', 'WatchWidgets', 'WatchWidgetsBundle.swift'), 'utf8');
const watchAppEntitlements = readFileSync(join(ios, 'App', 'WatchApp', 'WatchApp.entitlements'), 'utf8');
const watchWidgetsEntitlements = readFileSync(
    join(ios, 'App', 'WatchWidgets', 'WatchWidgets.entitlements'),
    'utf8',
);
const watchTestScript = readFileSync(join(mobile, 'scripts', 'watch-test.sh'), 'utf8');

/* A deliberately small plist reader. Hand-rolled rather than pulled from npm
 * for the same reason the release-config guards are: a file that checks the
 * shipped configuration should not need a dependency tree to be trustworthy,
 * and this smoke runs on the Linux CI lane where `plutil` does not exist. It
 * understands exactly what these two files use: <string>, <true/>, <false/>,
 * and flat <array> of <string>. */
function plistValue(text, key) {
    const at = text.indexOf(`<key>${key}</key>`);
    if (at === -1) return undefined;
    const rest = text.slice(at + `<key>${key}</key>`.length);
    const bool = /^\s*<(true|false)\/>/.exec(rest);
    if (bool) return bool[1] === 'true';
    const str = /^\s*<string>([\s\S]*?)<\/string>/.exec(rest);
    if (str) return str[1];
    const arr = /^\s*<array>([\s\S]*?)<\/array>/.exec(rest);
    if (arr) return [...arr[1].matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) => m[1]);
    return null; // present, but a shape this reader does not model (e.g. a dict)
}

// --- 1a. watchOS shell -----------------------------------------------

assert.match(pbxproj, /objectVersion = 77;/, 'synchronized groups require object version 77');
assert.match(pbxproj, /preferredProjectObjectVersion = 77;/);
assert.match(pbxproj, /path = WatchApp;/, 'missing synchronized WatchApp source group');
assert.match(pbxproj, /path = WatchAppTests;/, 'missing synchronized WatchAppTests source group');
assert.match(pbxproj, /path = WatchShared;/, 'missing synchronized shared watch source group');
assert.match(pbxproj, /path = WatchWidgets;/, 'missing synchronized widget source group');
assert.match(pbxproj, /path = App\/watch;/, 'missing synchronized phone watch source group');
assert.match(pbxproj, /path = App\/notify;/, 'missing synchronized phone notify source group');
assert.match(pbxproj, /path = App\/activity;/, 'missing synchronized phone activity source group');
assert.match(pbxproj, /path = App\/fold;/, 'missing synchronized phone fold source group');
assert.match(pbxproj, /path = AppTests\/Native;/, 'missing synchronized native unit-test source group');
assert.match(pbxproj, /path = AppUITests\/Native;/, 'missing synchronized native UI-test source group');
assert.match(pbxproj, /PRODUCT_BUNDLE_IDENTIFIER = io\.xchain\.wallet\.ios\.watch;/);
assert.match(pbxproj, /PRODUCT_BUNDLE_IDENTIFIER = io\.xchain\.wallet\.ios\.watch\.tests;/);
assert.match(pbxproj, /PRODUCT_BUNDLE_IDENTIFIER = io\.xchain\.wallet\.ios\.watch\.widgets;/);
assert.match(pbxproj, /INFOPLIST_FILE = "\$\(DERIVED_FILE_DIR\)\/WatchWidgets-Info\.plist";/);
assert.match(pbxproj, /NSExtensionPointIdentifier.*com\.apple\.widgetkit-extension/);
assert.doesNotMatch(pbxproj, /INFOPLIST_KEY_NSExtensionPointIdentifier/);
assert.match(pbxproj, /INFOPLIST_KEY_WKCompanionAppBundleIdentifier = io\.xchain\.wallet\.ios;/);
assert.match(pbxproj, /INFOPLIST_KEY_WKRunsIndependentlyOfCompanionApp = NO;/);
assert.match(pbxproj, /CODE_SIGN_ENTITLEMENTS = WatchApp\/WatchApp\.entitlements;/);
assert.match(pbxproj, /CODE_SIGN_ENTITLEMENTS = WatchWidgets\/WatchWidgets\.entitlements;/);
assert.match(pbxproj, /Embed App Extensions[\s\S]*?dstSubfolderSpec = 13;/);
assert.match(
    pbxproj,
    /Embed Watch Content[\s\S]*?dstPath = "\$\(CONTENTS_FOLDER_PATH\)\/Watch";[\s\S]*?dstSubfolderSpec = 16;/,
);
assert.match(watchScheme, /BlueprintName = "WatchApp"/);
assert.match(watchScheme, /BlueprintName = "WatchAppTests"/);
assert.match(watchAppSource, /WindowGroup\s*\{\s*RootView\(\)/);
assert.match(watchRootSource, /NotSetUpScreen\([\s\S]*state\.openWalletOnPhone/);
assert.match(watchTestsSource, /final class SmokeTests: XCTestCase/);
assert.match(nativeTestsSource, /final class NativeSmokeTests: XCTestCase/);
assert.match(watchSharedSource, /enum WatchShared/);
assert.match(watchWidgetsSource, /@main[\s\S]*struct WatchWidgetsBundle: WidgetBundle/);
for (const watchEntitlements of [watchAppEntitlements, watchWidgetsEntitlements]) {
    assert.deepEqual(
        plistValue(watchEntitlements, 'com.apple.security.application-groups'),
        ['group.io.xchain.wallet.ios.watch'],
    );
}
assert.equal(
    plistValue(entitlements, 'com.apple.security.application-groups'),
    undefined,
    'the watch app group must never be granted to the phone app',
);
assert.match(watchTestScript, /simctl list pairs -j/);
assert.match(watchTestScript, /simctl list devices -j/);
assert.match(watchTestScript, /-destination "id=\$destination"/);
assert.doesNotMatch(watchTestScript, /-destination [^\n]*name=/);

// --- 2. Bundle id, and the seam it can slip through -------------------

// The screenshot harness's UI-test bundle legitimately carries its
// own id. It is allow-listed BY NAME rather than by loosening the check to a
// prefix: `io.xchain.wallet.ios.anything` would then pass, and the whole point
// of this assertion is that exactly one shipping id exists and it never moves.
// A UI test bundle is never uploaded, so it cannot collide with D1. The same
// holds for the AppTests unit-test bundle (native Argon2id golden vectors).
const TEST_BUNDLE_IDS = new Set([
    'io.xchain.wallet.ios.uitests',
    'io.xchain.wallet.ios.tests',
    'io.xchain.wallet.ios.watch.tests',
]);
const WATCH_BUNDLE_IDS = new Set(['io.xchain.wallet.ios.watch', 'io.xchain.wallet.ios.watch.widgets']);
const bundleIds = [...pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)]
    .map((m) => m[1].trim())
    .filter((id) => !TEST_BUNDLE_IDS.has(id) && !WATCH_BUNDLE_IDS.has(id));
assert.ok(bundleIds.length >= 2, 'expected a bundle id in both the Debug and Release configurations');
for (const id of bundleIds) {
    assert.equal(id, 'io.xchain.wallet.ios', 'D1: immutable after the first App Store upload');
}
assert.equal(
    capConfig.appId, 'io.xchain.wallet.android',
    'capacitor.config.json holds the ANDROID id; if this changed, re-check what cap add ios would now seed',
);
assert.ok(
    !pbxproj.includes('io.xchain.wallet.android'),
    'the Xcode project picked up the Android applicationId, which is what a bare `cap add ios` does',
);

// --- 3. Deployment target, in both places that mean it ----------------

const targets = [...pbxproj.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([^;]+);/g)].map((m) => m[1].trim());
assert.ok(targets.length > 0, 'no deployment target in the project');
for (const t of targets) assert.equal(t, '16.0', 'D5: iOS 16');
assert.match(packageSwift, /platforms:\s*\[\.iOS\(\.v16\)\]/, 'Package.swift must agree with the project');

// --- 4. Device family -------------------------------------------------

const families = [...pbxproj.matchAll(/TARGETED_DEVICE_FAMILY = "([^"]+)";/g)].map((m) => m[1]);
assert.ok(families.length > 0, 'no targeted device family in the project');
for (const f of families) assert.equal(f, '1,2', 'D6: universal, so iPad is a shipped and reviewed surface');

// --- 5. Associated domains -------------------------------------------

assert.match(pbxproj, /CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/, 'entitlements not wired into the build');
const domains = plistValue(entitlements, 'com.apple.developer.associated-domains');
assert.deepEqual(
    domains,
    ['applinks:xchain.io', 'applinks:wallet.xchain.io'],
    'both Universal Link domains, applinks only, with xchain.io first',
);
assert.ok(
    !entitlements.includes('webcredentials:'),
    'webcredentials offers password autofill for an account the wallet does not have',
);

// --- 6. App Transport Security: default, by absence -------------------

// The secure posture here is the ABSENCE of the key. An NSAppTransportSecurity
// dict is only ever added to weaken the default, and a dev/regtest relaxation
// leaking into the store build is the exact accident this catches.
assert.equal(
    plistValue(infoPlist, 'NSAppTransportSecurity'), undefined,
    'the store build ships default ATS; relaxations belong in non-store build configs only',
);
assert.ok(!infoPlist.includes('NSAllowsArbitraryLoads'), 'arbitrary loads must never reach the store build');

// --- 7. Usage strings, scheme, export compliance ----------------------

const expectedUsageDescriptions = [
    'NSCameraUsageDescription',
    'NSFaceIDUsageDescription',
    'NSLocalNetworkUsageDescription',
    'NSPhotoLibraryUsageDescription',
];
const usageDescriptions = [...infoPlist.matchAll(/<key>(NS\w*UsageDescription)<\/key>/g)]
    .map((match) => match[1]).sort();
assert.deepEqual(
    usageDescriptions,
    expectedUsageDescriptions,
    'the app declares exactly the usage descriptions required by its shipped capabilities',
);
for (const key of expectedUsageDescriptions) {
    const text = plistValue(infoPlist, key);
    assert.equal(typeof text, 'string', `${key} is missing; iOS kills the app on first use without it`);
    assert.ok(text.length > 20, `${key} is shown verbatim in the OS prompt and must say what it is for`);
    assert.equal(text, text.trim(), `${key} must not contain hidden leading or trailing whitespace`);
    assert.ok(
        !/[<$>&]|\$\(/.test(text),
        `${key} must be plain literal text, not markup, an entity, or a build-setting placeholder`,
    );
}
assert.ok(
    /scan QR codes/i.test(plistValue(infoPlist, 'NSCameraUsageDescription')),
    'the camera string must say that the camera scans QR codes',
);
assert.ok(
    /Face ID.*unlock/i.test(plistValue(infoPlist, 'NSFaceIDUsageDescription'))
        && /does not approve/i.test(plistValue(infoPlist, 'NSFaceIDUsageDescription')),
    'the Face ID string must not imply biometrics approve a transaction; it gates unlock only',
);
assert.match(
    plistValue(infoPlist, 'NSPhotoLibraryUsageDescription'),
    /photo library.*(?:attachment|import)/i,
    'the photo library string must explain that the wallet chooses images for attachments or imports',
);
assert.match(
    plistValue(infoPlist, 'NSLocalNetworkUsageDescription'),
    /(?:node|service).*local network/i,
    'the local network string must explain that the wallet connects to local nodes or services',
);

const schemes = plistValue(infoPlist, 'CFBundleURLSchemes');
assert.deepEqual(
    schemes,
    ['xchain', 'bitcoin', 'litecoin', 'dogecoin'],
    'the wallet accepts its app scheme and the three supported payment schemes',
);

assert.equal(
    plistValue(infoPlist, 'ITSAppUsesNonExemptEncryption'), false,
    'export-compliance posture (§2.5): standard cryptography, exempt',
);

const capabilities = plistValue(infoPlist, 'UIRequiredDeviceCapabilities');
assert.ok(!capabilities.includes('armv7'), 'armv7 is a template leftover; no iOS 16 device is 32-bit');

// --- 8. S3 hardening: snapshot cover, backup exclusion, media -----------

// iOS photographs the UI on backgrounding and keeps the image on disk. A seed
// phrase on screen at that moment is a seed phrase in the switcher cache, so
// the cover goes up on resignActive (which fires BEFORE the snapshot) and comes
// down on becomeActive. Both halves, since a cover that is never removed is a
// bug report and a cover that is never added is the leak.
const sceneDelegateSrc = readFileSync(join(ios, 'App', 'App', 'SceneDelegate.swift'), 'utf8')
    .split('\n').map((line) => line.replace(/\/\/.*$/, '')).join('\n');
assert.match(sceneDelegateSrc, /func sceneWillResignActive\(/, 'no snapshot cover is installed on backgrounding');
assert.match(sceneDelegateSrc, /func sceneDidBecomeActive\(/, 'the snapshot cover is never removed');
assert.match(sceneDelegateSrc, /privacyCover/, 'the cover view must be retained so it can be removed again');

// --- SSC-1: the two native HTTP doors --------------------------
//
// Measured on an iPhone 17 Pro Max simulator, 2026-08-01, BEFORE this
// hardening, from ordinary page script:
//
//   1. `Capacitor.Plugins.CapacitorHttp.request({url, method})` returned 200
//      with 559 bytes of a third-party origin's HTML. `CapacitorCookies` was
//      callable the same way. Neither is constrained by the WebView CSP,
//      because the request is made by the native stack.
//   2. `fetch('/_capacitor_http_interceptor_?u=<any url>')` did the same
//      thing WITHOUT touching the plugin registry, and that one is a real CSP
//      bypass: the requested URL is same-origin, so `connect-src 'self'`
//      permits it and the cross-origin fetch happens natively afterwards.
//
// Door 2 is why this block asserts two mechanisms rather than one. Closing
// only the registry would leave the wallet with a working native proxy and a
// spec claiming otherwise.
const mainVCSrc = readFileSync(join(ios, 'App', 'App', 'MainViewController.swift'), 'utf8');
const disabledPluginsSrc = readFileSync(
    join(ios, 'App', 'App', 'DisabledCapacitorPlugins.swift'),
    'utf8',
);
const contactsPluginSrc = readFileSync(
    join(ios, 'App', 'App', 'contacts', 'XChainContactsPlugin.swift'),
    'utf8',
);

// The native edge gesture must enter the SPA handler stack. WebKit history
// bypasses route-local confirmation state and the signing-time back lock.
assert.match(
    mainVCSrc,
    /UIScreenEdgePanGestureRecognizer[\s\S]*?edges = \.left[\s\S]*?addGestureRecognizer/,
    'iOS Back must start at the left screen edge',
);
assert.match(
    mainVCSrc,
    /allowsBackForwardNavigationGestures = false/,
    'WebKit history swipes must not bypass the shared back stack',
);
assert.match(
    mainVCSrc,
    /dispatchEvent\(new Event\('xchain:native-edge-back'\)\)/,
    'a completed iOS edge swipe must dispatch to the shared back stack',
);

// Assert the CALLS, from inside capacitorDidLoad - not merely that functions
// by these names exist. Deleting the call site while leaving the definition is
// the realistic regression (a merge, a revert), and the first version of this
// guard passed straight through it.
const didLoadBody = mainVCSrc.match(
    /override func capacitorDidLoad\(\) \{([\s\S]*?)\n    \}/,
);
assert.ok(didLoadBody, 'MainViewController still overrides capacitorDidLoad');
assert.match(
    didLoadBody[1],
    /registerPluginInstance\(XChainContactsPlugin\(\)\)/,
    'MainViewController must register the app-local contacts plugin',
);
assert.match(contactsPluginSrc, /jsName\s*=\s*"XChainContacts"/);
for (const method of ['pick', 'saveCard']) {
    assert.match(
        contactsPluginSrc,
        new RegExp(`CAPPluginMethod\\(name: "${method}", returnType: CAPPluginReturnPromise\\)`),
        `XChainContacts must expose ${method} as a promise method`,
    );
}
assert.match(
    didLoadBody[1],
    /disableUnusedCapacitorPlugins\(\)/,
    'SSC-1 door 1: capacitorDidLoad must displace CapacitorHttp/CapacitorCookies'
    + ' from the bridge registry',
);
assert.match(
    didLoadBody[1],
    /blockNativeHttpProxy\(\)/,
    'SSC-1 door 2: capacitorDidLoad must also block the _capacitor_http_interceptor_ proxy,'
    + ' which does not go through the plugin registry at all',
);
// The stubs are the control: they only work because they claim the REAL
// plugins' jsName, which is what displaces them out of the dispatch map.
for (const shadowed of ['CapacitorHttp', 'CapacitorCookies']) {
    assert.match(
        disabledPluginsSrc,
        new RegExp(`jsName = "${shadowed}"`),
        `SSC-1: a stub must occupy the ${shadowed} jsName, or the real plugin stays dispatchable`,
    );
}
assert.match(
    disabledPluginsSrc,
    /call\.reject\(/,
    'the stubs must REJECT: a stub with no methods leaves the JS promise pending forever,'
    + ' which a caller cannot tell from a slow network',
);
assert.match(
    mainVCSrc,
    /bridge\.plugin\(withName: name\)[\s\S]{0,300}?fatalError/,
    'the shadowing is asserted through the same lookup the bridge dispatches with,'
    + ' and a Capacitor upgrade that changes registration must FAIL LOUDLY: a security'
    + ' control that silently stops applying is worse than one never added, because'
    + ' the spec still claims it',
);
assert.match(
    mainVCSrc,
    /_capacitor_http\[s\]\?_interceptor_/,
    'the content rule list must cover the deprecated https interceptor alias as well',
);
assert.match(
    mainVCSrc,
    /WKContentRuleListStore/,
    'door 2 must be closed BELOW the JS layer: frame-src \'self\' lets an attacker take a'
    + ' fresh unpatched fetch out of a same-origin iframe realm, so a JS patch is not a control',
);

// The vault is excluded from iCloud/Finder backup. Its key is ThisDeviceOnly,
// so a backup could only restore ciphertext onto a device that cannot open it.
const vaultStoreSrc = readFileSync(join(ios, 'App', 'App', 'vault', 'VaultStore.swift'), 'utf8')
    .split('\n').map((line) => line.replace(/\/\/.*$/, '')).join('\n');
assert.match(
    vaultStoreSrc, /isExcludedFromBackup = true/,
    'The vault must not travel in a device backup (the Android twin is allowBackup="false")',
);

// SSC-5's FIRST control, and it is only the first (corrected 2026-08-02,
// §1.1). With img-src limited to self/data/blob, a remote NFT media URL
// cannot beacon the holder's IP on render even if some future view forgets to
// gate it. Widening this is the change that must not happen quietly.
//
// What this check does NOT cover, so nobody reads a green run as SSC-5 being
// satisfied: flows/tokenInfo.js fetches a token-information DOCUMENT from a
// host named in the token's own on-chain description. A fetch() answers to
// connect-src, which is https:-broad by design, so img-src never touches it
// and tightening img-src never will. That path's only control is
// settings.privacy.metadataFetchEnabled, which defaults to TRUE, and it is
// pinned separately in test/unit/flows/tokenInfoMetadataGate.test.js.
const csp = readFileSync(join(wsRoot, 'packages', 'web', 'src', 'csp.js'), 'utf8');
const imgSrc = /'img-src':\s*\[([^\]]*)\]/.exec(csp)?.[1] ?? '';
assert.ok(imgSrc.length > 0, 'could not read img-src out of csp.js');
assert.ok(
    !/https?:/.test(imgSrc),
    `img-src admits a remote origin (${imgSrc.trim()}), which is how auto-loaded NFT media becomes an IP beacon`,
);

// --- 9. The generated web copy is not a second shipped tree -----------

const iosIgnore = readFileSync(join(ios, '.gitignore'), 'utf8');
for (const path of ['App/App/public', 'App/App/capacitor.config.json']) {
    assert.ok(iosIgnore.includes(path), `ios/.gitignore must ignore ${path}: it is generated, not authored`);
}

// --- 10. Version numbers come from the tag, with nothing to fall back to ---
//
// The template ships MARKETING_VERSION = 1.0 / CURRENT_PROJECT_VERSION = 1,
// and an ipa uploaded under either of those spends that build number for the
// life of the app: App Store Connect has no way to release a number. So the
// project must carry NO literal at all and read both keys from the generated
// xcconfig (rails §2 formula). A missing xcconfig leaves the keys
// empty, which is a visible failure; a literal would be a silent wrong answer.

assert.ok(
    !/^\s*MARKETING_VERSION = /m.test(pbxproj) && !/^\s*CURRENT_PROJECT_VERSION = /m.test(pbxproj),
    'the pbxproj carries a literal version: it must come from the generated Version.xcconfig,'
    + ' since a template 1.0/1 uploaded once is spent forever',
);
assert.match(
    pbxproj,
    /baseConfigurationReference = \w+ \/\* Version\.xcconfig \*\/;/,
    'the Release configuration must read Version.xcconfig',
);
assert.match(
    readFileSync(join(ios, 'debug.xcconfig'), 'utf8'),
    /#include\? "App\/Version\.xcconfig"/,
    'debug builds must carry the same tag-derived numbers, or a device build is unidentifiable',
);
assert.ok(
    iosIgnore.includes('App/Version.xcconfig'),
    'the generated version file must be git-ignored; a committed copy is a stale number waiting to be built from',
);

// Both keys are plumbed through Info.plist as build-setting references rather
// than hard-coded strings, which is the half of the chain the xcconfig cannot
// enforce on its own.
for (const [key, setting] of [
    ['CFBundleShortVersionString', 'MARKETING_VERSION'],
    ['CFBundleVersion', 'CURRENT_PROJECT_VERSION'],
]) {
    assert.match(
        infoPlist,
        new RegExp(`<key>${key}</key>\\s*<string>\\$\\(${setting}\\)</string>`),
        `Info.plist must take ${key} from $(${setting}), not from a literal`,
    );
}

// The formula the numbers come from, asserted here too so an iOS-only change
// cannot quietly re-point the shell at a second definition.
const { storeVersionFromTag, marketingVersionFromTag, versionXcconfigFor } = await import(
    pathToFileURL(join(mobile, 'scripts', 'version.js')).href
);
assert.equal(storeVersionFromTag('v0.333.1'), 3330150, 'rails §2 worked example');
assert.equal(marketingVersionFromTag('v0.333.1-beta.2'), '0.333.1', 'Apple takes integers only');
assert.equal(
    versionXcconfigFor('v0.333.1'),
    '// Generated by packages/mobile/scripts/version.js - do not edit.\n'
    + '// Derived from release tag v0.333.1 (rails §2).\n'
    + 'MARKETING_VERSION = 0.333.1\n'
    + 'CURRENT_PROJECT_VERSION = 3330150\n',
    'the generated xcconfig must set exactly the two keys the project reads',
);


// --- 11. The native diagnostic channel is debug-only, in both directions ---
//
// Capacitor ships PREBUILT as an SPM xcframework, so the `#if DEBUG` inside it
// was compiled in Release and is false however WE build. Its fallback is an
// Info.plist string, `CAPACITOR_DEBUG`, and that one flag decides two things at
// once: whether `CAPLog` prints anything at all, and whether the WebView sets
// `isInspectable` (i.e. whether Safari's Web Inspector can attach to a wallet).
//
// So it has to be true in Debug and absent everywhere else, and both halves are
// worth a guard for opposite reasons. Lose it in Debug and the shell goes
// silent on launch, which is not a visible failure - it reads as "the app
// prints nothing", and lost two sessions to exactly that reading. Gain
// it in Release and a shipped store build lets anyone with a cable attach a
// debugger to the wallet.
const debugXcconfig = readFileSync(join(ios, 'debug.xcconfig'), 'utf8');
assert.match(
    debugXcconfig,
    /^CAPACITOR_DEBUG = true$/m,
    'debug.xcconfig must set CAPACITOR_DEBUG=true, or the shell logs nothing in a debug build either',
);
assert.ok(
    !/CAPACITOR_DEBUG/.test(pbxproj),
    'CAPACITOR_DEBUG must live only in debug.xcconfig: a copy in the project can reach a Release build',
);
assert.match(
    infoPlist,
    /<key>CAPACITOR_DEBUG<\/key>\s*<string>\$\(CAPACITOR_DEBUG\)<\/string>/,
    'Info.plist must forward $(CAPACITOR_DEBUG); the prebuilt xcframework reads it from there and nowhere else',
);

// Which configurations that xcconfig is actually wired into. The flag being
// right in a file nothing includes is the same as not having it.
const buildConfigs = pbxproj.split('isa = XCBuildConfiguration;').slice(1).map((block) => ({
    name: block.match(/name = (\w+);/)?.[1],
    base: block.match(/baseConfigurationReference = \w+ \/\* ([\w.]+) \*\/;/)?.[1],
}));
assert.ok(
    buildConfigs.some((c) => c.name === 'Debug' && c.base === 'debug.xcconfig'),
    'a Debug configuration must take debug.xcconfig as its base, or CAPACITOR_DEBUG reaches nothing',
);
for (const config of buildConfigs) {
    assert.notEqual(
        config.name === 'Release' ? config.base : null,
        'debug.xcconfig',
        'no Release configuration may inherit debug.xcconfig: it would ship an inspectable WebView',
    );
}

// The other way isInspectable can be forced on, and this one would apply to
// EVERY configuration at once. Absent is the correct value; false would also be
// safe but says the question was asked and answered on iOS, which it was not.
assert.equal(
    capConfig.ios?.webContentsDebuggingEnabled,
    undefined,
    'capacitor.config.json must not set ios.webContentsDebuggingEnabled: it overrides the debug-only flag'
    + ' in every configuration, Release included',
);

// The recipe for reading that channel, which is not obvious and was lost once.
// `simctl launch --console` hands the app a PIPE, stdio block-buffers a pipe at
// 4 KB, and a wallet at rest never fills one - so the launch sequence sits in
// the buffer and the channel looks dead. NSUnbufferedIO is the whole fix.
const consoleScript = readFileSync(join(mobile, 'scripts', 'ios-console.sh'), 'utf8');
assert.match(
    consoleScript,
    /SIMCTL_CHILD_NSUnbufferedIO=YES/,
    'ios-console.sh must launch with SIMCTL_CHILD_NSUnbufferedIO=YES, or it captures nothing',
);

// ---- Safe area: the app must not draw under the Dynamic Island ----------
//
// ONE mechanism owns the safe area, and it is the web one:
// `viewport-fit=cover` plus the body insets in core/ui/tokens.css, sized
// against --xc-viewport-h so the shell is exactly one screen tall.
//
// The native scroll view must NOT adjust for the safe area as well.
// `ios.contentInset: "always"` did, on top of the CSS insets: measured on an
// iPhone 17 Pro simulator (2026-10-12) the header sat 124pt down (62pt twice)
// and the scroll view's added insets made the whole shell draggable, sliding
// the header under the status bar and leaving a blank band under the tab
// bar. "never" leaves the WebView full screen and env(safe-area-inset-*)
// reports the real insets there (62pt top, 34pt bottom).
assert.equal(
    capConfig.ios?.contentInset,
    'never',
    'capacitor.config.json sets ios.contentInset=never (the CSS insets own the safe area; "always" doubles them and makes the shell scroll)',
);
const webIndex = readFileSync(join(wsRoot, 'packages', 'web', 'index.html'), 'utf8');
assert.match(
    webIndex,
    /<meta name="viewport"[^>]*viewport-fit=cover/,
    'the SPA viewport opts into viewport-fit=cover, without which env(safe-area-inset-*) is 0 everywhere',
);
assert.match(
    readFileSync(join(wsRoot, 'packages', 'core', 'src', 'ui', 'tokens.css'), 'utf8'),
    /padding-top: env\(safe-area-inset-top/,
    'the shared stylesheet insets the top safe area',
);
// In an iPadOS 26 resizable window the close/minimise/resize controls sit
// outside the plain safe area, so env(safe-area-inset-top) reads 0 there and
// the header logo drew under them. The native shell tops the safe area up to
// UIKit's corner-adapted value, which the body padding above then honours.
const windowControls = readFileSync(join(ios, 'App', 'App', 'MainViewController.swift'), 'utf8');
assert.match(
    windowControls,
    /override func viewDidLayoutSubviews\(\)[\s\S]*?clearWindowControls\(\)/,
    'MainViewController re-checks the window-control inset on every layout pass',
);
assert.match(
    windowControls,
    /edgeInsets\(for: \.safeArea\(cornerAdaptation: \.vertical\)\)[\s\S]*?additionalSafeAreaInsets\.top = /,
    'MainViewController raises the safe area to clear the iPadOS window controls',
);

// --- 12. The submission runbook agrees with the repo it describes -------
//
// The runbook is the one document an operator reads with App Store Connect
// open, on the day the account lands, having not touched this lane in weeks.
// Everything in it that ALSO lives somewhere else in the repo can drift away
// from it silently, and each drift fails in a way that cannot be diagnosed
// from inside the console. The Android twin pins its own equivalents in
// mobile-shell.smoke.js; this is the iOS half.
// a later change moved the iOS submission pack to the sibling xchain-documentation
// checkout (release/mobile/ios-app-store.md, privacy/privacy-nutrition-labels.md)
// and rewrote it for a reader: the artifact stem, the script filenames and
// the four secret names are no longer restated there. The repo-side halves
// of those pairs stayed here and are still checked; the document-side halves
// lost their subject and are gone rather than reworded.
const declaredArtifacts = readFileSync(join(wsRoot, 'tools', 'release', 'expected-artifacts.txt'), 'utf8');
assert.ok(declaredArtifacts.includes('xchain-wallet-ios-v*.ipa'), 'expected-artifacts declares the ipa');

for (const script of ['tools/release/ios-archive.sh', 'tools/release/ios-export.sh']) {
    assert.ok(existsSync(join(wsRoot, script)), `${script} exists`);
}

// The four secrets the archive step requires. A lane that installs three of
// them fails on the fourth with a message about provisioning.
const archiveScript = readFileSync(join(wsRoot, 'tools', 'release', 'ios-archive.sh'), 'utf8');
for (const secret of ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER', 'APPLE_TEAM_ID']) {
    assert.ok(archiveScript.includes(secret), `ios-archive.sh requires ${secret}`);
}

if (!docsAvailable()) {
    console.log('SKIP (partial): mobile-ios-shell smoke - the shell half passed, but the App Store '
        + `submission-doc half needs the sibling xchain-documentation checkout (${WALLET_DOCS}).`);
    process.exit(0);
}
const runbook = readDoc('release', 'mobile', 'ios-app-store.md');

// Ordering, and it is the whole reason Phase 8 is last: the association file
// names TEAMID.BUNDLEID, the Team ID does not exist until enrollment
// completes, and an AASA published with a placeholder fails Universal Link
// verification SILENTLY - links just open in Safari.
//
// Both indices are asserted PRESENT before they are compared. `indexOf` returns
// -1 for a missing string, and -1 is less than everything, so the bare ordering
// check passes vacuously the moment either side is renamed away. Proven: this
// assertion was written that way first and did not fail when the Team ID step
// was deleted outright.
const teamIdAt = runbook.indexOf('Record the Team ID');
const aasaAt = runbook.indexOf('apple-app-site-association');
assert.notEqual(teamIdAt, -1, 'the runbook has a step that obtains the Team ID');
assert.notEqual(aasaAt, -1, 'the runbook has a step that publishes the association file');
assert.ok(teamIdAt < aasaAt, 'the runbook obtains the Team ID before it publishes the association file');

// The two rules that are termination-level if an operator improvises around
// them under submission pressure. Both survived the port, in the reader's
// register rather than the maintainer's.
assert.match(
    runbook,
    /Automated upload from CI is deliberately not supported/,
    'the runbook states that CI never uploads: a tag-triggered lane holding signing keys must not publish',
);
assert.match(
    runbook,
    /manual(?:ly)? releas/i,
    'manual release only: approval lands at Apple\'s whim and must not ship a wallet ahead of its encoder',
);

// --- 13. The two stores answer the territory question the same way ------
//
// D7 was decided 2026-08-02 as "mirror Android D8 exactly", and a mirror is
// exactly the kind of decision that stops being true quietly: someone opens one
// market on one store, six months later nobody remembers the two lists were
// meant to agree, and the company is making two different legal claims about
// one binary. Guideline 3.1.5 compliance is judged PER TERRITORY, so this is a
// legal position, not a reach setting.
//
// Every excluded jurisdiction is asserted present in BOTH listing files. The
// check is deliberately name-based rather than structural: the two documents
// have different table shapes and always will, and what has to match is the
// answer, not the formatting.
// The listing collateral is now a section of each store's own document.
const iosListing = runbook;
const playListing = readDoc('release', 'mobile', 'android-play.md');
const EXCLUDED = [
    // Tier 1. The UK is the one this decision existed to name.
    'United Kingdom', 'Cuba', 'Iran', 'North Korea', 'Syria',
    'Crimea', 'Donetsk', 'Luhansk', 'Russia', 'Belarus',
    // Tier 2: excluded at launch pending a current legal reading.
    'Bangladesh', 'Nepal', 'Algeria', 'Egypt', 'Qatar', 'Bolivia', 'Morocco',
];
// The port removed the duplicate list from the iOS document: it now states
// that it mirrors the Android decision and links to it, which is a stronger
// anti-drift shape than two lists that have to be kept identical by hand. So
// the list is asserted once, where it is written, and the mirror is asserted
// as a mirror.
for (const place of EXCLUDED) {
    assert.ok(playListing.includes(place), `the Play country list excludes ${place}`);
}
assert.match(playListing, /China/, 'mainland China is excluded on Play');
assert.match(
    iosListing,
    /[Mm]irrors the same worldwide-minus-exclusions policy/,
    'the App Store territory section mirrors the Android decision rather than restating it',
);
assert.ok(
    iosListing.includes('(android-play.md)'),
    'the App Store territory section links the Android decision it mirrors, so the mirror is followable',
);

// The fact that made the decision cheap, and the one that makes it dangerous to
// copy carelessly. Android's exclusions bind the Play listing only because the
// direct APK is jurisdiction-blind; iOS has no direct lane, so on this platform
// the list IS the availability. If that sentence goes, the next person to read
// the file inherits Android's risk calculus without Android's escape hatch.
assert.match(
    iosListing,
    /[Ss]torefront availability is editable at any time/,
    'the listing records that availability is editable, which is why starting conservative is cheap',
);
assert.match(
    iosListing,
    /no direct-download channel on iOS/,
    'the listing records that iOS has no jurisdiction-blind fallback, unlike the Android APK',
);

// ---- App icon: not the Capacitor template ------------------------------
//
// Both shells shipped the stock Capacitor mark until 2026-08-01  ,
// which no gate caught because every other check here reads identifiers and
// wiring rather than pixels. The template icon is a known 1024x1024 file; what
// makes this catchable is that ours is a DIFFERENT image with no alpha (Apple
// rejects an app icon carrying an alpha channel outright).
const iconSet = join(ios, 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset');
const iconJson = JSON.parse(readFileSync(join(iconSet, 'Contents.json'), 'utf8'));
const appearances = iconJson.images.map((i) => i.appearances?.[0]?.value ?? 'light');
for (const want of ['light', 'dark', 'tinted']) {
    assert.ok(
        appearances.includes(want),
        `AppIcon declares a ${want} appearance (iOS 18+ derives an ugly one otherwise)`,
    );
}
for (const img of iconJson.images) {
    assert.ok(
        existsSync(join(iconSet, img.filename)),
        `AppIcon file ${img.filename} exists`,
    );
}

// --- 14. The project is INTERNALLY consistent with the tree it ships in --
//
// Every other assertion in this file reads a value and checks it. None of them
// asks the question that actually broke the lane twice: does the committed tree
// hold the files the committed project says it builds?
//
// was the first instance. `tools/release/ios-archive.sh` and
// `ios-export.sh` were written, asserted by §12, and never committed, so the
// smoke was RED against HEAD while green in the shared worktree. The fix
// committed the two scripts and the smoke went green - but §12 only ever
// asserted the two files EXIST, so it went green while nothing in any workflow
// invoked them. Measured 2026-08-02 at HEAD 34639117: no committed workflow
// contains the string `ios-archive`. Two orphan scripts, a green guard.
//
// The second instance is worse, because it is the shipping target rather than
// the lane. The committed pbxproj declares `clipboard/XChainClipboardPlugin.swift`
// as a build input of the App target (SSC-4,) and
// MainViewController registers the class - and the .swift file was never
// committed. A detached worktree at HEAD builds to:
//
//   error: Build input file cannot be found: .../App/clipboard/XChainClipboardPlugin.swift
//   ** BUILD FAILED **
//
// So both halves of this section check a RELATIONSHIP rather than a value,
// which is the only shape of check that can catch a file that is missing
// together with the guard that would have noticed.

// --- 14a. Every compiled source the project declares exists on disk ------
//
// Sources phases only, deliberately. A compiled source in this project is
// always a committed file, while a RESOURCE legitimately may not be: `public/`
// is the web bundle that `cap sync` stages and .gitignore excludes, and
// Version.xcconfig is generated per tag (§10 S4a) and referenced as a build
// configuration rather than as a build file. Checking every PBXFileReference
// would therefore fail on a clean checkout for two correct reasons, and a
// guard that has to be muted is a guard that gets deleted.
// Entries come in two shapes in the same file: PBXFileReference and
// PBXBuildFile are written on one line, PBXGroup and the build phases are
// pretty-printed across many. `\s*` after the brace covers both, and the
// non-greedy body stops at the entry's own closing `};` because nothing
// nested inside these four isa types contains one.
const pbxEntry = (isa) => [
    ...pbxproj.matchAll(new RegExp(`\\s([0-9A-Z]{24}) (?:\\/\\* .*? \\*\\/ )?= \\{\\s*isa = ${isa};([\\s\\S]*?)\\};`, 'g')),
].map((m) => ({ id: m[1], body: m[2] }));

// Ids inside a children/files list, tolerant of whether Xcode wrote the
// trailing `/* comment */` or not. A pattern requiring the comment's leading
// space silently returns fewer ids rather than failing, which is why the
// counts below are asserted rather than trusted.
const idsIn = (block) => [...(block ?? '').matchAll(/([0-9A-Z]{24})/g)].map((m) => m[1]);

// Xcode writes an id-valued field as `fileRef = <id> /* human name */;`, so the
// trailing comment has to come off or every id lookup misses. Values are also
// quoted or not depending on whether they contain a special character.
const field = (body, key) => {
    const m = new RegExp(`${key} = "?([^";\\n]+?)"?;`).exec(body);
    return m ? m[1].replace(/\s*\/\*[\s\S]*?\*\/\s*$/, '').trim() : undefined;
};

const fileRefs = new Map(pbxEntry('PBXFileReference').map(({ id, body }) => [id, {
    path: field(body, 'path'),
    sourceTree: field(body, 'sourceTree'),
}]));
const buildFiles = new Map(pbxEntry('PBXBuildFile').map(({ id, body }) => [id, field(body, 'fileRef')]));

// Resolve each file reference's directory by walking the group tree from the
// project's mainGroup, since a `path` in a PBXFileReference is relative to the
// group that contains it and says nothing on its own.
const groups = pbxEntry('PBXGroup').map(({ id, body }) => ({
    id,
    path: field(body, 'path'),
    children: idsIn(/children = \(([\s\S]*?)\);/.exec(body)?.[1]),
}));
const groupById = new Map(groups.map((g) => [g.id, g]));
const mainGroupId = field(pbxproj, 'mainGroup');
assert.ok(groupById.has(mainGroupId), 'the project has a mainGroup this parser can walk');

// The directory holding App.xcodeproj is the project's SOURCE_ROOT.
const projectRoot = join(ios, 'App');
const refDir = new Map();
(function walk(groupId, dir) {
    const group = groupById.get(groupId);
    if (!group) return;
    const here_ = group.path ? join(dir, group.path) : dir;
    for (const child of group.children) {
        if (groupById.has(child)) walk(child, here_);
        else refDir.set(child, here_);
    }
}(mainGroupId, projectRoot));

const sourcePhases = pbxEntry('PBXSourcesBuildPhase');
assert.ok(sourcePhases.length >= 1, 'the project has at least one Sources build phase to check');

let compiledSources = 0;
for (const phase of sourcePhases) {
    const ids = idsIn(/files = \(([\s\S]*?)\);/.exec(phase.body)?.[1]);
    for (const buildFileId of ids) {
        const refId = buildFiles.get(buildFileId);
        assert.ok(refId, `build file ${buildFileId} in a Sources phase resolves to a file reference`);
        const ref = fileRefs.get(refId);
        assert.ok(ref, `file reference ${refId} exists in the PBXFileReference section`);
        // Anything not rooted in the source tree is produced by the build
        // (BUILT_PRODUCTS_DIR) or ships with Xcode (DEVELOPER_DIR/SDKROOT).
        if (ref.sourceTree !== '<group>' && ref.sourceTree !== 'SOURCE_ROOT') continue;
        const dir = ref.sourceTree === 'SOURCE_ROOT' ? projectRoot : refDir.get(refId);
        assert.ok(dir, `file reference ${refId} (${ref.path}) is reachable from the mainGroup`);
        const abs = join(dir, ref.path);
        assert.ok(
            existsSync(abs),
            `the Xcode project compiles ${ref.path}, and it is not in the tree. `
            + 'A source declared in a Sources phase and absent from the repo fails the build outright '
            + '("Build input file cannot be found"), and it fails ONLY where the file is missing - which is '
            + 'CI and a fresh clone, never the worktree it was written in. This is the class.',
        );
        compiledSources += 1;
    }
}
assert.ok(
    compiledSources >= 7,
    `expected the App target's Swift sources to be checked, saw ${compiledSources}: `
    + 'if this count collapses the parser stopped resolving and every assertion above went vacuous',
);

// --- 14b. The release scripts the runbook sends an operator to have a caller --
//
// §12 asserts the two scripts exist and that the runbook names them. Neither
// fact makes them run. The lane §5 describes - simulator build on every tag,
// archive/export gated on `env.ASC_KEY_ID != ''` - lives in a workflow, and a
// workflow that does not mention the script is a lane that does not exist.
const workflowDir = join(wsRoot, '.github', 'workflows');
const workflows = readdirSync(workflowDir)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    .map((f) => readFileSync(join(workflowDir, f), 'utf8'))
    .join('\n');
for (const script of ['ios-archive.sh', 'ios-export.sh']) {
    assert.ok(
        workflows.includes(script),
        `no workflow invokes ${script}, so the iOS release lane is a pair of orphan scripts. `
        + 'Committing a script that the runbook names is not the same as wiring it up, and §12 cannot tell '
        + 'the difference because it only asserts the files are present.',
    );
}

// --- 14c. The archive action runs on every tag, not only once Apple exists --
//
// §14b made the two lane scripts have a caller. It did not make either of them
// RUN: both callers were gated on `env.ASC_KEY_ID != ''`, so `ios-archive.sh`
// had never once executed anywhere, and the first execution of a release script
// would have been on submission day with a store deadline attached. Same family
// as the orphan scripts and the uncommitted pbxproj input - a thing believed to
// work because nothing had disproved it.
//
// Archiving unsigned needs no credential and covers everything except signing,
// so there is no reason for the archive ACTION to be untested until then. This
// asserts the ungated caller exists and stays ungated; the gated one below it is
// still the only path that produces something uploadable.
const releaseYml = readFileSync(join(wsRoot, '.github', 'workflows', 'release.yml'), 'utf8');
const stepBlocks = releaseYml.split(/^ {6}- (?=name:|uses:|run:)/m);
const archiveSteps = stepBlocks.filter((b) => /run: bash tools\/release\/ios-archive.sh/.test(b));
assert.ok(archiveSteps.length >= 2, `expected a gated and an ungated ios-archive caller, found ${archiveSteps.length}`);
// Checked first: without it, a signed step that lost its gate would be counted
// as the ungated one and reported as the wrong defect entirely.
assert.ok(
    archiveSteps.some((b) => /^ {8}if: env\.ASC_KEY_ID/m.test(b)),
    'the signed archive lost its `if: env.ASC_KEY_ID` gate; it must not run on a runner without the ASC key, where '
    + 'it would fail every tag build on a credential that does not exist yet',
);
const ungated = archiveSteps.filter((b) => !/^ {8}if:/m.test(b));
assert.equal(
    ungated.length, 1,
    'ios-archive.sh has no ungated caller, so the archive action is proven only on a runner that already has the '
    + 'Apple credentials - which is to say, first proven on submission day.',
);
assert.match(
    ungated[0],
    /XCHAIN_IOS_ARCHIVE_UNSIGNED/,
    'the ungated ios-archive caller does not ask for unsigned mode, so it will demand credentials it cannot have',
);

// --- 15. Universal Links reach the SPA, not just the app ----------------
//
// The defect this exists for was FOUR layers deep and three of them were right,
// which is why nothing caught it for days. The association file claimed
// `/wallet/link/*`; the entitlement named the domain; `SceneDelegate` forwarded
// the `NSUserActivity` to Capacitor's proxy, so iOS really did open the app on a
// tap. The proxy's delivery target is `@capacitor/app`'s `appUrlOpen`, that
// package is not a dependency, and no JS listens for it - so the link was
// claimed, forwarded, and dropped, and the app surfaced on its default view with
// the payload discarded. A green build says nothing about any of it, and §2.1
// counts Universal Links as one of the six native integrations answering
// guideline 4.2: a reviewer tapping a link and watching nothing happen is
// watching that defence fail.
//
// So this section asserts the RELATIONSHIPS between the four layers, in the same
// spirit as §14, rather than each layer's existence. Every one of them was
// individually present while the path was broken end to end.
const linksSwiftPath = join(appDir, 'links', 'XChainLinksPlugin.swift');
assert.ok(
    existsSync(linksSwiftPath),
    'no iOS XChainLinks plugin. Android has one (links/XChainLinksPlugin.java); without the iOS twin '
    + '`linksPlugin()` in nativeDeepLinks.js returns null, `subscribeToNativeDeepLinks` is a no-op, and every '
    + 'tapped Universal Link is silently discarded.',
);
const linksSwift = readFileSync(linksSwiftPath, 'utf8');
assert.match(
    linksSwift,
    /coinSchemes = Set\(\["bitcoin", "litecoin", "dogecoin"\]\)/,
    'the iOS URL declarations and the native link inbox must accept the same payment schemes',
);

// The SPA looks the plugin up by jsName and REFUSES it unless takePendingLink is
// callable (nativeDeepLinks.js `linksPlugin()`), so a rename on either side is
// the same silent nothing as no plugin at all.
const deepLinkJsPath = join(wsRoot, 'packages', 'web', 'src', 'deeplinks', 'nativeDeepLinks.js');
const deepLinkSource = readFileSync(deepLinkJsPath, 'utf8');
const jsPluginName = /LINKS_PLUGIN\s*=\s*'([^']+)'/.exec(deepLinkSource)?.[1];
const jsEventName = /addListener\?\.\('([^']+)'/.exec(deepLinkSource)?.[1];
assert.ok(jsPluginName && jsEventName, 'nativeDeepLinks.js no longer states its plugin name and event name');
assert.match(
    linksSwift,
    new RegExp(`jsName\\s*=\\s*"${jsPluginName}"`),
    `the iOS plugin does not answer to "${jsPluginName}", which is the name the SPA looks up`,
);
assert.match(
    linksSwift,
    /CAPPluginMethod\(name: "takePendingLink"/,
    'takePendingLink is not an exposed plugin method, and nativeDeepLinks.js treats a plugin without it as absent '
    + '- so the cold-start link, the one that LAUNCHED the app, is dropped',
);
assert.ok(
    linksSwift.includes(`static let event = "${jsEventName}"`),
    `the iOS plugin does not emit "${jsEventName}", so warm taps reach native and stop there`,
);

// Registration. Same silent shape as the vault and the clipboard, and the one
// line whose removal was measured to produce ZERO bridge traffic and a perfectly
// healthy-looking app.
const mainVC = readFileSync(join(appDir, 'MainViewController.swift'), 'utf8');
assert.match(
    mainVC,
    /^\s*bridge\?\.registerPluginInstance\(XChainLinksPlugin\(\)\)/m,
    'MainViewController does not register XChainLinksPlugin. Capacitor 8 does not discover app-local iOS plugins, '
    + 'so an unregistered plugin does not exist at run time and the SPA falls back to its no-op silently.',
);

// Delivery. Registration alone is still nothing: the plugin has no way to learn
// about a link unless the scene delegate hands it one, and iOS uses THREE doors
// for the two link shapes. `connectionOptions` is the one that is easy to miss
// and the one that matters most - a link that launches the app arrives there and
// never calls the warm callbacks at all.
const sceneDelegate = readFileSync(join(appDir, 'SceneDelegate.swift'), 'utf8');
for (const [door, why] of [
    ['connectionOptions.userActivities', 'a Universal Link that LAUNCHES the app is delivered here, once, and '
        + 'never reaches scene(_:continue:)'],
    ['connectionOptions.urlContexts', 'an `xchain:` link that launches the app is delivered here, once, and never '
        + 'reaches scene(_:openURLContexts:)'],
]) {
    assert.ok(
        sceneDelegate.includes(door),
        `SceneDelegate never reads ${door}: ${why}. Handling only the warm callbacks drops exactly the tap that `
        + 'matters most.',
    );
}
const inboxCalls = (sceneDelegate.match(/XChainLinkInbox\.shared\.deliver\(/g) || []).length;
assert.equal(
    inboxCalls, 4,
    `SceneDelegate hands ${inboxCalls} link sources to the inbox; expected 4 (cold web, cold scheme, warm scheme, `
    + 'warm web). A door that forwards to SceneDelegateProxy and not to the inbox reaches @capacitor/app, which is '
    + 'not a dependency, so it reaches nothing.',
);

// The paths the entitlement's domain is allowed to open are claimed in the
// association file, cross-repo; what belongs here is that the JS gate and the
// native gate agree on the origin, since each is the other's defence in depth.
assert.ok(
    linksSwift.includes('hostWeb = "xchain.io"') && deepLinkSource.includes("ALLOWED_HTTPS_ORIGIN = 'https://xchain.io'"),
    'the native and JS link filters disagree on the origin they accept',
);

// --- 16. The age rating declares what the STORE BUILD actually ships --------
//
// Two mismatches were found on one day by opening a form the
// frontier had already recorded as DONE, and both were the same shape: the
// questionnaire was answered section by section, at different times, against
// nobody's memory of what the binary contains. A capability that ships while
// its question is answered NO is a rejection class before approval and a
// removal class after it, which is §2.6's privacy-label doctrine applied to a
// different form.
//
// So this asserts a RELATIONSHIP rather than a presence, on the same reasoning
// §15 gives: a presence check ("the runbook has an age-rating table") was green
// through both defects. What is checked is that for each capability the store
// profile does NOT compile out, the runbook's age rating says so.
//
// The link between the two halves is HIDDEN_SURFACES. A surface listed there
// for the `store` profile is genuinely absent from the artifact (vite swaps the
// module for an importing-nothing twin, and the build fails if anything else
// imports it), so hiding a surface is the ONE thing that legitimately lets its
// question stay NO.
const { HIDDEN_SURFACES: STORE_HIDDEN, SURFACES: ALL_SURFACES } = await import(
    pathToFileURL(join(wsRoot, 'packages', 'web', 'src', 'surfaces', 'registry.js')).href
);
const hiddenInStore = STORE_HIDDEN.store ?? [];

// Each row: the capability, the surface that would hide it, the routes that
// prove it ships, and what the runbook has to say while it does ship.
const RATED_CAPABILITIES = [
    {
        name: 'messaging and chat',
        surface: 'messaging',
        // Routed unconditionally in App.jsx; not owned by any hideable surface.
        evidence: join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'ComposeMessage.jsx'),
        // Answered YES 2026-08-06; the calculated rating stayed 4+, so honesty
        // cost nothing here and the next person should not re-litigate it.
        declares: /\|\s*\*\*Messaging and chat\*\*\s*\|\s*\*\*Yes\.\*\*/,
        why: 'the wallet composes and sends address-to-address encrypted messages, which is exactly the'
            + ' "users can directly communicate" question',
    },
    {
        name: 'gambling',
        surface: 'betting',
        evidence: join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'BetFeedsList.jsx'),
        // Deliberately NOT a "declare it" assertion. The operator decided to
        // ship the surface and leave the answer as it stands, which is a
        // decision and not an oversight - but a decision to leave a known
        // mismatch in place still needs a tripwire, or it reads to the next
        // session exactly like a resolved row. What is asserted is that the
        // runbook carries the re-read instruction for as long as the surface
        // ships, since the form and the binary are only asserted together at
        // the moment submit is pressed.
        declares: /[Bb]efore you submit, re-read the gambling answers/,
        why: 'the parimutuel betting lane is compiled into the store build, and gambling is a different review'
            + ' guideline (5.3) whose answer nobody has given',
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
        `the store build ships ${cap.name} (${cap.why}), and the App Store submission runbook's age rating does`
        + ` not account for it. Either compile the surface out - add '${cap.surface}' to SURFACES and to`
        + " HIDDEN_SURFACES.store with its twin pair - or make the runbook's age rating say what ships."
        + ' A rating that understates the app is a rejection class before approval and a removal class after it.',
    );
}

// --- 17. The review walkthrough lands the reviewer where the demo needs them --
//
// The review notes used to tell Apple, in step 2 of the scripted demo, that the
// wallet was "already set to a public test network". It is not. Both onboarding
// paths default to DEFAULT_ACTIVE_CHAIN_IDS, and the import flow infers the
// active network from the first of those chains, so an imported wallet opens on
// MAINNET - empty, because the demo phrase is funded on a test network. The
// airplane-mode signing step is the primary guideline 4.2 defense in this whole
// spec, and it would have been performed on a wallet with nothing to spend.
//
// Same shape as §16 and asserted the same way: a RELATIONSHIP, because a
// presence check ("the runbook has review notes") was green through the defect.
// The exemption is real rather than decorative - if the shells ever default a
// new wallet onto a test network, the switch step is redundant and this guard
// gets out of the way instead of demanding a step nobody needs.
const hostBridgeSrc = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'hostBridge.js'), 'utf8',
);
// The default is one registry-derived value now (core registry
// DEFAULT_ONBOARDING_CHAIN_IDS, which web reaches through walletCreate.js), so
// it is imported: a regex over a literal can no longer see it. The literal
// must not come back beside the import.
assert.ok(
    !/export const DEFAULT_ACTIVE_CHAIN_IDS = \[/.test(hostBridgeSrc),
    'hostBridge.js redefines DEFAULT_ACTIVE_CHAIN_IDS as a literal; import the shared registry-derived default instead',
);
assert.ok(
    /import \{[^}]*\bDEFAULT_ACTIVE_CHAIN_IDS\b[^}]*\} from '\.\.\/\.\.\/extension\/src\/background\/walletCreate\.js'/
        .test(hostBridgeSrc),
    'hostBridge.js no longer takes DEFAULT_ACTIVE_CHAIN_IDS from walletCreate.js, so this guard can no longer tell'
    + ' which network a fresh wallet opens on - re-derive it against whatever replaced it rather than deleting it',
);
const { DEFAULT_ONBOARDING_CHAIN_IDS } = await import(
    pathToFileURL(join(wsRoot, 'packages', 'core', 'src', 'registry', 'index.js')).href
);
const defaultChainIds = [...DEFAULT_ONBOARDING_CHAIN_IDS];
assert.ok(defaultChainIds.length > 0, 'DEFAULT_ONBOARDING_CHAIN_IDS is empty');

// The chain id carries its own network kind as its suffix, which is the same
// thing chainRegistry.descriptorFor(id).networkKind reports.
const startsOnMainnet = defaultChainIds.every((id) => id.endsWith('-mainnet'));

if (startsOnMainnet) {
    assert.match(
        runbook,
        /Open Settings and set Network to "Testnet"/,
        'a wallet created or imported in the app opens on the MAIN networks (DEFAULT_ACTIVE_CHAIN_IDS is'
        + ` ${defaultChainIds.join(', ')}), so the App Store review walkthrough has to switch the network`
        + ' before it shows the reviewer a funded test-network balance. Without that step the reviewer sees an'
        + ' empty mainnet wallet and the airplane-mode signing demo - the guideline 4.2 defense this listing'
        + ' rests on - has nothing to spend.',
    );
    assert.doesNotMatch(
        runbook,
        /already set to a (public )?test network/i,
        'the review walkthrough tells Apple the wallet is already on a test network, and it is not: it opens'
        + ' on the main networks. Telling a reviewer a false thing about the first screen they see is worse'
        + ' than telling them nothing.',
    );
}

// --- 18. The airplane-mode demo cuts the network AFTER composing, not before --
//
// Step 4 is the primary guideline 4.2 defense: a reviewer watching the device
// sign with the radio off. It used to read "Turn on Airplane Mode. Tap Send ...
// The app builds and signs the transaction on the device", and the build half
// of that is false. BUILDING a transaction - selecting UTXOs and sizing the fee
// - is a call to the remote encoder (`encoder.createTx`); only signing is local.
// So the step as written asked the reviewer to do the one thing that cannot work
// offline, and then offered the result as proof that no server was involved. It
// would have failed before any signing happened.
//
// A RELATIONSHIP, like §16 and §17, because every presence check was green
// through the defect: the runbook had an airplane-mode step the whole time. The
// exemption is real - if a local compose path ever lands, cutting the network
// first becomes the correct instruction and this guard gets out of the way
// rather than pinning an ordering nobody needs.
const composeSrcs = [
    join(wsRoot, 'packages', 'core', 'src', 'flows', 'composeForConfirm.js'),
    join(wsRoot, 'packages', 'core', 'src', 'flows', 'buildSendPsbt.js'),
].map((p) => readFileSync(p, 'utf8'));
const composeIsRemote = composeSrcs.every((src) => /encoder\.createTx\s*\(/.test(src));

// Scoped to the review-notes blockquote rather than the whole page, and that is
// load-bearing: the prose around it deliberately QUOTES the old wrong step so
// the correction keeps its reason (a discarded instruction reads as prudent and
// is not). Only the blockquote is pasted into App Store Connect, so only the
// blockquote is what Apple is told.
const reviewNotes = runbook.split('\n').filter((l) => l.startsWith('>')).join('\n');

if (composeIsRemote) {
    assert.doesNotMatch(
        reviewNotes,
        /builds and signs the transaction on the device/i,
        'the review walkthrough tells Apple the app BUILDS the transaction on the device. It does not:'
        + ' composing calls the remote encoder (encoder.createTx) to select inputs and size the fee, and only'
        + ' signing is local. Claiming both makes the airplane-mode step impossible as written.',
    );

    const step4 = /^> 4\. (.*)$/m.exec(reviewNotes);
    assert.ok(
        step4,
        'step 4 of the scripted demo is gone from the review notes, so this guard cannot check the ordering'
        + ' of the airplane-mode step - re-derive it against whatever replaced it rather than deleting this',
    );
    // A leading bold label ("**Route A: compose first, then Airplane Mode.**")
    // names the route rather than instructing a step, so the ordering is read
    // from the instructions that follow it. A label that names Airplane Mode
    // must still name composing first, so it cannot announce the wrong order.
    const step4Label = /^\*\*([^*]+)\*\*/.exec(step4[1])?.[1] ?? '';
    const labelCutoffAt = step4Label.search(/Airplane Mode/i);
    const labelComposeAt = step4Label.search(/compose|confirmation screen/i);
    assert.ok(
        labelCutoffAt === -1 || (labelComposeAt !== -1 && labelComposeAt < labelCutoffAt),
        `step 4's route label names Airplane Mode without composing first: ${step4Label}`,
    );
    const step4Body = step4[1].replace(/^\*\*[^*]+\*\*\s*/, '');
    const composeAt = step4Body.search(/confirmation screen/i);
    const cutoffAt = step4Body.search(/Airplane Mode/i);
    assert.ok(
        composeAt !== -1 && cutoffAt !== -1 && composeAt < cutoffAt,
        'step 4 must reach the confirmation screen BEFORE it turns on Airplane Mode. Composing a transaction'
        + ' is a network call to the encoder; signing is what happens on the device. Cutting the network first'
        + ' fails at compose, in front of the reviewer, at the one moment the demo exists to prove the app'
        + ` works. Step 4 currently reads: ${step4[1]}`,
    );
}

// --- 19. Handoff activity type and single-scene vault session ----------

assert.deepEqual(
    plistValue(infoPlist, 'NSUserActivityTypes'),
    ['io.xchain.wallet.view'],
    'the app must declare exactly the Handoff type advertised by the watch',
);
assert.equal(
    plistValue(infoPlist, 'UIApplicationSupportsMultipleScenes'),
    false,
    'the app must keep one WebView and one vault session',
);

// --- 20. App-local watch and notification plugins reach the bridge -----

assert.match(
    didLoadBody[1],
    /bridge\?\.registerPluginInstance\(XChainWatchPlugin\(\)\)/,
    'capacitorDidLoad must register XChainWatchPlugin',
);
assert.match(
    didLoadBody[1],
    /bridge\?\.registerPluginInstance\(XChainNotifyPlugin\(\)\)/,
    'capacitorDidLoad must register XChainNotifyPlugin',
);

// --- 21. The activity-check setting reaches its native store -----------

assert.match(
    didLoadBody[1],
    /bridge\?\.registerPluginInstance\(XChainActivityPlugin\(\)\)/,
    'capacitorDidLoad must register XChainActivityPlugin or the activity-check setting is silently never stored',
);
const activityPluginSrc = readFileSync(
    join(ios, 'App', 'App', 'activity', 'XChainActivityPlugin.swift'),
    'utf8',
);
assert.match(
    activityPluginSrc,
    /public let jsName = "XChainActivity"/,
    'XChainActivityPlugin must answer to the name requested by the shared activity-check configuration',
);

// --- 22. Fold updates reach the WebView -------------------------------

assert.match(
    didLoadBody[1],
    /FoldPublisher\(webView: webView\)/,
    'capacitorDidLoad must construct FoldPublisher on the bridge WebView',
);
assert.match(
    didLoadBody[1],
    /let publisher = FoldPublisher\(webView: webView\)[\s\S]*?publisher\.start\(\)/,
    'capacitorDidLoad must start FoldPublisher so the WebView receives fold updates',
);

console.log(
    'OK: iOS shell smoke (S1: bundle id io.xchain.wallet.ios in both configs and NOT the Android id'
    + ' that cap add seeds from capacitor.config.json; deployment target 16.0 in the project and Package.swift;'
    + ' universal device family; associated domains applinks:xchain.io then applinks:wallet.xchain.io only,'
    + ' entitlements wired into the build;'
    + ' default ATS asserted by absence; camera + Face ID usage strings present and honest about what biometrics'
    + ' do; inbound xchain and payment schemes; export-compliance flag set; armv7 leftover'
    + ' removed; generated web copy and config git-ignored. S4: no literal version anywhere in the project,'
    + ' both keys read from the git-ignored Version.xcconfig via $(MARKETING_VERSION)/$(CURRENT_PROJECT_VERSION),'
    + ' and the rails §2 store integer is the same one Android gets.: CAPACITOR_DEBUG lives only in'
    + ' debug.xcconfig and reaches no Release configuration, so native logging and isInspectable are both'
    + ' debug-only, and ios-console.sh keeps the NSUnbufferedIO recipe that makes the channel readable at all.'
    + ' §15: the XChainLinks plugin exists, answers to the name the SPA looks up, is registered, and SceneDelegate'
    + ' feeds all FOUR link doors into it - including connectionOptions, where the launching tap arrives and'
    + ' nowhere else. §16: every capability the store profile does not compile out is accounted for in the'
    + " runbook's age rating, so the questionnaire cannot drift from the binary the way it did twice on"
    + " 2026-08-06. §17: while a new wallet opens on the main networks, the reviewer's scripted walkthrough"
    + ' switches the network before it claims a test-network balance, so the airplane-mode signing demo has'
    + ' something to spend. §18: while composing routes through the remote encoder, that same demo reaches the'
    + ' confirmation screen before it cuts the network, and never claims the device BUILDS the transaction.'
    + ' §19: NSUserActivityTypes contains only io.xchain.wallet.view and multiple scenes remain disabled.'
    + ' §20: capacitorDidLoad registers XChainWatchPlugin and XChainNotifyPlugin.'
    + ' §21: capacitorDidLoad registers XChainActivityPlugin, which answers to XChainActivity.'
    + ' §22: capacitorDidLoad constructs and starts FoldPublisher on the bridge WebView)',
);
