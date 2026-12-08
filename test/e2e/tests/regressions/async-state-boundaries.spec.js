// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createWallet, expect, gotoSection, mainButton, openWalletPicker, test, unlockedShell } from '../../fixtures/wallet.js';

const PASSWORD = 'async-boundaries-123';
const VALID_BTC = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const FIRST_WALLET_BALANCE = '9.87654321';
const STALE_GENERATED_ADDRESS = 'bc1qstalegeneration0000000000000000000000000';

async function installRaceProbe(page) {
    await page.addInitScript(() => {
        window.__xchainRaceProbe = {
            calls: {},
            completed: {},
            firstBalanceWalletId: null,
            held: null,
            holdAfterNext: null,
            holdNext: null,
            holdWalletId: null,
            release: null,
            results: {},
            wallets: [],
        };
    });

    await page.route('**/src/messagingTransport.js*', async (route) => {
        const response = await route.fetch();
        const source = await response.text();
        const original = `    const { sendMessage: sendToHost } = await loadHostBridge();
    return sendToHost(type, request);`;
        const replacement = `    const { sendMessage: sendToHost } = await loadHostBridge();
    const probe = globalThis.__xchainRaceProbe;
    if (probe) {
        probe.calls[type] = (probe.calls[type] || 0) + 1;
        const heldWalletMatches = type !== 'balances.wallet'
            || !probe.holdWalletId
            || probe.holdWalletId === request?.walletId;
        if (probe.holdNext === type && heldWalletMatches) {
            probe.holdNext = null;
            probe.holdWalletId = null;
            probe.held = type;
            await new Promise((resolve) => { probe.release = resolve; });
        }
    }
    try {
        const result = await sendToHost(type, request);
        if (probe && probe.holdAfterNext === type) {
            probe.holdAfterNext = null;
            probe.held = \`after:\${type}\`;
            probe.results[type] = type === 'receive.getAddress' ? result?.address : result;
            await new Promise((resolve) => { probe.release = resolve; });
        }
        if (probe && type === 'wallet.list' && Array.isArray(result)) {
            probe.wallets = result.map(({ id, name }) => ({ id, name }));
        }
        if (probe && type === 'balances.wallet') {
            if (!probe.firstBalanceWalletId) probe.firstBalanceWalletId = request?.walletId || null;
            if (request?.walletId === probe.firstBalanceWalletId) {
                const tagged = structuredClone(result);
                for (const entries of Object.values(tagged || {})) {
                    for (const entry of Array.isArray(entries) ? entries : []) {
                        if (entry?.balances?.native?.tick === 'BTC') {
                            entry.balances.native.quantity = '987654321';
                        }
                    }
                }
                return tagged;
            }
        }
        if (probe && type === 'receive.getAddress') {
            return { ...result, address: '${STALE_GENERATED_ADDRESS}' };
        }
        return result;
    } finally {
        if (probe) probe.completed[type] = (probe.completed[type] || 0) + 1;
    }`;
        if (!source.includes(original)) {
            throw new Error('The web messaging seam changed; update the race probe.');
        }
        await route.fulfill({ response, body: source.replace(original, replacement) });
    });

    await page.route('**/src/App.jsx*', async (route) => {
        const response = await route.fetch();
        const source = await response.text();
        const original = `    const handleSwitchWallet = (id, name) => {
        if (id && id !== activeWalletId) nav.retain((view) => WALLET_SWITCH_KEEPS.has(view));
        setActiveAccountId(null);
        setActiveWalletId(id);
        if (id) writeActiveWallet(id, name || walletList.find((wallet) => wallet.id === id)?.name);
    };`;
        // Vite serves a .jsx module re-printed by esbuild, so its indentation
        // differs from the file on disk; match the statements, not the spacing.
        const seam = new RegExp(
            original.trim()
                .replace(/[.*+?^${}()|[\]\\]/g, (ch) => `\\${ch}`)
                .replace(/\s+/g, '\\s*'),
        );
        if (!seam.test(source)) {
            throw new Error('The web wallet switch seam changed; update the race probe.');
        }
        const body = source.replace(seam, (match) => `${match}\nglobalThis.__xchainE2ESwitchWallet = handleSwitchWallet;`);
        await route.fulfill({ response, body });
    });
}

async function holdNext(page, type) {
    await page.evaluate((messageType) => {
        window.__xchainRaceProbe.holdNext = messageType;
    }, type);
}

async function holdAfterNext(page, type) {
    await page.evaluate((messageType) => {
        window.__xchainRaceProbe.holdAfterNext = messageType;
    }, type);
}

async function waitForHold(page, type) {
    await expect.poll(() => page.evaluate(
        (messageType) => window.__xchainRaceProbe.held === messageType,
        type,
    )).toBe(true);
}

async function releaseHold(page) {
    await page.evaluate(() => {
        const release = window.__xchainRaceProbe.release;
        window.__xchainRaceProbe.release = null;
        release?.();
    });
}

async function addSecondWallet(page) {
    await openWalletPicker(page);
    await page.getByRole('button', { name: 'Add wallet' }).click();
    await createWallet(page, {
        password: PASSWORD,
        name: 'Second Wallet',
        navigate: false, existingVault: true,
    });
    await expect(unlockedShell(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
    await installRaceProbe(page);
});

test('a double-tap on Send review starts one signing request', async ({ page }) => {
    await createWallet(page, { password: PASSWORD });
    await gotoSection(page, 'Send');
    await page.getByLabel('To', { exact: true }).fill(VALID_BTC);
    await page.getByRole('textbox', { name: /^Amount/ }).fill('0.001');
    await mainButton(page, 'Send').click();

    const approve = page.getByTestId('confirm-approve');
    await expect(page.getByTestId('confirm-checking')).toHaveCount(0);
    // A tap inside the review's 700 ms settle is dropped, so wait it out.
    await page.waitForTimeout(900);
    await holdNext(page, 'action.send');
    await approve.evaluate((button) => {
        button.click();
        button.click();
    });

    await waitForHold(page, 'action.send');
    // Approve never looks disabled; a request in flight shows aria-busy.
    await expect(approve).toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => window.__xchainRaceProbe.calls['action.send'])).toBe(1);
    await releaseHold(page);
    await expect(page.getByRole('alert').first()).toBeVisible();
});

test('switching wallets while balances load never paints the previous wallet balance', async ({ page }) => {
    await createWallet(page, { password: PASSWORD, name: 'First Wallet' });
    const firstBtc = page.locator('[data-balance-key="bitcoin-mainnet:BTC"]');
    await expect(firstBtc).toContainText(FIRST_WALLET_BALANCE);
    await addSecondWallet(page);
    // Adding a wallet makes it active, so return to the first wallet before
    // racing the switch to the second one.
    const firstWalletId = await page.evaluate(() => (
        window.__xchainRaceProbe.wallets.find(({ name }) => name === 'First Wallet')?.id
    ));
    expect(firstWalletId).toBeTruthy();
    await page.evaluate((walletId) => window.__xchainE2ESwitchWallet(walletId), firstWalletId);
    await expect(page.getByRole('region', { name: 'First Wallet' })).toBeVisible();
    await expect(firstBtc).toContainText(FIRST_WALLET_BALANCE);

    const secondWalletId = await page.evaluate(() => (
        window.__xchainRaceProbe.wallets.find(({ name }) => name === 'Second Wallet')?.id
    ));
    expect(secondWalletId).toBeTruthy();

    await page.evaluate(({ walletId, oldBalance }) => {
        // A saved read under five minutes old answers a switch with no request.
        // Mark saved reads stale, as a broadcast does, so the switch reads and
        // the race this test holds open exists.
        localStorage.setItem('xc:balanceCache:staleAt', String(Date.now()));
        const probe = window.__xchainRaceProbe;
        probe.holdNext = 'balances.wallet';
        probe.holdWalletId = walletId;
        probe.balanceLeak = false;
        probe.balanceObserver = new MutationObserver(() => {
            // The Home hero is named by the active wallet's label.
            const identity = [...document.querySelectorAll('section[aria-labelledby]')]
                .map((hero) => document.getElementById(hero.getAttribute('aria-labelledby')))
                .find((label) => label?.textContent?.includes('Second Wallet'));
            if (identity
                && document.body.textContent?.includes(oldBalance)) {
                probe.balanceLeak = true;
            }
        });
        probe.balanceObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
        window.__xchainE2ESwitchWallet(walletId);
    }, { walletId: secondWalletId, oldBalance: FIRST_WALLET_BALANCE });

    await waitForHold(page, 'balances.wallet');
    await expect(page.getByRole('region', { name: 'Second Wallet' })).toBeVisible();
    await expect(page.getByText(FIRST_WALLET_BALANCE, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.__xchainRaceProbe.balanceLeak)).toBe(false);

    await releaseHold(page);
    await expect(firstBtc).toContainText('50.00000000');
    await page.evaluate(() => window.__xchainRaceProbe.balanceObserver.disconnect());
});

test('leaving Receive during generation does not paint its late address after returning', async ({ page }) => {
    await createWallet(page, { password: PASSWORD });
    await gotoSection(page, 'Receive');
    // The field is named by its visible label: the address's own label
    // ("BTC Address #1", then "#2" once generated), or "Address" when unlabelled.
    const address = page.getByRole('textbox', { name: /^(?:Address|BTC Address #\d+)$/ });
    await expect(address).toHaveValue(/^[a-zA-Z0-9]{20,}$/);
    const initialAddress = await address.inputValue();

    await holdAfterNext(page, 'receive.getAddress');
    await page.getByRole('button', { name: /^Generate new address/ }).click();
    // The button opens the Add Addresses form; its submit starts the generation.
    await page.getByRole('button', { name: 'Add Address', exact: true }).click();
    await waitForHold(page, 'after:receive.getAddress');
    const generatedAddress = await page.evaluate(
        () => window.__xchainRaceProbe.results['receive.getAddress'],
    );
    expect(generatedAddress).not.toBe(initialAddress);
    await gotoSection(page, 'Home');
    await gotoSection(page, 'Receive');
    await expect(address).toHaveValue(generatedAddress);

    await releaseHold(page);
    await expect.poll(() => page.evaluate(
        () => window.__xchainRaceProbe.completed['receive.getAddress'] || 0,
    )).toBe(1);
    await expect(address).toHaveValue(generatedAddress);
    // Playwright has no display-value query; read every field's live value.
    expect(await page.locator('input, textarea').evaluateAll(
        (fields, stale) => fields.filter((field) => field.value === stale).length,
        STALE_GENERATED_ADDRESS,
    )).toBe(0);
});
