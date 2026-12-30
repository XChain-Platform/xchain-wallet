// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Regtest venue helpers: the seam between a Playwright spec and a real
// Chain (spec §8.6).
//
// WHY THESE SPECS ARE SEPARATE FROM THE REST OF THE SUITE
//
// `playwright.config.js` drives the Vite DEV server, which runs the
// dev-mock SDK - whose signing path throws by design. So no spec run
// that way can ever exercise signing or broadcast, on any chain. That,
// not "missing regtest wiring", is why §8.6's signing legs went unrun
// for months.
//
// The dev server runs the mock because it is TOLD to
// (`VITE_XCHAIN_REAL_SDK=0`, pinned in `playwright.config.js`), not
// because the real SDK fails to load there. Without the pin, vite's
// pre-bundling of the SDK makes the dev server a real-SDK-against-mainnet
// venue, where every compose fails "unreachable" (before pre-bundling,
// vite dev threw `require is not defined` on the CJS import and
// `resolveSdkFactory` caught it, which is how the mock got chosen by
// accident rather than on purpose).
//
// `playwright.regtest.config.js` serves a `vite preview` of the
// PRODUCTION build instead, which rollup bundles the CJS into - the
// same artifact users get. Production builds delete the dev mock
// entirely and THROW rather than fall back (hostBridge.js `sdkResolved`
// under `import.meta.env.PROD`), so a preview that renders at all is
// itself proof the real SDK loaded. There is no mock to accidentally
// test against here.
//
// VENUE CONTRACT
//
// These specs need the shared 3-chain regtest stack reachable on
// localhost at the ports the wallet's own regtest descriptors already
// name (explorer 18080, hub 10000, shared by all three chains; encoder
// 3023/3223/3123 for BTC/LTC/DOGE) plus that chain's regtest-miner on
// 3025/3225/3125 for funding. SSH tunnels satisfy that with no code
// change; one command covers every chain:
//
//   ssh -N -L 18080:localhost:18080 -L 10000:localhost:10000 \
//          -L 3023:localhost:3023 -L 3025:localhost:3025 \
//          -L 3223:localhost:3223 -L 3225:localhost:3225 \
//          -L 3123:localhost:3123 -L 3125:localhost:3125 "$XC_REGTEST_SSH_HOST"
//
// `assertVenueReachable()` (called from global setup) fails once, fast,
// with that command in the message, rather than letting every spec die
// several screens deep in the UI on a symptom that looks like a wallet
// bug.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import { expect } from '@playwright/test';
import {
    openSettings, gotoSection, openPaletteCommand, unlockedAnyScreen, openIssueSection, openFormSection, openFromSection, openFromAddress, revealChainPicker, FROM_ADDRESS_LABEL,
} from './wallet.js';

export { openFromAddress, FROM_ADDRESS_LABEL };
import { kdfStepTimeout } from '../timeout-budget.js';
import {
    EXPLORER_BUSY_ANSWER, batchBudgetReading, batchBudgetWaitMs, busyAnswerWaitMs, rateLimitDelayMs,
    venueStartDecision,
} from './venueHealth.js';
import { fundingAmountForCoin, fundingAmountForNativeFeeQuote } from './fundingAmount.js';
import { pickOption } from './pickOption.js';
import { fieldByLabel, searchTokenPicker } from './fields.js';
import { selectNamedToken } from './crossChain.js';
import { compareDecimal, subtractDecimal } from '../../../packages/core/src/shared/utils/mintHeadroom.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { nativeDecimalsFor } from '../../../packages/core/src/registry/coinTicker.js';
import { EXPLORER_RATE_LIMIT_DEFAULTS } from '../../../packages/core/src/sdk/explorerRateLimit.js';
import {
    MIN_SEED_MARGIN_SECONDS,
    XCHAIN_PAIR,
    XCHAIN_USD_PRICE,
    VENUE_PRICE,
    planSeedRows,
    priceVerdict,
    readStateScript,
    seedMarginSeconds,
    settlePrice,
    unusablePriceMessage,
    venueDisagreement,
    writeRowsScript,
} from './priceSeed.js';

/**
 * The three regtest chains this stack runs, and the ports each one answers on.
 *
 * WHY THIS IS A TABLE AND NOT THREE CONSTANTS. The venue is SHARED, and Bitcoin
 * is the busy one: it carries the e2e suites, the drills and whatever another
 * session is mid-sweep on. A spec that must own the chain's state for a while -
 * a market with a deadline, a clock that has to cross it - cannot take its turn
 * on a chain somebody else is broadcasting into, and until this table existed
 * the only answer was to wait. Litecoin and Dogecoin run the identical stack on
 * a fixed port offset (encoder 3x23, miner 3x25), so the choice costs nothing
 * but the arithmetic below.
 *
 * The explorer (18080) and hub (10000) are SHARED across all three chains, so
 * only the per-chain services are keyed here; the explorer is addressed by coin
 * code in the path instead.
 */
const STACK_PREFIX = process.env.XC_REGTEST_STACK_PREFIX || 'xchain-node';
const VENUES = {
    RBTC: {
        encoderPort: 3023, minerPort: 3025,
        chainId: 'bitcoin-regtest', chainLabel: 'Bitcoin',
        // The NATIVE COIN'S TICKER as the wallet prints it on screen ("Send
        // 0.001 BTC on Bitcoin", the confirm fee, the asset picker). Kept here
        // beside chainLabel rather than derived at each call site, because a
        // spec that hardcodes "BTC" does not fail when it runs on Litecoin -
        // it fails several assertions later, reading like a product defect.
        // Deliberately NOT computed as `REGTEST_COIN.replace(/^R/, '')`: that
        // trick is correct for these three and silently wrong for the first
        // venue whose coin code is not its explorer code with an R on it.
        ticker: 'BTC',
        // The container `seedPrices()` runs its price seed inside. Named
        // here rather than derived from chainId because the stack's naming uses
        // the coin's full name where the wallet's chain id does too, but there is
        // no rule saying it always will - a rename should break on a missing key,
        // not on a string that silently builds the wrong container name.
        indexerContainer: `${STACK_PREFIX}-bitcoin-regtest-xchain-indexer`,
        // Bech32 HRP plus the legacy P2PKH/P2SH version bytes each chain's
        // regtest params use. Asserted on wherever a spec reads an address out
        // of the wallet, so a form that hands back a MAINNET address (or another
        // chain's) fails on the address itself rather than several steps later
        // on a funding that never arrives.
        addressRe: /^(bcrt1|[mn2])/,
        // See REGTEST_DESTINATION below. All three are the SAME witness
        // program (hash160 d8eba5d7...cf25), re-encoded for each chain, so a
        // spec that sends to "the throwaway destination" sends to the same
        // nobody's-key on whichever chain it runs.
        destination: 'bcrt1qmr46t4ca5wh35k6mczdzrkepqw2d8ne956f48f',
    },
    RLTC: {
        encoderPort: 3223, minerPort: 3225,
        chainId: 'litecoin-regtest', chainLabel: 'Litecoin', ticker: 'LTC',
        indexerContainer: `${STACK_PREFIX}-litecoin-regtest-xchain-indexer`,
        addressRe: /^(rltc1|[mn2])/,
        destination: 'rltc1qmr46t4ca5wh35k6mczdzrkepqw2d8ne92hnush',
    },
    RDOGE: {
        encoderPort: 3123, minerPort: 3125,
        chainId: 'dogecoin-regtest', chainLabel: 'Dogecoin', ticker: 'DOGE',
        indexerContainer: `${STACK_PREFIX}-dogecoin-regtest-xchain-indexer`,
        addressRe: /^[mn2]/,
        // Dogecoin has no segwit, so this one is the P2PKH encoding of that
        // same program under the regtest version byte (0x6f), not a bech32
        // address with the HRP swapped.
        destination: 'n1HvYayKZr8qW54uBoDgveVS7waeaUrBEy',
    },
};

/**
 * Explorer coin code for the chain this run drives.
 *
 * Defaults to Bitcoin, so every spec written before this table keeps the venue
 * it was written against and nothing has to opt out. Set XC_REGTEST_COIN=RLTC
 * to move a run onto Litecoin.
 */
export const REGTEST_COIN = process.env.XC_REGTEST_COIN || 'RBTC';

const VENUE = VENUES[REGTEST_COIN];
if (!VENUE) {
    throw new Error(
        `XC_REGTEST_COIN=${REGTEST_COIN} is not a regtest chain on this stack; `
        + `expected one of ${Object.keys(VENUES).join(', ')}`);
}

/** Explorer/hub ports are shared; encoder/miner come from the chosen chain. */
export const EXPLORER_URL = 'http://localhost:18080';
export const ENCODER_URL = `http://localhost:${VENUE.encoderPort}`;
export const MINER_URL = `http://localhost:${VENUE.minerPort}`;

/** The wallet's own id and display name for the chain this run drives. */
export const REGTEST_CHAIN_ID = VENUE.chainId;
export const REGTEST_CHAIN_LABEL = VENUE.chainLabel;

/**
 * The native coin's ticker on the chain this run drives ('BTC'/'LTC'/'DOGE').
 *
 * THE OTHER HALF OF MOVING A SPEC BETWEEN CHAINS, and the half that kept being
 * missed. Selecting the chain in a form is not enough: a spec still asserting
 * `Send 0.001 BTC on Bitcoin` or matching a fee with /([\d.]+)\s*BTC/ now
 * FAILS on Litecoin, having correctly switched chains - which reads like the
 * conversion broke the spec when it is the assertion that was never converted.
 * Pair every `selectVenueChain()` with this and `REGTEST_CHAIN_LABEL`.
 *
 * `send/dust-and-max.regtest.spec.js` worked this out first and locally, and
 * that is why its dust leg was one of only two specs already passing on
 * Litecoin. Lifted here so the next spec inherits it instead of rediscovering
 * it.
 */
export const REGTEST_TICKER = VENUE.ticker;

/** Address shape this chain's regtest params produce. */
export const REGTEST_ADDRESS_RE = VENUE.addressRe;

/**
 * The native coin's decimal places on the chain this run drives, read from
 * the bundled chain registry the wallet itself formats amounts with.
 */
export const REGTEST_NATIVE_DECIMALS = nativeDecimalsFor(defaultRegistry().get(REGTEST_CHAIN_ID));

/**
 * A deterministic, checksum-valid regtest destination FOR THE CHAIN THIS RUN
 * DRIVES.
 *
 * Derived once from a fixed sha256 (`bitcoinjs-lib` p2wpkh over
 * hash160('xchain-wallet-e2e-regtest-destination')) and pinned as a literal so
 * specs assert on a stable string. Nothing holds its key: anything sent here is
 * intentionally unspendable-by-us, which is what a throwaway e2e destination
 * should be.
 *
 * ONE LITERAL FOR ALL THREE CHAINS IS A SILENT TRAP, which is why this is a
 * table. A Bitcoin `bcrt1` address is not a Litecoin address. A send to it is either refused by the form (the good
 * case, a confusing failure) or composed against a chain that cannot spend it.
 * The Bitcoin string is unchanged, so no existing Bitcoin spec's expectations
 * move.
 */
export const REGTEST_DESTINATION = VENUE.destination;

// A wrong-chain literal in the table above is invisible until a spec fails
// several screens deep on it, so check it here, at import, where the message
// can name the exact problem. This is the same class of bug the destination
// itself just was.
if (!VENUE.addressRe.test(REGTEST_DESTINATION)) {
    throw new Error(
        `The ${REGTEST_COIN} venue's destination ${REGTEST_DESTINATION} is not an address `
        + `this chain accepts (${VENUE.addressRe}). One of the two is from another chain.`);
}

/** JSON-RPC 2.0 call against a venue service. Throws on RPC-level errors. */
async function venueRpc(url, method, params = {}, timeoutMs = 30_000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
            signal: controller.signal,
        });
        const body = await res.json();
        if (body.error) {
            throw new Error(`${method} failed: ${JSON.stringify(body.error)}`);
        }
        // The miner reports some failures as a `result.error` string rather
        // than a JSON-RPC error object; treat that as a failure too, or a
        // bad fund silently becomes "waiting for a UTXO that never comes".
        if (body.result && typeof body.result === 'object' && body.result.error) {
            throw new Error(`${method} failed: ${body.result.error}`);
        }
        return body.result;
    } finally {
        clearTimeout(timer);
    }
}

export const minerRpc = (method, params) => venueRpc(MINER_URL, method, params);
export const encoderRpc = (method, params) => venueRpc(ENCODER_URL, method, params);

/**
 * Fails the run early, with the fix, when the venue is not reachable.
 *
 * Called from global setup so a down tunnel costs one legible error
 * instead of N specs timing out inside the wallet UI.
 */
export async function assertVenueReachable() {
    // Names the ports THIS run needs, not Bitcoin's: a Litecoin run whose
    // encoder tunnel is missing would otherwise be told to open Bitcoin's and
    // find that it already is.
    // Off Bitcoin the gas token arrives over the bridge from Bitcoin regtest,
    // so those runs need the Bitcoin encoder and miner tunnelled too.
    const bitcoinPorts = REGTEST_COIN === 'RBTC' ? ''
        : `-L ${VENUES.RBTC.encoderPort}:localhost:${VENUES.RBTC.encoderPort} `
        + `-L ${VENUES.RBTC.minerPort}:localhost:${VENUES.RBTC.minerPort} `;
    const hint =
        `Regtest venue (${REGTEST_COIN}) unreachable. Open the tunnels:\n`
        + `  ssh -N -L 18080:localhost:18080 -L ${VENUE.encoderPort}:localhost:${VENUE.encoderPort} `
        + `-L 10000:localhost:10000 -L ${VENUE.minerPort}:localhost:${VENUE.minerPort} `
        + bitcoinPorts
        + '"$XC_REGTEST_SSH_HOST"';

    const startedAt = Date.now();
    let lastAdvanceAt = startedAt;
    let previousLastBlock;
    while (true) {
        let status;
        try {
            const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/status`, {
                signal: AbortSignal.timeout(10_000),
            });
            status = await res.json();
        } catch (err) {
            throw new Error(`${hint}\n\nExplorer ${EXPLORER_URL} did not answer: ${err.message}`);
        }

        const now = Date.now();
        const lastBlock = status?.last_block?.[REGTEST_COIN];
        const decision = venueStartDecision(status, REGTEST_COIN, {
            lastAdvanceAtMs: lastAdvanceAt,
            observedAtMs: now,
            previousLastBlock,
        });
        lastAdvanceAt = decision.lastAdvanceAtMs ?? lastAdvanceAt;
        previousLastBlock = lastBlock;

        if (decision.action === 'ready') break;
        if (decision.action === 'fail' || now - startedAt >= 90_000) {
            throw new Error(`${hint}\n\n${decision.verdict}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 3_000));
    }

    let miner;
    try {
        miner = await minerRpc('status', {}, 10_000);
    } catch (err) {
        throw new Error(`${hint}\n\nRegtest miner ${MINER_URL} did not answer: ${err.message}`);
    }
    if (!miner?.wallet_ready) {
        throw new Error(`Regtest miner is up but its wallet is not ready: ${JSON.stringify(miner)}`);
    }
}

/** SSH destination for the regtest rail. */
const SSH_HOST = process.env.XC_REGTEST_SSH_HOST?.trim() || 'localhost';

/**
 * Whether this run may write a price snapshot at all.
 *
 * Two names, because there are two audiences. `XCHAIN_E2E_NO_PRICE_SEED` is the
 * platform's existing flag and means "this venue's hub publishes prices itself,
 * so a synthetic round would shadow the real ones"; `XC_REGTEST_NO_PRICE_SEED`
 * is the wallet-local off switch for a run that simply must not touch shared
 * state. Either one suppresses the write; NEITHER suppresses the CHECK, which
 * is the half that keeps a price failure legible.
 */
const PRICE_SEED_SUPPRESSED =
    process.env.XC_REGTEST_NO_PRICE_SEED === '1' || process.env.XCHAIN_E2E_NO_PRICE_SEED === '1';

/**
 * Runs `script` inside this chain's indexer container and returns the JSON it
 * printed.
 *
 * The script arrives on stdin, so nothing has to survive quoting through a
 * local shell and a remote one, and no part of it is visible in a process list.
 * `BatchMode=yes` means a host that wants a password fails immediately with a
 * legible error instead of hanging a global setup on a prompt nobody can see.
 *
 * Exported because `seedPrices()` deliberately refuses to write over a venue
 * that already prices, which is right for setup and useless for the one spec
 * that must MOVE a price it just used: the Approve-time re-quote can
 * only be driven by changing the fee between composing and approving. That
 * spec drives the write itself, through this same credential-free path.
 */
export async function runInIndexer(script, timeoutMs = 60_000) {
    const args = [
        '-o', 'BatchMode=yes',
        '-o', 'ConnectTimeout=10',
        SSH_HOST,
        'docker', 'exec', '-i', VENUE.indexerContainer, 'node',
    ];

    return new Promise((resolve, reject) => {
        const child = spawn('ssh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error(`ssh ${SSH_HOST} docker exec ${VENUE.indexerContainer} timed out after ${timeoutMs}ms`));
        }, timeoutMs);

        child.stdout.on('data', (d) => { stdout += d; });
        child.stderr.on('data', (d) => { stderr += d; });
        child.on('error', (err) => { clearTimeout(timer); reject(err); });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (code !== 0) {
                reject(new Error(`ssh ${SSH_HOST} docker exec ${VENUE.indexerContainer} exited ${code}: `
                    + `${stderr.trim() || stdout.trim() || '(no output)'}`));
                return;
            }
            // The container script prints exactly one JSON line, but docker exec
            // can prepend a warning; take the last non-empty line rather than
            // the whole buffer so a chatty daemon does not read as a parse error.
            const line = stdout.trim().split('\n').filter(Boolean).pop();
            try {
                resolve(JSON.parse(line));
            } catch {
                reject(new Error(`indexer container returned unparseable output: ${stdout.trim().slice(0, 400)}`));
            }
        });

        child.stdin.end(script);
    });
}

/**
 * Asks the venue, over the public read the wallet itself uses, whether it can
 * price an action right now.
 *
 * The tick is randomized on every call for a reason that cost real time to
 * find: `computeFeeQuote` runs the REAL handler, and a handler that refuses
 * (taken ticker) stages a zero fee, which returns early with no price fields at
 * all - indistinguishable, to a naive reader, from a venue with no oracle
 * price. A fresh tick keeps the quote on the path that actually reports prices.
 */
async function probePrice() {
    const tick = 'XCW' + randomBytes(4).toString('hex').toUpperCase();
    const q = new URLSearchParams({
        action: 'ISSUE',
        params: `0|${tick}`,
        source: REGTEST_DESTINATION,
    });
    let body = null;
    try {
        const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/feequote?${q.toString()}`, {
            signal: AbortSignal.timeout(30_000),
        });
        body = await res.json();
    } catch (err) {
        return { usable: false, retryable: true, reason: `the explorer did not answer /feequote: ${err.message}` };
    }
    return priceVerdict(body);
}

/** Caps reads that depend on the indexer reaching the chain tip. */
export const INDEX_WAIT_TIMEOUT_MS = 1_200_000;
/** Spaces visible progress reports one minute apart during an index wait. */
const INDEX_PROGRESS_INTERVAL_MS = 60_000;
/** How many times to re-ask a BUSY quote engine, and how long between asks. */
const BUSY_REPROBES = 20;
const BUSY_REPROBE_MS = 5_000;

/** Reports the indexer's current height against the chain height once per minute. */
export function createIndexWaitProgress(waitingFor, {
    coin = REGTEST_COIN,
    fetchStatus = () => explorerJson('status'),
    log = console.log,
    now = Date.now,
} = {}) {
    let nextReportAt = now() + INDEX_PROGRESS_INTERVAL_MS;
    return async () => {
        const currentTime = now();
        if (currentTime < nextReportAt) return;
        nextReportAt = currentTime + INDEX_PROGRESS_INTERVAL_MS;

        let status = null;
        try {
            status = await fetchStatus();
        } catch { /* Keep the wait visible when status is temporarily unavailable. */ }
        const indexed = status?.last_block?.[coin] ?? 'unknown';
        const target = status?.chain_tip?.[coin] ?? 'unknown';
        log(`[regtest ${coin}] waiting for ${waitingFor}: indexer height ${indexed} / target ${target}`);
    };
}

/**
 * Waits until the indexer and decoder have caught up to the chain tip.
 *
 * This is the honest form of "wait for the block to land". `/api/status`
 * publishes `chain_lag_blocks` and `decoder_lag_blocks` per coin, so a caller
 * can wait on the thing it actually needs - a quiet indexer - instead of on a
 * duration it has guessed. Bitcoin regtest is the reason: its block-parse time
 * spans three orders of magnitude on the same venue (54ms to 1m 12.8s), so no
 * fixed sleep is both fast and correct.
 *
 * Never throws. A budget that runs out means "probe anyway and report what the
 * venue actually says" - the caller's own error message is far more useful than
 * one about waiting, and a status endpoint that has stopped answering must not
 * turn into a second, misleading failure mode.
 */
async function waitForIndexedTip({ budgetMs = INDEX_WAIT_TIMEOUT_MS } = {}) {
    const deadline = Date.now() + budgetMs;
    const reportProgress = createIndexWaitProgress('the indexer to reach the chain tip');
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/status`, {
                signal: AbortSignal.timeout(15_000),
            });
            const body = await res.json();
            const chainLag = body?.chain_lag_blocks?.[REGTEST_COIN];
            const decoderLag = body?.decoder_lag_blocks?.[REGTEST_COIN];
            if (chainLag === 0 && decoderLag === 0) return true;
        } catch {
            // Status blip: keep waiting rather than reporting a venue failure
            // from a helper whose only job is to be patient.
        }
        await reportProgress();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    return false;
}

// Match the explorer routes that draw on its per-IP batch bucket.
const BATCH_READ_PATH = /\/api\/(?:balances|coinpay_obligations)$/;

// Track the batch bucket from the page's own batch responses, so a step waits out
// the window instead of the wallet pacing its balance reads past the action timeout.
export function watchBatchBudget(page) {
    let reading = null;
    page.on('response', (response) => {
        if (response.request().method() !== 'POST') return;
        if (!BATCH_READ_PATH.test(new URL(response.url()).pathname)) return;
        const next = batchBudgetReading(response.headers(), Date.now());
        if (next) reading = next;
    });
    return {
        async ready(need) {
            const waitMs = batchBudgetWaitMs(reading, need, Date.now(), EXPLORER_RATE_LIMIT_DEFAULTS.lowWater);
            if (waitMs > 0) await page.waitForTimeout(waitMs);
        },
    };
}

/** How long the wallet reuses an identical explorer read (explorerRateLimit.js reuseMs). */
const WALLET_STATUS_REUSE_MS = 2_000;

/**
 * Holds until the indexer has stood at the node's tip for longer than the
 * wallet reuses a status read. `assertReferencedOfferActionable` refuses to
 * sign a cancel, edit or close on any `last_block` / `chain_tip` gap, and any
 * block mined on the venue opens one. Throws when the tip is never held.
 */
export async function waitForIndexerAtTip(timeoutMs = 120_000) {
    const deadline = Date.now() + timeoutMs;
    let atTipSince = null;
    let last = null;
    while (Date.now() < deadline) {
        last = await explorerJson('status').catch(() => last);
        const indexed = Number(last?.last_block?.[REGTEST_COIN]);
        const tip = Number(last?.chain_tip?.[REGTEST_COIN]);
        if (Number.isFinite(tip) && indexed === tip) {
            atTipSince ??= Date.now();
            if (Date.now() - atTipSince > WALLET_STATUS_REUSE_MS) return;
        } else {
            atTipSince = null;
        }
        await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(`the ${REGTEST_COIN} indexer never held the chain tip (indexed `
        + `${last?.last_block?.[REGTEST_COIN]}, tip ${last?.chain_tip?.[REGTEST_COIN]}), so the wallet `
        + 'would refuse to sign an action on an offer as unverifiable. Venue state, not a wallet defect');
}

/**
 * Chain-seconds of usable life left in the venue's price, or null when that
 * cannot be established.
 *
 * The public quote cannot answer this: it reports whether a price exists, and
 * carries the BLOCK's time and the round number but never the chosen snapshot's
 * own timestamp, so there is nothing in it to subtract. The age lives in
 * `price_snapshots`, so this asks the container the same way the seed does, over
 * the same credential-free path.
 *
 * Null on any failure, deliberately. This runs on the healthy path, where the
 * venue has ALREADY told us it prices; a flaky SSH hop or a schema surprise must
 * not turn a working venue into a failed global setup. The caller reads null as
 * "leave it alone".
 */
async function priceHealth(venue) {
    try {
        const state = await runInIndexer(readStateScript([XCHAIN_PAIR, venue.coinPair]));
        if (!state || !Number(state.chainTime)) return { margin: null, disagreement: null };
        const chainTime = Number(state.chainTime);
        const rows = state.rows || [];
        return {
            // Judged at the time the NEXT block will carry, not at the tip's.
            // LTC and DOGE regtest mine only on demand and stamp wall clock, so
            // an idle venue's tip can sit hours behind: measured in chain
            // seconds a row there looks fresh, and the run's own first block
            // ages it out in a single step. See seedMarginSeconds.
            margin: seedMarginSeconds({
                rows,
                chainTime,
                referenceTime: Math.max(chainTime, Math.floor(Date.now() / 1000)),
                coinPairs: [XCHAIN_PAIR, venue.coinPair],
            }),
            disagreement: venueDisagreement({
                rows,
                chainTime,
                expected: { [XCHAIN_PAIR]: XCHAIN_USD_PRICE, [venue.coinPair]: venue.price },
            }),
        };
    } catch {
        return { margin: null, disagreement: null };
    }
}

/**
 * Guarantees this venue can price a fee-bearing action, or fails naming that as
 * the reason.
 *
 * WHAT THIS REPLACES. Nothing on a regtest stack publishes `price_snapshots` -
 * those rows come from a validator federation and there is none here - so until
 * this existed every fee-bearing spec silently inherited whatever the last
 * person to hand-seed had left behind, and a snapshot is usable for 1800s.
 * Three campaign sessions were lost to that: one to a sentinel that had expired,
 * one to re-seeding on a seven-minute timer for its whole length, and both had
 * to hand the state back to the next session in prose.
 *
 * ORDER OF OPERATIONS, ALL THREE STEPS LOAD-BEARING:
 *
 *   1. CHECK FIRST, and return without writing anything if the venue already
 *      prices. This is not an optimization. A synthetic round outranks every
 *      derived round forever (selection is `ORDER BY round_number DESC`), so on
 * a venue whose hub really does publish the pair - the end state
 *      step 8 is driving at - an unconditional seed would silently replace real
 *      data with a fixture and every green run after it would prove nothing.
 *   2. SEED, delegated over SSH into the indexer container so no credential
 *      lives in this repo or in the browser harness. See `priceSeed.js` for why
 *      the hub's `pushoracleprice` cannot do this job.
 *   3. MINE, THEN RE-CHECK. The dry-run verdict is pinned per block height, so
 *      a re-quote at the same height replays the old failure and reads exactly
 *      like "the seed did not work" - that cost a full diagnostic detour once
 *      already. The block also does real work: on a chain whose clock tracks
 *      wall time it moves the tip past the wall-anchored row, which is what
 *      makes that row selectable.
 *
 * Returns a summary rather than throwing when the venue is fine, so a caller
 * can log what it is pricing against.
 *
 * `minMarginSeconds` is the life the price must have left. A caller that is
 * about to need more of it than the default asks for more.
 */
export async function seedPrices({ attempts = 4, minMarginSeconds = MIN_SEED_MARGIN_SECONDS } = {}) {
    const venue = VENUE_PRICE[REGTEST_COIN];
    if (!venue) {
        throw new Error(`seedPrices: no fixture price for ${REGTEST_COIN}`);
    }

    // Step 1: does the venue already answer, and will it still answer at the
    // approve step? "Answers now" was the whole test until, and it is not
    // enough: the run that found this composed a bet against a healthy quote and
    // failed minutes later on "no current oracle price for LTC/USD". Off Bitcoin
    // the window is spent in CHAIN seconds, and an idle LTC/DOGE chain burns them
    // in a rush once a spec starts mining, so a margin check is the only way to
    // tell a fresh venue from one that is about to expire under the run's feet.
    // Never write over a venue that has real life left in it.
    const before = await probePrice();
    let refreshing = false;
    if (before.usable) {
        const { margin, disagreement } = await priceHealth(venue);
        const thin = margin !== null && margin < minMarginSeconds;
        if (!thin && !disagreement) {
            return { seeded: false, reason: 'venue already priced', marginSeconds: margin, ...before };
        }
        const why = disagreement
            ? `${disagreement.coinPair} is seeded at ${disagreement.found} but this fixture prices it at `
              + `${disagreement.expected} (synthetic round ${disagreement.round}, almost certainly another suite's)`
            : `only ${margin}s of chain life left`;
        // Suppression is an explicit instruction not to write, so it outranks the
        // refresh. Say so loudly rather than seeding anyway or failing a venue
        // that does, right now, still price.
        if (PRICE_SEED_SUPPRESSED) {
            console.warn(`[regtest ${REGTEST_COIN}] ${why}, and XC_REGTEST_NO_PRICE_SEED is set, so it will `
                + 'NOT be repaired; a fee-bearing step may fail on price or on a dust protocol fee');
            return { seeded: false, reason: 'venue already priced', marginSeconds: margin, ...before };
        }
        console.log(`[regtest ${REGTEST_COIN}] refreshing the venue price: ${why}`);
        refreshing = true;
    }
    // These two only speak to a venue that cannot price at all. A refresh has
    // already proved it can, so neither applies and both would be wrong here:
    // `retryable` is false for a usable quote, and suppression was handled above.
    if (!refreshing) {
        if (!before.retryable) {
            throw new Error(unusablePriceMessage({
                regtestCoin: REGTEST_COIN, reason: before.reason, seeded: false,
            }));
        }
        if (PRICE_SEED_SUPPRESSED) {
            throw new Error(unusablePriceMessage({
                regtestCoin: REGTEST_COIN, reason: before.reason, seeded: false,
            }));
        }
    }

    // Step 2: seed. Read the venue's own clock and its existing rounds first -
    // the anchors and the shadowing check both depend on them.
    let state;
    let rows;
    let written = 0;
    let cleared = 0;
    try {
        state = await runInIndexer(readStateScript([XCHAIN_PAIR, venue.coinPair]));
        const existingRounds = {};
        for (const row of state.rows || []) {
            (existingRounds[row.coinPair] ||= []).push(row.round);
        }
        rows = planSeedRows({
            regtestCoin: REGTEST_COIN,
            existingRounds,
            chainTime: state.chainTime,
            wallTime: Math.floor(Date.now() / 1000),
        });
        const result = await runInIndexer(writeRowsScript(rows, { chainTime: state.chainTime }));
        written = Number(result?.written) || 0;
        cleared = Number(result?.cleared) || 0;
    } catch (err) {
        throw new Error(unusablePriceMessage({
            regtestCoin: REGTEST_COIN,
            reason: `${before.reason} - and seeding one failed: ${err.message}`,
            seeded: false,
        }));
    }

    // Step 3: mine, then re-check against the same public read the wallet uses.
    //
    // WAIT FOR THE INDEXER, NOT FOR A NUMBER OF SECONDS. A flat wait is a bet
    // on block-parse time, and Bitcoin loses it. Measured on this venue
    // 2026-08-11: most RBTC blocks parse in 54-260ms and the occasional one
    // takes 1m 12.8s, and for the whole of that window every fee quote answers
    // `busy` ("waited 2000ms for the database transaction lock"). A 3s wait
    // then spends all four attempts inside that ONE lock and reports an
    // unpriceable venue that is, minutes later, perfectly healthy - which is
    // exactly how RBTC came to look permanently dead while LTC and DOGE ran.
    // The ORDER of mine / wait / re-probe is the part that was wrong, so it
    // lives in `settlePrice` where a unit test can drive it against a fake
    // venue. It cannot be pinned from here: the failure needs a Bitcoin block
    // that takes over a minute to parse, and that is not summonable on demand -
    // two live runs on 2026-08-11 both passed because the venue happened to be
    // quiet, which is precisely why this belongs beside the rest of the
    // arithmetic this file exists to keep testable.
    const { verdict: after } = await settlePrice({
        probe: probePrice,
        mineOne: () => minerRpc('generate_blocks', { count: 1 }).catch(() => {}),
        waitForTip: waitForIndexedTip,
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        attempts,
        busyReprobes: BUSY_REPROBES,
        busyReprobeMs: BUSY_REPROBE_MS,
    });
    // Zero written for planned rows means the venue's own oracle prices it (the writer
    // stood aside), so neither "seeded" nor the planned rows may be reported as written.
    const liveOracle = written === 0 && rows.length > 0;
    if (after.usable) {
        return {
            seeded: written > 0,
            rows: written,
            cleared,
            chainTime: state.chainTime,
            ...after,
        };
    }

    throw new Error(unusablePriceMessage({
        regtestCoin: REGTEST_COIN,
        reason: after.reason,
        seeded: written > 0,
        liveOracle,
        cleared,
        state: {
            chainTime: state.chainTime,
            tipIndex: state.tipIndex,
            wrote: liveOracle ? [] : rows.map((r) => `${r.coinPair}#${r.roundNumber}@${r.blockTimestamp}`),
            cleared,
            found: (state.rows || []).map((r) => `${r.coinPair}#${r.round}@${r.timestamp}`),
        },
    }));
}

/**
 * Funds `address` with `amountBtc` and waits until the encoder's
 * utxo-tracker view actually shows it.
 *
 * Mines a block explicitly rather than trusting the miner's timer: the
 * wallet selects only CONFIRMED utxos, so a spec that raced the next
 * scheduled block would fail intermittently on "no funds" - the worst
 * kind of e2e flake, because it looks like a wallet bug.
 */
export async function fundAddress(address, amountBtc = 1) {
    const fundingAmount = fundingAmountForCoin(amountBtc, REGTEST_COIN);
    const before = await countUtxos(address);
    await minerRpc('send_funds', { address, amount: fundingAmount });
    await minerRpc('generate_blocks', { count: 1 });

    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
        if ((await countUtxos(address)) > before) return;
        await new Promise((r) => setTimeout(r, 1_000));
    }
    throw new Error(`Funding ${address} with ${fundingAmount} BTC never appeared in the utxo-tracker view`);
}

/** Fund an address from the venue's quote for the exact native-fee action. */
export async function fundAddressForNativeFee(address, { action, params }) {
    const quote = await warmFeeQuote({ action, params, source: address });
    await fundAddress(address, fundingAmountForNativeFeeQuote(quote));
    return quote;
}

async function countUtxos(address) {
    const result = await encoderRpc('get_utxos', { address });
    return Array.isArray(result?.utxos) ? result.utxos.length : 0;
}

/**
 * Mines a block and waits for `txid` to show up as a confirmed UTXO on
 * `address`, returning it.
 *
 * This is the independent half of a broadcast assertion. "Broadcast
 * pending" is the wallet reporting on itself; this is the CHAIN
 * reporting that the money arrived, at the right address, for the right
 * amount, from the transaction the wallet claimed to have sent. A
 * signed-but-wrong transaction (bad output set, wrong amount) passes
 * the first check and fails this one.
 */
export async function waitForConfirmedUtxo(address, txid, timeoutMs = 90_000) {
    const deadline = Date.now() + timeoutMs;
    await minerRpc('generate_blocks', { count: 1 });

    while (Date.now() < deadline) {
        const result = await encoderRpc('get_utxos', { address });
        const match = (result?.utxos || []).find((u) => u.txid === txid || u.fullTxid === txid);
        if (match) return match;
        await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`Transaction ${txid} never confirmed to ${address}`);
}

/**
 * How fast a pre-flight response has to come back before the SDK's Tier-1
 * budget is safe. The budget itself is `DEFAULT_TIMEOUT_MS` (4000ms) in
 * `xchain-sdk/src/preflight/constants.js`; this is well under it so a
 * warm call cannot be marginal.
 */
const PREFLIGHT_WARM_MS = 750;

/**
 * Makes the indexer's dry-run for ONE exact action cheap, and returns its
 * verdict, so a spec can assert on the Tier-1 half without racing a budget.
 *
 * WHY THIS EXISTS. Tier 1 is the dry-run: the indexer runs the action
 * through the real handler in a rolled-back transaction. That is not a
 * lookup, it costs real work, and on this SHARED venue a COLD one measured
 * between 1.2s and 5.0s depending on what else was driving the stack. The
 * SDK abandons Tier 1 at 4000ms and degrades to the client tier by design
 * (spec §8.4), so the confirm panel renders a Tier-2-only report and the
 * dry-run finding the spec is asserting on simply is not there.
 *
 * That failure is worth spelling out because it reads as a wallet defect and
 * is not one: the verdict is right, the panel is right, the network was just
 * slow. `DRYRUN_UNAVAILABLE` is an `info` finding, and the panel tells it
 * apart from a clean verdict: it reads "Local checks only" with an explicit
 * unreached notice and carries `data-dryrun="unreached"`, so a spec that hits
 * the slow path FAILS loudly instead of asserting against a false pass.
 * Warming is the right move: a spec that waits and hopes is a coin flip on
 * this venue.
 *
 * The lever is that the indexer MEMOIZES the verdict per block height
 *, which is measurable: the same query costs seconds cold and ~10ms
 * warm. So this asks the endpoint for exactly what the wallet is about to ask
 * it - same action, same params, same source, same query shape as
 * `explorer.getPreflight` - until the answer comes back warm.
 *
 * It does NOT weaken what the spec proves. The wallet still composes the
 * action itself, still calls the endpoint itself, and still has to relay the
 * verdict to the panel; all this removes is the stopwatch. And it adds teeth
 * of its own: the returned verdict lets a spec assert the VENUE agrees with
 * its premise, so an unaffordable send that the indexer happens to consider
 * valid fails here, naming the venue, instead of failing later as a confusing
 * assertion about missing panel text.
 *
 * The memo is keyed by block height, so warm and use it in the same breath -
 * a block landing in between (this venue mines on demand AND on a timer)
 * puts the next call back on the cold path.
 *
 * @param {{action: string, params: string, source: string, feeMode?: 'xchain'|'native'}} query
 * @returns {Promise<object>} the endpoint's own response body
 */
export async function warmPreflight({ action, params, source, feeMode }, timeoutMs = 120_000) {
    // Built exactly as `explorer.getPreflight` builds it - a query that
    // differs from the wallet's is a different memo entry, which would warm
    // nothing and quietly restore the race this exists to remove.
    const q = new URLSearchParams();
    q.set('action', action);
    q.set('params', params);
    q.set('source', source);
    if (feeMode) q.set('feeMode', feeMode);
    const url = `${EXPLORER_URL}/${REGTEST_COIN}/api/preflight?${q.toString()}`;

    const deadline = Date.now() + timeoutMs;
    let last = null;
    let lastMs = null;
    while (Date.now() < deadline) {
        const started = Date.now();
        let body = null;
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
            body = await res.json();
        } catch {
            // The explorer blipping mid-block is transient; keep trying until
            // the budget runs out rather than reporting it as a slow dry-run.
            await new Promise((r) => setTimeout(r, 2_000));
            continue;
        }
        lastMs = Date.now() - started;
        last = body;
        if (lastMs <= PREFLIGHT_WARM_MS) return last;
        // Straight back round: the point of the second call is that it hits
        // the memo the first one populated.
    }
    throw new Error(
        `pre-flight for ${action} never answered within ${PREFLIGHT_WARM_MS}ms `
        + `(last ${lastMs}ms). The indexer dry-run is too slow for the SDK's 4000ms `
        + `Tier-1 budget on this venue, so the wallet would drop the verdict. `
        + `This is venue load, not a wallet defect - last response: ${JSON.stringify(last)}`);
}

/**
 * Reads a native-coin fee quote, retrying past the venue's cold-path stall.
 *
 * WHY THIS EXISTS, measured on the shared BTC regtest venue 2026-08-02.
 * `/api/feequote` intermittently answers `502 {"code":"UPSTREAM_ERROR"}`, and
 * the explorer logs `processFeeQuoteRequest error: timeout of 5000ms exceeded`
 * for each one. Twelve identical calls gave 10 valid / 2 failed, and the
 * latency split is the tell: most answer in ~25ms, some take exactly 5.01s,
 * and some cross the 5s line and 502.
 *
 * It is NOT the indexer. Timed from inside the container network, the
 * indexer's own `/api/v1/feequote` answers in 10-14ms, every time. The
 * explorer's `/status` is 8-11ms in the same window. The 5s belongs to an
 * intermittent stall on the explorer's fee-quote path, and
 * `XChainIndexerConnector` caps that hop at `INDEXER_API_TIMEOUT_MS || 5000`,
 * which is unset on this venue - so the timeout is the messenger, not the
 * cause. Root cause is; this helper is the test-side mitigation.
 *
 * The shape is deliberately `warmPreflight`'s, because the underlying venue
 * behaviour is the same one that helper already documents: the explorer
 * MEMOIZES these answers, so the first call pays the cold cost and the second
 * hits the memo. Reading a fee quote exactly once, cold, at the top of a spec
 * is the worst possible moment, and 22 regtest specs did precisely that with
 * no retry - which is why a suite failure here reads as "the venue cannot
 * price this action" and sends the next session hunting a price-seed problem
 * that is not there.
 *
 * @param {{ action: string, params: string, source?: string, feeOutputSats?: string }} q
 * @param {number} [timeoutMs]
 * @returns {Promise<any>} the parsed quote, once it comes back valid
 */
export async function warmFeeQuote({ action, params, source, feeOutputSats }, timeoutMs = 60_000) {
    const q = new URLSearchParams({ action });
    if (params !== undefined) q.set('params', params);
    if (source !== undefined) q.set('source', source);
    if (feeOutputSats !== undefined) q.set('feeOutputSats', String(feeOutputSats));
    const url = `${EXPLORER_URL}/${REGTEST_COIN}/api/feequote?${q.toString()}`;

    return readQuote(url, { action, timeoutMs });
}

/**
 * Sorts one fee-quote body into what the caller should do next.
 *
 * verdict: the chain answered. A string `status` is the venue's own word and
 *   `valid: true` is a priced quote. A refusal always carries a named status,
 *   so it lands here too and is returned, never retried.
 * retry: a transient the venue clears on its own (the explorer's indexer-hop
 *   `UPSTREAM_ERROR`, or a 5xx with no body worth reading).
 * unreadable: anything else, notably an error body with a `code` and no
 *   `status`. It is not a verdict and must never be read as a refusal.
 *
 * @param {any} body
 * @param {number} httpStatus
 * @returns {'verdict'|'retry'|'unreadable'}
 */
export function classifyQuote(body, httpStatus = 200) {
    if (body && typeof body === 'object') {
        if (body.valid === true || typeof body.status === 'string') return 'verdict';
        if (body.code === 'UPSTREAM_ERROR') return 'retry';
    }
    if (httpStatus >= 500) return 'retry';
    return 'unreadable';
}

const UNREADABLE_RE_ASKS = 3;

/**
 * Asks `url` until the quote classifies as a verdict. Transients are re-asked
 * until the deadline; an unreadable body is re-asked a few times and then
 * returned so the caller can see exactly what came back.
 *
 * @param {string} url
 * @param {{ action: string, timeoutMs: number, fetchImpl?: typeof fetch, pauseMs?: number }} opts
 */
export async function readQuote(url, { action, timeoutMs, fetchImpl = fetch, pauseMs = 1_000 }) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    let unreadable = 0;
    while (Date.now() < deadline) {
        let kind = 'retry';
        try {
            const res = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
            last = await res.json().catch(() => null);
            kind = classifyQuote(last, res.status);
        } catch {
            // Transport-level blip; same treatment as an UPSTREAM_ERROR.
        }
        if (kind === 'verdict') return last;
        if (kind === 'unreadable' && ++unreadable >= UNREADABLE_RE_ASKS) return last;
        await new Promise((r) => setTimeout(r, pauseMs));
    }
    throw new Error(
        `fee quote for ${action} never came back within ${timeoutMs}ms. Every attempt was a `
        + 'transient (the explorer 5s indexer-hop timeout or a transport error), so this is '
        + `venue state and not a wallet defect - last: ${JSON.stringify(last)}`,
    );
}

/**
 * Makes the next broadcast fail, with a chosen node reject reason.
 *
 * §8.6 scenarios 3 and 4 hinge on the wallet CLASSIFYING a post-sign
 * broadcast failure correctly: a transient one keeps the signed
 * transaction recoverable and queued, a permanent one marks it failed and
 * demands a re-compose. Getting a real node to produce each reason on
 * demand is not something a test can do reliably - a doomed transaction
 * needs its inputs spent out from under it by someone else - so the
 * reject string is injected at the encoder's `broadcast_tx` boundary
 * instead.
 *
 * What is simulated is only the node's ANSWER. Everything before it is
 * real: a real compose, a real tamper check, a real signature over the
 * real PSBT, and the wallet's real classification path. The strings used
 * are the node's own (`bad-txns-inputs-missingorspent`, ECONNREFUSED).
 *
 * Only `broadcast_tx` is intercepted - `create_tx` and `get_utxos` share
 * this endpoint and must keep working, or the send would never get far
 * enough to broadcast at all.
 */
export async function failBroadcast(page, kind) {
    const reason = kind === 'permanent'
        ? 'bad-txns-inputs-missingorspent'
        : 'connect ECONNREFUSED 127.0.0.1:3023';

    await page.route(`${ENCODER_URL}/**`, async (route) => {
        const body = route.request().postData() || '';
        if (!body.includes('"broadcast_tx"')) return route.continue();
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                error: { code: -32010, message: reason, data: { reason } },
            }),
        });
    });
}

/**
 * Asserts the chain recorded NO XChain action for `txid`.
 *
 * A plain native-coin payment must be an ordinary payment. It used
 * to carry a `SEND|0|BTC|...` OP_RETURN that the indexer could only ever
 * record as `invalid: TICK (unknown)`, so "did an action get written?" is
 * the question that actually distinguishes the fix from the bug - a
 * spec that only checked the money arrived passed happily either way.
 */
export async function assertNoActionRecorded(txid) {
    const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/actions?limit=200`, {
        signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json();
    const rows = Array.isArray(body?.data) ? body.data : [];
    // An empty list would make this assertion vacuous - it would "pass" on a
    // dead explorer just as readily as on a correct payment.
    expect(rows.length, 'explorer returned no actions at all; cannot conclude anything').toBeGreaterThan(0);
    const match = rows.find((r) => r.tx_hash === txid);
    expect(match, `an XChain action was recorded for a plain payment: ${JSON.stringify(match)}`)
        .toBeUndefined();
}

/**
 * Waits for the chain's own verdict on the action carried by `txid`, and
 * asserts it is `valid`.
 *
 * The counterpart of `assertNoActionRecorded`, and the independent half of
 * any token-action assertion: "Broadcast pending" is the wallet reporting on
 * itself, and even a confirmed transaction says nothing about whether the
 * indexer ACCEPTED the action inside it. An action the handler rejects is
 * recorded with a non-`valid` status and the money simply does not move - a
 * spec that stopped at the txid would pass on that.
 *
 * Mines while it waits: the indexer only records an action once its block
 * lands, and the regtest miner's own timer is too slow to wait out.
 *
 * The default budget is deliberately generous. Mining is instant but INDEXING
 * is not, and on a busy shared venue the indexer can run minutes behind the
 * chain tip - at which point "no action recorded" means "not indexed yet", not
 * "the wallet sent something wrong". A 120s budget failed exactly that way
 * while the action in question was sitting on chain, so the timeout message
 * now reports the lag rather than leaving the next reader to guess.
 */
export async function waitForValidAction(txid, timeoutMs = INDEX_WAIT_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    const reportProgress = createIndexWaitProgress(`action ${txid}`);
    while (Date.now() < deadline) {
        // `nudgeChain`, never a bare `generate_blocks`: this loop ran for up to
        // five minutes mining on EVERY pass, which is the exact hazard
        // `nudgeChain` was written for. Blocks only ever ADVANCE state; they
        // cannot make an already-mined action index faster, so mining at a
        // decoder that is already behind just puts it further behind.
        await nudgeChain();
        // limit=100 because that is the explorer's REAL page cap: it silently
        // clamps anything larger, so asking for 200 bought imaginary headroom.
        // The list is newest-first, so one page is ample for an action just
        // broadcast - the risk here was never page depth, it was lag.
        const list = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/actions?limit=100`, {
            signal: AbortSignal.timeout(15_000),
        }).then((r) => r.json()).catch(() => null);
        const row = (list?.data || []).find((r) => r.tx_hash === txid);
        if (row) {
            const detail = await fetch(
                `${EXPLORER_URL}/${REGTEST_COIN}/api/action/${row.action_index}`,
                { signal: AbortSignal.timeout(15_000) },
            ).then((r) => r.json());
            // Assert on the status rather than merely on presence: `invalid:
            // insufficient funds` is also "an action was recorded".
            for (const status of actionStatuses(detail)) {
                expect(status, `chain rejected the action for ${txid}`).toBe('valid');
            }
            return detail;
        }
        await reportProgress();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    const status = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/status`, {
        signal: AbortSignal.timeout(10_000),
    }).then((r) => r.json()).catch(() => null);
    throw new Error(
        `No XChain action recorded for ${txid} within ${Math.round(timeoutMs / 1000)}s. `
        + `Chain tip ${status?.chain_tip?.[REGTEST_COIN]}, indexer lag `
        + `${status?.chain_lag_blocks?.[REGTEST_COIN]}, decoder lag `
        + `${status?.decoder_lag_blocks?.[REGTEST_COIN]}. A non-zero lag means the `
        + `venue is behind, not that the wallet sent something wrong.`,
    );
}

/**
 * Every action the explorer recorded under `txid`, oldest first, as full
 * details, WITHOUT asserting any of them valid.
 *
 * A BATCH indexes as its parent row plus one row per leg, all under the one
 * tx hash, and the actions list is newest-first, so `waitForValidAction`
 * (which takes the first match) hands back the LAST leg, not the BATCH. A
 * gated publish is BATCH(FILE, MESSAGE) and a guarded gated send is
 * BATCH(SEND, MESSAGE), so asserting "this was a FILE" or "this was a BATCH"
 * on that one row fails on a perfectly good transaction. Callers read every
 * row here and assert on the one they mean; `actionStatuses` gives each
 * row's verdicts.
 *
 * Retries a refused read until the deadline: the shared explorer answers an
 * occasional DB_ERROR under load that clears on the next request.
 *
 * @param {string} txid
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<object[]>}
 */
export async function txActions(txid, { timeoutMs = INDEX_WAIT_TIMEOUT_MS } = {}) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;
    const reportProgress = createIndexWaitProgress(`actions for transaction ${txid}`);
    while (Date.now() < deadline) {
        try {
            const list = await explorerJson('actions?limit=100');
            const rows = (list?.data || [])
                .filter((r) => r.tx_hash === txid)
                .sort((a, b) => Number(a.action_index) - Number(b.action_index));
            if (rows.length > 0) {
                const details = [];
                for (const row of rows) details.push(await explorerJson(`action/${row.action_index}`));
                return details;
            }
        } catch (err) {
            lastError = err;
        }
        await nudgeChain();
        await reportProgress();
        await new Promise((r) => setTimeout(r, 2_000));
    }
    throw new Error(`No XChain action recorded for ${txid} within ${Math.round(timeoutMs / 1000)}s`
        + (lastError ? ` (last read: ${lastError.message})` : ''));
}

/**
 * Every status an action detail exposes, across both shapes the explorer
 * uses.
 *
 * Single-leg actions (DISPENSER, ISSUE, ...) carry one top-level `status`.
 * A SEND does not: its verdict lives per transfer leg in `sends[]`, because
 * one action can move several ticks and the handler judges each. Asking only
 * for `detail.status` on a SEND reads `undefined`, which is why this throws
 * on finding nothing rather than returning an empty list - a caller looping
 * over zero statuses asserts nothing and passes.
 */
export function actionStatuses(detail) {
    const statuses = [];
    if (typeof detail.status === 'string') statuses.push(detail.status);
    for (const leg of Array.isArray(detail.sends) ? detail.sends : []) {
        if (typeof leg.status === 'string') statuses.push(leg.status);
    }
    if (statuses.length === 0) {
        throw new Error(
            `action ${detail.action_index} (${detail.action}) exposed no status; `
            + `keys: ${Object.keys(detail).join(',')}`,
        );
    }
    return statuses;
}

/**
 * Points one of a form's chain pickers at the chain this run drives.
 *
 * NO EARLY RETURN ON BITCOIN, whatever the belief that every form already
 * defaults to it. One form does not: `ComposeMessage` deliberately prefers a
 * DOGECOIN address for its Delivery network picker, because a MESSAGE pays a
 * native miner fee and DOGE is the cheapest supported chain. So on a Bitcoin
 * run the early return left a messaging spec driving Dogecoin while the fixture
 * read Bitcoin's explorer, encoder and miner - a wrong-chain run that reported
 * itself green, which is the exact failure the assertion at the bottom of this
 * function exists to prevent. Any form MAY default to a chain that is not this
 * run's, so the picker is now read on every chain and corrected when it
 * disagrees; the early return is gone rather than widened, because a second
 * form with its own preference would silently reopen the same hole.
 *
 * `field` is the picker's own visible label, and it is REQUIRED to be specific
 * because several screens carry more than one: a form's is "Network", the
 * add-address modal's is "Coin", a cross-chain swap has "Give network" and "Get
 * network". Addressing them by accessible name is possible at all because
 * ChainPicker now puts its label in that name; before that fix every picker on
 * a screen answered to the same query, which is a defect for a screen reader
 * user and was a coin flip for this helper.
 *
 * @param {import('@playwright/test').Page | import('@playwright/test').Locator} scope
 * @param {string} [field]  the picker's visible label
 */
export async function selectVenueChain(scope, field = 'Network') {
    const trigger = scope.getByRole('button', { name: new RegExp(`^${field}:`) }).first();
    await revealChainPicker(scope, trigger, field);
    if (!((await trigger.getAttribute('aria-label')) || '').includes(REGTEST_CHAIN_LABEL)) {
        await trigger.click();
        await trigger.page().getByRole('dialog', { name: field })
            .getByRole('button', { name: new RegExp(`^Select ${REGTEST_CHAIN_LABEL}\\b`) })
            .first().click();
        // Assert the switch took: the picker closes on click whether or not the
        // row was the one intended, so an unasserted click is a silent
        // wrong-chain run - the exact failure this helper exists to prevent.
        await expect(trigger).toHaveAttribute('aria-label', new RegExp(REGTEST_CHAIN_LABEL),
            { timeout: 15_000 });
    }
    await expectVenueSourceAddress(scope, field);
}

/**
 * Points a LIST page's Network filter at the chain this run drives.
 *
 * List pages (Prediction markets, Contracts, Dispensers) keep their Network
 * field in the title bar's filter menu, outside `main` and closed until its
 * button is pressed, so `selectVenueChain(main)` finds nothing there. The menu
 * button and its panel share one name ("Filter prediction markets"). The panel
 * stays open under the full-screen network list, and is closed again here so
 * the list below it takes clicks.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} filterLabel  the filter menu's accessible name
 * @param {string} [field]  the Network field's visible label
 */
export async function selectListNetwork(page, filterLabel, field = 'Network') {
    const panel = await openListFilter(page, filterLabel);
    await selectVenueChain(panel, field);
    await closeListFilter(page, filterLabel);
}

/**
 * Opens a list page's title-bar filter menu and returns its panel.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} filterLabel  the filter menu's accessible name
 * @returns {Promise<import('@playwright/test').Locator>}
 */
export async function openListFilter(page, filterLabel) {
    const button = page.getByRole('button', { name: filterLabel, exact: true });
    const panel = page.getByRole('dialog', { name: filterLabel, exact: true });
    await expect(button, `the page has no "${filterLabel}" menu`).toBeVisible({ timeout: 30_000 });
    if (!(await panel.isVisible())) await button.click();
    await expect(panel, `"${filterLabel}" did not open`).toBeVisible({ timeout: 15_000 });
    return panel;
}

/**
 * Closes a list page's filter menu if it is still open (a pick in a portaled
 * select can close it already), so the list below takes clicks.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} filterLabel  the filter menu's accessible name
 */
export async function closeListFilter(page, filterLabel) {
    const panel = page.getByRole('dialog', { name: filterLabel, exact: true });
    if (await panel.isVisible()) {
        await page.getByRole('button', { name: filterLabel, exact: true }).click();
    }
    await expect(panel, `"${filterLabel}" did not close`).toBeHidden({ timeout: 15_000 });
}

/**
 * Narrows My Tokens to `query`. Its search sits in the title bar's "Filter
 * tokens" menu, outside `main`; the query stays applied once the menu closes.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} query  a ticker or description text
 */
export async function searchMyTokens(page, query) {
    const panel = await openListFilter(page, 'Filter tokens');
    const search = panel.getByLabel('Search your tokens by ticker or description', { exact: true });
    await expect(search, 'My Tokens never rendered its search field').toBeVisible({ timeout: 30_000 });
    await search.fill(query);
    await closeListFilter(page, 'Filter tokens');
}

/** The accessible name History's title-bar filter menu and its panel share. */
export const HISTORY_FILTERS = 'History filters';

/**
 * Opens History's title-bar filter menu and returns its panel, which holds
 * the search box, the date window and the Grouping mode control. The menu
 * sits outside `main`; a click inside the panel leaves it open.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<import('@playwright/test').Locator>}
 */
export async function openHistoryFilters(page) {
    await expect(page.getByRole('button', { name: HISTORY_FILTERS, exact: true }),
        'History did not render its filter menu').toBeVisible({ timeout: 60_000 });
    const panel = await openListFilter(page, HISTORY_FILTERS);
    await expect(fieldByLabel(panel, 'Search history'), 'History did not render its filter bar')
        .toBeVisible({ timeout: 30_000 });
    return panel;
}

/**
 * Closes History's filter menu so the list below it takes clicks. The search,
 * date window and grouping stay applied.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function closeHistoryFilters(page) {
    await closeListFilter(page, HISTORY_FILTERS);
}

/**
 * Narrows History to `query` through the filter menu's search box, then
 * closes the menu. An empty query clears the search.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} query  a txid, action, address, token or memo text
 */
export async function searchHistory(page, query) {
    const panel = await openHistoryFilters(page);
    await fieldByLabel(panel, 'Search history').fill(query);
    await closeHistoryFilters(page);
}

/**
 * Sets History's date window through the filter menu, then closes it.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} from  ISO date (YYYY-MM-DD)
 * @param {string} to    ISO date (YYYY-MM-DD)
 */
export async function setHistoryDateWindow(page, from, to) {
    const panel = await openHistoryFilters(page);
    await fieldByLabel(panel, 'From date').fill(from);
    await fieldByLabel(panel, 'To date').fill(to);
    await closeHistoryFilters(page);
}

/** History's list-and-detail split box (PanelSplit's `data-list-detail`). */
function historySplit(page) {
    return page.locator('[data-list-detail="two-panel"]');
}

/**
 * Opens a History row's action detail and returns where it drew.
 *
 * History draws a list-and-detail split (`data-list-detail="two-panel"`, the
 * detail in a region named "Action details") while its content is at least
 * LIST_DETAIL_MIN_WIDTH wide, and routes to a standalone ActionDetail page
 * below that. `pane` is the detail region in the split and `main` on the
 * standalone page. `title` holds the detail's "<Action> #<index>" title in
 * either layout: the split names it in a screen-reader h2 at the top of the
 * pane (ActionDetailView's embedded frame), the standalone page in its header.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} row  one `[data-history-key]` row
 * @returns {Promise<{ split: boolean, pane: import('@playwright/test').Locator, title: import('@playwright/test').Locator }>}
 */
export async function openHistoryDetail(page, row) {
    await row.getByRole('button').first().click();
    await expect(page.getByRole('region', { name: 'Transaction details' }),
        'the History row opened no action detail').toBeVisible({ timeout: 30_000 });
    const split = await historySplit(page).isVisible();
    if (split) {
        const pane = historySplit(page).getByRole('region', { name: 'Action details', exact: true });
        return { split, pane, title: pane.getByRole('heading', { level: 2 }).first() };
    }
    return {
        split,
        pane: page.getByRole('main'),
        title: page.getByRole('banner').filter({ has: page.getByRole('heading', { level: 1 }) }).first(),
    };
}

/**
 * Returns from a History action detail to the list. The split keeps the list
 * on screen beside the detail, with its filters applied, so there is nothing
 * to leave; the standalone page goes back through "Back to history", and
 * History re-mounts with its default date window.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function backToHistoryList(page) {
    if (await historySplit(page).isVisible()) return;
    await page.getByRole('button', { name: 'Back to history', exact: true }).click();
}

/**
 * Sets one of a list page's filter-menu selects (Status, Sort) to `option`.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} filterLabel  the filter menu's accessible name
 * @param {string} select  the select's label, e.g. "Status"
 * @param {string} option  the option's visible text, e.g. "All markets"
 */
export async function selectListFilterOption(page, filterLabel, select, option) {
    const panel = await openListFilter(page, filterLabel);
    await panel.getByRole('combobox', { name: select }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await closeListFilter(page, filterLabel);
}

/**
 * Puts the open form's protocol fee on the coin lane.
 *
 * Bitcoin offers two lanes and defaults to XCHAIN, so a spec that measures the
 * fee as a coin output (the confirm screen's native line, the payer's coin
 * delta) turns on the form's "Pay protocol fee in BTC instead of XCHAIN"
 * switch. Litecoin and Dogecoin have no XCHAIN lane and render a statement in
 * its place, so there is nothing to turn on.
 *
 * @param {import('@playwright/test').Page | import('@playwright/test').Locator} scope
 */
export async function payProtocolFeeInCoin(scope) {
    if (REGTEST_COIN !== 'RBTC') return;
    const toggle = scope.getByRole('switch', { name: /^Pay protocol fee in \S+$/ });
    // The switch lives in the Fees section, which starts closed.
    if (!(await toggle.isVisible().catch(() => false))) {
        const header = scope.getByRole('button', { name: /^Speed and Fees\b/ }).first();
        if ((await header.count()) > 0 && (await header.getAttribute('aria-expanded')) !== 'true') {
            await header.click();
        }
    }
    await expect(toggle, 'the form offers no switch to pay its protocol fee in the coin')
        .toBeVisible({ timeout: 30_000 });
    if (!(await toggle.isChecked())) await toggle.click();
    await expect(toggle).toBeChecked({ timeout: 15_000 });
}

/**
 * Opens a form's From section, points its Network picker at this run's chain
 * and returns the From address field.
 *
 * Both controls sit in the From section, closed until opened.
 *
 * @param {import('@playwright/test').Locator | import('@playwright/test').Page} main  the open form
 * @param {string} [field]  the picker's visible label, "Network" by default
 * @returns {Promise<import('@playwright/test').Locator>}
 */
export async function selectFormNetwork(main, field = 'Network') {
    await openFromSection(main);
    await selectVenueChain(main, field);
    return main.getByLabel(FROM_ADDRESS_LABEL);
}

/**
 * Opens a form's From section, points its network at this run's chain and
 * returns the address the form signs with.
 *
 * The signer resolves in an effect that re-runs when the chain changes, so it
 * is polled rather than read once: a read straight after picking the network
 * catches the render before it and returns an empty string.
 *
 * @param {import('@playwright/test').Locator | import('@playwright/test').Page} main  the open form
 * @returns {Promise<string>}
 */
export async function readFromAddress(main) {
    const field = await selectFormNetwork(main);
    await expect.poll(async () => field.inputValue().catch(() => ''),
        { timeout: 30_000, message: 'the form names no signing address' })
        .toMatch(REGTEST_ADDRESS_RE);
    return field.inputValue();
}

/**
 * Fills a plain (no template) Issue Token form and presses Issue Token.
 *
 * Fills the ticker and the Max supply field, optionally puts the protocol fee
 * on the coin lane (its switch sits in the Fees section, which this
 * opens), and clicks the Issue Token button. It does not wait for the
 * confirmation screen: callers assert that outcome themselves, because a
 * refused submission stays on the form with an alert.
 *
 * @param {import('@playwright/test').Locator} main  the open Issue Token form
 * @param {{ ticker: string, supply: string | number, description?: string,
 *   feeInCoin?: boolean, password?: string }} opts
 * `description` opens the Description section and fills Token description;
 * `password` is typed into the form's Password field when one is showing.
 */
export async function issuePlainToken(main, { ticker, supply, description, feeInCoin = false, password }) {
    await main.getByLabel('Ticker', { exact: true }).fill(ticker);
    // fieldByLabel: the lock switch beside the field is also labelled Max supply.
    await fieldByLabel(main, 'Max supply').fill(String(supply));
    if (description !== undefined) {
        await openIssueSection(main, 'Description');
        await main.getByLabel('Token description', { exact: true }).fill(description);
    }
    if (feeInCoin) {
        await openIssueSection(main, 'Speed and Fees');
        await payProtocolFeeInCoin(main);
    }
    if (password !== undefined) {
        const field = main.getByLabel('Password', { exact: true });
        if (await field.count() > 0 && await field.isVisible()) await field.fill(password);
    }
    await main.getByRole('button', { name: 'Issue Token', exact: true }).click();
}

/** The Issue Token specs' name for {@link readFromAddress}. */
export const readIssueSource = readFromAddress;

/**
 * Fails when a form's From address is not this venue's regtest shape.
 *
 * The chain picker names a chain by display name only (`hideNetworkKind`), so
 * "Bitcoin" reads the same on mainnet and regtest and the trigger's label
 * cannot prove which one the form is on. The From address can: a mainnet
 * Bitcoin address never starts `bcrt1`, `m`, `n` or `2`. Checked only where
 * the form shows From as a text field; a form without one keeps the label
 * check above as its only guard.
 */
async function expectVenueSourceAddress(scope, field) {
    const from = scope.getByLabel(FROM_ADDRESS_LABEL);
    if (await from.count() !== 1) return;
    const tag = await from.evaluate((el) => el.tagName, undefined, { timeout: 5_000 }).catch(() => '');
    if (tag !== 'INPUT') return;
    await expect(from, `the "${field}" picker reads ${REGTEST_CHAIN_LABEL}, but the form's From `
        + `address is not a ${REGTEST_CHAIN_LABEL} regtest address, so the form is on another network`)
        .toHaveValue(REGTEST_ADDRESS_RE, { timeout: 15_000 });
}

/**
 * Puts the SEND screen on this run's chain by choosing its asset.
 *
 * Send has no chain picker. The asset IS the chain selection, and the control
 * is the Asset field, named `Asset: <tick> on <chain>` (TokenField), so a
 * native coin reads "Asset: BTC on Bitcoin". Clicking it NAVIGATES to the send picker screen
 * (`TokenPicker` with `purpose="send"`), which holds no `role="option"`
 * element, so `selectVenueChain` cannot drive it.
 *
 * Selection is by `data-balance-key`, which `BalanceList` writes as
 * `${chainId}:${tick}`, rather than by the row's "Select XCHAIN on Bitcoin"
 * label: every chain lists XCHAIN, and the key is the one per-row
 * discriminator that never repeats.
 *
 * The chain is confirmed from the form's From address, not from the hero's
 * name: "Bitcoin" reads the same on mainnet and regtest, and only the address
 * shape tells them apart.
 *
 * An unfunded wallet gets no form at all on Send ("Nothing to send yet"), so
 * that screen is reported as such instead of as a missing button.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} [tick]  asset to select; defaults to this chain's native coin
 */
export async function selectVenueSendAsset(page, tick = REGTEST_TICKER) {
    const main = page.getByRole('main');
    const trigger = main.getByRole('button', { name: /^Asset: / }).first();
    const empty = main.getByRole('heading', { name: 'Nothing to send yet' });
    await expect(trigger.or(empty).first(), 'Send rendered neither its form nor its empty state')
        .toBeVisible({ timeout: 30_000 });
    if (await empty.isVisible()) {
        throw new Error(`Send shows "Nothing to send yet": the wallet holds nothing it can see on this `
            + `network, so there is no asset to pick. Fund the address and reload before choosing ${tick}.`);
    }

    // Send's asset picker lists only the form's current Network's assets, so
    // the Network (in the From section) is put on the venue chain first.
    await selectVenueChain(main);

    const native = tick === REGTEST_TICKER;
    // Send's From address sits in the closed From section ("Bitcoin,
    // bcrt1q..." in its summary), labelled "From address", so the section is
    // opened before the field is read.
    const from = main.getByLabel(FROM_ADDRESS_LABEL);
    const onVenueChain = async () => {
        await openFromSection(main).catch(() => {});
        return REGTEST_ADDRESS_RE.test((await from.inputValue({ timeout: 5_000 }).catch(() => '')) || '');
    };
    // Already showing this asset on the venue chain: nothing to do. Re-opening
    // the picker for an asset the form already holds races the re-render
    // behind it, and the row detaches mid-click.
    // A token's hero name is the picked row's display name, which need not be
    // the bare tick, so a token is matched as a whole word inside it.
    const shows = new RegExp(`^Asset: ${tick.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} on `, native ? '' : 'i');
    const selected = (await trigger.getAttribute('aria-label')) || '';
    if (shows.test(selected) && await onVenueChain()) return;

    // The picker lists every chain's assets together, so filter first: the row
    // wanted may otherwise be far down a list this venue keeps growing. The
    // search sits behind the picker's Filter button, which searchTokenPicker opens.
    const row = page.locator(`[data-balance-key="${REGTEST_CHAIN_ID}:${tick}"]`).first();
    const incomplete = page.getByRole('heading', { name: 'Incomplete balance data', exact: true });
    // The picker reads balances once when it opens. The shared explorer
    // answers a burst over its per-minute budget with HTTP 429 and a
    // Retry-After of seconds, and that one read then shows "Incomplete balance
    // data" with no row and no retry of its own. Reopening the picker after
    // the window is a fresh read; a picker that stays incomplete across three
    // reads, or that completes without the row, still fails below.
    for (let attempt = 1; ; attempt += 1) {
        await trigger.click();
        await searchTokenPicker(page, tick);
        await row.or(incomplete).first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
        if (attempt >= 3 || await row.isVisible() || !(await incomplete.isVisible())) break;
        await page.waitForTimeout(5_000);
        await gotoSection(page, 'Home');
        await gotoSection(page, 'Send');
        await expect(trigger, 'Send did not return to its form after reopening it')
            .toBeVisible({ timeout: 30_000 });
    }

    expect(await row.isVisible() || !(await incomplete.isVisible()),
        `the asset picker could not read this wallet's balances on three opens, so it cannot list ${tick}. `
        + 'Venue state (the explorer is rate-limiting or failing balance reads), not a wallet defect')
        .toBe(true);
    await expect(row, `the asset picker lists no ${tick} on ${REGTEST_CHAIN_LABEL}. A wallet carries `
        + 'one address per chain from creation, so this usually means the venue chain is not the one '
        + 'the wallet was created against')
        .toBeVisible({ timeout: 30_000 });
    // On a narrow screen the open filter panel floats over the results, so close it.
    const filter = page.getByRole('button', { name: 'Filter coins and tokens', exact: true });
    if (await filter.getAttribute('aria-expanded') === 'true') await filter.click();
    await row.getByRole('button', { name: /^Select / }).first().click();

    // Assert the selection took. The picker closes on click either way, so an
    // unasserted click is a silent wrong-chain run.
    const hero = main.getByRole('button', { name: /^Asset: / }).first();
    await expect(hero, 'the picker closed without putting an asset on the Send form')
        .toBeVisible({ timeout: 15_000 });
    await expect(hero, `the Send form is not showing ${tick} after picking it`)
        .toHaveAttribute('aria-label', shows, { timeout: 15_000 });
    await openFromSection(main);
    await expect(from, `the Send form's From address is not a ${REGTEST_CHAIN_LABEL} regtest address `
        + `after picking ${tick}, so the form is on another chain`)
        .toHaveValue(REGTEST_ADDRESS_RE, { timeout: 15_000 });
}

/**
 * Opens Dispensers on its My Dispensers view, the owner's own list.
 *
 * With a market token picked the page opens on All, which lists other
 * addresses' dispensers for that token, so the owned list is chosen
 * explicitly. Its rows are labelled "Open <TICK> dispenser #<index>".
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<import('@playwright/test').Locator>} the page's main region
 */
export async function openMyDispensers(page) {
    await openPaletteCommand(page, 'Dispensers');
    const views = page.getByRole('radiogroup', { name: 'Dispenser views' });
    const mine = views.getByRole('radio', { name: 'My Dispensers', exact: true });
    await expect(mine, 'Dispensers offers no My Dispensers view').toBeVisible({ timeout: 30_000 });
    if (!(await mine.isChecked())) await mine.click();
    await expect(mine).toBeChecked();
    return page.getByRole('main');
}

/**
 * The viewport width openDispenserForBuy narrows to. Dispensers keeps a picked
 * dispenser in its list's side panel while the content is at least
 * LIST_DETAIL_MIN_WIDTH (720) wide, and opens the dispenser page below that.
 */
export const DISPENSER_PAGE_VIEWPORT_WIDTH = 600;

/**
 * Opens a dispenser this wallet does not own on its full page, opens the Buy
 * page from its Buy action row, and runs `check` there.
 *
 * A buyer reaches it from All actions, Browse dispensers. The Dispenser
 * Explorer's search sits in its title bar's "Filter dispensers" menu and runs
 * on Enter; a seller address searches the seller lane, which matches the
 * dispenser's source or its own address, so a seller made fresh for the run
 * keeps the results to this run's dispensers. A card is named
 * "<give> <TICK> for <price>, <network>".
 *
 * On a wide screen a picked card opens in the list's side panel, which has no
 * pay-here panel ("Pay to buy"), no payment-token balance (`buy-balance`) and
 * no dispenser number, and offers no link to the page. So the viewport is
 * narrowed below the split once the Explorer opens, and put back once
 * `check` settles, whether or not it passes. The page opens on Actions (G102)
 * under its hero, which names "Dispenser #<index>"; the hero closes once Buy
 * opens, so the index is read first.
 *
 * @template T
 * @param {import('@playwright/test').Page} page
 * @param {{ seller: string, tick: string, index?: string | number, what?: string, timeoutMs?: number }} opts
 *   `seller` is typed into the search; `tick` is the token the dispenser gives;
 *   `index`, when given, must be the opened dispenser's number
 * @param {(main: import('@playwright/test').Locator) => Promise<T>} check  runs with the Buy page open
 * @returns {Promise<T>}
 */
export async function openDispenserForBuy(page, { seller, tick, index, what, timeoutMs = 60_000 }, check) {
    const name = what || (index != null ? `dispenser #${index}` : `the ${tick} dispenser`);
    await openPaletteCommand(page, 'All actions');
    await page.getByRole('main').getByText('Browse dispensers', { exact: true }).first().click();
    const main = page.getByRole('main');

    // Narrowed before the search, so a re-layout cannot drop typed results.
    const viewport = page.viewportSize();
    const narrow = Boolean(viewport) && viewport.width > DISPENSER_PAGE_VIEWPORT_WIDTH;
    if (narrow) await page.setViewportSize({ width: DISPENSER_PAGE_VIEWPORT_WIDTH, height: viewport.height });
    try {
        // Enter runs the search and leaves the menu open over the results.
        const filters = await openListFilter(page, 'Filter dispensers');
        const search = filters.getByLabel('Search a token or seller address', { exact: true });
        await expect(search, 'the Dispenser Explorer offers no search').toBeVisible({ timeout: 30_000 });
        await search.fill(seller);
        await search.press('Enter');
        await closeListFilter(page, 'Filter dispensers');

        const tickPattern = String(tick).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const card = main.getByRole('button', { name: new RegExp(`^\\S+ ${tickPattern} for `) }).first();
        await expect(card, `${name} is on chain but a buyer searching its seller's address cannot find it`)
            .toBeVisible({ timeout: timeoutMs });
        await card.click();
        if (index != null) {
            await expect(main, `the card opened a different dispenser from ${name}`)
                .toContainText(new RegExp(`Dispenser #${index}(?!\\d)`), { timeout: 30_000 });
        }
        await main.getByTestId('dispenser-buy-row').click({ timeout: 30_000 });
        return await check(main);
    } finally {
        if (narrow) await page.setViewportSize(viewport);
    }
}

/**
 * Opens a dispenser this wallet does not own in the Dispenser Explorer's side
 * panel at the configured desktop width, and runs `check` on that panel.
 *
 * The desktop twin of openDispenserForBuy, which narrows to the full page.
 * The Explorer's card opens the dispenser route, which DispensersList draws
 * as a list-and-detail split (`data-list-detail="two-panel"`, PanelSplit's
 * ListDetailSplit) while the content is at least LIST_DETAIL_MIN_WIDTH (720)
 * wide; its detail region is named "<TICK> dispenser #<index>" or
 * "Dispenser #<index>" (DispensersList's `detailLabel`). The split is
 * required, so a run too narrow for it fails here rather than quietly reading
 * the full page, and the panel is found by the dispenser's number when
 * `index` is given. The viewport is never changed.
 *
 * @template T
 * @param {import('@playwright/test').Page} page
 * @param {{ seller: string, tick: string, index?: string | number, what?: string, timeoutMs?: number }} opts
 *   `seller` is typed into the search; `tick` is the token the dispenser gives;
 *   `index`, when given, must be the number the opened panel names
 * @param {(panel: import('@playwright/test').Locator) => Promise<T>} check  runs on the side panel region
 * @returns {Promise<T>}
 */
export async function openDispenserPanel(page, { seller, tick, index, what, timeoutMs = 60_000 }, check) {
    const name = what || (index != null ? `dispenser #${index}` : `the ${tick} dispenser`);
    await openPaletteCommand(page, 'All actions');
    await page.getByRole('main').getByText('Browse dispensers', { exact: true }).first().click();
    const main = page.getByRole('main');

    // Enter runs the search and leaves the menu open over the results.
    const filters = await openListFilter(page, 'Filter dispensers');
    const search = filters.getByLabel('Search a token or seller address', { exact: true });
    await expect(search, 'the Dispenser Explorer offers no search').toBeVisible({ timeout: 30_000 });
    await search.fill(seller);
    await search.press('Enter');
    await closeListFilter(page, 'Filter dispensers');

    const tickPattern = String(tick).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const card = main.getByRole('button', { name: new RegExp(`^\\S+ ${tickPattern} for `) }).first();
    await expect(card, `${name} is on chain but a buyer searching its seller's address cannot find it`)
        .toBeVisible({ timeout: timeoutMs });
    await card.click();

    const split = page.locator('[data-list-detail="two-panel"]');
    const width = page.viewportSize()?.width;
    await expect(split, `${name} opened with no list-and-detail split at ${width}px, so there is no side panel to read`)
        .toBeVisible({ timeout: 30_000 });
    const panelName = index != null
        ? new RegExp(`dispenser #${index}$`, 'i')
        : /dispenser #\d+$/i;
    const panel = split.getByRole('region', { name: panelName });
    await expect(panel, `${name} did not open in the Dispensers side panel`).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByTestId('embedded-dispenser-detail'),
        `the side panel does not show ${name} in its buyer layout`)
        .toBeVisible({ timeout: 30_000 });
    return check(panel);
}

/**
 * Reads the dispenser payment address a "Pay to buy" block prints on its
 * "Send to" row, on the full page or in the side panel.
 *
 * @param {import('@playwright/test').Locator} scope  a locator holding one Pay to buy block
 * @returns {Promise<string>}
 */
export async function readPayToBuySendTo(scope) {
    const block = scope.getByRole('region', { name: 'Pay to buy', exact: true });
    const sendTo = block.locator('dt', { hasText: /^Send to$/ })
        .locator('xpath=following-sibling::dd[1]').locator('code');
    await expect(sendTo, 'the Pay to buy block names no Send to address').toBeVisible({ timeout: 30_000 });
    return (await sendTo.innerText()).trim();
}

/**
 * Puts the Create dispenser form's dispenser on its own Source address, and
 * returns that address.
 *
 * The form opens a dispenser on a freshly derived address by default. Picking
 * the Source itself in the Dispenser address picker selects the form's
 * 'current' mode instead (GET_ADDRESS omitted, so the protocol opens it on
 * SOURCE), which is what a spec that pays or lists a dispenser by its owner's
 * address needs. The Dispenser address field then reads the Source, and that
 * is asserted: a different row would land as a reused address and the spec
 * would pay an address no dispenser watches.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string>} the Source address the dispenser opens on
 */
export async function selectDispenserOnSource(page) {
    const main = page.getByRole('main');
    // The source is the From section's "From address"; the dispenser address
    // and its picker sit in the closed "Dispenser Terms" section.
    await expect(main.getByRole('button', { name: /^From\b/ }).first(),
        'the Create dispenser form has no From section').toBeVisible({ timeout: 30_000 });
    const sourceField = await openFromAddress(main);
    await expect(sourceField, 'the Create dispenser form names no From address').toBeVisible({ timeout: 30_000 });
    const source = await sourceField.inputValue();
    expect(source, `the Create dispenser From address is not a ${REGTEST_CHAIN_LABEL} regtest address`)
        .toMatch(REGTEST_ADDRESS_RE);
    await openFormSection(main, 'Dispenser Terms');
    await main.getByRole('button', { name: 'Change dispenser address', exact: true }).click();
    const row = page.getByRole('button', { name: `View address ${source}`, exact: true }).first();
    await expect(row, `the dispenser address picker does not offer the Source ${source}`)
        .toBeVisible({ timeout: 30_000 });
    await row.click();
    await expect(main.getByLabel('Dispenser address', { exact: true }),
        'the dispenser is not on its Source address after picking it')
        .toHaveValue(source, { timeout: 15_000 });
    return source;
}

/**
 * Picks `tick` on this run's chain in the open asset picker (`TokenPicker`),
 * which every form's Token field and Send's Change asset navigate to.
 *
 * The picker labels its rows `Select <name> on <chain>`, never Home's
 * `Open <name> details`, and that label repeats across chains for any token
 * every chain lists, so the row is found by its `data-balance-key`
 * (`${chainId}:${tick}`) and its own Select button is clicked.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} tick
 * @param {{ search?: string, chainId?: string, timeoutMs?: number }} [opts]  `search` is typed into the filter (default: the tick); `timeoutMs` bounds the wait for the row
 */
export async function selectPickerAsset(page, tick, { search = tick, chainId = REGTEST_CHAIN_ID, timeoutMs = 30_000 } = {}) {
    const filter = await searchTokenPicker(page, search);
    const row = page.locator(`[data-balance-key="${chainId}:${tick}"]`).first();
    await expect(row, `the asset picker lists no ${tick} on ${chainId} for "${search}"`)
        .toBeVisible({ timeout: timeoutMs });
    await row.getByRole('button', { name: /^Select / }).first().click();
    await expect(filter, `picking ${tick} did not close the asset picker`).toBeHidden({ timeout: 15_000 });
}

/**
 * Picks one side's asset on the open Create order form.
 *
 * The form has no coin/token radios and no Ticker field: each side is an
 * amount box beside an asset button ("Give asset: Select an asset", "Get
 * asset: BTC on Bitcoin") that opens the Asset picker, which lists the coin
 * and the tokens together. The native coin is picked by this chain's ticker
 * (`REGTEST_TICKER`). The give side defaults to an empty token pick and the
 * get side to the coin, so a spec names both sides rather than leaning on
 * either default. The pick is asserted on the button's name, which also
 * proves the order sits on this run's chain.
 *
 * @param {import('@playwright/test').Page} page
 * @param {'give' | 'get'} side
 * @param {string} tick  a token ticker, or REGTEST_TICKER for the coin
 * @param {{ timeoutMs?: number }} [opts]  bounds the wait for the picker row
 */
export async function selectOrderAsset(page, side, tick, { timeoutMs = 60_000 } = {}) {
    const main = page.getByRole('main');
    // Quick and Full name their fields differently; the Quick cards are the
    // ones this helper and fillOrderSide address.
    const quick = main.getByRole('radio', { name: 'Quick', exact: true });
    if (await quick.count() > 0 && !(await quick.isChecked())) await quick.check();
    await selectNamedToken(page, side === 'give' ? 'Give asset' : 'Get asset', {
        chainId: REGTEST_CHAIN_ID,
        chainLabel: REGTEST_CHAIN_LABEL,
        tick,
        timeoutMs,
    });
}

/**
 * Sets one side of the open Create order form: its asset, then its amount.
 * The amount box is named "Give amount" / "Get amount" plus the picked
 * ticker ("Get amount (BTC)"). The asset goes first, because a new pick
 * clears that side's amount.
 *
 * @param {import('@playwright/test').Page} page
 * @param {'give' | 'get'} side
 * @param {string} tick  a token ticker, or REGTEST_TICKER for the coin
 * @param {string | number} amount
 */
export async function fillOrderSide(page, side, tick, amount) {
    await selectOrderAsset(page, side, tick);
    const main = page.getByRole('main');
    await fieldByLabel(main, side === 'give' ? 'Give amount' : 'Get amount').fill(String(amount));
}

/** The Create order form's submit button. */
export function placeOrderButton(page) {
    return page.getByRole('main').getByRole('button', { name: 'Place Order', exact: true });
}

/**
 * Reads a JSON endpoint off the venue explorer and REFUSES to turn a refusal
 * into an empty list.
 *
 * The suite's own copies of this read `res.json()` and hand the body straight
 * back, so every caller then writes `Array.isArray(body?.data) ? body.data : []`
 * or `.catch(() => null)` - and a venue answering **HTTP 500** becomes "the
 * venue publishes nothing". That is not a hypothetical: the whole-suite
 * Litecoin run of 2026-08-27 failed four tests across two areas on messages
 * that sent the reader to seeding and to the hub mirror, while
 * `/RLTC/api/price_snapshots/FINALIZED/status` and `/RLTC/api/oracle_prices`
 * were both answering 500 in ONE millisecond with the explorer's own log
 * naming the cause exactly (`No co-located hub DB configured for coin RLTC`).
 * The endpoints answer normally on RDOGE, so it is a per-coin venue gap and
 * nothing about what the wallet published.
 *
 * Throwing here costs nothing on a healthy read and is the difference between
 * a run that names its venue and a run that blames the product.
 */
export async function explorerJson(path, { coin = REGTEST_COIN, timeoutMs = 15_000, allowErrorBody = false } = {}) {
    const url = `${EXPLORER_URL}/${coin}/api/${path}`;

    // A 429 is WAITED OUT, not thrown, because almost every caller here
    // sits in a poll loop that catches a failed read and immediately reads again.
    // Throwing turns the venue's "slow down" into the busiest second of the run,
    // and the spec then dies on a locator with the rate limit nowhere in sight.
    // Bounded on purpose: two waits, so a genuinely saturated venue still fails
    // inside a spec's budget and says why.
    let res;
    for (let attempt = 0; ; attempt += 1) {
        res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
        const waitMs = rateLimitDelayMs(res.status, res.headers);
        if (waitMs === null || attempt >= 2) break;
        await new Promise((r) => setTimeout(r, waitMs));
    }

    const body = await res.json().catch(() => null);
    // `allowErrorBody` is for the endpoints whose REFUSAL is the answer a spec
    // came for. `/oraclefeequote` answers HTTP 200 with
    // `{valid:false, error:'invalid: ORACLE_ADDRESS (no effective oracle price)'}`
    // while a PRICE v1 publish is inside its 24-hour maturation window, and the
    // oracle lock spec exists to assert exactly that string - so the blanket
    // throw below turned its subject into a venue complaint. Off by default:
    // treating a refusal as data is right for one caller and wrong for the two
    // dozen poll loops this helper was hardened for.
    if (!res.ok || (body && body.error && !allowErrorBody)) {
        throw new Error(
            `the venue REFUSED ${coin}/api/${path} with HTTP ${res.status}`
            + (body?.code ? ` [${body.code}]` : '')
            + (body?.error ? `: ${body.error}` : '')
            + (res.status === 429
                ? `. That is the shared explorer's rate limit, still refusing after two `
                  + `waits: its policy header reads ${res.headers.get('ratelimit-policy') || '120;w=60'}`
                  + ', and this suite polls it while the wallet is reading it too. Nothing about '
                  + 'the wallet is broken here.'
                : '. This is the venue answering, not the wallet publishing nothing - read the '
                  + 'explorer container log for the query behind it before touching a spec.'),
        );
    }
    return body;
}

export async function callbackBlockAhead(formHeight) {
    const status = await explorerJson('status');
    return Math.max(Number(formHeight), Number(status?.chain_tip?.[REGTEST_COIN])) + 5;
}

/**
 * `null` when this venue serves the oracle-price family, else the venue's own
 * refusal, for a `test.skip(...)` that heals itself the day the venue is fixed.
 *
 * On RLTC every price route (`oracle_prices`, `price_snapshots`,
 * `price_snapshots/FINALIZED/status`) answers HTTP 500 in about a millisecond,
 * because the explorer has no co-located hub DB configured for that coin
 * (`No co-located hub DB configured for coin RLTC`, from its own log; the
 * throw is deliberate, db.js `_checkpointSource`, rather than a fallback to
 * stale rows). The identical routes serve real data on RDOGE, so it is a
 * per-coin configuration gap and nothing about the wallet.
 *
 * A conditional skip rather than a `test.fixme` on purpose, following the same
 * reasoning as the ticker-grammar fee leg: a fixme never runs ANYWHERE, so it
 * would leave these tests dead on the venue they were written for and dead
 * again after somebody configures the checkpoint DB. This probes.
 */
export async function priceFamilyRefusal() {
    try {
        await explorerJson('price_snapshots/FINALIZED/status?limit=1');
        return null;
    } catch (err) {
        return err?.message || String(err);
    }
}

/**
 * `null` when this venue can serve a BET action's detail, else the venue's
 * own refusal, for a `test.skip(...)` that heals itself once the venue's
 * indexer is current.
 *
 * A BET detail read joins the market's state from the indexer database, so an
 * indexer image older than the explorer that reads it can lack a table that
 * join needs, and the explorer then answers HTTP 500 `DB_ERROR` for every BET
 * action. A BET round trip reads that detail at its last step, so on such a
 * venue it fails after all of its real work, on a gap that is nothing about
 * the wallet.
 *
 * Probes the newest bet and the newest market, since a bet's detail and a
 * market's detail take different joins. Only a `DB_ERROR` skips: a venue with
 * no BET history yet, or one refusing for any other reason (a rate limit, a
 * timeout), runs the spec, so a real failure still fails.
 *
 * @returns {Promise<string | null>} the reason to skip, or null to run
 */
export async function betDetailRefusal() {
    const dbRefusal = (err, what) => {
        const said = err?.message || String(err);
        return said.includes('[DB_ERROR]')
            ? `the venue cannot serve ${what} (read the explorer container log for the query): ${said}`
            : null;
    };
    for (const list of ['bets?limit=1', 'bet_feeds?limit=1']) {
        let index;
        try {
            index = (await explorerJson(list))?.data?.[0]?.action_index;
        } catch (err) {
            const gap = dbRefusal(err, `the ${list.split('?')[0]} list`);
            if (gap) return gap;
            continue;
        }
        if (index === undefined || index === null) continue;
        try {
            await explorerJson(`action/${index}`);
        } catch (err) {
            const gap = dbRefusal(err, `the detail of BET action ${index}`);
            if (gap) return gap;
        }
    }
    return null;
}

/**
 * The venue's own answer about a PLANTED oracle feed, or null when the
 * feed is really there and the lane can be driven.
 *
 * The Mode B dispenser lane settles against a PRICE v1 feed published by a
 * specific address, and a PRICE v1 publish is inert for 24 hours
 * (`oracle/price_aggregator/single_ingest.js`, `effective_at = block_time + 86400`, unconditional).
 * So the ten feeds those specs use were planted on 2026-07-30 and matured the
 * next day, and the 2026-08-24 re-genesis removed them. **A spec cannot
 * make itself a replacement inside a run**: the earliest a fresh publish could
 * price anything is a day after it lands, which is why this is a venue-data
 * gap and not a fixture that forgot to seed something.
 *
 * Probed rather than `test.fixme`d, for D35's reason and D41's: a fixme never
 * runs ANYWHERE, so it would leave the lane dead on a venue that has been
 * re-planted, while a probe heals itself the moment one is. It reads
 * `bet_feeds/<address>/source`, which is healthy on RLTC, rather than
 * `oracle_prices`, which is inside the venue's refused price family and would
 * report a configuration gap as a missing feed.
 *
 * @param {string} oracleAddress the publisher the spec settles against
 * @returns {Promise<string | null>} the reason to skip, or null to run
 */
export async function plantedOracleFeedRefusal(oracleAddress) {
    let body;
    try {
        body = await explorerJson(`bet_feeds/${oracleAddress}/source`);
    } catch (err) {
        return `the venue would not answer for ${oracleAddress}: ${err?.message || String(err)}`;
    }
    if (Array.isArray(body?.data) && body.data.length > 0) return null;
    return `the venue publishes no feed for ${oracleAddress} (${body?.total ?? 0} rows): the ten `
        + 'feeds planted on 2026-07-30 were removed by the 2026-08-24 re-genesis, and a fresh '
        + 'PRICE v1 publish is inert for 24h, so this lane cannot re-provision itself in a run';
}

/**
 * The venue's own answer about whether a PUBLISHED PRICE v1 quote can
 * ever mature here, or null when the maturation gate can really be driven.
 *
 * The explorer lists `oracle_prices` from the HUB MIRROR; the indexer's
 * consensus lookup (`utility.requireEffectiveOraclePrice` ->
 * `db.getOraclePrice`) reads the table of the same name in its OWN database.
 * On mainnet/testnet those are the same rows, because xchain-node sets
 * HUB_DB_NAME/HUB_DB_SYNC_ENABLED and HubDbSync mirrors the hub's rows back
 * into the indexer DB. On REGTEST xchain-node deliberately does not (arming the
 * mirror also arms the block-loop price barriers, and regtest blocks stamped at
 * ~now can never satisfy the 600s frozen-price grace, which wedged the LTC
 * block loop when it was tried) - so a regtest PRICE v1 publish reaches the hub,
 * shows up on the explorer, and stays invisible to every consensus read forever.
 *
 * Measured by asking the quote about a time far past the row's own
 * `effective_at`: the 24-hour lock cannot still be closed in ten years, so a
 * refusal there is the mirror gap and nothing about this publish.
 *
 * A probe rather than a `test.fixme` for D41's reason: it heals itself the day
 * the venue arms the mirror leg (HUB_DB_NAME + HUB_DB_USER +
 * HUB_DB_SYNC_ENABLED with HUB_SYNC_PRICE_GRACE_S=0 and
 * HUB_SYNC_ORACLE_GRACE_S=0, which hub_db_sync honours on regtest for exactly
 * this), where a fixme would leave the lane dead on a venue that had.
 *
 * @param {{address: string, coin: string, tick: string, fiat: string,
 *          effectiveAt: number|string}} row the publish to ask about
 * @returns {Promise<string | null>} the reason to skip, or null to run
 */
export async function oracleMaturationUnreadable({ address, coin, tick, fiat, effectiveAt }) {
    const farFuture = Number(effectiveAt) + 315_360_000; // ten years past the lock
    const q = new URLSearchParams({
        oracleAddress: address, giveCoin: coin, giveTick: tick, fiatCode: fiat,
        getCoin: coin, giveEscrow: '1', blockTime: String(farFuture),
    });
    let body;
    try {
        body = await explorerJson(`oraclefeequote?${q.toString()}`, { allowErrorBody: true });
    } catch (err) {
        return `the venue would not quote ${address}: ${err?.message || String(err)}`;
    }
    if (!/no effective oracle price/.test(String(body?.error || ''))) return null;
    return `ten years past its own effective_at (${effectiveAt}) the indexer still reads no `
        + `effective oracle price for ${address} ${coin}/${tick}/${fiat}, while the explorer `
        + 'lists the row: the hub mirror is not armed on this regtest venue, so no PRICE v1 '
        + 'publish here can ever become effective';
}

/**
 * Every visible refusal on the screen right now, as one string.
 *
 * A form that will not compose does not go quiet: it renders the reason in a
 * `role="alert"`. Nothing in this suite was reading those, so a compose that
 * REFUSED and a compose that never ran produced the identical failure - a bare
 * `toBeVisible` timeout on some downstream locator - and three separate parts
 * of three runs have now been spent chasing a wrong cause because of it
 * (an absent field read as a verdict).
 */
async function readScreenRefusals(page) {
    const said = [];
    const alerts = page.getByRole('alert');
    const count = await alerts.count().catch(() => 0);
    for (let i = 0; i < Math.min(count, 6); i += 1) {
        const one = alerts.nth(i);
        if (!(await one.isVisible().catch(() => false))) continue;
        const text = ((await one.innerText().catch(() => '')) || '').trim().replace(/\s+/g, ' ');
        if (text && !said.includes(text)) said.push(text);
    }
    return said.join(' || ').slice(0, 700);
}

/**
 * Waits for the confirm modal, and when it never opens, says what the SCREEN
 * said instead of `element(s) not found`.
 *
 * The confirm modal is where every signing flow in this wallet goes, so its
 * absence is the most common failure shape in the suite and the least
 * informative one: `expect(getByTestId('confirm-modal')).toBeVisible()` reports
 * that a locator did not resolve, which is true of a refused compose, a
 * pre-flight that never answered, an unaffordable fee and a form that was never
 * filled in. The whole-suite Litecoin run of 2026-08-27 failed three separate
 * specs on ONE line of `mintXchain` this way, and none of the three failures
 * carried a single word about why. Reading the alert costs one query on a path
 * that is already failing.
 */
export async function expectConfirmModal(page, what = 'this action', timeoutMs = 60_000) {
    const modal = page.getByTestId('confirm-modal');
    try {
        await expect(modal).toBeVisible({ timeout: timeoutMs });
    } catch {
        const said = await readScreenRefusals(page);
        throw new Error(
            `the confirm modal never opened for ${what}`
            + (said
                ? `, and the screen says: ${said}`
                : ', and the screen carries no alert either, so the compose never got as far '
                  + 'as refusing - look at the form itself rather than at the chain'),
        );
    }
    return modal;
}

/** How often one step is asked again while the wallet answers that the explorer is busy. */
export const BUSY_ANSWER_TRIES = 4;

/** The wait named by the busy answer on screen, or null when there is none. */
export async function readBusyAnswerMs(page) {
    const busy = page.getByRole('alert').filter({ hasText: EXPLORER_BUSY_ANSWER }).first();
    if (!(await busy.isVisible().catch(() => false))) return null;
    return busyAnswerWaitMs(await busy.textContent({ timeout: 1_000 }).catch(() => ''));
}

/** Sits out a busy answer's own wait and notes it in the run's log. */
export async function waitOutBusyAnswer(page, waitMs, what) {
    // eslint-disable-next-line no-console
    console.log(`[explorer busy] waiting ${Math.round(waitMs / 1000)}s, then asking again for ${what}`);
    await page.waitForTimeout(waitMs);
}

/**
 * Submits a form until its confirm screen opens, sitting out the wait the
 * wallet names while the explorer refuses reads over its request limit.
 *
 * That answer comes before anything is built or signed, so submitting again is
 * safe. Any other refusal, or a last busy answer, fails with the screen's words.
 *
 * @param {import('@playwright/test').Page} page
 * @param {() => Promise<unknown>} submit  presses the form's own submit button
 */
export async function submitUntilConfirm(page, submit, what = 'this action', timeoutMs = 60_000) {
    const modal = page.getByTestId('confirm-modal');
    const busy = page.getByRole('alert').filter({ hasText: EXPLORER_BUSY_ANSWER });
    for (let tries = 1; ; tries += 1) {
        await submit();
        // A form drops its last answer when it is submitted; never read that one as the new one.
        if (tries > 1) await expect(busy).toHaveCount(0, { timeout: 5_000 }).catch(() => {});
        await modal.or(busy).first().waitFor({ state: 'visible', timeout: timeoutMs }).catch(() => {});
        const waitMs = await modal.isVisible() ? null : await readBusyAnswerMs(page);
        if (waitMs === null || tries >= BUSY_ANSWER_TRIES) return expectConfirmModal(page, what, 1_000);
        await waitOutBusyAnswer(page, waitMs, what);
    }
}

/**
 * The confirm screen's intent sentence reads `words` and names `recipient`.
 *
 * The sentence draws the recipient truncated ("bcrt1q…56f48f") with the full
 * address as that element's accessible name, so the words are matched as text
 * and the recipient by its name inside the same sentence.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} words  the sentence up to the recipient, e.g. "Send 25 XCHAIN on Bitcoin to "
 * @param {string} recipient  the full address the sentence must name
 */
export async function expectIntentSentence(page, words, recipient) {
    // Confirm Standard (G127): the action sentence ends at "to" and the
    // address line under it is the one place the recipient is shown. The
    // sentence leaves out the chain name, so " on <chain>" in the caller's
    // words is dropped before matching.
    const sentence = page.getByTestId('confirm-sentence');
    await expect(sentence).toContainText(String(words).replace(/ on [^ ]+(?: [^ ]+)? to\s*$/, ' to').trim());
    await expect(page.getByTestId('confirm-address').locator(`[title="${recipient}"], [aria-label="${recipient}"]`),
        'the confirm page names a different recipient than the one entered')
        .not.toHaveCount(0);
}

/**
 * The confirm screen's own reasons for holding Approve back, as one string.
 *
 * A pre-flight that refuses renders its verdict as a plain sentence inside the
 * confirm surface ("This action would be refused because insufficient funds
 * (FEE)."), not always as a `role="alert"`, so the modal's text is read too.
 */
async function readConfirmBlockers(page) {
    const said = [];
    const alerts = await readScreenRefusals(page);
    if (alerts) said.push(alerts);
    const text = await page.getByTestId('confirm-modal').innerText({ timeout: 2_000 }).catch(() => '');
    for (const line of String(text).split('\n').map((l) => l.trim()).filter(Boolean)) {
        if (/refused|insufficient|unavailable|not enough|cannot|can't|could not|couldn't/i.test(line)
            && !said.some((s) => s.includes(line))) said.push(line);
    }
    return said.join(' || ').slice(0, 700);
}

/**
 * What one tap on Approve did, read from the screen for up to `windowMs`:
 * `accepted` (Approve went busy or the review closed), `blocked` with the
 * reason the screen gave, `error` with the message a signing failure left, or
 * `ignored` when nothing changed at all.
 */
async function readApproveOutcome(page, approve, windowMs = 1_500, nextScreen = null) {
    const blocked = page.getByTestId('confirm-blocked');
    const failed = page.getByTestId('confirm-error').or(page.getByTestId('confirm-notice'));
    const deadline = Date.now() + windowMs;
    // A taken tap on regtest can sign, broadcast and close the review inside
    // one poll (about 200 ms), so every read here is bounded: a bare
    // getAttribute on a button that has just unmounted waits the 30 s action
    // timeout for it to come back, which outlasts the window and reads a taken
    // tap as ignored.
    const quick = { timeout: 250 };
    for (;;) {
        // The next confirm screen carries the same Approve id, so only its own
        // content can say that this tap was taken and must not be repeated.
        if (nextScreen && await nextScreen.isVisible().catch(() => false)) return { kind: 'accepted' };
        if (await approve.count() === 0 || !(await approve.isVisible().catch(() => false))) {
            return { kind: 'accepted' };
        }
        const busy = await approve.getAttribute('aria-busy', quick).catch(() => undefined);
        if (busy === 'true') return { kind: 'accepted' };
        // Undefined: the button left between the two reads; the next pass sees it gone.
        if (busy === undefined && Date.now() < deadline) continue;
        if (await blocked.isVisible().catch(() => false)) {
            // Read reason and text in one pass; a notice that unmounted first was transient, so poll on.
            const said = await blocked.evaluate((el) => ({
                reason: el.getAttribute('data-reason'),
                text: el.innerText,
            }), undefined, quick).catch(() => null);
            if (said) return { kind: 'blocked', reason: said.reason, text: String(said.text || '').trim() };
            continue;
        }
        if (await failed.first().isVisible().catch(() => false)) {
            return { kind: 'error', text: (await failed.first().innerText(quick).catch(() => '')).trim() };
        }
        if (Date.now() >= deadline) return { kind: 'ignored' };
        await page.waitForTimeout(100);
    }
}

/**
 * Taps Approve on the open confirm screen until the wallet takes the tap, and
 * fails in a bounded time naming what the screen says when it never does.
 *
 * Approve is never disabled (G130, 2026-11-16), so `toBeEnabled` is true the
 * moment the screen opens and says nothing about readiness. A tap while the
 * pre-flight is still checking is answered with a "still checking" notice and
 * sends nothing (G129), and a tap inside the short settle after the review
 * opens (approveSettle, 700 ms) is dropped without a word. Both left the
 * gas-token bootstrap's ISSUE sitting on Confirm until its 180 s chain wait
 * ran out (#83). So this waits out the check, taps, and reads what the tap
 * did: busy means it was taken, "checking" or silence means tap again, and
 * any other refusal ends the wait with the screen's own reason. Repeat taps
 * are safe: the confirm screen ignores a tap while a request is in flight.
 *
 * A cold dry run on this shared venue has been measured at several seconds,
 * so the budget is generous but finite: a bare click on an Approve that can
 * never go ahead would otherwise wait out the 30 min test timeout.
 *
 * A review whose Approve opens a SECOND confirm screen passes `nextScreen`, a
 * locator only that second screen matches. On a fast venue the compose between
 * them ends inside one poll, and without it the second screen's idle Approve
 * reads as the first one ignoring the tap, so the retry signs it unseen.
 *
 * @param {{ nextScreen?: import('@playwright/test').Locator }} [options]
 */
export async function approveConfirm(page, what = 'this action', timeoutMs = 120_000, { nextScreen = null } = {}) {
    const approve = page.getByTestId('confirm-approve');
    const checking = page.getByTestId('confirm-checking');
    const deadline = Date.now() + timeoutMs;
    let last = null;
    const fail = async (why) => {
        const said = await readConfirmBlockers(page);
        throw new Error(`Approve was not taken for ${what}: ${why}`
            + (said ? `; the confirm screen says: ${said}` : ''));
    };
    while (Date.now() < deadline) {
        const left = Math.max(1_000, deadline - Date.now());
        await expect(checking).toHaveCount(0, { timeout: left }).catch(() => {});
        if (await checking.count() > 0) break;
        await expect(approve).toBeVisible({ timeout: Math.max(1_000, deadline - Date.now()) })
            .catch(() => {});
        if (!(await approve.isVisible().catch(() => false))) {
            await fail('the Approve button is not on screen');
        }
        if (last && nextScreen && await nextScreen.isVisible().catch(() => false)) return;
        await approve.click();
        last = await readApproveOutcome(page, approve, undefined, nextScreen);
        if (last.kind === 'accepted') return;
        if (last.kind === 'error') await fail(`signing stopped with "${last.text}"`);
        if (last.kind === 'blocked' && last.reason !== 'checking') {
            await fail(`the tap was refused (${last.reason || 'no reason code'}): "${last.text}"`);
        }
        // `checking` or a tap inside the settle window: wait a beat, tap again.
        await page.waitForTimeout(500);
    }
    await fail(`no tap was taken within ${Math.round(timeoutMs / 1000)}s`
        + (last?.kind === 'blocked'
            ? ', the pre-flight check never finished'
            : last ? ', each tap changed nothing on screen' : ', the pre-flight check never finished'));
}

/**
 * Taps Approve on the open confirm screen and asserts the tap is REFUSED for
 * `reason` (or any one of a list of reasons), the `data-reason` of the `confirm-blocked` notice that
 * ConfirmActionModal shows above the page (G129, G130).
 *
 * Approve is never disabled (G130), so a gate (a typed confirmation word, an
 * unticked Sign anyway) is proven by what a tap does, not by the button's
 * state. A tap during the pre-flight is answered "checking" and a tap inside
 * the settle window is dropped, so those are waited out and tapped again, as
 * approveConfirm does. A tap that is taken fails at once: the gate let it through.
 *
 * Reasons, from ConfirmActionModal's blockedReason: `credentials` (password,
 * device or a form's typed word above Approve), `signAnyway`, `fails`,
 * `refusal`, `checking`.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string | string[]} reason
 * @param {string} [what]  names the gate in the failure message
 * @returns {Promise<{ kind: 'blocked', reason: string, text: string }>}
 */
export async function expectApproveRefused(page, reason, what = 'this action', timeoutMs = 120_000) {
    const wanted = Array.isArray(reason) ? reason : [reason];
    reason = wanted.join(' or ');
    const approve = page.getByTestId('confirm-approve');
    const checking = page.getByTestId('confirm-checking');
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        await expect(checking).toHaveCount(0, { timeout: Math.max(1_000, deadline - Date.now()) }).catch(() => {});
        await expect(approve, `the Approve button is not on screen for ${what}`)
            .toBeVisible({ timeout: Math.max(1_000, deadline - Date.now()) });
        await approve.click();
        last = await readApproveOutcome(page, approve);
        if (last.kind === 'accepted') {
            throw new Error(`Approve went ahead on ${what}: the tap should have been refused (${reason})`);
        }
        if (last.kind === 'error') {
            throw new Error(`Approve on ${what} stopped with "${last.text}" instead of a ${reason} refusal`);
        }
        if (last.kind === 'blocked' && wanted.includes(last.reason)) return last;
        if (last.kind === 'blocked' && last.reason !== 'checking') {
            throw new Error(`Approve on ${what} was refused for ${last.reason || 'no reason code'} `
                + `("${last.text}"), not ${reason}`);
        }
        await page.waitForTimeout(500);
    }
    throw new Error(`no tap on Approve for ${what} drew the ${reason} refusal within `
        + `${Math.round(timeoutMs / 1000)}s (last outcome: ${last ? last.kind : 'none'})`);
}

/**
 * Taps a form's submit button and asserts the tap is REFUSED on the form: an
 * alert naming `message` shows and no confirm screen opens.
 *
 * The form-side twin of `expectApproveRefused`. Submit is never disabled
 * (G130), so a gate that lives on the form itself (a typed LOCK word, a
 * missing required field) is proven by what a tap does: the form lists the
 * problem at the top and on the field, and nothing reaches signing.
 *
 * A refusal's alert can still be showing from an earlier tap, so when the
 * gate's `field` is given, the tap is also proven by the cursor: a refused
 * press puts it back on the field that is missing (G22).
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} submit
 * @param {string | RegExp} message  the refusal text the alert must carry
 * @param {string} [what]  names the gate in the failure message
 * @param {{ field?: import('@playwright/test').Locator, timeoutMs?: number }} [opts]
 */
export async function expectSubmitRefused(page, submit, message, what = 'this action',
    { field, timeoutMs = 15_000 } = {}) {
    await expect(submit, `the submit button is not on screen for ${what}`).toBeVisible({ timeout: timeoutMs });
    await submit.click();
    await expect(page.getByRole('alert').filter({ hasText: message }).first(),
        `a tap on submit for ${what} drew no refusal naming what is missing`)
        .toBeVisible({ timeout: timeoutMs });
    if (field) {
        await expect(field, `a tap on submit for ${what} did not return the cursor to the missing field`)
            .toBeFocused({ timeout: timeoutMs });
    }
    // The refusal is synchronous, so a confirm screen that opens at all opens
    // within this beat.
    await page.waitForTimeout(2_000);
    await expect(page.getByTestId('confirm-modal'),
        `${what} reached the confirm screen past its refusal`)
        .toHaveCount(0);
}

/**
 * XCHAIN the venue must still let anyone mint before a run starts. A whole run
 * mints tens of thousands; below this the suite cannot fund its gas.
 */
export const GAS_HEADROOM_FLOOR = '1000000';

/**
 * How much more XCHAIN the venue lets anyone mint: MAX_SUPPLY minus the supply
 * in existence. Null when the gas token is not issued yet or is uncapped, both
 * of which leave room.
 *
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<string | null>}
 */
export async function readGasHeadroom({ fetchImpl = fetch } = {}) {
    const res = await fetchImpl(`${EXPLORER_URL}/${REGTEST_COIN}/api/token/XCHAIN`, {
        signal: AbortSignal.timeout(30_000),
    });
    // 404 is a not-yet-issued token; any other refusal leaves nothing to judge,
    // and the gas probe and confirm screen report their own errors.
    if (!res.ok) return null;
    const row = await res.json().catch(() => null);
    const max = row?.supply?.max;
    const current = row?.supply?.current;
    if (max == null || current == null) return null;
    return subtractDecimal(String(max), String(current));
}

/**
 * Throws a venue-state error when the venue cannot mint `needed` more XCHAIN.
 * Without it every spec reaches a confirm screen that correctly refuses the
 * mint and waits out its whole timeout on a disabled Approve.
 *
 * @param {string | number} needed
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 */
export async function assertGasHeadroom(needed, opts) {
    const headroom = await readGasHeadroom(opts);
    if (headroom === null || compareDecimal(headroom, String(needed)) !== -1) return;
    throw new Error(
        `the venue's XCHAIN gas token has ${headroom} of mint headroom left, short of ${needed}; `
        + 'its MAX_SUPPLY is nearly all minted, so this is venue state and not a wallet defect. '
        + 'Restore headroom on the venue (re-issue with a higher cap, or a fresh regtest chain).',
    );
}

/**
 * Mints `amount` XCHAIN to the active address and waits for the balance.
 *
 * XCHAIN is free-mintable on regtest and testnet by any address, so this is
 * how a freshly-created wallet gets a TOKEN balance - which several §8.6
 * scenarios need, because the parts of the confirm system that only apply to
 * XChain actions (pre-flight, the §4.7 reservation) are exactly the parts a
 * native-coin send skips.
 *
 * Driven through the wallet menu's Advanced action -> MINT rather than
 * the friendly Mint form, which is balance-scoped and will not offer a tick
 * the wallet holds none of.
 */
export async function mintXchain(page, amount) {
    await assertGasHeadroom(amount);
    await openPaletteCommand(page, 'Advanced action');

    // Every form defaults to whichever chain the wallet lists first, which is
    // Bitcoin; on any other venue the mint would land on the wrong chain and
    // the balance this helper promises would never appear.
    await selectVenueChain(page);

    await pickOption(page.getByLabel('Action', { exact: true }), 'MINT');
    await page.getByRole('textbox', { name: 'TICK', exact: true }).fill('XCHAIN');
    await page.getByRole('textbox', { name: 'AMOUNT', exact: true }).fill(String(amount));
    await page.getByRole('button', { name: 'Sign action' }).click();

    await expectConfirmModal(page, `the MINT of ${amount} XCHAIN`);
    await approveConfirm(page, `the MINT of ${amount} XCHAIN`);
    // The advanced-action flow has its own terminal screen; rather than
    // couple to it, wait on the thing that actually matters downstream - the
    // on-chain balance, below.
    await page.waitForTimeout(4_000);
}

/**
 * The XCHAIN balance `address` holds right now, as a number (0 when the
 * explorer carries no row for it at all).
 *
 * A plain read with no waiting and no mining, which is what a BEFORE/AFTER
 * assertion needs: the interesting question for a multi-leg send is not "did
 * the balance reach N" but "did it move by exactly the leg amount", and a
 * helper that waits for a threshold cannot answer that.
 *
 * @param {string} address
 * @param {string} tick
 * @returns {Promise<number>}
 */
export async function tokenBalance(address, tick) {
    // Through `explorerJson`, not a bare fetch, and that is the whole point of
    // this helper's existence being reconsidered: the raw read turned EVERY
    // venue refusal into the number 0. A rate-limited read (HTTP 429)
    // carries no `data`, so `row` is undefined and this returned "the address
    // holds none", which is indistinguishable from a real zero and is asserted
    // on as one. It cost a whole-suite run on 2026-09-02: `access-list-bind`
    // failed with "the refused send still debited the sender, expected 990,
    // received 0" over an address whose balance was untouched. `explorerJson`
    // waits a 429 out twice and then names the venue.
    const body = await explorerJson(`balances/${address}`);
    const row = (body?.data || []).find((b) => b.tick === tick);
    return row ? Number(row.amount) : 0;
}

/**
 * Mines one block, but ONLY while the decode/index pipeline is keeping up.
 *
 * Promoted from the BET round-trip spec, which found the hazard the hard way:
 * a poll loop that mines unconditionally outruns the decoder, so the state it
 * is waiting for never indexes and the loop responds by mining harder. One run
 * left the decoder 157 blocks behind the node with every balance read empty,
 * which presents as "the wallet's action vanished" and is really the harness
 * flooding the venue. Blocks are only ever needed to ADVANCE state, never to
 * make an already-mined action visible, so skipping the mine while the pipeline
 * catches up costs nothing.
 *
 * Never throws: a poll loop must keep polling when the status read blips.
 */
export async function nudgeChain() {
    try {
        const res = await fetch(`${EXPLORER_URL}/${REGTEST_COIN}/api/status`, {
            signal: AbortSignal.timeout(10_000),
        });
        const status = await res.json();
        if (Number(status?.decoder_lag_blocks?.[REGTEST_COIN] ?? 0) > 3) return;
        await minerRpc('generate_blocks', { count: 1 });
    } catch { /* the venue check in global setup reports real unreachability */ }
}

/**
 * The timestamp this chain's tip actually carries.
 *
 * Walks back from the reported tip rather than reading `last_block_time`
 * directly, because the indexer is routinely a block or two behind the node and
 * `block/{tip}` is then simply absent. An older block time is the conservative
 * answer for every caller here: it can only make a computed deadline further in
 * the chain's future, never accidentally in its past.
 *
 * @returns {Promise<number>} unix seconds
 */
export async function chainTipTime() {
    const status = await explorerJson('status');
    const tip = Number(status?.chain_tip?.[REGTEST_COIN]);
    if (Number.isFinite(tip) && tip > 0) {
        for (let h = tip; h > tip - 10 && h > 0; h -= 1) {
            const block = await explorerJson(`block/${h}`).catch(() => null);
            const ts = Number(block?.timestamp);
            if (Number.isFinite(ts) && ts > 0) return ts;
        }
    }
    const reported = Number(status?.last_block_time?.[REGTEST_COIN]);
    if (Number.isFinite(reported) && reported > 0) return reported;
    throw new Error(`no ${REGTEST_COIN} block with a timestamp within 10 blocks of tip ${tip}`);
}

/**
 * Leaves the shared node's clock somewhere the NEXT run can use it, and returns
 * which way it went.
 *
 * THE BUG THIS EXISTS TO STOP IS A RATCHET, and it took the whole Litecoin
 * venue out for a day before anyone read it as one. Three specs here jump
 * mocktime to cross a deadline and "put it back" by pinning it to `tip + 5`.
 * Pinning is not putting it back: a mock clock does not TICK, so every block
 * after that teardown carries the same frozen instant while wall time keeps
 * moving, and the next run pins tip+5 again from wherever the frozen chain now
 * is. Measured 2026-09-02, RLTC's tip stamped 1788325709 against a wall clock
 * of 1788344302 - five hours behind, after days of runs each leaving it a
 * little further back.
 *
 * A chain that lags wall time cannot run this suite at all, and the failure is
 * unrecognisable: `CreateBetFeedForm` validates the deadline against the
 * BROWSER's clock (`nowSec`, wall time) while every spec computes it from the
 * CHAIN's, so a market five hours in the chain's future is already in the
 * browser's past and five betting specs die on "Betting must close in the
 * future" with nothing on screen about a clock.
 *
 * RELEASING IS THE REPAIR, and pinning stays the fallback rather than the
 * default. `set_mock_time 0` hands the node back its real clock, which is right
 * whenever real time is AHEAD of the tip. It is only dangerous the other way:
 * a chain a spec has jumped INTO THE FUTURE would, on release, find its own
 * clock under median-time-past, where `generate_blocks` fails outright and
 * every spec on the machine looks broken (the regtest-miner wedge this stack
 * has hit before). So the direction is measured, never assumed.
 *
 * Never throws. A miner too old to carry `set_mock_time` (the image on one of
 * these three chains was, until 2026-09) and a venue blip are both reported in
 * the return value; a teardown that failed a run over a clock would be worse
 * than the clock.
 *
 * @returns {Promise<{clock: 'released'|'pinned'|'unknown', tipTime?: number, wall?: number, reason?: string}>}
 */
export async function healVenueClock() {
    const wall = Math.floor(Date.now() / 1000);
    let tipTime;
    try {
        tipTime = await chainTipTime();
    } catch (err) {
        return { clock: 'unknown', wall, reason: err?.message || String(err) };
    }

    try {
        if (wall > tipTime) {
            // Real time is above the tip, so the node cannot land under
            // median-time-past by taking its own clock back.
            await minerRpc('set_mock_time', { timestamp: 0 });
            return { clock: 'released', tipTime, wall };
        }
        // The chain sits in the future (a spec jumped it and has not finished,
        // or this run is the one that jumped it): pin just above the tip, which
        // keeps block production working without rewinding under MTP.
        await minerRpc('set_mock_time', { timestamp: tipTime + 5 });
        return { clock: 'pinned', tipTime, wall };
    } catch (err) {
        return { clock: 'unknown', tipTime, wall, reason: err?.message || String(err) };
    }
}

/**
 * Polls the explorer until `address` holds at least `min` of `tick`.
 *
 * Mines on each pass for the same reason `fundAddress` does: the wallet and
 * the indexer both only see confirmed state, and waiting on the miner's own
 * timer turns every balance-dependent spec into an intermittent failure that
 * reads like a wallet bug.
 */
export async function waitForTokenBalance(address, tick, min, timeoutMs = INDEX_WAIT_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    const reportProgress = createIndexWaitProgress(`${tick} balance for ${address}`);
    while (Date.now() < deadline) {
        try {
            // Same read as `tokenBalance`, and through the same guard: a poll
            // loop may retry a refused read, but it must not mistake one for a
            // balance of zero and keep waiting for a number that is already
            // there.
            const body = await explorerJson(`balances/${address}`);
            const row = (body?.data || []).find((b) => b.tick === tick);
            last = row ? row.amount : null;
            if (row && Number(row.amount) >= min) return row;
        } catch { /* transient while a block lands, or a venue refusal to wait out */ }
        // See `nudgeChain`. Mining unconditionally every 1.5s for two minutes
        // put ~80 empty blocks on Dogecoin regtest and wedged its indexer,
        // which cost this campaign a whole coverage row: the symptom is a
        // balance that never arrives, and the cause is the code asking for it.
        await nudgeChain();
        await reportProgress();
        await new Promise((r) => setTimeout(r, 1_500));
    }
    throw new Error(`${tick} balance never reached ${min} for ${address} (last=${last})`);
}

/**
 * Makes this browser forget the explorer answers it has stored, so the next
 * page load reads the venue as it stands now.
 *
 * The explorer serves `balances/<address>` with max-age=5 and
 * stale-while-revalidate=10. A confirm screen reads it just before a mint, so
 * for 15 seconds a reloaded page can still be handed the balance from before
 * that mint. `waitForTokenBalance` reads from Node and cannot see that copy.
 */
export async function forgetStoredReads(page) {
    const session = await page.context().newCDPSession(page);
    await session.send('Network.clearBrowserCache');
    await session.detach();
}

/**
 * The environment row on the Network page (Network and Fees > Network). The
 * page lists Mainnet, Testnet and Regtest as rows named "Select <Name>"; there
 * is no dropdown. Click the row, then confirm the switch dialog.
 */
export function networkOption(page, network) {
    const label = network.charAt(0).toUpperCase() + network.slice(1);
    return page.getByRole('button', { name: `Select ${label}`, exact: true });
}

/**
 * Turns Developer Mode on from the Settings index and returns to it. Without
 * it the Network page offers Mainnet and Testnet but not Regtest.
 * Idempotent: a wallet that already has it on is left alone.
 *
 * Developer mode is a switch on the Advanced group page's own row, named by
 * the row title (screen walk 2b842b099), so one Back lands on the index.
 */
export async function enableDeveloperMode(page) {
    await page.getByRole('button', { name: /^Advanced\b/ }).click();
    const devToggle = page.getByRole('switch', { name: 'Developer mode', exact: true });
    await expect(devToggle).toBeVisible();
    if (!(await devToggle.isChecked())) {
        // `.check()` fails here: the input is fully controlled by PERSISTED
        // settings, so its `checked` does not flip until the vault write
        // resolves, and check()'s post-click assertion is synchronous.
        // Click, then wait for the state the write produces.
        await devToggle.click();
        await expect(devToggle).toBeChecked();
    }
    await page.getByRole('button', { name: 'Back to settings', exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByRole('button', { name: /^Network and Fees\b/ })).toBeVisible();
}

/**
 * Flips the wallet onto the regtest network and waits for it to come
 * back up.
 *
 * Two venue facts are baked in here because both cost a debugging
 * session to find:
 *   - Regtest chains are HIDDEN until Developer Mode is on
 *     (NetworkSection deliberately filters the option), so dev mode has
 *     to be enabled first.
 *   - The network control lives on Network and Fees > Network (a row page
 *     listing the Mainnet, Testnet and Regtest rows), not on the Settings index.
 *
 * The switch reloads the page (NetworkSection does this on purpose so
 * chain-scoped effects re-derive), and a reload re-locks the vault, so
 * this unlocks again before returning.
 */
export async function switchToRegtest(page, password) {
    // One UI walk for every shell. `openSettings` absorbs the only difference:
    // web/desktop navigate, the MV3 popup goes through the wallet menu
    // because it has no nav surface.
    await openSettings(page);

    await enableDeveloperMode(page);
    await page.getByRole('button', { name: /^Network and Fees\b/ }).click();
    await page.getByRole('button', { name: /^Network\s*(?:Mainnet|Testnet|Regtest|-)$/ }).click();

    // This select now derives an address on each chain of the
    // network it switches to. Before that fix it only moved a filter,
    // stranding the wallet with no addresses and no UI path to make one -
    // so if this ever regresses, the funding step below is where it shows.
    await networkOption(page, 'regtest').click();
    // The switch reloads the wallet, so Settings asks first.
    const confirm = page.getByRole('dialog', { name: 'Switch to Regtest?' });
    // Settings derives the regtest addresses before it reloads, and until the
    // reload lands the old unlocked page still shows the App header. On a
    // loaded runner that work outlasts unlockAfterReload's short wait for the
    // lock screen, so the next step met a page mid-reload with no navigation.
    // Wait for the reloaded page itself before reading the screen.
    const reloaded = page.waitForEvent('load', { timeout: kdfStepTimeout() });
    await confirm.getByRole('button', { name: 'Switch network', exact: true }).click();
    await reloaded;

    await unlockAfterReload(page, password);
}

/**
 * Waits out the post-switch reload and unlocks.
 *
 * Kept separate because every `goto`/reload in a regtest spec needs it:
 * the vault does not survive a page load.
 */
export async function unlockAfterReload(page, password) {
    const unlock = page.getByRole('button', { name: 'Unlock Wallet' });

    // Wait for whichever side of the fork this shell lands on. The extension
    // keeps its session master key in `chrome.storage.session`, which SURVIVES
    // a popup reload, so it comes back already unlocked; the web shell holds
    // it in memory and re-locks. Waiting only for the unlock screen hangs for
    // 60s in the extension on a wallet that is fine.
    await unlock.or(unlockedAnyScreen(page)).first()
        .waitFor({ state: 'visible', timeout: kdfStepTimeout() });

    // The shell paints its header for a moment while it decides whether the
    // session survived the reload, so an unlocked-looking first frame is not
    // yet an answer: give the lock screen its chance to appear.
    if (await unlock.count() === 0) {
        await unlock.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
        if (await unlock.count() === 0) return;
    }

    await page.getByLabel('Password', { exact: true }).fill(password);
    await unlock.click();
    // Any unlocked screen, not Home's hero alone: unlock resumes the last
    // view, so a reload on Addresses reopens Addresses. Not the Lock button
    // either: the popup renders no nav at all, and compact layouts keep Lock
    // inside the closed wallet menu.
    // Shared budget, not a hand-picked number: this is the far side of an
    // Argon2id unlock  .
    await expect(unlockedAnyScreen(page)).toBeVisible({ timeout: kdfStepTimeout() });
}

/**
 * Moves the open Receive screen to `chainLabel` the one way Receive offers:
 * the address picker behind the Address field's icon. Receive's Asset picker
 * lists only the shown chain's coin and tokens, so it cannot change chain.
 *
 * The picker opens on the current chain. Its Network filter sits in the
 * title bar's "Filter addresses" menu; the filter opens the full-screen
 * network list, whose rows are coin FAMILIES ("Select Bitcoin", "Select
 * Litecoin", "Select Dogecoin"), so a chain label names the row. Picking that
 * chain's first address moves Receive to the chain before the address fills in.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} chainLabel  "Bitcoin", "Litecoin" or "Dogecoin"
 */
export async function chooseReceiveChain(page, chainLabel) {
    await page.getByRole('button', { name: 'Choose receive address' }).first().click();

    const panel = await openListFilter(page, 'Filter addresses');
    const network = panel.getByRole('button', { name: /^Filter by network/ });
    await expect(network, 'the address picker has no network filter').toBeVisible({ timeout: 30_000 });
    await network.click();
    await page.getByRole('dialog', { name: 'Network' })
        .getByRole('button', { name: new RegExp(`^Select ${chainLabel}\\b`) }).first().click();
    await closeListFilter(page, 'Filter addresses');

    const first = page.getByRole('main').getByRole('button', { name: /^View address / }).first();
    await expect(first, `the address picker lists no ${chainLabel} address`).toBeVisible({ timeout: 30_000 });
    await first.click();
}

/**
 * Reads the wallet's own regtest receive address off the Receive screen, ON THE
 * CHAIN THIS RUN DRIVES.
 *
 * This is the only way to learn it: addresses derive from a random seed
 * at wallet creation, so the spec cannot know it in advance.
 *
 * WHY THIS DRIVES A PICKER INSTEAD OF JUST READING A FIELD. Receive has no
 * chain picker of its own for the address: `Receive.jsx` seeds `activeChainId`
 * from `Object.keys(byChain)[0]`, the first chain the address map yields, and
 * that is Bitcoin on every wallet. So on any other venue this screen opens on
 * the WRONG chain, and `selectVenueChain` cannot help because there is no
 * "Network" trigger here to point at. The one real UI path to a venue-chain
 * address is the picker behind the field's own icon, and nothing in the fixture
 * drove it, which is why this helper was structurally Bitcoin-pinned.
 *
 * That pin was INVISIBLE while Bitcoin was also the venue, because the wrong
 * answer and the right answer were the same string. It only became a failure
 * when a run moved to Litecoin, and it is worth stating plainly that the
 * dangerous version of this bug is the silent one: a spec reading a Bitcoin
 * address while the fixture funds Litecoin does not fail, it passes while
 * testing a chain nobody asked for.
 *
 * The correction is conditional on the ADDRESS SHAPE rather than on the coin,
 * deliberately. Keying it on `REGTEST_COIN === 'RBTC'` would be the same
 * mistake `selectVenueChain` just had removed: a screen is allowed to open on
 * whatever chain it likes, so the check has to be "is this the chain I need"
 * and never "is this the chain I assume it defaulted to".
 */
export async function readReceiveAddress(page) {
    await gotoSection(page, 'Receive');

    const field = page.getByTestId('receive-address');
    await expect(field).toBeVisible({ timeout: 30_000 });

    if (!REGTEST_ADDRESS_RE.test(await field.inputValue())) {
        await chooseReceiveChain(page, REGTEST_CHAIN_LABEL);
    }

    await expect(field,
        `Receive never showed a ${REGTEST_CHAIN_LABEL} address. A wallet carries one per chain `
        + `from creation, so an empty ${REGTEST_CHAIN_LABEL} filter means the address map itself `
        + `is wrong, not that this run needs to generate an address first.`)
        .toHaveValue(REGTEST_ADDRESS_RE, { timeout: 30_000 });
    return field.inputValue();
}
