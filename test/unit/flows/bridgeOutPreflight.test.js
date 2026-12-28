// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// A transfer to another chain (XBRIDGE 0 and 3) carries one notice from the
// chain's start height on. A transfer home (XBRIDGE 1 and 4) never does.

import { describe, expect, it, vi } from 'vitest';
import { XChainSDK } from 'xchain-sdk';
import { applyWalletPreflightPolicy } from '../../../packages/core/src/flows/walletPreflightPolicy.js';
import { CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS } from '../../../packages/core/src/flows/protocolActivations.js';
import { nativeFeeErrorMessage } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { bridgeLegFor, xbridgeActionString } from '../../../packages/core/src/shared/routes/BridgeTick.js';
import { errorText } from '../../../packages/core/src/shared/utils/preflightFindingCopy.js';
import {
    BRIDGE_OUT_FINDING,
    BRIDGE_OUT_STATUS,
    isBridgeOutRefusal,
    isHardPreflightFinding,
} from '../../../packages/core/src/shared/utils/preflightFindingKey.js';
import { CLOSED, batchAnswer, refusedAlone, sdkFinding } from '../../helpers/bridgeOutReports.js';

const MAINNET = "Sending tokens to another chain isn't open on mainnet yet. Tokens already on another chain can still be sent back.";
const TEST_NETWORK = "Sending tokens to another chain isn't open on this network yet. Tokens already on another chain can still be sent back.";
const TICKER = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };
const COINS = Object.values(TICKER);
const CHAINS = Object.entries(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS);
const sdk = new XChainSDK({ network: 'bitcoin-mainnet', preflight: false });

const tickerOf = (chainId) => TICKER[chainId.split('-')[0]];
const otherThan = (chainId) => (tickerOf(chainId) === 'BTC' ? 'LTC' : 'BTC');
const words = (chainId) => (chainId.endsWith('-mainnet') ? MAINNET : TEST_NETWORK);
const report = (stateHeight, findings = []) => ({
    schemaVersion: 1, verdict: 'pass', stateHeight, findings, checksRun: [],
});
const policy = (chainId, actionString, given) => applyWalletPreflightPolicy({
    sdk, chainId, actionString, report: given,
});
const errorsOf = (result) => (result?.findings || []).filter((finding) => finding.severity === 'error');
const notices = (result) => (result?.findings || []).filter((finding) => finding.code === BRIDGE_OUT_FINDING);
const out = (chainId) => `XBRIDGE|3|JDOG|${otherThan(chainId)}|address|1`;
const home = (chainId) => `XBRIDGE|4|${otherThan(chainId)}.JDOG|address|1`;
const trade = (chainId) => `ORDER|0|${tickerOf(chainId)}|JDOG|1||${otherThan(chainId)}|XCHAIN|2|||99999999`;

/** Every transfer the form can build on one chain, with the direction the token's home decides. */
function transfersFrom(chainId) {
    const here = tickerOf(chainId);
    const others = COINS.filter((coin) => coin !== here);
    return ['XCHAIN', 'JDOG', ...others.map((coin) => `${coin}.JDOG`)].flatMap((tick) => {
        const leg = bridgeLegFor({ tick, sourceCoin: here });
        const origin = tick === 'XCHAIN' ? 'BTC' : tick.includes('.') ? tick.split('.')[0] : here;
        const destinations = leg.fixedDestination ? [leg.fixedDestination] : others;
        return destinations.map((to) => ({
            tick,
            to,
            version: leg.version,
            goesHome: to === origin,
            actionString: xbridgeActionString({
                VERSION: leg.version,
                TICK: tick,
                DEST_COIN: to,
                DEST_ADDRESS: 'address',
                BTC_ADDRESS: 'address',
                ORIGIN_ADDRESS: 'address',
                AMOUNT: '1',
            }),
        }));
    });
}

/** The installed SDK's report for one network answer at one height, then the wallet's rules. */
async function realReport({ chainId, actionString, blockIndex, answer }) {
    const networkSdk = new XChainSDK({ network: chainId, preflight: 'report' });
    Object.defineProperty(networkSdk, 'explorer', { value: {
        coin: (chainId.endsWith('-testnet') ? 'T' : '') + tickerOf(chainId),
        getPreflight: async () => ({ blockIndex, ...answer }),
        getToken: async (tick) => ({ tick, decimals: 8 }),
        getBalances: async () => ({ data: [{ tick: 'JDOG', quantity: '500' }], total: 1 }),
    }, configurable: true });
    const raw = await networkSdk.preflight(actionString, { chain: chainId, preflight: 'report', bypassCache: true });
    return { raw, result: await applyWalletPreflightPolicy({ sdk: networkSdk, chainId, actionString, report: raw }) };
}

function expectOneNotice(result, chainId, commandIndex) {
    expect(result.verdict).toBe('fail');
    const errors = errorsOf(result).filter((finding) => finding.data?.commandIndex === commandIndex);
    expect(errors).toEqual([expect.objectContaining({
        overridable: true, data: expect.objectContaining({ status: CLOSED, chainId }),
    })]);
    expect(isHardPreflightFinding(errors[0])).toBe(false);
    expect(errorText(errors[0])).toEqual({ headline: words(chainId), detail: null });
}

describe('transfers to another chain before signing', () => {
    it.each(CHAINS)('shows the notice on %s from its start height, only on the way out', async (chainId, start) => {
        const transfers = transfersFrom(chainId);
        expect(new Set(transfers.map(({ version }) => version)))
            .toEqual(new Set([tickerOf(chainId) === 'BTC' ? '0' : '1', '3', '4']));
        for (const { actionString, goesHome, version } of transfers) {
            expect(goesHome, actionString).toBe(['1', '4'].includes(version));
            expect(notices(await policy(chainId, actionString, report(start - 1))), actionString).toEqual([]);
            for (const height of [start, start + 1]) {
                const result = await policy(chainId, actionString, report(height));
                expect(notices(result), actionString).toHaveLength(goesHome ? 0 : 1);
                if (goesHome) expect(result.verdict, actionString).toBe('pass');
                else expectOneNotice(result, chainId);
            }
        }
    });

    it.each(CHAINS)('follows the rule case by case on %s', async (chainId, start) => {
        const isBtc = tickerOf(chainId) === 'BTC';
        const orderWords = `Trades between two chains aren't open on ${chainId.endsWith('-mainnet') ? 'mainnet' : 'this network'} yet.`;
        const cases = [
            ['token out', out(chainId), words(chainId)],
            ['XCHAIN out', `XBRIDGE|0|${otherThan(chainId)}|address|1`, isBtc ? words(chainId) : null],
            ['token home', home(chainId), ''],
            ['XCHAIN home', 'XBRIDGE|1|address|1', isBtc ? null : ''],
            ['order', trade(chainId), orderWords],
            ['swap', trade(chainId).replace('ORDER', 'SWAP'), orderWords],
            ['batch with a transfer', `BATCH|0|${home(chainId)};${out(chainId)}`, words(chainId)],
            ['batch going home', `BATCH|0|${home(chainId)};SEND|0|JDOG|1|address`, ''],
        ].filter(([, , expected]) => expected !== null);
        const offline = { decoder: sdk.decoder, explorer: {}, getStatus: async () => { throw new Error('timeout'); } };
        for (const [name, actionString, expected] of cases) {
            for (const height of [start - 1, start, start + 1, undefined]) {
                const result = await applyWalletPreflightPolicy({
                    sdk: offline, chainId, actionString, report: report(height),
                });
                const errors = errorsOf(result);
                const shown = expected && height >= start ? [expected] : [];
                expect(errors.map((finding) => errorText(finding).headline), `${name} at ${height}`).toEqual(shown);
                expect(errors.every((finding) => !isHardPreflightFinding(finding)), name).toBe(true);
            }
        }
    });

    it.each(CHAINS)('with no readable height on %s, does what the order notice does', async (chainId) => {
        const offline = {
            decoder: sdk.decoder,
            explorer: { coin: tickerOf(chainId) },
            getStatus: vi.fn(async () => { throw new Error('timeout'); }),
        };
        for (const given of [null, report(undefined)]) {
            const run = (actionString) => applyWalletPreflightPolicy({ sdk: offline, chainId, actionString, report: given });
            const order = errorsOf(await run(trade(chainId)));
            for (const { actionString, goesHome } of transfersFrom(chainId)) {
                expect(errorsOf(await run(actionString)), actionString).toHaveLength(goesHome ? 0 : order.length);
            }
        }
    });

    it.each(['bitcoin-regtest', 'litecoin-regtest', 'dogecoin-regtest'])('stays open on %s', async (chainId) => {
        for (const { actionString } of transfersFrom(chainId)) {
            for (const height of [Number.MAX_SAFE_INTEGER, undefined]) {
                expect(notices(await policy(chainId, actionString, report(height))), actionString).toEqual([]);
            }
        }
    });

    it.each(['', '00', '0.0', '3', '03'])('reads the format %j as the network does', async (version) => {
        const fields = Number(version) === 3 ? 'JDOG|LTC|address|1' : 'LTC|address|1';
        const [[chainId, start]] = CHAINS;
        expect(notices(await policy(chainId, `XBRIDGE|${version}|${fields}`, report(start)))).toHaveLength(1);
    });

    it('marks each outgoing command of a batch and none of the others', async () => {
        const [[chainId, start]] = CHAINS;
        const actionString = 'BATCH|0|XBRIDGE|0|DOGE|address|1;XBRIDGE|4|LTC.JDOG|address|1;SEND|0|JDOG|1|address;XBRIDGE|3|JDOG|LTC|address|1';
        const result = await policy(chainId, actionString, report(start));
        expect(notices(result).map((finding) => finding.data.commandIndex)).toEqual([0, 3]);
        expect(notices(await policy(chainId, actionString, report(start - 1)))).toEqual([]);
        const back = 'BATCH|0|XBRIDGE|4|LTC.JDOG|address|1;XBRIDGE|4|DOGE.JDOG|address|1';
        expect(notices(await policy(chainId, back, report(start)))).toEqual([]);
    });
});

describe('the network and SDK answers for a transfer to another chain', () => {
    it('uses the exact words of the network', () => {
        expect(BRIDGE_OUT_STATUS).toBe(CLOSED);
        for (const text of [CLOSED, 'XBRIDGE (new cross-chain transfers closed)', ` ${CLOSED} `]) {
            expect(isBridgeOutRefusal(text), text).toBe(true);
        }
        for (const text of ['invalid: XBRIDGE', `${CLOSED} later`, `A mention of ${CLOSED}`, 'null', '', null, undefined]) {
            expect(isBridgeOutRefusal(text), String(text)).toBe(false);
        }
    });

    it.each(CHAINS)('makes a refusal on %s one overridable notice, whoever reports it', async (chainId, start) => {
        const versions = tickerOf(chainId) === 'BTC' ? [0, 3] : [3];
        for (const version of versions) {
            const actionString = version === 0 ? `XBRIDGE|0|${otherThan(chainId)}|address|1` : out(chainId);
            const sdkSays = sdkFinding({ version, targetHeight: start });
            for (const answer of [refusedAlone, { valid: false, status: CLOSED }, { valid: false, error: CLOSED }]) {
                const { raw, result } = await realReport({ chainId, actionString, blockIndex: start, answer });
                expect(raw.findings.map((finding) => finding.code)).toContain('DRYRUN_INVALID');
                expectOneNotice(result, chainId);
                expectOneNotice(await policy(chainId, actionString, { ...raw, findings: [sdkSays, ...raw.findings] }), chainId);
            }
            // The network's answer counts at any height, also before the wallet's own start.
            for (const height of [start - 1, start, start + 1]) {
                expectOneNotice(await policy(chainId, actionString, report(height, [sdkSays])), chainId);
            }
        }
    });

    it.each(CHAINS)('makes a refused batch command on %s one overridable notice', async (chainId, start) => {
        const { raw, result } = await realReport({
            chainId,
            actionString: `BATCH|0|${home(chainId)};${out(chainId)}`,
            blockIndex: start,
            answer: batchAnswer('valid', CLOSED),
        });
        expect(errorsOf(raw).map((finding) => finding.code)).toContain('DRYRUN_SUBCOMMAND_INVALID');
        expect(errorsOf(result)).toHaveLength(1);
        expectOneNotice(result, chainId, 1);
        const both = await policy(chainId, `BATCH|0|${home(chainId)};${out(chainId)}`, {
            ...raw, findings: [sdkFinding({ version: 3, targetHeight: start, commandIndex: 1 }), ...raw.findings],
        });
        expect(errorsOf(both)).toHaveLength(1);
        expectOneNotice(both, chainId, 1);
    });

    it.each(CHAINS)('keeps every other refused batch command beside the notice on %s', async (chainId, start) => {
        const { result } = await realReport({
            chainId,
            actionString: `BATCH|0|${out(chainId)};${home(chainId)}`,
            blockIndex: start,
            answer: batchAnswer(CLOSED, 'invalid: AMOUNT'),
        });
        expectOneNotice(result, chainId, 0);
        expect(errorsOf(result).map((finding) => [finding.data.commandIndex, finding.data.status]))
            .toEqual([[0, CLOSED], [1, 'invalid: AMOUNT']]);
    });

    it.each(CHAINS)('shows the notice once at the start height when the network accepts on %s', async (chainId, start) => {
        const lowered = (height, commandIndex) => sdkFinding({
            version: 3, targetHeight: height, commandIndex, accepted: true,
        });
        const batch = `BATCH|0|${out(chainId)};${home(chainId)}`;
        for (const height of [start, start + 1]) {
            expectOneNotice(await policy(chainId, out(chainId), report(height, [lowered(height)])), chainId);
            const result = await policy(chainId, batch, report(height, [lowered(height, 0)]));
            expect(errorsOf(result)).toHaveLength(1);
            expectOneNotice(result, chainId, 0);
        }
        for (const actionString of [out(chainId), batch]) {
            const before = await policy(chainId, actionString, report(start - 1, [lowered(start - 1)]));
            expect(before.verdict).toBe('pass');
            expect(errorsOf(before)).toEqual([]);
        }
    });

    it('keeps the SDK note when only the wallet could read the height', async () => {
        const [[chainId, start]] = CHAINS;
        const unverified = [{ check: 'VALIDATOR_SEMANTICS', reason: 'needs the indexer target height' }];
        const reading = {
            decoder: sdk.decoder,
            explorer: { coin: 'BTC' },
            getStatus: async () => ({ last_block: { BTC: start } }),
        };
        const result = await applyWalletPreflightPolicy({
            sdk: reading, chainId, actionString: out(chainId), report: { ...report(undefined), unverified },
        });
        expectOneNotice(result, chainId);
        expect(result.unverified).toEqual(unverified);
    });

    it.each([
        ['another status', { code: 'DRYRUN_INVALID', data: { status: 'invalid: AMOUNT' } }],
        ['another code', { code: 'CONSENSUS_INVALID', data: { status: CLOSED } }],
        ['a mention of the words', { code: 'VALIDATOR_SEMANTICS', message: `A mention of ${CLOSED}.`, data: { version: '0' } }],
        ['the words for a transfer home', { ...sdkFinding({ version: 1, targetHeight: 1 }) }],
    ])('leaves %s as it was reported', async (_name, fields) => {
        const [[chainId, start]] = CHAINS;
        const other = { severity: 'error', overridable: false, ...fields };
        for (const actionString of [home(chainId), out(chainId)]) {
            const result = await policy(chainId, actionString, report(start, [other]));
            expect(result.findings[0]).toEqual(other);
        }
    });

    it.each(CHAINS)('keeps the plain words on %s when the status field is taken off', async (chainId, start) => {
        for (const given of [[], [sdkFinding({ version: 3, targetHeight: start })]]) {
            const [finding] = errorsOf(await policy(chainId, out(chainId), report(start, given)));
            const { status, ...data } = finding.data;
            expect(status).toBe(CLOSED);
            expect(errorText({ ...finding, data })).toEqual({ headline: words(chainId), detail: null });
        }
    });

    it.each(CHAINS)('says the same in the coin fee check on %s, as the order notice does', (chainId) => {
        const shown = (status) => nativeFeeErrorMessage(
            { message: `native-coin fee pre-flight failed (invalid): ${status}` },
            { coinTicker: tickerOf(chainId), mandatory: tickerOf(chainId) !== 'BTC', chainId },
        );
        const place = chainId.endsWith('-mainnet') ? 'on mainnet' : 'on this network';
        expect(shown('invalid: GET_COIN (cross-chain not enabled)'))
            .toBe(`Trades between two chains aren't open ${place} yet. Nothing was signed or sent.`);
        expect(shown(CLOSED)).toBe(`${words(chainId)} Nothing was signed or sent.`);
        expect(shown(`${CLOSED} later`)).toContain('The network would refuse this action as it stands');
    });
});
