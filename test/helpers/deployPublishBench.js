// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The platform's recorded answers to publish quotes, served to the real SDK,
// the real host route and the real multipart run.

import { sdkWithQuote } from './batchExecutePsbt.js';
import { createBackgroundHost } from '../../packages/extension/src/background/createBackgroundHost.js';
import { hydrateEnvelopeError } from '../../packages/extension/src/background/MessageHost.js';
import { defaultRegistry } from '../../packages/core/src/registry/index.js';
import ANSWERS from '../unit/fixtures/deployFeeAnswers.json';

export const CHAIN = { BTC: 'bitcoin-mainnet', LTC: 'litecoin-mainnet', DOGE: 'dogecoin-mainnet' };
/** The four ways a publish is paid for: its coin, and whether the fee is paid in it. */
export const LANES = {
    'Bitcoin with XCHAIN': { coin: 'BTC', inCoin: false },
    'Bitcoin with bitcoin': { coin: 'BTC', inCoin: true },
    Litecoin: { coin: 'LTC', inCoin: true },
    Dogecoin: { coin: 'DOGE', inCoin: true },
};
export const FROM = { address: 'addr-1', publicKey: `02${'aa'.repeat(32)}`, derivationPath: "m/84'/2'/0'/0/0" };
export const GAS_LIMIT = String(ANSWERS.gasLimit);

const filler = Array.from({ length: 700 }, (_, i) => `function f${i}(a){return a+${i}}`).join('\n');
const head = (startup) => `module.exports={meta:{name:'Big',description:'Big'},${
    startup ? "initialize:function(){xchain.setState('a','1')}," : ''}run:function(){return 1}};`;
export const SOURCES = { startupParts: head(true) + filler, plainParts: head(false) + filler, startupOne: head(true) };

/** Recorded answers for one contract at one height; `today` drops what older platforms do not send. */
export function answersFor(coin, contract, height, { today = false } = {}) {
    const row = structuredClone(ANSWERS.rows[`${coin}:${contract}:${height}`]);
    const complete = (quote) => {
        const full = { action: 'DEPLOY', coin, error: null, ...ANSWERS.coins[coin], ...quote };
        if (today) { delete full.constructorFees; delete full.constructorRuleLookahead; }
        return full;
    };
    return {
        whole: complete(row.whole),
        parts: (row.parts || []).map(complete),
        finalEarly: row.finalEarly && complete(row.finalEarly),
        finalComplete: row.finalComplete && complete(row.finalComplete),
        booked: row.booked,
    };
}

/** The platform's answer while a coin price is missing: priced in XCHAIN, with no coin amount anywhere. */
export function withoutCoinPrice(quote, error = 'no current oracle price for XCHAIN/USD (missing or stale beyond 1800s)') {
    const next = { ...structuredClone(quote), valid: false, error };
    for (const key of ['xchainUsdPrice', 'coinUsdPrice', 'expectedNative', 'minAcceptable', 'maxAcceptable',
        'requiredFeeNative', 'requiredFeeSats', 'requiredFeeSatsExact']) delete next[key];
    for (const fee of Object.values(next.constructorFees || {})) { delete fee.native; delete fee.nativeSatsExact; }
    return next;
}

export function scaled(quote, factor) {
    const next = structuredClone(quote);
    const sats = (value) => String(Math.round(Number(value) * factor));
    const coins = (value) => (Number(value) * factor).toFixed(8);
    for (const fee of [next, ...Object.values(next.constructorFees || {})]) {
        if (fee.nativeSatsExact) { fee.nativeSatsExact = sats(fee.nativeSatsExact); fee.native = coins(fee.native); }
    }
    next.requiredFeeSatsExact = sats(next.requiredFeeSatsExact);
    next.requiredFeeSats = Number(next.requiredFeeSatsExact);
    for (const key of ['expectedNative', 'minAcceptable', 'maxAcceptable', 'requiredFeeNative']) next[key] = coins(next[key]);
    next.xchainUsdPrice = coins(next.xchainUsdPrice);
    return next;
}

/** One publish on one fake chain: its explorer, encoder, vault and host. */
export function publishBench({ coin, contract, height = 'after', today = false, change = (quote) => quote }) {
    const answers = answersFor(coin, contract, height, { today });
    const code = SOURCES[contract];
    const chainId = CHAIN[coin];
    const sdk = sdkWithQuote(chainId, null);
    delete sdk.quoteNativeFee;
    const bench = {
        answers, code, chainId, sdk, change, asked: [], built: [], sent: new Map(), final: null,
        plan: sdk.planDeploy(code, { gasLimit: GAS_LIMIT }),
    };
    const legOf = (params) => {
        const version = String(params[0]);
        if (version === '4') return Number(params[2]);
        if (version === '2' || version === '3') return 'final';
        return Buffer.from(String(params[1]), 'base64').toString('utf8') === code ? 'whole' : 'smallest';
    };
    const everyPartSent = () => bench.plan.parts?.every((_, index) => [...bench.sent.values()].includes(index));
    sdk.requireExplorer = () => ({
        getFeeQuote: async (request) => {
            const leg = legOf(request.params);
            bench.asked.push(leg);
            const plain = leg === 'whole' || leg === 'smallest' ? answers.whole
                : leg === 'final' ? (everyPartSent() ? answers.finalComplete : answers.finalEarly)
                    : answers.parts[leg];
            const answer = bench.change(structuredClone(plain), leg);
            return typeof answer === 'function' ? answer() : answer;
        },
    });
    // The encoder's request is the transaction: it carries the exact fee output.
    const createTx = async (request) => {
        const paid = (request.customOutputs || []).filter((out) => out.address === answers.whole.feeDestination);
        bench.built.push(paid.map((out) => out.value));
        throw new Error('built');
    };
    Object.defineProperty(sdk, 'encoder', { value: { createTx }, configurable: true });

    const store = new Map();
    bench.store = store;
    const vault = {
        settings: { get: async () => null },
        addresses: { get: async () => null, list: async () => [] },
        pendingDeploys: {
            put: async (record) => { store.set(record.id, structuredClone(record)); return record; },
            get: async (id) => (store.has(id) ? structuredClone(store.get(id)) : null),
            delete: async (id) => { store.delete(id); },
            findBy: async () => [...store.values()].map((record) => structuredClone(record)),
        },
    };
    bench.record = () => [...store.values()][0] || null;
    sdk.getTransaction = async (txid) => (bench.sent.has(txid)
        ? { actions: [{ action: 'DEPLOY', action_index: Number(String(txid).slice(2)) }] } : { actions: [] });
    sdk.waitForAction = async (txid) => {
        if (!bench.sent.has(txid)) throw Object.assign(new Error('not found'), { code: 'NOT_FOUND' });
        return { action_index: Number(String(txid).slice(2)) };
    };
    sdk.getAction = async (index) => {
        const leg = bench.sent.get(`tx${index}`);
        if (leg !== 'final') return { status: 'valid', code_hash: bench.plan.codeHash, chunk_index: leg };
        return bench.final ? bench.final(index)
            : { status: 'valid', assembly_status: 'valid', deployed_contract_index: index, block_index: 1 };
    };

    let host;
    /** A wallet start: a new host over the same saved data. */
    bench.restart = () => {
        host = createBackgroundHost({
            vault, chainRegistry: defaultRegistry(), sdkRegistry: { get: () => sdk },
            broadcastQueueStorage: null, signThrottleStorage: null, logConsoleStorage: null,
        });
    };
    bench.restart();
    bench.ask = async (type, request) => {
        const reply = await host.handle({ type, request });
        if (!reply.ok) throw hydrateEnvelopeError(reply.error);
        return structuredClone(reply.result);
    };
    bench.actionData = { action: 'DEPLOY', params: { VERSION: '0', CODE: code, GAS_LIMIT } };
    bench.review = (extra = {}) => bench.ask('action.quoteProtocolFee', {
        chainId, source: FROM.address, actionData: bench.actionData, ...extra,
    });
    let next = 1000;
    /** submitAction's part: the leg reaches the chain, unless `stop` throws first. */
    bench.submitter = (paidNow, stop = () => {}) => async (opts) => {
        const { VERSION, CHUNK_INDEX } = opts.actionData.params;
        const leg = VERSION === '4' ? Number(CHUNK_INDEX) : 'final';
        await stop(leg, opts);
        next += 1;
        bench.sent.set(`tx${next}`, leg);
        bench.paid = [...(bench.paid || []), [leg, paidNow()]];
        opts.onProgress?.('waiting', { txid: `tx${next}` });
        return { txid: `tx${next}`, indexed: { action_index: next } };
    };
    bench.runOptions = (total, extra = {}) => ({
        vault, walletId: 'w', password: 'p', chainRegistry: defaultRegistry(), sdkRegistry: { get: () => sdk },
        chainId, from: FROM, code, gasLimit: GAS_LIMIT,
        approvedNativeFeeSats: total?.limitFeeSatsExact, approvedXchainFee: total?.limitXchainFee,
        waitOpts: { timeout: 40, pollInterval: 5 }, indexPatienceMs: 60, feeRetryMs: 1, ...extra,
    });
    return bench;
}
