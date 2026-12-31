// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license is available from Dankest, LLC.

import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import { secp256k1 } from '@noble/curves/secp256k1';
import bitcoin from 'bitcoinjs-lib';
import { encode as encodeWif } from 'wif';

import { generateBip39Mnemonic } from '../../../../packages/core/src/crypto/mnemonic.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import {
    acknowledgeImportNotice,
    createWallet,
    dismissIntroCarousel,
    expect,
    openPaletteCommand,
    openedWalletHome,
    test,
} from '../../fixtures/wallet.js';
import {
    approveConfirm,
    expectConfirmModal,
    explorerJson,
    forgetStoredReads,
    fundAddress,
    mintXchain,
    readReceiveAddress,
    REGTEST_CHAIN_ID,
    REGTEST_COIN,
    switchToRegtest,
    tokenBalance,
    unlockAfterReload,
    waitForTokenBalance,
} from '../../fixtures/regtest.js';
import { pickOption } from '../../fixtures/pickOption.js';
import { fundXchain, GAS_ISSUE } from '../../fixtures/gasToken.js';
import { carrierTally, indexerVerdicts, traceLargeSend } from '../../fixtures/largeSendTrace.js';

const WALLET_UNLOCK = ['large-list-regtest', 'pass', 'word'].join('-');
// Size the list with XC_LARGE_MULTISEND_ROWS; above about 8,100 rows the send
// no longer fits one envelope carrier and runs batch after batch.
const ROW_COUNT = Number(process.env.XC_LARGE_MULTISEND_ROWS || 2_000);
if (!Number.isSafeInteger(ROW_COUNT) || ROW_COUNT < 2) {
    throw new Error(`XC_LARGE_MULTISEND_ROWS must be an integer of at least 2, got ${process.env.XC_LARGE_MULTISEND_ROWS}`);
}
const ROWS_TEXT = ROW_COUNT.toLocaleString('en-US');
const FUNDING_BTC = Math.max(1, Math.ceil(ROW_COUNT / 8_000));
const MIN_MINT_XCHAIN = 300_000;
// Set XC_LARGE_MULTISEND_SOURCE=wif to send from a wallet holding one imported private key.
const SOURCE = process.env.XC_LARGE_MULTISEND_SOURCE || 'seed';
if (!['seed', 'wif'].includes(SOURCE)) {
    throw new Error(`XC_LARGE_MULTISEND_SOURCE must be seed or wif, got ${SOURCE}`);
}
const WIF_ADDRESS_TYPE = process.env.XC_LARGE_MULTISEND_WIF_TYPE || 'p2pkh';
// Older keys pair with the 65-byte public key, which gives the same key another address.
const WIF_COMPRESSED = process.env.XC_LARGE_MULTISEND_WIF_FORM !== 'uncompressed';
if (!WIF_COMPRESSED && (SOURCE !== 'wif' || WIF_ADDRESS_TYPE !== 'p2pkh')) {
    throw new Error('XC_LARGE_MULTISEND_WIF_FORM=uncompressed needs a p2pkh wif source');
}
const ON_DOGE = REGTEST_COIN === 'RDOGE';
// The regtest miner refuses more than 100 coins in one call.
const DOGE_FUNDING = [100, 100, 100];
const PROOF_MODULE = '../../../../tools/regtest/largeMultiSendProof.mjs';
const REGTEST_NETWORK = {
    bech32: 'bcrt',
    bip32: { public: 0x043587cf, private: 0x04358394 },
    pubKeyHash: 0x6f,
    scriptHash: 0xc4,
    wif: 0xef,
};

function fundedImport() {
    const mnemonic = generateBip39Mnemonic(128);
    const seed = mnemonicToSeedSync(mnemonic);
    const derivationPath = defaultRegistry().derivationPathFor(
        'bitcoin-regtest', 'p2wpkh', 0, 0, 0,
    );
    const child = HDKey.fromMasterSeed(seed).derive(derivationPath);
    const address = bitcoin.payments.p2wpkh({
        pubkey: Buffer.from(child.publicKey),
        network: REGTEST_NETWORK,
    }).address;
    seed.fill(0);
    if (!address) throw new Error('the funded import produced no regtest address');
    return { mnemonic, address };
}

// Derive the address outside the wallet, so a wrong pairing fails on the address itself.
function importedKey() {
    let privateKey;
    do { privateKey = randomBytes(32); } while (!secp256k1.utils.isValidPrivateKey(privateKey));
    const pubkey = Buffer.from(secp256k1.getPublicKey(privateKey, WIF_COMPRESSED));
    const pay = { p2pkh: bitcoin.payments.p2pkh, p2wpkh: bitcoin.payments.p2wpkh }[WIF_ADDRESS_TYPE];
    if (!pay) throw new Error(`unsupported XC_LARGE_MULTISEND_WIF_TYPE ${WIF_ADDRESS_TYPE}`);
    const { address } = pay({ pubkey, network: REGTEST_NETWORK });
    const version = defaultRegistry().get(REGTEST_CHAIN_ID).wifVersionByte;
    const wif = encodeWif({ version, privateKey: Uint8Array.from(privateKey), compressed: WIF_COMPRESSED });
    return { wif, address };
}

async function importPrivateKey(page, { wif, address }) {
    await page.goto('/');
    await dismissIntroCarousel(page);
    await page.getByRole('button', { name: 'Import wallet' }).click();
    await page.getByRole('tab', { name: 'Private key' }).click();
    const { coin, networkKind } = defaultRegistry().get(REGTEST_CHAIN_ID);
    await pickOption(page.locator('#import-wif-coin'), coin);
    await pickOption(page.locator('#import-wif-network'), networkKind);
    await pickOption(page.getByLabel('Address type', { exact: true }), WIF_ADDRESS_TYPE);
    await page.locator('#import-wif').fill(wif);
    await expect(page.getByLabel('Address', { exact: true }), 'the import form previews another address')
        .toHaveValue(address);
    await page.getByLabel('Wallet name', { exact: true }).fill('Imported key proof');
    await page.getByLabel('Password', { exact: true }).fill(WALLET_UNLOCK);
    await page.getByLabel(/^Confirm( password)?$/).fill(WALLET_UNLOCK);
    await page.getByRole('checkbox', { name: /recoverable from a recovery phrase/i }).check();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await acknowledgeImportNotice(page, 'off');
    await expect(openedWalletHome(page), 'the imported-key wallet did not unlock')
        .toBeVisible({ timeout: 180_000 });
}

// Receive opens on the chain's default type, so it shows no address for a legacy imported key.
// The address list names every address in full.
async function readOnlyAddress(page) {
    await openPaletteCommand(page, 'Addresses');
    const rows = page.getByRole('main').getByRole('button', { name: /^View address / });
    await expect(rows, 'a one-key wallet must list exactly one address').toHaveCount(1, { timeout: 30_000 });
    return (await rows.getAttribute('aria-label')).replace('View address ', '');
}

// The production build shows only a generic line, so log each Large Send error as it is built.
async function recordBackgroundErrors(page) {
    const errors = [];
    page.on('console', (message) => {
        const text = message.text();
        if (!text.startsWith('[background-error]')) return;
        errors.push(text);
        console.log(`[large-send] ${text.replace(/\s+/g, ' ').slice(0, 600)}`);
    });
    page.on('pageerror', (error) => console.log(`[large-send] pageerror ${error?.message}`));
    await page.addInitScript(() => {
        window.Error = new Proxy(window.Error, {
            construct(target, args, newTarget) {
                const error = Reflect.construct(target, args, newTarget);
                if (/largeMultiSend/i.test(String(args[0]))) console.error('[background-error]', error.stack);
                return error;
            },
        });
    });
    return errors;
}

// Dogecoin gets XCHAIN only over the bridge, and a one-key wallet has no Bitcoin side,
// so a second wallet mints on Bitcoin and locks the list total across to the key's address.
async function fundImportedDoge(funder, address, total) {
    for (const coins of DOGE_FUNDING) await fundAddress(address, coins);
    await createWallet(funder, { password: WALLET_UNLOCK, name: 'Bridge funder' });
    await switchToRegtest(funder, WALLET_UNLOCK);
    await fundXchain(funder, { address, amount: total, password: WALLET_UNLOCK });
}

// The MINT form cannot sign from a key with a 65-byte public key, so a second wallet mints to it.
async function mintToImportedKey(funder, address, total) {
    await createWallet(funder, { password: WALLET_UNLOCK, name: 'Mint funder' });
    await switchToRegtest(funder, WALLET_UNLOCK);
    await fundAddress(await readReceiveAddress(funder), 1);
    await funder.reload();
    await unlockAfterReload(funder, WALLET_UNLOCK);
    for (let minted = 0; minted < total;) {
        await openPaletteCommand(funder, 'Advanced action');
        await pickOption(funder.getByLabel('Action', { exact: true }), 'MINT');
        for (const [field, value] of [['TICK', 'XCHAIN'], ['AMOUNT', GAS_ISSUE.MAX_MINT], ['DESTINATION', address]]) {
            await funder.getByRole('textbox', { name: field, exact: true }).fill(String(value));
        }
        await funder.getByRole('button', { name: 'Sign action' }).click();
        await expectConfirmModal(funder, 'the MINT to the imported key');
        await approveConfirm(funder, 'the MINT to the imported key');
        minted += Number(GAS_ISSUE.MAX_MINT);
        await waitForTokenBalance(address, 'XCHAIN', minted);
    }
}

function dogeCsv() {
    const rows = Array.from({ length: ROW_COUNT }, (_, index) => {
        const { address } = bitcoin.payments.p2pkh({ hash: randomBytes(20), network: REGTEST_NETWORK });
        return `${address},${(index % 97) + 1}`;
    });
    return `address,amount\n${rows.join('\n')}\n`;
}

// The proof tool reads Bitcoin only, so read each Dogecoin recipient's balance here.
async function reconcileDoge(csv, sender, senderBefore) {
    const rows = csvRows(csv);
    const failures = [];
    let creditedOnce = 0;
    for (let start = 0; start < rows.length; start += 20) {
        const slice = rows.slice(start, start + 20);
        const held = await Promise.all(slice.map(({ address }) => tokenBalance(address, 'XCHAIN')));
        slice.forEach(({ address, amount }, index) => {
            if (held[index] === Number(amount)) creditedOnce += 1;
            else failures.push(`${address}: expected ${amount}, got ${held[index]}`);
        });
    }
    const total = rows.reduce((sum, { amount }) => sum + Number(amount), 0);
    const senderAfter = await tokenBalance(sender, 'XCHAIN');
    if (Number(senderBefore) - senderAfter !== total) {
        failures.push(`sender debit: expected ${total}, got ${Number(senderBefore) - senderAfter}`);
    }
    return { recipients: rows.length, creditedOnce, failures, total, senderBefore, senderAfter };
}

async function importWallet(page, mnemonic) {
    await page.goto('/');
    await dismissIntroCarousel(page);
    await page.getByRole('button', { name: 'Import wallet' }).click();
    await page.getByLabel('Recovery phrase', { exact: true }).fill(mnemonic);
    await page.getByLabel('Wallet name', { exact: true }).fill('Large list proof');
    await page.getByLabel('Password', { exact: true }).fill(WALLET_UNLOCK);
    await page.getByLabel(/^Confirm( password)?$/).fill(WALLET_UNLOCK);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await acknowledgeImportNotice(page, 'off');
    await expect(openedWalletHome(page), 'the funded wallet import did not unlock')
        .toBeVisible({ timeout: 180_000 });
}

function proofFunction(module, names, pattern) {
    for (const name of names) {
        if (typeof module[name] === 'function') return module[name];
    }
    const match = Object.entries(module)
        .find(([name, value]) => typeof value === 'function' && pattern.test(name));
    if (match) return match[1];
    throw new Error(`the proof tool exposes none of: ${names.join(', ')}`);
}

async function proofApi() {
    const module = await import(PROOF_MODULE);
    return {
        generate: proofFunction(
            module,
            ['generateRecipientRows', 'generateRecipients', 'generateProofRows'],
            /generate.*(?:recipient|row|csv)/i,
        ),
        reconcile: proofFunction(
            module,
            ['reconcileRecipients', 'reconcileCredits', 'reconcileProof'],
            /reconcile/i,
        ),
    };
}

function proofOptions(report) {
    return {
        network: 'regtest',
        rows: ROW_COUNT,
        chain: 'BTC',
        report,
        argv: [
            '--network', 'regtest',
            '--rows', String(ROW_COUNT),
            '--chain', 'BTC',
            '--report', report,
        ],
    };
}

async function generatedCsv(generate, options) {
    const generated = await generate(options);
    if (typeof generated === 'string') return generated;
    if (typeof generated?.csv === 'string') return generated.csv;
    if (typeof generated?.csvText === 'string') return generated.csvText;
    if (typeof generated?.csvPath === 'string') return readFile(generated.csvPath, 'utf8');
    const rows = Array.isArray(generated) ? generated : generated?.rows;
    if (Array.isArray(rows)) {
        return `address,amount\n${rows.map((row) => `${row.address},${row.amount}`).join('\n')}\n`;
    }
    throw new Error('the proof generator returned neither CSV text, a CSV path, nor recipient rows');
}

function plantDuplicate(csv) {
    const lines = csv.trim().split(/\r?\n/);
    const first = /^address\s*,/i.test(lines[0]) ? 1 : 0;
    const fields = lines[first]?.split(',');
    if (fields?.length !== 2) {
        throw new Error('the proof generator did not produce the two-column address,amount CSV');
    }
    return `${lines.join('\n')}\n${lines[first]}\n`;
}

function mergedPlant(csv) {
    const lines = csv.trim().split(/\r?\n/);
    const first = /^address\s*,/i.test(lines[0]) ? 1 : 0;
    const [address, amount] = lines[first].split(',');
    lines[first] = `${address},${BigInt(amount.trim()) * 2n}`;
    return `${lines.join('\n')}\n`;
}

// Cover the merged list in whole MAX_MINT steps, never below the 2,000-row default.
function mintFor(csv) {
    const step = BigInt(GAS_ISSUE.MAX_MINT);
    const total = csv.trim().split(/\r?\n/).slice(1)
        .reduce((sum, line) => sum + BigInt(line.split(',')[1].trim()), 0n);
    const steps = (total + step - 1n) / step;
    return Math.max(MIN_MINT_XCHAIN, Number(steps * step));
}

function csvRows(csv) {
    return csv.trim().split(/\r?\n/).slice(1).map((line) => {
        const [address, amount] = line.split(',');
        return { address: address.trim(), amount: amount.trim() };
    });
}

async function openLargeList(page) {
    await openPaletteCommand(page, 'large send', {
        option: /^(?:Send (?:a )?list|Large.*send)\b/i,
    });
    await expect(page.getByRole('heading', { level: 1, name: /send.*list|large.*send/i }))
        .toBeVisible({ timeout: 30_000 });
}

async function chooseXchain(page) {
    const main = page.getByRole('main');
    const trigger = main.getByRole('combobox', { name: /^Token for a two-column file$/i }).first();
    await expect(trigger, 'the large-list view has no token picker').toBeVisible();
    await pickOption(trigger, 'XCHAIN');
}

// The review counts distinct people, so merging a planted repeat never changes it.
async function expectReviewPeople(main, count, options) {
    await expect(main.getByTestId('confirm-sentence'))
        .toContainText(`to ${count.toLocaleString('en-US')} people`, options);
}

async function reportText(report, result) {
    const written = await readFile(report, 'utf8').catch(() => '');
    return written || result?.report || result?.reportText || '';
}

test.describe('large multi-send on regtest', () => {
    test.use({ actionTimeout: 60_000 });
    // Allow each indexing wait 60 minutes because a 2,000-recipient block can take 25 to 45
    // minutes and may be rolled back for retry; include setup and settlement margin.
    const INDEXED_WAIT_MS = 3_600_000;
    test.setTimeout(6_000_000);

    test(`${ROWS_TEXT} generated rows merge, resume, and credit every recipient once`, async ({ page, otherPhone }) => {
        if (SOURCE === 'seed') {
            expect(REGTEST_CHAIN_ID, '--chain BTC requires the Bitcoin regtest venue')
                .toBe('bitcoin-regtest');
        }

        const reportDir = path.resolve('tmp', 'large-multisend');
        const report = path.join(reportDir, `large-multisend-regtest-${process.pid}.md`);
        await mkdir(reportDir, { recursive: true });
        const api = await proofApi();
        const options = proofOptions(report);
        const generated = ON_DOGE ? dogeCsv() : await generatedCsv(api.generate, options);
        const csv = plantDuplicate(generated);
        const merged = mergedPlant(generated);
        const mintXchainTotal = mintFor(merged);
        const wallet = SOURCE === 'wif' ? importedKey() : fundedImport();
        const backgroundErrors = SOURCE === 'wif' ? await recordBackgroundErrors(page) : [];
        let sender;
        let senderBefore;
        let trace;
        const readExplorer = (route) => explorerJson(route, { allowErrorBody: true });

        await test.step('import a funded wallet and mint the list balance', async () => {
            if (ON_DOGE) {
                const total = csvRows(merged).reduce((sum, { amount }) => sum + Number(amount), 0);
                await fundImportedDoge(otherPhone, wallet.address, total);
            } else {
                await fundAddress(wallet.address, FUNDING_BTC);
                if (!WIF_COMPRESSED) await mintToImportedKey(otherPhone, wallet.address, mintXchainTotal);
            }
            if (SOURCE === 'wif') {
                await importPrivateKey(page, wallet);
            } else {
                await importWallet(page, wallet.mnemonic);
                await switchToRegtest(page, WALLET_UNLOCK);
            }
            sender = SOURCE === 'wif' ? await readOnlyAddress(page) : await readReceiveAddress(page);
            expect(sender, 'the imported wallet opened a different funded address')
                .toBe(wallet.address);
            console.log(`[large-send] source=${SOURCE} type=${SOURCE === 'wif' ? `${WIF_ADDRESS_TYPE} ${WIF_COMPRESSED ? 'compressed' : 'uncompressed'}` : 'p2wpkh'} ${sender}`);
            if (ON_DOGE || !WIF_COMPRESSED) {
                await page.reload();
                await unlockAfterReload(page, WALLET_UNLOCK);
                return;
            }
            for (
                let minted = Number(GAS_ISSUE.MAX_MINT);
                minted <= mintXchainTotal;
                minted += Number(GAS_ISSUE.MAX_MINT)
            ) {
                await mintXchain(page, GAS_ISSUE.MAX_MINT);
                await waitForTokenBalance(sender, 'XCHAIN', minted);
            }
            await waitForTokenBalance(sender, 'XCHAIN', mintXchainTotal);
            await forgetStoredReads(page);
            await page.reload();
            await unlockAfterReload(page, WALLET_UNLOCK);
        });

        await test.step(`upload ${ROWS_TEXT} generated rows and merge the planted duplicate`, async () => {
            await openLargeList(page);
            await chooseXchain(page);
            await page.locator('input[type="file"]').setInputFiles({
                name: 'large-multisend.csv',
                mimeType: 'text/csv',
                buffer: Buffer.from(csv),
            });

            const main = page.getByRole('main');
            await expectReviewPeople(main, ROW_COUNT, { timeout: 30_000 });
            const merge = main.getByRole('button', { name: /^Merge duplicates$/i });
            await expect(merge).toBeEnabled();
            await merge.click();
            await expectReviewPeople(main, ROW_COUNT);
            await expect(async () => {
                expect(await merge.count() === 0 || await merge.isDisabled()).toBe(true);
            }).toPass({ timeout: 15_000 });
            await page.locator('footer').getByRole('button', { name: 'Continue', exact: true }).click();
        });

        trace = traceLargeSend(page);
        page.once('close', () => trace.stop());

        await test.step('approve once and reload while the job is running', async () => {
            const sendDialog = page.getByRole('dialog', { name: /^Confirm Large Send$/i });
            await expect(sendDialog).toBeVisible({ timeout: 60_000 });
            await expect(sendDialog).toContainText(`to ${ROWS_TEXT} people?`);
            let release;
            const held = new Promise((resolve) => { release = resolve; });
            let broadcastSeen = false;
            const holdBroadcast = async (route) => {
                const body = route.request().postData() || '';
                if (route.request().method() !== 'POST' || !body.includes('"broadcast_tx"')) {
                    await route.fallback();
                    return;
                }
                broadcastSeen = true;
                await held;
                await route.abort().catch(() => {});
            };
            senderBefore = String((await waitForTokenBalance(sender, 'XCHAIN', 0)).amount);
            await page.route('**/*', holdBroadcast);
            await sendDialog.getByRole('button', { name: /^Confirm Send$/i }).click();
            const refusal = sendDialog.getByRole('alert');
            await expect.poll(async () => broadcastSeen || await refusal.count() > 0,
                { message: 'the large send neither reached a broadcast nor showed a refusal', timeout: 300_000 })
                .toBe(true);
            if (!broadcastSeen) {
                await page.screenshot({ path: path.join(reportDir, `refused-${process.pid}.png`) });
                throw new Error(`Confirm Send was refused. On screen: "${(await refusal.first().innerText()).trim()}". `
                    + `Broadcasts sent: ${trace.txids().length}. Background: ${backgroundErrors[0] ?? 'none recorded'}`);
            }
            await page.unroute('**/*', holdBroadcast);
            await page.reload();
            release();
            await unlockAfterReload(page, WALLET_UNLOCK);
        });

        await test.step('resume from the banner without another confirmation', async () => {
            await openLargeList(page);
            const main = page.getByRole('main');
            const openJob = main.getByRole('button', { name: /^Open Job$/i }).first();
            await expect(openJob, 'the interrupted job has no resume banner')
                .toBeVisible({ timeout: 60_000 });
            await openJob.click();
            const resume = main.getByRole('button', { name: /^Resume$/i });
            await expect(resume, 'the interrupted job panel has no Resume button').toBeEnabled({ timeout: 60_000 });
            await resume.click();
            await expect(page.getByRole('dialog', { name: /^Confirm Large Send$/i })).toHaveCount(0);
            const done = main.getByText(/^All (?:[\d,]+ )?payments are recorded\.$/);
            const stopped = main.getByRole('alert').filter({ hasText: 'Large Send Stopped' });
            // Someone watching the job moves the pointer. Without that the wallet locks itself
            // after 15 idle minutes, which one slow block plus the 5-minute coin hold can outlast.
            let watched = 0;
            const watching = setInterval(() => {
                watched += 1;
                page.mouse.move(200 + (watched % 2) * 10, 200).catch(() => {});
            }, 60_000);
            try {
                await expect(done.or(stopped), 'the resumed Large Send neither completed nor showed why it stopped')
                    .toBeVisible({ timeout: INDEXED_WAIT_MS });
                if (await stopped.isVisible()) {
                    // textContent also reads the stored reason inside the closed details.
                    throw new Error((await stopped.textContent()).trim());
                }
                await expect(done).toBeVisible({ timeout: INDEXED_WAIT_MS });
            } finally {
                clearInterval(watching);
                console.log(`[large-send] terminal screen: ${await trace.ui()}`);
                console.log(`[large-send] broadcast txids: ${trace.txids().join(' ') || 'none'}`);
                for (const line of await indexerVerdicts(trace.txids(), readExplorer)) {
                    console.log(`[large-send] indexer ${line}`);
                }
            }
        });

        await test.step('the proof reconcile reports every generated recipient credited once', async () => {
            // Read carriers from traced broadcasts because the finished screen had no regtest links;
            // tie each carrier to recipients through the indexer's legs.
            const txids = trace.txids();
            const [lastAddress, lastAmount] = merged.trim().split(/\r?\n/).at(-1).split(',');
            await waitForTokenBalance(lastAddress.trim(), 'XCHAIN', Number(lastAmount), INDEXED_WAIT_MS);
            const tally = await carrierTally(txids, readExplorer, csvRows(merged));
            for (const carrier of tally.carriers) {
                console.log(`[large-send] carrier ${carrier.txid} block=${carrier.block} action=${carrier.action} `
                    + `legs=${carrier.legs} valid=${carrier.valid} sum=${carrier.sum}`);
                await writeFile(path.join(reportDir, `carrier-${process.pid}-${carrier.action}.json`),
                    JSON.stringify(carrier.data));
            }
            console.log(`[large-send] carrier tally carriers=${tally.carriers.length} credited=${tally.credited} `
                + `duplicates=${tally.duplicates.length} mismatched=${tally.mismatched.length} missing=${tally.missing.length}`);
            expect(tally.duplicates.slice(0, 10), 'a recipient was paid by more than one carrier leg').toEqual([]);
            expect(tally.mismatched.slice(0, 10), 'a carrier leg paid an amount the list did not hold').toEqual([]);
            expect(tally.missing.slice(0, 10), 'a listed recipient was paid by no carrier').toEqual([]);
            expect(tally.credited).toBe(ROW_COUNT);
            const result = ON_DOGE ? await reconcileDoge(merged, sender, senderBefore) : await api.reconcile({
                ...options,
                csv: merged,
                sender,
                senderBefore,
                tick: 'XCHAIN',
                txids,
            });
            console.log(`[large-send] reconcile recipients=${result?.recipients} credited_once=${result?.creditedOnce} `
                + `failures=${result?.failures?.length} sender ${result?.senderBefore} -> ${result?.senderAfter} `
                + `carriers=${tally.carriers.map((carrier) => carrier.txid).join(' ')}`);
            const text = await reportText(report, result);
            if (text) {
                expect(text).toContain('large multisend regtest: PASS');
                expect(text).toContain(`recipients=${ROW_COUNT} credited_once=${ROW_COUNT}`);
            } else {
                const shortfall = (result?.failures ?? []).slice(0, 10).join('; ');
                expect(result?.recipients ?? result?.recipientCount).toBe(ROW_COUNT);
                expect(result?.credited_once ?? result?.creditedOnce, shortfall).toBe(ROW_COUNT);
                expect(result?.failures ?? []).toHaveLength(0);
            }
        });
    });
});
