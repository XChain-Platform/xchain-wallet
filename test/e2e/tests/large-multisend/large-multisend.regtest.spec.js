// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license is available from Dankest, LLC.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import bitcoin from 'bitcoinjs-lib';

import { generateBip39Mnemonic } from '../../../../packages/core/src/crypto/mnemonic.js';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import {
    acknowledgeImportNotice,
    dismissIntroCarousel,
    expect,
    openPaletteCommand,
    openedWalletHome,
    test,
} from '../../fixtures/wallet.js';
import {
    explorerJson,
    fundAddress,
    mintXchain,
    readReceiveAddress,
    REGTEST_CHAIN_ID,
    switchToRegtest,
    unlockAfterReload,
    waitForTokenBalance,
} from '../../fixtures/regtest.js';
import { pickOption } from '../../fixtures/pickOption.js';
import { GAS_ISSUE } from '../../fixtures/gasToken.js';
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

// Read the count on its own card, since a small count also matches line numbers and totals.
async function expectValidRows(main, count, options) {
    const card = main.getByText('Valid rows', { exact: true }).locator('..');
    await expect(card).toHaveText(`Valid rows${count.toLocaleString('en-US')}`, options);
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

    test(`${ROWS_TEXT} generated rows merge, resume, and credit every recipient once`, async ({ page }) => {
        expect(REGTEST_CHAIN_ID, '--chain BTC requires the Bitcoin regtest venue')
            .toBe('bitcoin-regtest');

        const reportDir = path.resolve('tmp', 'large-multisend');
        const report = path.join(reportDir, `large-multisend-regtest-${process.pid}.md`);
        await mkdir(reportDir, { recursive: true });
        const api = await proofApi();
        const options = proofOptions(report);
        const generated = await generatedCsv(api.generate, options);
        const csv = plantDuplicate(generated);
        const merged = mergedPlant(generated);
        const mintXchainTotal = mintFor(merged);
        const wallet = fundedImport();
        let sender;
        let senderBefore;
        let trace;
        const readExplorer = (route) => explorerJson(route, { allowErrorBody: true });

        await test.step('import a funded wallet and mint the list balance', async () => {
            await fundAddress(wallet.address, FUNDING_BTC);
            await importWallet(page, wallet.mnemonic);
            await switchToRegtest(page, WALLET_UNLOCK);
            sender = await readReceiveAddress(page);
            expect(sender, 'the imported wallet opened a different funded address')
                .toBe(wallet.address);
            for (
                let minted = Number(GAS_ISSUE.MAX_MINT);
                minted <= mintXchainTotal;
                minted += Number(GAS_ISSUE.MAX_MINT)
            ) {
                await mintXchain(page, GAS_ISSUE.MAX_MINT);
                await waitForTokenBalance(sender, 'XCHAIN', minted);
            }
            await waitForTokenBalance(sender, 'XCHAIN', mintXchainTotal);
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
            await expectValidRows(main, ROW_COUNT + 1, { timeout: 30_000 });
            const merge = main.getByRole('button', { name: /^Merge duplicates$/i });
            await expect(merge).toBeEnabled();
            await merge.click();
            await expectValidRows(main, ROW_COUNT);
            await expect(async () => {
                expect(await merge.count() === 0 || await merge.isDisabled()).toBe(true);
            }).toPass({ timeout: 15_000 });
            await main.getByRole('button', { name: 'Continue', exact: true }).click();
        });

        trace = traceLargeSend(page);
        page.once('close', () => trace.stop());

        await test.step('approve once and reload while the job is running', async () => {
            const sendDialog = page.getByRole('dialog', { name: /^Confirm Large Send$/i });
            await expect(sendDialog).toBeVisible({ timeout: 60_000 });
            await expect(sendDialog).toContainText(`Send ${ROWS_TEXT} rows to ${ROWS_TEXT} recipients`);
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
            await expect.poll(() => broadcastSeen, { message: 'the large send never reached a broadcast', timeout: 300_000 })
                .toBe(true);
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
            const done = main.getByText(/^Every batch is done\.$/);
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
            const result = await api.reconcile({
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
