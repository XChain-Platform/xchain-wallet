// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The wallet sends its only coin and a website asks for a transaction at once.
// The encoder, its coin list and the node are answered here; every build is a
// real transaction signed by the extension.

import { createRequire } from 'module';
import { createWallet } from '../../fixtures/wallet.js';
import { fieldByLabel } from '../../fixtures/fields.js';
import { expect, test } from '../../fixtures/extension-isolated.js';

const sdkRequire = createRequire(createRequire(import.meta.url).resolve('xchain-sdk/package.json'));
const bitcoin = sdkRequire('bitcoinjs-lib');
bitcoin.initEccLib(sdkRequire('@bitcoinerlab/secp256k1'));

const DAPP_ORIGIN = 'https://xchain-change-wait-e2e.test';
const PASSWORD = 'correct horse battery staple';
const CHAIN_ID = 'bitcoin-mainnet';
const PAYEE = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const WAITING = 'Waiting for the change from your last transaction. This usually takes less than a minute.';
const FEE = 2_000n;

/** One address with one coin; the change is listed only when the test says so. */
async function serveEncoder(context) {
    const chain = { listed: [{ txid: 'aa'.repeat(32), vout: 0, value: 100_000_000 }], sent: [], builds: 0 };
    const script = () => bitcoin.address.toOutputScript(chain.address, bitcoin.networks.bitcoin);
    const answers = {
        ping: () => true,
        get_utxos: () => ({
            utxos: chain.listed.map((coin) => ({ ...coin, confirmations: 3, scriptPubKey: Buffer.from(script()).toString('hex') })),
        }),
        create_tx: ({ utxos, customOutputs = [] }) => {
            chain.builds += 1;
            const coin = (utxos ?? chain.listed)[0];
            const psbt = new bitcoin.Psbt({ network: bitcoin.networks.bitcoin });
            psbt.addInput({ hash: coin.txid, index: coin.vout, witnessUtxo: { script: script(), value: BigInt(coin.value) } });
            let change = BigInt(coin.value) - FEE;
            for (const out of customOutputs) {
                psbt.addOutput({ address: out.address, value: BigInt(out.value) });
                change -= BigInt(out.value);
            }
            psbt.addOutput({ address: chain.address, value: change });
            return { psbt: psbt.toHex(), encoding: null };
        },
        broadcast_tx: ({ tx_hex: hex }) => {
            const tx = bitcoin.Transaction.fromHex(hex);
            const vout = tx.outs.length - 1;
            chain.sent.push({
                spends: Buffer.from(tx.ins[0].hash).reverse().toString('hex'),
                change: { txid: tx.getId(), vout, value: Number(tx.outs[vout].value) },
            });
            return { txid: tx.getId() };
        },
    };
    await context.route(/^https:\/\/encoder\.xchain\.io\/BTC/, async (route) => {
        const body = route.request().postDataJSON();
        const answer = answers[body?.method];
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify(answer
                ? { jsonrpc: '2.0', id: body.id, result: answer(body.params ?? {}) }
                : { jsonrpc: '2.0', id: body?.id ?? 1, error: { code: -32601, message: 'Method not found' } }),
        });
    });
    chain.listChange = () => { chain.listed = [chain.sent.at(-1).change]; };
    return chain;
}

const message = (page, type, request = {}) => page.evaluate(
    (sent) => new Promise((resolve) => { chrome.runtime.sendMessage(sent, resolve); }), { type, request },
);
const approvals = (context) => context.pages().filter((page) => page.url().includes('approval.html'));
async function approvalPage(context) {
    await expect.poll(() => approvals(context).length, { timeout: 60_000 }).toBe(1);
    return approvals(context)[0];
}
async function pressAndLetItClose(approval) {
    await approval.getByRole('button', { name: 'Approve', exact: true }).click({ noWaitAfter: true });
}

async function afterASend(page, context) {
    const chain = await serveEncoder(context);
    await createWallet(page, { password: PASSWORD, navigate: false });
    const wallet = (await message(page, 'wallet.list')).result[0];

    const dapp = await context.newPage();
    await dapp.route(`${DAPP_ORIGIN}/**`, (route) => route.fulfill({
        status: 200, contentType: 'text/html', body: '<!doctype html><title>change wait</title><h1>change wait</h1>',
    }));
    await dapp.goto(`${DAPP_ORIGIN}/`);
    await expect.poll(() => dapp.evaluate(() => Boolean(window.xchain)), { timeout: 30_000 }).toBe(true);
    const connecting = dapp.evaluate((chain_) => window.xchain.connect({ appName: 'Change wait', requestedChains: [chain_] }), CHAIN_ID);
    await pressAndLetItClose(await approvalPage(context));
    expect(await connecting).toMatchObject({ ok: true });
    const [from] = await dapp.evaluate((chain_) => window.xchain.getAddresses(chain_), CHAIN_ID);
    chain.address = from.address;
    await expect.poll(() => approvals(context).length).toBe(0);

    const first = await message(page, 'action.send', {
        walletId: wallet.id, chainId: CHAIN_ID, password: PASSWORD, from: await ownSource(page, wallet.id, from.address),
        to: PAYEE, tick: 'BTC', amount: '0.02',
    });
    expect(first, JSON.stringify(first)).toMatchObject({ ok: true });
    expect(chain.sent).toHaveLength(1);

    /** The website's request, asked in the page; its answer comes from `answer`. */
    const ask = async () => {
        await dapp.evaluate(({ chainId, address, to }) => {
            window.__answer = null;
            const settle = (value) => { window.__answer = value; };
            window.xchain.signAction({
                chainId, from: address, action: 'SEND', params: { TICK: 'BTC', AMOUNT: '0.01', DESTINATION: to },
            }).then(settle, (error) => settle({ ok: false, message: String(error?.message) }));
        }, { chainId: CHAIN_ID, address: from.address, to: PAYEE });
        return approvalPage(context);
    };
    const answer = () => dapp.evaluate(() => window.__answer);
    return { chain, ask, answer };
}

async function ownSource(page, walletId, address) {
    const rows = Object.values((await message(page, 'addresses.byChain', { walletId })).result).flat();
    const row = rows.find((candidate) => candidate.address === address);
    return {
        address, publicKey: row.publicKey, derivationPath: row.derivationPath, addressId: row.id, source: row.source, signerId: row.signerId,
    };
}

test('a website request right after a send waits, is approved and leaves exactly one second transaction', async ({ page, context }) => {
    test.setTimeout(240_000);
    const { chain, ask, answer } = await afterASend(page, context);
    const approval = await ask();
    const wait = approval.getByRole('dialog', { name: WAITING });
    await expect(wait).toBeVisible({ timeout: 30_000 });
    await expect(wait.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
    const built = chain.builds;
    await approval.waitForTimeout(12_000);
    await expect(wait).toBeVisible();
    expect(await answer()).toBeNull();
    expect(chain.builds, 'nothing may be built during the wait').toBe(built);

    chain.listChange();
    await expect(wait).toHaveCount(0, { timeout: 30_000 });
    expect(chain.sent, 'the end of the wait approves nothing').toHaveLength(1);
    await expect(approval.getByRole('button', { name: 'Reject', exact: true })).toBeFocused();
    await expect(approval.getByTestId('confirm-checking')).toHaveCount(0, { timeout: 60_000 });
    await fieldByLabel(approval, 'Password').first().fill(PASSWORD);
    await pressAndLetItClose(approval);

    await expect.poll(answer, { timeout: 60_000 }).toMatchObject({ ok: true });
    expect(chain.sent).toHaveLength(2);
    expect((await answer()).txid).toBe(chain.sent[1].change.txid);
    expect(chain.sent[1].spends).toBe(chain.sent[0].change.txid);
    await page.waitForTimeout(12_000);
    expect(chain.sent).toHaveLength(2);
});

for (const [name, end] of [
    ['Cancel', (wait) => wait.getByRole('button', { name: 'Cancel', exact: true }).click({ noWaitAfter: true })],
    ['Escape', (wait, approval) => approval.keyboard.press('Escape').catch(() => {})],
    ['Locking the wallet', (wait, approval, page) => message(page, 'wallet.lock')],
]) {
    test(`${name} ends a waiting website request with the usual refusal`, async ({ page, context }) => {
        test.setTimeout(240_000);
        const { chain, ask, answer } = await afterASend(page, context);
        const approval = await ask();
        const wait = approval.getByRole('dialog', { name: WAITING });
        await expect(wait).toBeVisible({ timeout: 30_000 });
        await end(wait, approval, page);
        await expect.poll(answer).toMatchObject({ ok: false, message: expect.stringMatching(/reject/i) });
        await expect.poll(() => approvals(context).length).toBe(0);
        chain.listChange();
        await page.waitForTimeout(12_000);
        expect(chain.sent).toHaveLength(1);
    });
}
