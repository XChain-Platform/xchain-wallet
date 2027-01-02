// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Shared E2E fixture: the one place that knows how to get from a cold
// browser to an unlocked Home.
//
// Onboarding is the wallet's most-changed surface, so the walk lives
// behind this one seam rather than inside each spec: a new onboarding
// screen (license gate, recovery-phrase verification, ADS notice) is
// one edit here, not one per spec.
//
// LICENSE GATE: bypassed by seeding the same localStorage keys the app
// reads (Onboarding.jsx), because the gate is NOT what most specs are
// testing and clicking through it would re-couple every spec to legal
// copy that changes for legal reasons. The version is imported from the
// app's own `buildInfo.js`, not hardcoded: the gate re-fires on a
// version mismatch, so a hardcoded '2' here would silently resurrect
// the gate (and re-break every spec) the next time the terms change.
// `license-gate.spec.js` opts out via `test.use({ acceptLicense: false })`
// and drives the real gate, so it stays covered by exactly one spec.

import { test as base, expect } from '@playwright/test';
import { LICENSE_VERSION } from '../../../packages/core/src/buildInfo.js';
import { generateBip39Mnemonic } from '../../../packages/core/src/crypto/mnemonic.js';
import { visibleWalletMenu } from '../../../packages/core/src/shared/walletMenu.js';
import { WALLET_DATA_STALE_KEY } from '../../../packages/core/src/shared/utils/walletDataFreshness.js';
import { kdfStepTimeout } from '../timeout-budget.js';
import { stubPriceFeed } from './priceStub.js';
import { stubHubRegistry } from './hubStub.js';
import { guardOutbound, stubOutboundHosts } from './outboundGuard.js';

// Every wait below that pays a real Argon2id derivation shares ONE budget,
// scaled for the machine the run landed on. These were two hand-written
// 90_000s, and on a hosted runner - which the load-average model scores as
// idle, because it is small rather than contended - 90s was not enough.
// See test/e2e/timeout-budget.js.
const KDF_STEP_MS = kdfStepTimeout();

/**
 * The pairing page's role buttons, by wallet mode. Create and import no
 * longer offer a Wallet mode field (operator ruling 2026-11-15); the only
 * way a wallet gets the `watcher` or `signer` mode is the two-phone pairing
 * in Settings, Advanced, "Use another phone as a signer".
 */
// PairPartnerWallet's role rows: an ActionListItem's name is its title then
// its description, so each is matched on the leading title.
const PAIR_ROLE_BUTTON = { watcher: /^Sign on another phone\b/, signer: /^Make this phone the signer\b/ };

/** The name a mode wallet gets when the caller names none. */
const DEFAULT_MODE_WALLET_NAME = { watcher: 'Signs on Another Phone', signer: 'Signer Phone' };

/**
 * The name of the Normal wallet `createWallet` makes first when a spec asks
 * for a mode wallet, so the pairing page has an open vault to add to. It
 * shares no words with any name a spec passes, so the switch to the mode
 * wallet cannot pick it by mistake.
 */
const PAIRING_HOST_WALLET_NAME = 'Pairing Host';

/**
 * Opens the two-phone pairing page from Settings, Advanced, "Use another
 * phone as a signer", inside an unlocked session, picks the role for
 * `walletMode`, and fills the phrase step. The caller presses Continue.
 *
 * @param {import('@playwright/test').Page} page
 * @param {{ words: string[] | string, name: string, password: string, walletMode: 'watcher' | 'signer' }} opts
 */
export async function fillPairAnotherPhone(page, { words, name, password, walletMode }) {
    const role = PAIR_ROLE_BUTTON[walletMode];
    if (!role) throw new Error(`fillPairAnotherPhone: no pairing role for wallet mode "${walletMode}"`);
    await openSettings(page);
    const main = page.getByRole('main');
    await main.getByRole('button', { name: /^Advanced\b/ }).first().click();
    await main.getByRole('button', { name: /^Use another phone as a signer\b/ }).click();
    // The page's heading is PairPartnerWallet's PAGE_TITLE, shorter than the row.
    await expect(page.getByRole('heading', { level: 1, name: 'Phone Signer', exact: true }),
        'Settings, Advanced has no "Use another phone as a signer" page')
        .toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: role }).first().click();
    await page.getByLabel('Wallet name', { exact: true }).fill(name);
    await page.getByRole('textbox', { name: /^Shared recovery phrase/ })
        .fill(Array.isArray(words) ? words.join(' ') : words);
    // The vault is open, so this is its own password, not a new one.
    await page.getByLabel('Wallet password', { exact: true }).fill(password);
}

/**
 * Adds `words` as a new wallet in `walletMode` through the two-phone pairing
 * page (Settings, Advanced, "Use another phone as a signer") inside the
 * unlocked session, then switches to it. `words` must not already be in this
 * app: the app refuses a phrase it holds ("This recovery phrase is already in
 * this app as ...", DuplicateWalletError), whatever the mode.
 *
 * The mode is fixed when the page adds the wallet (`addImportedWallet` with
 * the picked role), before the code exchange, so this leaves once the page
 * shows this wallet's pairing code; the header Back hands back through the
 * shell's completion callback. No partner phone is needed for that.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string[]} words
 * @param {{ name: string, password: string, walletMode: 'watcher' | 'signer' }} opts
 */
async function addModeWalletByPairing(page, words, { name, password, walletMode }) {
    await fillPairAnotherPhone(page, { words, name, password, walletMode });
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await answerPhraseWalletQuestion(page, page.getByRole('button', { name: 'Copy Pairing Code' }));
    // The wallet exists in its mode once this phone's pairing code is built.
    await expect(page.getByRole('button', { name: 'Copy Pairing Code' }),
        `the pairing page did not add "${name}" in ${walletMode} mode`)
        .toBeVisible({ timeout: KDF_STEP_MS });
    await page.getByRole('button', { name: 'Back to previous screen' }).first().click();
    await switchToWallet(page, name);
}

/** Home's message when it is offline with no balances read yet (home.offline.empty). */
const OFFLINE_HOME_EMPTY = 'You are offline. Connect to load balances and use network actions.';

export const LICENSE_ACCEPTED_AT_KEY = 'xc:licenseAcceptedAt';
export const LICENSE_ACCEPTED_VERSION_KEY = 'xc:licenseAcceptedVersion';

export const DEFAULT_PASSWORD = 'e2epassword1234';

/**
 * Readies a fresh page the way every spec's device starts: the outbound guard,
 * the host, price and hub stubs, and (unless the spec drives it) the license
 * gate seeded as accepted.
 *
 * @returns {Promise<{ attempts: string[] }>} the guard, read after the spec
 */
async function prepareDevicePage(page, { acceptLicense, outboundStubHosts, outboundLiveHosts, freshReadsOnLoad }) {
    // Registered first so it runs last: only a request no stub answered reaches it.
    const outbound = await guardOutbound(page, {
        stubbedHosts: outboundStubHosts,
        liveHosts: outboundLiveHosts,
    });
    // Regtest starts on the production network before each spec switches it.
    // Answer only the probes needed to render Home and refuse every other call.
    await stubOutboundHosts(page.context(), outboundStubHosts);
    // No spec reaches the live price service; see priceStub.js.
    await stubPriceFeed(page.context());
    // Nor the mainnet hub registry the app syncs at boot; see hubStub.js.
    await stubHubRegistry(page.context());
    // A live-chain suite funds and mines between page loads, and each reload
    // there stands for the user's explicit refresh: every load marks the saved
    // wallet reads stale, as the palette Refresh does, so the next read is live.
    if (freshReadsOnLoad) {
        await page.addInitScript((staleKey) => {
            try {
                window.localStorage.setItem(staleKey, String(Date.now()));
            } catch { /* storage unavailable: nothing saved to go stale */ }
        }, WALLET_DATA_STALE_KEY);
    }
    if (acceptLicense) {
        await page.addInitScript(
            ([atKey, versionKey, version]) => {
                try {
                    window.localStorage.setItem(atKey, new Date().toISOString());
                    window.localStorage.setItem(versionKey, version);
                } catch {
                    // Storage unavailable: the gate renders and the spec
                    // fails loudly rather than silently testing the gate.
                }
            },
            [LICENSE_ACCEPTED_AT_KEY, LICENSE_ACCEPTED_VERSION_KEY, LICENSE_VERSION],
        );
    }
    return outbound;
}

export const test = base.extend({
    // Set `test.use({ acceptLicense: false })` in a spec that wants to
    // drive the license gate itself.
    acceptLicense: [true, { option: true }],
    outboundStubHosts: [[], { option: true }],
    // Hosts a suite drives for real (the testnet config sets the services).
    outboundLiveHosts: [[], { option: true }],
    // Live-chain configs set it; see prepareDevicePage.
    freshReadsOnLoad: [false, { option: true }],

    page: async ({ page, acceptLicense, outboundStubHosts, outboundLiveHosts, freshReadsOnLoad }, use) => {
        const outbound = await prepareDevicePage(page, { acceptLicense, outboundStubHosts, outboundLiveHosts, freshReadsOnLoad });
        await use(page);
        expect(outbound.attempts, 'a spec tried to reach a non-local host').toEqual([]);
    },

    // A second phone: its own browser context, so its own vault, readied like
    // `page`. A spec that needs one recovery phrase in two modes at once uses
    // it, because one app refuses a phrase it already holds, and a watcher or
    // signer of a phrase is by design another phone anyway. Built only for a
    // spec that asks for it. `browser.newContext()` inside a test takes the
    // config's context options (baseURL, viewport, user agent), like `page`.
    otherPhone: async ({ browser, acceptLicense, outboundStubHosts, outboundLiveHosts, freshReadsOnLoad }, use) => {
        const context = await browser.newContext();
        const phone = await context.newPage();
        const outbound = await prepareDevicePage(phone, { acceptLicense, outboundStubHosts, outboundLiveHosts, freshReadsOnLoad });
        await use(phone);
        expect(outbound.attempts, 'a spec tried to reach a non-local host from the second phone').toEqual([]);
        await context.close();
    },
});

export { expect };

// The unlocked shell repeats action names across surfaces: "Send" is the
// nav rail item, a Home quick-action, AND the send form's submit button,
// so a bare getByRole('button', { name: 'Send' }) resolves to three
// elements and trips strict mode. Always say WHICH surface you mean.

/**
 * The wallet's navigation surface, whichever one the layout is showing.
 *
 * responsive-first: the layout picks ONE nav surface from its own
 * measured width (packages/core/src/shared/styles/breakpoints.js). Below
 * 640px `<BottomTabBar>` ("Bottom navigation") owns navigation; from 640px
 * up it is the left rail ("Primary navigation"), labelled from 900px. The
 * MV3 popup is 400px wide, so it is ALWAYS in the bottom-bar band - a
 * fixture anchored on the rail alone finds nothing there, which is not a
 * wallet defect but a test that only knew one shell.
 *
 * Exactly one of the two is mounted at any width, which
 * tests/responsive/viewports.spec.js asserts in a real browser. Taking
 * `.first()` is belt-and-braces for a shell that pins a variant by hand.
 */
export function nav(page) {
    return page.getByRole('navigation', { name: 'Primary navigation' })
        .or(page.getByRole('navigation', { name: 'Bottom navigation' }))
        .first();
}

/**
 * The unlocked shell's signal that onboarding finished, in ANY shell.
 *
 * Anchored on Home's balance hero `<section>` (labelled by the wallet name; core's
 * `TotalBalanceHero`, rendered via `HomeTabs` by every shell) rather than on
 * navigation, because the three shells do not agree on navigation at all:
 * web/desktop render the rail or the bottom bar, and the MV3 popup renders
 * NEITHER - it is a route-per-view shell with no shared layout wrapper
 * (`packages/extension/src/popup/App.jsx:600-603` says so explicitly), so no
 * nav landmark exists there to wait on.
 *
 * The nav rail's Lock button is not usable for this either: below 640px the
 * rail is absent and Lock lives inside the closed wallet menu.
 */
export function unlockedShell(page) {
    // The hero's visible mode caption is Wallet value or Wallet balance, while
    // its accessible name is the active wallet's name. The balance-visibility
    // toggle is the stable card control under either caption.
    return page.getByRole('region').filter({
        has: page.getByRole('button', { name: /^(?:Show|Hide) balance$/ }),
    }).first();
}

/**
 * The unlocked shell on WHICHEVER screen it opens, for waits that follow a
 * reload.
 *
 * An unlock after a reload resumes the wallet's last view (`useLastView`,
 * §24 / G055), so a spec that reloaded on Addresses comes back on Addresses
 * and Home's balance hero never renders. Every shell mounts the shared
 * "App header" region only inside its unlocked layout (web, desktop, and the
 * popup's non-Home views), and the popup's Home carries the hero instead, so
 * one of the two is on screen once the wallet is open and neither is on the
 * lock screen.
 */
export function unlockedAnyScreen(page) {
    return unlockedShell(page)
        .or(page.getByRole('region', { name: 'App header', exact: true }))
        .first();
}

/**
 * Opens Settings, by whichever route this shell offers.
 *
 * The MV3 popup has no navigation surface. Its entry point is the gear
 * in Home's balance hero, which is what a real user has; the wallet menu
 * also lists every Settings section and is kept here as the fallback so this
 * still works if the gear ever moves. Web and desktop use the nav. Same screen
 * either way, so the walk after this is shared.
 */
export async function openSettings(page) {
    if (await nav(page).count() > 0) {
        await gotoSection(page, 'Settings');
        // Choosing Settings while a Settings sub-page is open (the wallet
        // picker after an add-wallet flow) leaves that sub-page on screen.
        const back = page.getByRole('button', { name: 'Back to settings', exact: true });
        if (await back.isVisible().catch(() => false)) await back.click();
        return;
    }

    const gear = page.getByRole('button', { name: 'Open settings' });
    if (await gear.count() > 0) {
        await gear.click();
    } else {
        await openPaletteCommand(page, 'Settings');
    }
    await expect(page.getByRole('button', { name: /^Network and Fees\b/ }))
        .toBeVisible({ timeout: 15_000 });
}

function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The wallet menu dialog, open or not. */
export function commandPalette(page) {
    return page.getByRole('dialog', { name: 'Wallet menu' });
}

/**
 * Opens the wallet menu and types `query` into its own search field.
 *
 * The search field is found INSIDE the dialog by its name. A page-wide
 * `getByRole('combobox').first()` resolves to whatever select sits earlier in
 * the DOM (Home's "Sort balances", a form's Currency picker) and fails with
 * "Element is not an <input>".
 *
 * Cmd/Ctrl+K toggles the palette, and the shell closes it on its own whenever
 * the view changes under it (a screen still settling after an unlock or a
 * wallet switch). So the shortcut is pressed only while the dialog is absent,
 * and open-and-type retries as one step until the field really holds the
 * query. Bounded, so a palette that never opens fails in seconds with that
 * sentence instead of waiting out the test timeout.
 *
 * Global shortcuts deliberately ignore keys typed into an editable field, and
 * some screens focus one on arrival (Send's asset search), so focus is released
 * before the shortcut is pressed.
 *
 * @returns {Promise<import('@playwright/test').Locator>} the open dialog
 */
export async function openPaletteSearch(page, query, { timeoutMs = 30_000 } = {}) {
    const dialog = commandPalette(page);
    const search = dialog.getByRole('combobox', { name: 'Search commands' });
    await expect(async () => {
        if (!(await dialog.isVisible())) {
            await page.evaluate(() => {
                const active = document.activeElement;
                if (active instanceof HTMLElement && active !== document.body) active.blur();
            });
            await page.keyboard.press('ControlOrMeta+k');
        }
        await expect(search, 'the wallet menu is not open').toBeEditable({ timeout: 3_000 });
        await search.fill(query, { timeout: 3_000 });
        await expect(search).toHaveValue(query, { timeout: 2_000 });
    }, `the wallet menu search does not accept "${query}"`)
        .toPass({ timeout: timeoutMs });
    return dialog;
}

/**
 * Runs one wallet menu entry by its title, and waits for the palette to
 * close behind it.
 *
 * The option is matched as an anchored word prefix of its accessible name,
 * because a row's name carries its subtitle after the title. The match
 * ignores case: palette rows are title case ("Issue Token") while the
 * action entries and the specs say "Issue token".
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} title  the command's visible title, typed as the search
 * @param {{ option?: RegExp, timeoutMs?: number }} [opts]  `option` overrides the row match
 */
export async function openPaletteCommand(page, title, { option, timeoutMs = 30_000 } = {}) {
    const dialog = await openPaletteSearch(page, title, { timeoutMs });
    const row = dialog.getByRole('option', { name: option || new RegExp(`^${escapeRegExp(title)}\\b`, 'i') }).first();
    await expect(row, `no palette command matching "${title}"`).toBeVisible({ timeout: 15_000 });
    await row.click();
    await expect(dialog, `the wallet menu is visible after choosing "${title}"`)
        .toBeHidden({ timeout: 15_000 });
}

/**
 * Makes `address` its chain's active address through Addresses > detail >
 * Set active, and returns once the write has landed.
 *
 * The detail offers Set active only for an address that is not active yet, so
 * an address that already is gets no button. That case walks Back to the list
 * and reads the row's "Active" badge (AddressList addrActive), since the
 * detail itself carries no badge and the Addresses command does not leave it.
 * Set active awaits its write and then navigates, so leaving the detail is
 * what marks the switch as done.
 */
export async function makeAddressActive(page, address) {
    await openPaletteCommand(page, 'Addresses');
    const row = page.getByRole('button', { name: `View address ${address}` });
    await row.click();
    const actions = page.getByRole('list', { name: 'Actions', exact: true });
    await expect(actions, `the detail for ${address} did not open`).toBeVisible({ timeout: 30_000 });
    const setActive = actions.getByRole('button', { name: 'Set active' });
    if (await setActive.count() > 0) {
        await setActive.click();
        await expect(actions, 'Set active never completed, so the active-address write is still in flight')
            .toBeHidden({ timeout: 30_000 });
        return;
    }
    await page.getByRole('button', { name: 'Back to previous screen' }).first().click();
    await expect(actions, 'Back did not leave the address detail').toBeHidden({ timeout: 30_000 });
    await openPaletteCommand(page, 'Addresses');
    await expect(row.getByText('Active', { exact: true }),
        `the detail for ${address} offered no Set active, yet its row is not marked Active`)
        .toBeVisible({ timeout: 15_000 });
}

/**
 * The active wallet's identity in the App header.
 *
 * STALE: the App header no longer names the active wallet, so this matches
 * nothing on the current UI. Confirm a switch with `expectActiveWallet`, which
 * reads the wallet picker. Kept only for add-wallet-activation.spec.js until
 * that spec moves off it.
 */
export function activeWalletIdentity(page) {
    return page.getByRole('region', { name: 'App header' }).locator('span[title]');
}

/**
 * Asserts `name` is the active wallet, on the wallet picker, and leaves the
 * picker open. The App header no longer names the active wallet, so the
 * picker's row for it, marked `aria-current` (WalletPicker.jsx), is the one
 * place every shell shows which wallet is active, signer mode included.
 */
export async function expectActiveWallet(page, name, message, { timeoutMs = 30_000 } = {}) {
    await openWalletPicker(page);
    await expect(page.getByRole('main').locator('button[aria-current="true"]').filter({ hasText: name }),
        message || `the app did not switch to ${name}`)
        .toBeVisible({ timeout: timeoutMs });
}

/** Opens the wallet picker through the Settings page. */
export async function openWalletPicker(page) {
    await openSettings(page);
    const main = page.getByRole('main');
    const back = page.getByRole('button', { name: 'Back to settings' });
    if (await back.isVisible().catch(() => false)) await back.click();
    // Settings groups its rows: the Wallets group page lists My Wallets,
    // My Accounts and My Addresses.
    await main.getByRole('button', { name: /^Wallets\b/ }).click();
    await main.getByRole('button', { name: /^My Wallets\b/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: /^(My )?Wallets$/ })).toBeVisible();
}

/**
 * Switches to the wallet called `name` through Settings, and confirms it on
 * the wallet picker.
 *
 * The row is told apart from its own "Wallet details for <name>" button,
 * which carries the same name. A picker row opens that wallet's page
 * (WalletPicker.jsx since 2026-11-12), whose "Set as active wallet" action
 * switches and then hides; the row is absent when the wallet is already
 * active. A shell whose picker still switches on the row shows no such page.
 */
export async function switchToWallet(page, name, { timeoutMs = 30_000 } = {}) {
    await openWalletPicker(page);
    const main = page.getByRole('main');
    const row = main
        .getByRole('button', { name: new RegExp(`^(?!Wallet details for).*${escapeRegExp(name)}`) })
        .first();
    await expect(row, `the wallet picker lists no wallet named ${name}`).toBeVisible({ timeout: timeoutMs });
    await row.click();
    // Every wallet page lists Edit wallet; Set as active wallet only when inactive.
    const setActive = main.getByRole('button', { name: /^Set as active wallet\b/ });
    const editWallet = main.getByRole('button', { name: /^Edit wallet\b/ });
    const onDetails = await setActive.or(editWallet).first()
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => true, () => false);
    if (onDetails && await setActive.isVisible()) {
        await setActive.click();
        await expect(setActive, `Set as active wallet did not take for ${name}`)
            .toBeHidden({ timeout: timeoutMs });
    }
    await expectActiveWallet(page, name, undefined, { timeoutMs });
    // Leave the way a finished switch does, on Home, not two levels down in
    // Settings: a caller's next Settings walk (switchToRegtest) starts from
    // the Settings list, which one Back from the picker does not reach.
    await gotoSection(page, 'Home');
    await expect(unlockedAnyScreen(page)).toBeVisible({ timeout: timeoutMs });
}

/**
 * Adds a second wallet inside the unlocked session, then switches to it.
 *
 * Adding a wallet does not make it active: the add flow ends on App's
 * `refresh`, which returns to the wallet the session started on. So this
 * switches explicitly and confirms the switch in the App header.
 *
 * @returns {Promise<string[]>} the new wallet's recovery phrase
 */
export async function addWallet(page, {
    name, password = DEFAULT_PASSWORD, ads = 'off', walletMode = 'full',
} = {}) {
    if (!name) throw new Error('addWallet needs a name, so the switch to it can be confirmed');
    await openWalletPicker(page);
    await page.getByRole('button', { name: 'Add Wallet', exact: true }).click();
    // navigate:false: the add flow starts at the onboarding welcome inside the
    // unlocked shell, and a goto('/') would drop the session.
    const words = await createWallet(page, {
        password, name, ads, navigate: false, walletMode, existingVault: true,
    });
    await switchToWallet(page, name);
    return words;
}

/**
 * Adds a second wallet from an existing recovery phrase in the given mode,
 * then switches to it. Create and import no longer offer a mode, so a
 * `watcher` or `signer` wallet comes from the two-phone pairing page in
 * Settings, Advanced, and a `full` one from Import wallet.
 *
 * The phrase must not already be in this app: it refuses a phrase it holds
 * ("This recovery phrase is already in this app as ..."), in any mode. A spec
 * that needs one wallet's addresses in a second mode adds the phrase on the
 * `otherPhone` fixture, a second device with its own vault, which is where a
 * watcher or signer of that phrase lives in real use.
 *
 * @param {string[]} words the recovery phrase to add
 */
export async function addWalletFromPhrase(page, words, {
    name, password = DEFAULT_PASSWORD, ads = 'off', walletMode = 'watcher',
} = {}) {
    if (!name) throw new Error('addWalletFromPhrase needs a name, so the switch to it can be confirmed');
    if (walletMode !== 'full') {
        await addModeWalletByPairing(page, words, { name, password, walletMode });
        return;
    }
    await openWalletPicker(page);
    await page.getByRole('button', { name: 'Add Wallet', exact: true }).click();
    await page.getByRole('button', { name: 'Import wallet' }).click();
    await page.getByRole('textbox', { name: /^Recovery phrase/ }).fill(words.join(' '));
    await page.getByLabel('Wallet name', { exact: true }).fill(name);
    await page.getByLabel('Vault password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await acknowledgeImportNotice(page, ads);
    await expect(createdWalletShell(page, false)).toBeVisible({ timeout: KDF_STEP_MS });
    await switchToWallet(page, name);
}

/**
 * A nav destination by name. Exact first so a name that IS another's prefix
 * cannot be hijacked, then an anchored prefix for descriptive suffixes.
 * Anchored, not
 * substring: `getByRole(..., { name })` without `exact` matches anywhere
 * in the name, which would let "Send" also select "Resend".
 */
function navDestination(scope, name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return {
        exact: scope.getByRole('button', { name, exact: true }),
        prefixed: scope.getByRole('button', { name: new RegExp(`^${escaped}\\b`) }),
    };
}

// A destination can sit in the DOM during a responsive transition without
// being shown. Only a row inside the viewport is a click target.
async function onScreen(locator) {
    if (!(await locator.isVisible())) return false;
    const box = await locator.boundingBox({ timeout: 2_000 }).catch(() => null);
    if (!box) return false;
    const viewport = locator.page().viewportSize();
    if (!box || !viewport) return Boolean(box);
    return box.x + box.width > 0 && box.y + box.height > 0
        && box.x < viewport.width && box.y < viewport.height;
}

// The landscape icon rail can scroll inside a short viewport or under
// enlarged text spacing, so a row can be outside the viewport. Bring it back
// before the on-screen check.
// A resize can unmount the row between the count and these calls, so each
// is bounded and a vanished row simply counts as not on screen.
async function revealInScroller(locator) {
    if (await locator.count() === 0) return;
    try {
        const scrolls = await locator.first().evaluate((el) => {
            const navEl = el.closest('nav');
            if (navEl && navEl.getAttribute('aria-label') === 'Primary navigation') return true;
            return false;
        }, undefined, { timeout: 2_000 });
        if (scrolls && await locator.first().isVisible()) {
            await locator.first().scrollIntoViewIfNeeded({ timeout: 2_000 });
        }
    } catch {
        // Gone mid-resize: the caller's on-screen check decides.
    }
}

async function clickDestination(scope, name) {
    const { exact, prefixed } = navDestination(scope, name);
    await revealInScroller(exact);
    await revealInScroller(prefixed);
    if (await exact.count() > 0 && await onScreen(exact.first())) {
        await exact.first().click();
        return true;
    }
    if (await prefixed.count() > 0 && await onScreen(prefixed.first())) {
        await prefixed.first().click();
        return true;
    }
    return false;
}

function walletMenuRowId(name) {
    const groups = visibleWalletMenu({
        hasDexSurface: true,
        hasVmAddress: true,
        hasBtcAddress: true,
    });
    const rows = groups.flatMap((group) => group.rows);
    return rows.find((row) => row.label === name)?.id;
}

async function openWalletMenuDestination(page, name) {
    const id = walletMenuRowId(name);
    if (!id) {
        await openPaletteCommand(page, name);
        return;
    }
    const dialog = commandPalette(page);
    if (!(await dialog.isVisible())) {
        // The header menu button is what a user presses, and it works on every
        // device. The shortcut is only the fallback: an emulated phone reports
        // a non-Mac platform, so the Cmd key the harness sends is not its
        // modifier.
        const pancake = page.getByRole('button', { name: 'Open menu' }).first();
        if (await pancake.isVisible()) {
            await pancake.click();
        } else {
            await page.evaluate(() => {
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            });
            await page.keyboard.press('ControlOrMeta+k');
        }
    }
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    const row = dialog.locator(`[data-wallet-menu-row="${id}"]`);
    await expect(row, `the wallet menu has no ${name} row`).toBeVisible({ timeout: 15_000 });
    await row.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
}

/**
 * Clicks a section (Send / History / DEX / ...) in whichever nav is showing.
 *
 * The bottom bar surfaces Home, Send, Receive, History and Settings. Other
 * destinations open through the searchable wallet menu, so one call works at
 * every width.
 */
export async function gotoSection(page, name) {
    const bar = nav(page);
    if (await bar.count() > 0) {
        // Landscape phones can briefly show the rail and the bottom bar
        // together, so try every navigation surface on screen.
        const navs = [
            page.getByRole('navigation', { name: 'Primary navigation' }),
            page.getByRole('navigation', { name: 'Bottom navigation' }),
        ];
        for (let attempt = 0; attempt < 3; attempt += 1) {
            for (const candidate of navs) {
                if (await candidate.count() === 0) continue;
                if (await clickDestination(candidate.first(), name)) return;
            }
            await page.waitForTimeout(500);
        }
        await openWalletMenuDestination(page, name);
        return;
    }

    // A shell without navigation still exposes quick actions and the wallet
    // menu.
    if (await clickDestination(page.getByRole('main'), name)) return;
    await openWalletMenuDestination(page, name);
}

/** A button inside the main content region, e.g. a form's submit. */
export function mainButton(page, name) {
    return page.getByRole('main').getByRole('button', { name, exact: true });
}

/**
 * Clicks a named Manage Token action after its owner check has settled.
 *
 * The actions are action list rows (G101) in collapsible groups, only Supply
 * open on arrival. A row's accessible name is its title plus its description
 * line, so the row is found by its exact title text. A closed group's header
 * lists its action titles, so the group holding the label is opened first.
 * An owner row stays aria-disabled until the owner read completes.
 */
export async function clickManageTokenAction(main, label, { timeout = 30_000 } = {}) {
    const page = main.page();
    const row = main.locator('[data-action-id]').filter({ has: page.getByText(label, { exact: true }) });
    if (!(await row.first().isVisible().catch(() => false))) {
        const group = main.locator('button[aria-expanded="false"]').filter({ hasText: label });
        if (await group.first().isVisible().catch(() => false)) await group.first().click();
    }
    await expect(row.first(), `Manage Token has no "${label}" action`).toBeVisible({ timeout });
    await expect(row.first(), `Manage Token's "${label}" action stays locked after its owner check`)
        .not.toHaveAttribute('aria-disabled', 'true', { timeout });
    await row.first().click();
}

/**
 * Waits for a token opened from My Tokens to show its management view and
 * puts it on the Actions tab, where the owner groups (Supply, Distribute,
 * Token page, Ownership, Rules and automation) list the issuer actions.
 *
 * The view is the region "<TICK> token management" beside the token list;
 * there is no "Manage Token" heading any more.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} [message]
 * @returns {Promise<import('@playwright/test').Locator>} the management region
 */
export async function expectManageTokenView(page, message = 'the token did not open its management view') {
    const view = page.getByRole('region', { name: / token management$/ }).first();
    await expect(view, message).toBeVisible({ timeout: 30_000 });
    const actionsTab = view.getByRole('tab', { name: 'Actions', exact: true });
    if (await actionsTab.isVisible().catch(() => false)
        && (await actionsTab.getAttribute('aria-selected')) !== 'true') {
        await actionsTab.click();
    }
    return view;
}

/**
 * Waits for a My Tokens row, pressing the screen's own Try again while its
 * owned-tokens read has failed.
 *
 * The regtest explorer limits requests per IP, and a spec's own chain polling
 * spends the same budget, so a load can be refused for a few seconds. The
 * screen reports that as a notice with Try again instead of retrying itself.
 */
export async function expectMyTokensRow(main, row, message, { timeout = 60_000 } = {}) {
    const loadFailed = main.getByRole('alert').filter({ hasText: 'Could not load your owned tokens' });
    await expect(async () => {
        if (await loadFailed.isVisible().catch(() => false)) {
            await loadFailed.getByRole('button', { name: 'Try Again', exact: true }).click();
        }
        await expect(row, message).toBeVisible({ timeout: 2_000 });
    }, message).toPass({ timeout, intervals: [3_000, 5_000, 10_000] });
}

/**
 * Picks a "Start from" preset on the one Issue Token form (Meme token, Utility
 * token, Collectible, Limited edition or Subtoken). The picker is a button
 * named after its placeholder, opening a list of options.
 *
 * @param {import('@playwright/test').Locator} main
 * @param {RegExp} name  the option's accessible name, such as /^Subtoken/
 */
export async function pickIssuePreset(main, name) {
    await main.getByRole('button', { name: /^Select template/ }).click();
    await main.page().getByRole('option', { name }).click();
}

/**
 * Chooses the Subtoken template's Parent token the way a user does: tap the
 * token selector, then the parent's row on the picker of tokens this wallet
 * owns. A pick also moves Network and From to the parent's owner, so a spec
 * that signs from another address chooses it after this.
 *
 * @param {import('@playwright/test').Locator} main
 * @param {string} parent  the owned parent's ticker
 */
export async function pickIssueParent(main, parent) {
    const escaped = String(parent).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const field = main.getByRole('button', { name: /^Parent token:/ });
    await expect(field).toBeVisible({ timeout: 30_000 });
    await field.click();
    // Ownership comes from the explorer, so a just-issued parent can take a
    // moment to list.
    const row = main.page().getByRole('button', { name: new RegExp(`^Select ${escaped} on `) });
    // The picker reads the owned tokens once on open and does not retry a
    // rate-limited read itself, so its own Try Again is pressed while that
    // failed-read state shows.
    const retry = main.page().getByRole('main').getByRole('button', { name: /^Try again$/i });
    await expect(async () => {
        if (await retry.first().isVisible().catch(() => false)) await retry.first().click();
        await expect(row).toBeVisible({ timeout: 5_000 });
    }, `the Parent token picker does not list ${parent} as owned by this wallet`)
        .toPass({ timeout: 90_000, intervals: [2_000, 5_000, 10_000] });
    await row.click();
    await expect(main.page().getByRole('button', { name: new RegExp(`^Parent token: ${escaped} on `) }))
        .toBeVisible({ timeout: 30_000 });
}

/**
 * Opens a collapsed section of any Form Standard form by its title (From,
 * Fees, Initial mint, Public minting, Locks, Callback, ...) and waits
 * for it to report open. Sections that are already open are left alone.
 *
 * @param {import('@playwright/test').Locator} main
 * @param {string} title
 */
export async function openFormSection(main, title) {
    const header = main.getByRole('button', { name: new RegExp(`^${title}\\b`) }).first();
    if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
    await expect(header).toHaveAttribute('aria-expanded', 'true');
}

/** The Issue Token specs' name for {@link openFormSection}. */
export const openIssueSection = openFormSection;

/**
 * Opens a form's source section, the one that holds Network and the From
 * address. Most forms title it "From"; the signing forms title it "Signing
 * with".
 *
 * @param {import('@playwright/test').Locator} main
 */
export async function openFromSection(main) {
    await openFormSection(main, '(?:From|Signing with)');
}

/**
 * The From address field's label. A form names it "From address" (the Form
 * Standard default) or plain "From"; anchoring the pattern keeps it off the
 * section header and off labels such as "From (token owner)".
 */
export const FROM_ADDRESS_LABEL = /^From(?: address)?$/;

/**
 * Opens a Form Standard form's From section and returns the From address
 * field inside it, without waiting for a value.
 *
 * @param {import('@playwright/test').Locator | import('@playwright/test').Page} main  the open form
 * @returns {import('@playwright/test').Locator}
 */
export async function openFromAddress(main) {
    await openFromSection(main);
    return main.getByLabel(FROM_ADDRESS_LABEL);
}

/**
 * Waits for a chain picker and, when it is not showing because a Form
 * Standard form keeps it inside the closed From section, opens that section.
 * Screens that carry the picker outside such a section (a modal, a settings
 * panel) show it at once and are left alone.
 *
 * @param {import('@playwright/test').Locator | import('@playwright/test').Page} scope
 * @param {import('@playwright/test').Locator} trigger  the picker's trigger button
 * @param {string} field  the picker's visible label, for the failure message
 */
export async function revealChainPicker(scope, trigger, field) {
    const sourceHeader = scope.getByRole('button', { name: /^(?:From|Signing with)\b/ }).first();
    await expect(trigger.or(sourceHeader).first(), `no "${field}" chain picker on this screen`)
        .toBeVisible({ timeout: 30_000 });
    if (!(await trigger.isVisible())) await openFromSection(scope);
    await expect(trigger, `no "${field}" chain picker on this screen`)
        .toBeVisible({ timeout: 30_000 });
}

/**
 * Submits the Issue Token form with its Issue Token button. A wallet that can
 * sign goes straight to the shared confirmation screen; a refused submission
 * stays on the form with an alert, so callers that exercise a refusal can
 * assert that verdict without waiting for a confirmation that never opens.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<boolean>} true when the confirmation screen opened, false
 * when the form displayed a refusal
 */
export async function submitTokenWizard(page) {
    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'Issue Token', exact: true }).click();

    const confirm = page.getByTestId('confirm-approve');
    const refusal = main.getByRole('alert');
    await expect(confirm.or(refusal).first(),
        'the Issue Token form neither opened confirmation nor explained why it was refused')
        .toBeVisible({ timeout: 90_000 });

    return confirm.isVisible().catch(() => false);
}

/**
 * The "Lock wallet" controls: the sidebar foot's row where the sidebar shows
 * (LeftNav), Home's balance card icon button (TotalBalanceHero), and the
 * Wallet menu's banner button, inside a dialog that is closed until opened
 * (its old `data-wallet-menu-row="lock"` row is gone). The app header no
 * longer carries one, so a narrow screen off Home shows none until the menu
 * opens; `lockWallet` handles that. The whole-name anchor excludes longer
 * labels such as Home's "Lock Wallet" action row title.
 */
export function lockButton(page) {
    return page.getByRole('button', { name: /^Lock wallet$/ });
}

/**
 * Reveals the recovery phrase on the mnemonic display stage.
 *
 * The phrase is concealed until the user asks for it (MnemonicGrid, §19.2):
 * the stage opens on a "Reveal recovery phrase" button and no word list at
 * all. Asserting that before the click keeps the concealment covered by
 * every spec that walks onboarding, not only by the unit test.
 */
export async function revealRecoveryPhrase(page) {
    const list = page.getByRole('list', { name: 'Recovery phrase' });
    const reveal = page.getByRole('button', { name: 'Reveal recovery phrase' });
    await expect(reveal, 'the mnemonic stage should open with the phrase concealed').toBeVisible();
    await expect(list).toHaveCount(0);
    await reveal.click();
    await expect(list).toBeVisible();
    await expect(reveal).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Hide recovery phrase' })).toHaveCount(0);
    return list;
}

/** Reveals, then reads the 12/24 recovery words off the mnemonic display stage, in order. */
export async function readRecoveryPhrase(page) {
    const list = await revealRecoveryPhrase(page);
    const items = await list.getByRole('listitem').allInnerTexts();
    // Each item renders as "<position>. <word>"; the word is the last token.
    const words = items.map((text) => text.trim().split(/\s+/).pop());
    expect([12, 24], `read ${words.length} recovery words`).toContain(words.length);
    return words;
}

/**
 * Fills the recovery-phrase verification challenge. The app asks for a
 * random subset of positions, so probe for whichever "Word N" boxes it
 * rendered rather than assuming which three it picked.
 */
export async function completeRecoveryPhraseChallenge(page, words) {
    // Heading copy differs per shell: "Verify your recovery phrase" in the
    // web app, "Verify phrase" in the extension popup. The challenge itself
    // (the "Word N" boxes below) is identical.
    await expect(
        page.getByRole('heading', { name: /Verify (your recovery )?phrase/i }),
    ).toBeVisible();

    let filled = 0;
    for (let position = 1; position <= words.length; position += 1) {
        const box = page.getByRole('textbox', { name: `Word ${position}`, exact: true });
        if (await box.count()) {
            await box.fill(words[position - 1]);
            filled += 1;
        }
    }
    // If the challenge stops rendering "Word N" boxes, filling nothing would
    // otherwise look like a pass until the Create click failed 90s later.
    expect(filled, 'recovery-phrase challenge rendered no "Word N" inputs').toBeGreaterThan(0);
}

/**
 * Cold browser -> unlocked Home, via the real create-wallet flow.
 *
 * ADS is turned OFF by default, in Settings, right after the onboarding
 * notice: an enabled donation adds an extra output to outgoing
 * transactions, which would perturb the amounts and fees the send specs
 * assert on. Pass `ads: 'on'` to leave the wallet's default in place.
 *
 * Pass `navigate: false` when the page is ALREADY on the wallet, which is
 * the case for the MV3 extension venue: its popup is opened at
 * chrome-extension://<id>/popup.html and there is no baseURL to goto. The
 * onboarding walk itself is identical, and keeping one copy of it is the
 * reason this fixture exists at all.
 *
 * Pass `waitForBalances: false` when an offline venue needs to switch networks
 * before Home can load the active address balances.
 *
 * Pass `bip39Passphrase` to take the "Use an extra passphrase"
 * branch. That produces an ORDINARY wallet: the passphrase typed here is
 * sealed onto the record under the wallet's own master key, and every later
 * unlock pools a signer from the password alone. It is no longer a way to reach
 * a wallet with `signerReady` false.
 *
 * The state that HAS no signer is now the legacy one - `passphraseEnabled` true
 * with nothing stored - and no create walk can produce it, because create
 * always stores what it was given. A browser reaches it only by restoring the
 * pre-spec backup envelope in `test/e2e/fixtures/`; see
 * `tests/wallet/passphrase-stored.regtest.spec.js`, which drives it, and the
 * generator beside the envelope, which builds it.
 *
 * Pass `walletMode: 'watcher' | 'signer'` for a mode wallet: a Normal
 * "Pairing Host" wallet is created first, then a fresh phrase is paired in
 * that mode and made active. The returned phrase is the mode wallet's.
 *
 * @returns {Promise<string[]>} the active wallet's recovery phrase
 */
export async function createWallet(page, options = {}) {
    const {
        password = DEFAULT_PASSWORD, name, ads = 'off', navigate = true,
        bip39Passphrase = null, waitForBalances = true, walletMode = 'full', existingVault,
    } = options;

    // Create no longer offers a Wallet mode (operator ruling 2026-11-15): every
    // created wallet is Normal, and only the two-phone pairing sets `watcher`
    // or `signer`. So a mode wallet is made the way a user makes one: create a
    // Normal wallet so the vault is open, then pair a NEW phrase in that mode
    // through Settings, Advanced, "Use another phone as a signer", and switch
    // to it. The phrase cannot be the Normal wallet's own: the app refuses a
    // phrase it already holds (DuplicateWalletError, since 2026-10-23). It is
    // fresh per call, not a fixed test vector, so regtest specs that fund the
    // mode wallet never share addresses, UTXOs or input reservations across
    // runs and workers.
    if (walletMode !== 'full') {
        if (bip39Passphrase !== null) {
            throw new Error('createWallet: the two-phone pairing page has no extra passphrase, so a mode wallet cannot take one');
        }
        await createWallet(page, {
            ...options, name: PAIRING_HOST_WALLET_NAME, walletMode: 'full',
        });
        const words = generateBip39Mnemonic().split(' ');
        await addModeWalletByPairing(page, words, {
            name: name || DEFAULT_MODE_WALLET_NAME[walletMode], password, walletMode,
        });
        return words;
    }

    if (navigate) await page.goto('/');
    await dismissIntroCarousel(page);
    await page.getByRole('button', { name: 'Create new wallet' }).click();

    // Exact: every create wallet field's 'About ...' help tip (U57) carries its label too.
    if (name) await page.getByLabel('Wallet name', { exact: true }).fill(name);
    // A first wallet shows Password + Confirm; adding a wallet to an existing
    // vault shows one 'Vault password' field and no Confirm. `existingVault`
    // forces a form; left unset, whichever field appears first decides.
    const vaultField = page.getByLabel('Vault password', { exact: true });
    const newField = page.getByLabel('Password', { exact: true });
    let singleField = existingVault;
    if (singleField === undefined) {
        await expect(vaultField.or(newField)).toBeVisible({ timeout: 30_000 });
        singleField = await vaultField.isVisible();
    }
    await (singleField ? vaultField : newField).fill(password);
    // The shells label this field differently: the web app says "Confirm
    // password", the extension popup shortens it to "Confirm" for its narrow
    // width. Match both rather than forking the walk.
    // Anchored so it cannot capture "Confirm passphrase", which the branch
    // below reveals directly underneath it.
    if (!singleField) await page.getByLabel(/^Confirm( password)?$/).fill(password);
    if (bip39Passphrase !== null) {
        await page.getByRole('button', { name: /^Extra Passphrase/ }).click();
        await page.getByLabel(/^Use an extra passphrase/).check();
        await page.getByLabel('Extra passphrase', { exact: true }).fill(bip39Passphrase);
        await page.getByLabel('Confirm passphrase', { exact: true }).fill(bip39Passphrase);
    }
    // WAIT FOR `Next` TO BE ENABLED, AND RE-TYPE ONCE IF IT IS NOT. The button
    // is disabled until both password fields hold a matching, valid value, and
    // twice on 2026-09-02 a whole-suite run lost 420 seconds to it sitting
    // disabled forever: Playwright's click retries a disabled button until the
    // TEST budget runs out, so the failure surfaces as "Test timeout exceeded"
    // pointing at a click, with nothing about which field did not take. One
    // re-type is enough for the race it is (a fill that lands while the form is
    // still binding), and a form that is genuinely refusing the password now
    // fails in seconds saying so instead of hanging the run.
    const next = page.getByRole('button', { name: 'Next' });
    if (!(await next.isEnabled().catch(() => false))) {
        await (singleField ? vaultField : newField).fill(password);
        if (!singleField) await page.getByLabel(/^Confirm( password)?$/).fill(password);
    }
    await expect(next, 'the password step will not advance: Next is still disabled after both '
        + 'fields were filled twice, so the form is refusing this password rather than racing')
        .toBeEnabled({ timeout: 30_000 });
    await next.click();

    const words = await readRecoveryPhrase(page);
    // Wording differs per shell again: the web app says "I have written
    // down...", the extension popup says "I've saved my recovery phrase."
    // Scoped to the checkbox role: the row's 'About ...' help tip (U57) carries
    // the same label and its help text says "written down", so getByLabel would
    // match both and fail strict mode.
    await page.getByRole('checkbox', { name: /written down|saved my recovery phrase/i }).check();
    await page.getByRole('button', { name: 'Verify recovery phrase' }).click();

    await completeRecoveryPhraseChallenge(page, words);
    await page.getByRole('button', { name: 'Create wallet' }).click();

    await acknowledgeDonationNotice(page, ads, { waitForBalances });

    // Argon2id runs on the CI runner's CPU; this is the slow step.
    await expect(createdWalletShell(page, waitForBalances)).toBeVisible({ timeout: KDF_STEP_MS });
    return words;
}

/**
 * A new wallet opens on the default network. The regtest venue blocks those
 * hosts until a spec switches chains, so Home settles on its offline message
 * with no balance hero; Home no longer shows an unknown balance as zero. That
 * screen is still the ready wallet, and the balance wait belongs after the
 * switch. Once one wallet in a page has seen the offline verdict, a second one
 * created there opens straight onto it, so this cannot be left to a race.
 */
export function openedWalletHome(page) {
    return unlockedShell(page)
        .or(page.getByRole('main').getByText(OFFLINE_HOME_EMPTY, { exact: true }))
        .first();
}

function createdWalletShell(page, waitForBalances) {
    return waitForBalances ? openedWalletHome(page) : unlockedAnyScreen(page);
}

/**
 * Dismisses the pre-onboarding intro carousel ("You hold the keys" / Skip /
 * Back / Next) that now sits in FRONT of the welcome screen.
 *
 * This is the same rot that killed the suite before (see the header note): a
 * new onboarding screen lands, the fixture doesn't know about it, and every
 * spec dies identically in `beforeEach` waiting for a button that is one
 * screen away. It went unnoticed this time because the CI `e2e` job has been
 * failing for unrelated billing reasons since 2026-07-16, so nothing ran.
 *
 * Tolerant by design: if the carousel is ever removed, `Skip` simply won't be
 * there and this becomes a no-op rather than a new failure.
 */
export async function dismissIntroCarousel(page) {
    const skip = page.getByRole('button', { name: 'Skip' });
    const welcome = page.getByRole('button', { name: 'Create new wallet' });

    // Wait for whichever screen this build actually paints, rather than giving
    // the carousel a fixed head start. The old 5s wait was a race the cold
    // dev-server compile could lose: the helper then no-opped as "no carousel"
    // and the caller sat out its full 120s timeout waiting for a button that
    // was one screen away - the same failure this helper exists to prevent.
    await skip.or(welcome).first().waitFor({ state: 'visible', timeout: 60_000 });

    // Tolerant by design: if the carousel is ever removed, there is no Skip and
    // we are already where the caller needs to be.
    if (await skip.count() === 0) return;

    await skip.click();
    await welcome.waitFor({ state: 'visible', timeout: 15_000 });
}

/**
 * Answers "Which wallet?" with the standard wallet, when an
 * import asks. It asks about a phrase no explorer has seen used or could check,
 * which is every phrase these specs make. `next` is what follows when it does not.
 */
export async function answerPhraseWalletQuestion(page, next) {
    const question = page.getByRole('heading', { name: 'Which wallet?', exact: true });
    await expect(question.or(next).first()).toBeVisible({ timeout: KDF_STEP_MS });
    if (!await question.isVisible()) return;
    await page.getByRole('button', { name: /^XChain Wallet, PartyWallet or another wallet/ }).click();
    await expect(question).toBeHidden({ timeout: KDF_STEP_MS });
}

/**
 * Acknowledges the Automatic Donations notice shown at the end of
 * onboarding, then (by default) turns donations off in Settings.
 *
 * The notice informs; it does not ask (spec §36.1). It has one Continue
 * button and no decline, so `ads: 'off'` takes the walk a user would: Settings
 * -> Automatic Donations -> the switch. `ads: 'on'` only continues.
 *
 * Tolerant by design, like dismissIntroCarousel: the notice lives in
 * the shared CreateWallet route the web shell uses, and the extension popup
 * has its OWN onboarding implementation that does not include it. Waiting
 * unconditionally would hang every extension spec on a screen that is never
 * coming. Returns false when there was nothing to answer.
 *
 * WHAT IT MUST NOT DO IS WAIT ON A CLOCK. This screen renders on the far
 * side of the Argon2id derivation that "Create wallet" kicks off, so a fixed
 * budget here is a bet on the KDF finishing inside it, not on a render. The
 * bare `10_000` this replaced lost that bet on roughly a quarter of CI runs:
 * the helper returned false, `createWallet` then waited its full KDF budget
 * for a shell still sitting behind an unanswered notice screen, and the run
 * reported a 180s timeout on `unlockedShell` - a signature that reads as a
 * slow KDF and is nothing of the kind. Nine of nine failing and flaky tests
 * in run 30930194072 died on this screen. Same defect as the bare 90_000
 * that BASE_KDF_STEP_TIMEOUT_MS was extracted from, one function away.
 *
 * So race the two outcomes instead: either the notice arrives, or
 * this shell has none and the wallet itself does. Whichever lands first ends
 * the wait, which keeps the extension venue fast without pinning any number
 * to the derivation.
 */
export async function acknowledgeDonationNotice(page, ads = 'off', { waitForBalances = true } = {}) {
    const notice = page.getByRole('heading', { name: 'Automatic Donations', exact: true });
    await answerPhraseWalletQuestion(page, notice.or(createdWalletShell(page, waitForBalances)));
    const outcome = await Promise.race([
        notice.waitFor({ state: 'visible', timeout: KDF_STEP_MS }).then(() => 'notice'),
        createdWalletShell(page, waitForBalances)
            .waitFor({ state: 'visible', timeout: KDF_STEP_MS }).then(() => 'shell'),
    ]);
    if (outcome === 'shell') return false;
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    if (ads === 'off') await turnOffDonations(page, { waitForBalances });
    return true;
}

/**
 * Answers the notice that now ends every IMPORT: a recovery phrase, the
 * FreeWallet migration, and a backup or backup-pointer restore, in both
 * 'fresh' and 'add' modes (ImportWallet.jsx hands over to onImported only
 * from the notice's Continue button).
 *
 * Call it right after the Import or Restore click and before waiting for the
 * unlocked shell: the shell is not coming until Continue is pressed, so a
 * spec that waits for it first sits out its whole KDF budget on a screen that
 * needed one click. Defaults to `ads: 'on'` (just Continue), unlike the
 * create path, because an import spec that does not care about donations
 * should not pay for the Settings walk that switching them off costs.
 * Tolerant in the same way as acknowledgeDonationNotice, so the extension
 * venue, which has no notice, is a no-op.
 */
export async function acknowledgeImportNotice(page, ads = 'on') {
    return acknowledgeDonationNotice(page, ads);
}

/**
 * Opens Settings -> Network and Fees -> Automatic Donations. The screen walk
 * (2b842b099) folded the donations row into the Network and Fees group, so it
 * is no longer a row on the Settings list.
 */
export async function openAutomaticDonations(page) {
    await openSettings(page);
    await page.getByRole('button', { name: /^Network and Fees/ }).click();
    await page.getByRole('button', { name: /^Automatic Donations/ }).click();
}

/**
 * Backs out of a Settings page to the Settings list. Back pops one level, so a
 * page inside a group takes two steps.
 */
export async function backToSettingsList(page) {
    const back = page.getByRole('button', { name: 'Back to settings', exact: true });
    const list = page.getByRole('button', { name: /^Network and Fees/ });
    for (let step = 0; step < 4; step++) {
        await expect(back.or(list).first()).toBeVisible();
        if (await list.isVisible()) return;
        await back.click();
    }
    await expect(list).toBeVisible();
}

/**
 * Turns automatic donations off the only way the wallet offers: Settings ->
 * Network and Fees -> Automatic Donations -> Per transaction -> None (ruling
 * 2026-11-14: one wallet-wide setting, no switch). Ends back on Home.
 */
export async function turnOffDonations(page, { waitForBalances = true } = {}) {
    await expect(createdWalletShell(page, waitForBalances)).toBeVisible({ timeout: KDF_STEP_MS });
    await openAutomaticDonations(page);
    const perTransaction = page.getByRole('combobox', { name: 'Per transaction', exact: true });
    await expect(perTransaction).toBeVisible();
    if (!/None/.test(await perTransaction.textContent())) {
        await perTransaction.click();
        await page.getByRole('option', { name: 'None', exact: true }).click();
        // The trigger shows PERSISTED settings, so it reads None only once the
        // vault write resolves.
        await expect(perTransaction).toHaveText(/None/);
    }
    await expect(page.getByTestId('ads-hero')).toContainText('Automatic Donations off');
    await backToSettingsList(page);
    if (await nav(page).count() > 0) await gotoSection(page, 'Home');
    else await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(createdWalletShell(page, waitForBalances)).toBeVisible();
}

/** The locked screen's submit button. Disabled until a password is typed. */
export function unlockButton(page) {
    return page.getByRole('button', { name: 'Unlock Wallet' });
}

/** Locks an unlocked wallet and waits for the locked screen. */
export async function lockWallet(page) {
    // A Lock already on screen (sidebar foot, Home's card), otherwise the
    // Wallet menu banner's.
    let shown = null;
    for (const button of await lockButton(page).all()) {
        if (await button.isVisible().catch(() => false)) { shown = button; break; }
    }
    if (shown) {
        await shown.click();
    } else {
        const menu = await openPaletteSearch(page, '');
        await menu.getByRole('button', { name: /^Lock wallet$/ }).click();
    }
    await expect(unlockButton(page)).toBeVisible();
}

/** Unlocks from the locked screen. */
export async function unlockWallet(page, password = DEFAULT_PASSWORD) {
    await page.getByLabel('Password', { exact: true }).fill(password);
    await unlockButton(page).click();
    // Argon2id again: unlocking derives the master key. Same budget. The
    // unlock resumes the last view, which need not be Home, so this waits for
    // any unlocked screen rather than for Home's Lock button.
    await expect(unlockedAnyScreen(page)).toBeVisible({ timeout: KDF_STEP_MS });
}

/**
 * Kills CSS transitions/animations before an accessibility scan.
 *
 * axe computes contrast from the CURRENTLY painted colors. Scanning a
 * screen mid-fade reports the blended intermediate color, which is a
 * phantom: it matches no token in the palette and appears/disappears
 * with machine speed. (This bit us: a scan racing the welcome fade-in
 * reported #79879b, a color the settled page never shows.)
 */
export async function freezeMotion(page) {
    await page.addStyleTag({
        content: `*, *::before, *::after {
            transition: none !important;
            animation: none !important;
        }`,
    });
}
