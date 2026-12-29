// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Shared ground for the specs that drive PENDING history on a regtest venue.
//
// These started as locals inside pending-lifecycle.regtest.spec.js and moved
// here when a second spec needed them, for one reason worth stating: two specs
// that assert on the same screen must not hold two ideas of what a pending row
// IS. A row's key shape (`pending:<chainId>:<lowercased hash>`) is a contract
// with the wallet's own merge, and a copy of it in a second file would keep
// passing for months after the real one changed.
//
// What is deliberately NOT here: anything carrying a spec's own password,
// budget, or narrative. Those stay local, because they are choices a spec
// makes rather than facts about the app.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
    approveConfirm,
    EXPLORER_URL,
    explorerJson,
    minerRpc,
    openHistoryDetail,
    REGTEST_CHAIN_ID,
    REGTEST_COIN,
    readReceiveAddress,
} from './regtest.js';
import { expect } from './wallet.js';
import { fieldByLabel, searchTokenPicker } from './fields.js';

/** The venue's native ticker, e.g. RLTC -> LTC. */
export const NATIVE_COIN = REGTEST_COIN.replace(/^R/, '');

/**
 * The `@dankest-llc/xchain-sdk` version the web shell actually depends on.
 *
 * Read from the shell's own manifest rather than written down here, so the
 * specs that gate on it enable themselves when the pin moves instead of
 * waiting for someone to remember a flag.
 */
export const PINNED_SDK = (() => {
    try {
        const manifest = fileURLToPath(new URL(
            '../../../packages/web/package.json', import.meta.url));
        const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
        return String(pkg?.dependencies?.['xchain-sdk'] || '').split('@').pop() || 'unknown';
    } catch {
        return 'unknown';
    }
})();

/**
 * Whether the pinned SDK can see unconfirmed transactions at all.
 *
 * `getUnconfirmed` first shipped in 0.11.1. Below that, the wallet's
 * `addressMempool` guard returns `[]` and the NETWORK half of the M2.1
 * history merge is a silent no-op, so anything asserting on a network
 * sighting would be pinning a published-package gap as a wallet defect.
 */
export const SDK_HAS_UNCONFIRMED = (() => {
    const parts = PINNED_SDK.split('.').map(Number);
    if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return false;
    const [maj, min, patch] = parts;
    if (maj !== 0) return maj > 0;
    if (min !== 11) return min > 11;
    return patch >= 1;
})();

/* ───── venue probes ───────────────────────────────────────────────── */

/**
 * The probe for "the chain did not move", and deliberately NOT the explorer's
 * `chain_tip`: that is the INDEXER's tip, which keeps climbing for a while
 * after a mining flurry as the indexer catches up, so an assertion built on it
 * would fail on a perfectly parked miner. The miner's own counter is the
 * direct measurement, it also counts explicit `generate_blocks` calls (which
 * is what makes it useful - a neighbour or the price keeper mining into this
 * window is exactly the interference worth catching), and nothing else on a
 * regtest chain produces blocks.
 */
export async function blocksMined() {
    const status = await minerRpc('status', {});
    const n = Number(status?.blocks_mined);
    expect(Number.isFinite(n), 'the venue miner published no blocks_mined counter, so this spec '
        + 'cannot prove the chain stayed still while it asserted on a pending row').toBe(true);
    return n;
}

/**
 * Waits for the EXPLORER'S OWN mempool to carry `txid`, without mining.
 *
 * The independent half of any pending claim: the wallet saying "pending" is
 * the wallet reporting on itself, and this is the venue reporting that a node
 * is holding the same transaction. Deliberately reads the unfiltered
 * `/api/mempool` window rather than the address-filtered form the wallet uses,
 * so a failure here means "no mempool row exists" rather than "the address
 * prefilter missed it", which are different bugs in different repos.
 *
 * The 210s default: the measured worst case from broadcast to first sighting
 * is ~85s (spec §1, "Timing floor"), and this is 2.5x that. It is the same
 * shape as M2.2's own 180s `NETWORK_SEEN_WINDOW_MS`, leaving room for a
 * decoder that is a poll behind on a shared venue without leaving room for a
 * decoder that is simply not working.
 */
export async function waitForMempoolRow(txid, timeoutMs = 210_000) {
    const deadline = Date.now() + timeoutMs;
    let seen = 0;
    while (Date.now() < deadline) {
        try {
            const body = await explorerJson('mempool');
            const rows = Array.isArray(body?.data) ? body.data : [];
            seen = rows.length;
            const row = rows.find((r) => String(r.tx_hash).toLowerCase() === txid.toLowerCase());
            if (row) return row;
        } catch { /* transient; the explorerJson throw names a real refusal */ }
        await new Promise((r) => setTimeout(r, 3_000));
    }
    throw new Error(
        `the explorer's own mempool never carried ${txid} within ${Math.round(timeoutMs / 1000)}s `
        + `(it listed ${seen} rows on the last read). The miner is held, so the transaction cannot `
        + `have been mined out from under this wait: either the ${REGTEST_COIN} decoder is not `
        + 'polling its node (it is the platform\'s only mempool store) or the node never accepted '
        + 'the broadcast.');
}

/**
 * ONE read of the explorer's own mempool window: the row for `txid`, or null.
 *
 * The inverse of `waitForMempoolRow`, for the claim "the network never
 * reported this". A wait would be the wrong shape there: the assertion is
 * that a read taken at a specific moment carries nothing, and a helper that
 * keeps trying would turn a control into a hope. A refused read throws, so a
 * dead explorer is never mistaken for an empty one.
 */
export async function mempoolRowFor(txid) {
    const body = await explorerJson('mempool');
    const rows = Array.isArray(body?.data) ? body.data : [];
    return rows.find((r) => String(r.tx_hash).toLowerCase() === txid.toLowerCase()) || null;
}

/**
 * ONE read of the explorer's own history for `address`: the row for `txid`,
 * or null. The confirmed-side twin of `mempoolRowFor`, for the control "the
 * explorer does not know this transaction at all", which is what a frozen
 * decoder has to look like from outside.
 */
export async function historyRowFor(address, txid) {
    const body = await explorerJson(`history/${address}/address`);
    const rows = Array.isArray(body?.data) ? body.data : [];
    return rows.find((r) => String(r.tx_hash).toLowerCase() === txid.toLowerCase()) || null;
}

/** This chain's decoder container on the regtest host, named the way the stack names it. */
export const DECODER_CONTAINER = `${process.env.XC_REGTEST_STACK_PREFIX || 'xchain-node'}-${REGTEST_CHAIN_ID}-xchain-decoder`;

/**
 * Freezes or thaws this chain's DECODER container (`docker pause` /
 * `docker unpause`) over the same credential-free ssh path `runInIndexer`
 * uses.
 *
 * Why a spec would want this: the decoder is the platform's ONLY mempool
 * store (spec I-47). A frozen decoder means no node ever reports a
 * transaction broadcast under it, which is the one situation M2 acceptance
 * test 3 is about, and it is not reachable any other way on a venue whose
 * nodes accept everything the wallet sends. `pause` rather than `stop`:
 * the process keeps its state and its DB session and simply resumes, so the
 * venue's next poll behaves as if the clock had skipped.
 *
 * A spec that pauses MUST thaw unconditionally in `afterEach`: a paused
 * decoder stalls the whole chain's pipeline for every neighbour on the venue.
 */
export async function decoderControl(verb) {
    if (verb !== 'pause' && verb !== 'unpause') {
        throw new Error(`decoderControl: unknown verb ${verb}`);
    }
    const host = process.env.XC_REGTEST_SSH_HOST || 'jdog@localhost';
    const args = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, 'docker', verb, DECODER_CONTAINER];
    return new Promise((resolve, reject) => {
        const child = spawn('ssh', args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error(`ssh ${host} docker ${verb} ${DECODER_CONTAINER} timed out`));
        }, 30_000);
        child.stdout.on('data', (d) => { out += d; });
        child.stderr.on('data', (d) => { out += d; });
        child.on('error', (err) => { clearTimeout(timer); reject(err); });
        child.on('close', (code) => {
            clearTimeout(timer);
            // `unpause` on a container that is not paused is a no-op for our
            // purposes (afterEach thaws unconditionally), and docker says so
            // with a non-zero exit we would otherwise turn into a failure.
            if (code !== 0 && !(verb === 'unpause' && /is not paused/i.test(out))) {
                reject(new Error(`ssh ${host} docker ${verb} ${DECODER_CONTAINER} exited ${code}: ${out.trim()}`));
                return;
            }
            resolve(out.trim());
        });
    });
}

/**
 * Whether this chain's decoder is frozen right now.
 *
 * Asked by pausing it: docker refuses to pause a container that is already
 * paused, and says so. A decoder that was running is frozen by the question,
 * so ask only between a spec's own `pause` and its `unpause`.
 */
export async function decoderIsFrozen() {
    return decoderControl('pause').then(() => false, (err) => {
        if (/already paused/i.test(String(err?.message))) return true;
        throw err;
    });
}

/**
 * The explorer's refusal of a mempool read while its decoder does not answer:
 * HTTP 500, code DB_ERROR (DECODER_MEMPOOL_UNAVAILABLE in its log). It serves
 * its last good window for about 30s after a freeze and refuses from then on.
 */
function isMempoolRefusal(status, body) {
    return status === 500 && body?.code === 'DB_ERROR';
}

/**
 * ONE read of the explorer's own mempool under a frozen decoder: 'listed',
 * 'not-listed', or 'refused' for the refusal above. Any other failure throws.
 * A refusal says nothing about the transaction, so a caller that accepts one
 * must also prove the decoder is still frozen.
 */
export async function mempoolReadingFor(txid) {
    const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/mempool`, {
        signal: AbortSignal.timeout(15_000),
    });
    if (isMempoolRefusal(res.status, await res.json().catch(() => null))) return 'refused';
    return await mempoolRowFor(txid) ? 'listed' : 'not-listed';
}

/**
 * Keeps the PAGE's mempool read for `address` answered while the decoder is
 * frozen. Call it just before the freeze.
 *
 * Why: a frozen decoder should look like a network that answers and does not
 * list the send. The explorer instead refuses the read with HTTP 500 DB_ERROR
 * (`isMempoolRefusal`), and a wallet that could not ask rightly does not say
 * the network has not seen the send.
 *
 * Every read still goes to the explorer, and whatever it answers is passed on
 * as it is, a sighting or another failure included. Only that one refusal is
 * replaced, by the healthy answer the same explorer gave before the freeze.
 *
 * `release` returns once no read can be answered this way any more.
 * `realAnswers` counts the healthy answers the page got after that.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} address
 */
export async function holdMempoolAnswer(page, address) {
    const path = `mempool/${address}/address`;
    const healthy = await explorerJson(`${path}?limit=100`);
    expect(Array.isArray(healthy?.data), 'the explorer gave no healthy mempool answer before the '
        + 'freeze, so there is nothing truthful to hold').toBe(true);

    const matches = (url) => url.origin === EXPLORER_URL
        && url.pathname === `/${REGTEST_COIN}/api/${path}`;
    const reported = new Set();
    const running = new Set();
    let standIns = 0;
    let realAnswers = 0;
    let released = false;

    const answer = async (route) => {
        const response = await route.fetch().catch(() => null);
        if (!response) {
            await route.abort('failed').catch(() => {});
            return;
        }
        const body = await response.json().catch(() => null);
        if (!released && isMempoolRefusal(response.status(), body)) {
            standIns += 1;
            await route.fulfill({ status: 200, json: healthy });
            return;
        }
        for (const row of Array.isArray(body?.data) ? body.data : []) {
            reported.add(String(row.tx_hash).toLowerCase());
        }
        await route.fulfill({ response });
    };
    const handler = (route) => {
        const run = answer(route).finally(() => running.delete(run));
        running.add(run);
        return run;
    };
    await page.route(matches, handler);

    return {
        standIns: () => standIns,
        reported: (txid) => reported.has(txid.toLowerCase()),
        realAnswers: () => realAnswers,
        release: async () => {
            released = true;
            await page.unroute(matches, handler);
            await Promise.allSettled([...running]);
            page.on('response', (response) => {
                if (matches(new URL(response.url())) && response.status() === 200) realAnswers += 1;
            });
        },
    };
}

/**
 * The explorer's own history row for `txid`, polled WITHOUT mining.
 *
 * Callers reach here only once the action is known indexed and valid, so
 * anything left is the address mapping catching up, and mining at it would put
 * the decoder further behind.
 */
export async function chainHistoryRow(address, txid, timeoutMs = 90_000) {
    const deadline = Date.now() + timeoutMs;
    let seen = 0;
    while (Date.now() < deadline) {
        try {
            const body = await explorerJson(`history/${address}/address`);
            const rows = Array.isArray(body?.data) ? body.data : [];
            seen = rows.length;
            const row = rows.find((r) => String(r.tx_hash).toLowerCase() === txid.toLowerCase());
            if (row) return row;
        } catch { /* transient while a block lands; keep asking */ }
        await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(
        `the explorer's own history for ${address} never carried ${txid} within `
        + `${Math.round(timeoutMs / 1000)}s (it listed ${seen} rows). The action is indexed and `
        + 'valid by this point, so this is the address mapping, not the wallet.');
}

/* ───── wallet walks ───────────────────────────────────────────────── */

/**
 * Picks an asset in the Send form's picker by its (chainId, tick) pair.
 *
 * The form's asset control is the Asset field, `Asset: <tick> on <chain>`,
 * anchored so it cannot also catch an extra recipient's
 * "Recipient N token: X. Change asset" button. The row is chosen by
 * `data-balance-key`, NOT by accessible name: the row's "Select XCHAIN on
 * Bitcoin" label repeats the display name, which every chain shares for the
 * gas token, and picking the wrong one silently re-targets the form's network.
 */
export async function pickAssetByChainAndTick(page, searchText, chainId, tick) {
    const main = page.getByRole('main');
    const trigger = main.getByRole('button', { name: /^Asset: / }).first();
    const empty = main.getByRole('heading', { name: 'Nothing to send yet' });
    await expect(trigger.or(empty).first(), 'Send rendered neither its form nor its empty state')
        .toBeVisible({ timeout: 30_000 });
    if (await empty.isVisible()) {
        throw new Error(`Send shows "Nothing to send yet", so there is no ${tick} to pick: the wallet `
            + 'sees no balance on this network yet. Fund the address and reload first.');
    }
    await trigger.click();
    await searchTokenPicker(page, searchText);
    const row = page.locator(`[data-balance-key="${chainId}:${tick}"]`).first();
    await expect(row, `the Send picker offered no ${tick} row on ${chainId} for "${searchText}"`)
        .toBeVisible({ timeout: 30_000 });
    await row.getByRole('button', { name: /^Select / }).first().click();
    await expect(main.getByRole('button', { name: /^Asset: / }).first(),
        `picking ${tick} did not return to the Send form`).toBeVisible({ timeout: 15_000 });
}

/**
 * This wallet's own address on the venue chain.
 *
 * Read off Receive, which drives its own address picker onto the venue chain.
 * Send cannot answer this before funding: an unfunded wallet gets "Nothing to
 * send yet" there and no form to read a From address off.
 */
export async function readOwnAddress(page) {
    return readReceiveAddress(page);
}

/**
 * The 64-hex transaction id a screen shows inside `scope`, or undefined.
 *
 * Success screens draw the id truncated, so the full 64 characters are only in
 * the element's accessible name; visible text is the fallback for screens that
 * print it whole. The fallback bounds the run by hex characters, not by word
 * boundaries, because a label such as "Transaction ID" can sit against the id
 * with no separator, and a word boundary never falls between "D" and a digit.
 * A longer hex run (a PSBT, a pubkey) still never reads as an id.
 *
 * @param {import('@playwright/test').Locator} scope
 * @returns {Promise<string | undefined>}
 */
export async function readShownTxid(scope) {
    const labelled = await scope.locator('[aria-label]').evaluateAll((nodes) => nodes
        .map((n) => n.getAttribute('aria-label') || '')
        .find((label) => /^[0-9a-f]{64}$/.test(label)));
    return labelled ?? (await scope.innerText()).match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/)?.[0];
}

/**
 * Waits until `scope` shows a full transaction id and returns it.
 *
 * A text match on the 64 hex characters cannot wait for a success screen that
 * draws the id truncated, so this polls `readShownTxid`, which also reads the
 * accessible name.
 *
 * @param {import('@playwright/test').Locator} scope
 * @param {{ timeout?: number, message?: string }} [opts]
 * @returns {Promise<string>}
 */
export async function waitForShownTxid(scope, { timeout = 180_000, message = 'the screen never showed a transaction id' } = {}) {
    let txid;
    await expect.poll(async () => {
        txid = await readShownTxid(scope).catch(() => undefined);
        return txid ?? '';
    }, { timeout, message }).toMatch(/^[0-9a-f]{64}$/);
    return txid;
}

/** Approves the open confirm modal and returns the txid the wallet reports. */
export async function approveAndGetTxid(page) {
    // Approve is never disabled (G130); approveConfirm taps until the wallet
    // takes the tap and names the screen's refusal when it never does.
    await approveConfirm(page, 'the pending payment');

    await expect(page.getByRole('heading', { name: 'Broadcast pending' }))
        .toBeVisible({ timeout: 180_000 });
    const txid = await readShownTxid(page.getByRole('main'));
    expect(txid, 'the success screen showed no transaction id').toBeTruthy();
    return txid;
}

/* ───── History screen ─────────────────────────────────────────────── */

/** Every top-level History ROW. Collapsed group cards carry no such key. */
export function historyRows(page) {
    return page.locator('[data-history-key]');
}

/** The pending row for a tx hash: `pendingKeyFor(chainId, txHash)`. */
export function pendingRowFor(page, txid) {
    return page.locator(`[data-history-key="pending:${REGTEST_CHAIN_ID}:${txid.toLowerCase()}"]`);
}

/**
 * Asserts that a pending token transfer names its amount and token on the
 * History row, at the head of its detail and on the detail's output line.
 * Call it once the row reads `seen`: before that an own send is drawn from
 * the wallet's record and says nothing about reading the network's text.
 * `others` are the outputs of the same send that pay somebody else: each is
 * listed in the detail and none is counted.
 * Leaves the detail open on its Actions view.
 */
export async function expectPendingTransfer(page, txid, { direction, amount, tick, destination, others = [] }) {
    const row = pendingRowFor(page, txid);
    const signed = `${direction === 'in' ? '+' : '-'}${amount}`;
    await expect(row.locator('[data-pending-amount]'), 'the pending row does not name its amount and token')
        .toHaveText(`${direction === 'in' ? 'receiving' : 'sending'} ${signed} ${tick}`);

    const { pane } = await openHistoryDetail(page, row);
    await expect(pane.getByTestId('action-hero-amount'), 'the pending detail does not name its amount and token')
        .toHaveText(new RegExp(`^${signed.replace('+', '\\+')}\\s*${tick}$`));
    await pane.getByRole('tab', { name: 'Details' }).click();
    for (const paid of [{ amount, destination }, ...others]) {
        const output = pane.getByText(`${paid.amount} ${tick} to`);
        await expect(output, 'the pending detail has no output line').toHaveCount(1);
        await expect(output.locator(`[title="${paid.destination}"]`), 'the output line names another address')
            .toBeVisible();
    }
    for (const { amount: theirs } of others) {
        await expect(pane, 'the detail counts what somebody else was paid').not.toContainText(`+${theirs} ${tick}`);
    }
    await pane.getByRole('tab', { name: 'Actions' }).click();
    return { pane };
}

/** The confirmed row for a (chainId, actionIndex, address) triple. */
export function confirmedRowFor(page, actionIndex, address) {
    return page.locator(`[data-history-key="${REGTEST_CHAIN_ID}:${actionIndex}:${address}"]`);
}

/**
 * Narrows History to one transaction, by txid.
 *
 * The txid is the one field that reads identically off a pending entry and a
 * confirmed one, so it is the only search term that can ask "how many rows
 * does this transaction have" across the confirmation boundary. Everything
 * else about the entry (its key, its action index, its block) changes
 * underneath.
 *
 * There is NO date widening here, deliberately: the default window is part of
 * what these specs are asserting.
 */
export async function searchForTx(page, txid) {
    const search = fieldByLabel(page, 'Search history');
    await expect(search, 'History did not render its filter bar').toBeVisible({ timeout: 60_000 });
    await search.fill(txid);
    return search;
}
