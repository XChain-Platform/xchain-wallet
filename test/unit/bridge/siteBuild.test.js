// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Which build an approval of a website request signs: the one whose fees its
// window showed, and none when anything about it no longer fits.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { compose } = vi.hoisted(() => ({ compose: vi.fn() }));
vi.mock('../../../packages/core/src/flows/composeActionForConfirm.js', () => ({ composeActionForConfirm: compose }));

const { createSiteBuilds, PAID_BEFORE_MS, paymentOf, SITE_BUILD_TIMEOUT_MS } = await import('../../../packages/extension/src/bridge/siteBuild.js');

const composed = (fields = {}) => ({
    psbt: 'psbt', networkFeeSats: 500, protocolFeeSats: null, actionString: 'MINT|0|JDOG|1',
    releaseEncoderInputs: vi.fn(async () => {}), ...fields,
});
const sdk = { actions: { createAction: ({ action, params }) => ({ actionString: [action, 0, ...Object.values(params)].join('|') }) } };
const chainRegistry = { get: (chainId) => ({ coin: chainId.split('-')[0], networkKind: 'mainnet' }) };
const claim = vi.fn(async () => {});
const freeCoins = vi.fn(async (_chainId, _address, opts) => ({ ...opts, utxos: ['free'] }));

const MINT = { action: 'MINT', params: { TICK: 'JDOG', AMOUNT: '1' } };
function setup({
    chainId = 'bitcoin-mainnet', approvedActionString = 'MINT|0|JDOG|1', actionData = MINT, records = [], keys = ['k'],
} = {}) {
    const vault = { pendingTxs: { list: async () => records } };
    const builds = createSiteBuilds({ vault, chainRegistry, sdkRegistry: { get: () => sdk }, freeCoins });
    for (const key of keys) {
        builds.open(key, {
            chainId, address: 'own', approvedActionString, claim,
            read: async () => ({ actionData, source: { address: 'own', publicKey: '02ab' } }),
        });
    }
    return builds;
}
const sent = (fields = {}) => ({
    id: 'sent', chain: 'bitcoin', network: 'mainnet', fromAddress: 'own', status: 'broadcast', ...MINT,
    createdAt: new Date().toISOString(), broadcastAt: null, ...fields,
});
const approval = (fields = {}) => ({ networkFeeSats: '500', ...fields });

beforeEach(() => { compose.mockReset().mockImplementation(async () => composed()); claim.mockReset().mockResolvedValue(undefined); });

describe('the build behind a website request', () => {
    it('is made from free coins, without the donation, and holds none of them', async () => {
        const builds = setup();
        const shown = await builds.show('k');
        expect(compose.mock.calls[0][0]).toMatchObject({
            source: 'own', ownAddresses: ['own'], adsPayout: false, encoderOpts: { pubkey: '02ab', change: 'own', utxos: ['free'] },
        });
        expect(compose.mock.calls[0][0].encoderOpts).not.toHaveProperty('payFeeInNativeCoin');
        expect(shown.releaseEncoderInputs).toHaveBeenCalledTimes(1);
        expect(await builds.approve('k', approval())).toBe('ready');
        expect(builds.approved('k')).toMatchObject({ psbtHex: 'psbt', adsDonation: { included: false } });
        expect(claim).toHaveBeenCalledWith(sdk, 'psbt');
    });

    it('pays the protocol fee in coin where that is the rule', async () => {
        await setup({ chainId: 'dogecoin-mainnet' }).show('k');
        expect(compose.mock.calls[0][0].encoderOpts.payFeeInNativeCoin).toBe(true);
    });

    it.each([['bitcoin', 'BTC'], ['litecoin', 'LTC'], ['dogecoin', 'DOGE']])('asks no protocol fee for a plain %s payment', async (coin, TICK) => {
        compose.mockImplementation(async () => composed({ bareNativePayment: true }));
        const params = { TICK, AMOUNT: '0.01', DESTINATION: 'payee' };
        const plain = { action: 'SEND', params };
        const builds = setup({ chainId: `${coin}-mainnet`, actionData: plain, approvedActionString: `SEND|0|${TICK}|0.01|payee` });
        await builds.show('k');
        expect(compose.mock.calls[0][0].encoderOpts).not.toHaveProperty('payFeeInNativeCoin');
        // With a memo it is an action again.
        const withMemo = { action: 'SEND', params: { ...params, MEMO: 'hi' } };
        await setup({ chainId: `${coin}-mainnet`, actionData: withMemo }).show('k');
        expect(Boolean(compose.mock.calls[1][0].encoderOpts.payFeeInNativeCoin)).toBe(coin !== 'bitcoin');
    });

    it.each([
        ['the window showed no fee', { networkFeeSats: undefined }],
        ['the window showed another fee', { networkFeeSats: '499' }],
    ])('is not signed when %s', async (_label, fields) => {
        const builds = setup();
        await builds.show('k');
        expect(await builds.approve('k', approval(fields))).toBe('changed');
        expect(claim).not.toHaveBeenCalled();
        expect(builds.approved('k')).toBeNull();
    });

    it('is signed without a readable fee only when the window named it as unknown', async () => {
        for (const [networkFeeSats, verdict] of [[undefined, 'changed'], ['500', 'changed'], [null, 'ready']]) {
            compose.mockImplementation(async () => composed({ networkFeeSats: null }));
            const builds = setup();
            await builds.show('k');
            expect(await builds.approve('k', approval({ networkFeeSats }))).toBe(verdict);
        }
        // A build that has a fee is not signed under "unknown".
        compose.mockImplementation(async () => composed());
        const builds = setup();
        await builds.show('k');
        expect(await builds.approve('k', approval({ networkFeeSats: null }))).toBe('changed');
    });

    it('is not signed when its protocol fee is another than the one shown', async () => {
        for (const [protocolFeeSats, signed] of [[undefined, false], ['899', false], ['901', false], ['900', true]]) {
            compose.mockImplementation(async () => composed({ protocolFeeSats: 900 }));
            const builds = setup();
            await builds.show('k');
            expect(await builds.approve('k', approval({ protocolFeeSats }))).toBe(signed ? 'ready' : 'changed');
            expect(builds.approved('k') !== null).toBe(signed);
        }
    });

    it('is not signed when another send took its coin', async () => {
        const builds = setup();
        await builds.show('k');
        claim.mockRejectedValueOnce(new Error('spent'));
        expect(await builds.approve('k', approval())).toBe('changed');
        // The request goes on with the next build the window shows.
        compose.mockImplementation(async () => composed({ psbt: 'next', networkFeeSats: 700 }));
        await builds.show('k');
        expect(await builds.approve('k', approval())).toBe('changed');
        expect(await builds.approve('k', approval({ networkFeeSats: '700' }))).toBe('ready');
        expect(builds.approved('k')).toMatchObject({ psbtHex: 'next' });
    });

    it('is not shown when it carries another action than the approved one', async () => {
        expect(await setup({ approvedActionString: 'MINT|0|JDOG|2' }).show('k')).toBeNull();
    });

    it('is made anew each time the window asks', async () => {
        const builds = setup();
        await builds.show('k');
        compose.mockImplementation(async () => composed({ psbt: 'newer', networkFeeSats: 600 }));
        expect((await builds.show('k')).psbt).toBe('newer');
        expect(await builds.approve('k', approval({ networkFeeSats: '600' }))).toBe('ready');
        expect(builds.approved('k')).toMatchObject({ psbtHex: 'newer' });
    });

    it('is gone once the request is closed or unknown', async () => {
        const builds = setup();
        builds.close('k');
        expect(builds.approved('k')).toBeNull();
        expect(await builds.show('k')).toBeNull();
        expect(await builds.show(undefined)).toBeNull();
        expect(await builds.approve('k', approval())).toBe('changed');
    });
});

describe('why a build cannot be made', () => {
    afterEach(() => vi.useRealTimers());

    it('is kept until the next build, which may have another reason or none', async () => {
        const builds = setup();
        compose.mockRejectedValueOnce(new Error('insufficient funds'));
        await builds.show('k');
        expect(builds.refusal('k').message).toBe('insufficient funds');
        await builds.show('k');
        expect(builds.refusal('k')).toBeNull();
        expect(builds.refusal('gone')).toBeNull();
    });

    it('is named by the wallet where it knows more', async () => {
        const nameRefusal = vi.fn(async () => new Error('set aside'));
        const builds = createSiteBuilds({
            vault: {}, chainRegistry, sdkRegistry: { get: () => sdk }, nameRefusal,
            freeCoins: async () => { throw new Error('short'); },
        });
        builds.open('k', { chainId: 'bitcoin-mainnet', address: 'own', read: async () => ({ actionData: MINT, source: { address: 'own' } }) });
        expect(await builds.show('k')).toBeNull();
        expect(nameRefusal).toHaveBeenCalledWith(expect.objectContaining({ message: 'short' }), 'bitcoin-mainnet', 'own');
        expect(builds.refusal('k').message).toBe('set aside');
    });

    it('is the time limit when the encoder stays silent', async () => {
        vi.useFakeTimers();
        compose.mockImplementation(() => new Promise(() => {}));
        const builds = setup();
        const shown = builds.show('k');
        await vi.advanceTimersByTimeAsync(SITE_BUILD_TIMEOUT_MS);
        expect(await shown).toBeNull();
        expect(builds.refusal('k')).toMatchObject({ code: 'ENCODER_TIMEOUT' });
    });
});

describe('two approvals at the same time', () => {
    afterEach(() => vi.useRealTimers());
    const both = async (options) => {
        const builds = setup({ keys: ['one', 'two'], ...options });
        await builds.show('one');
        await builds.show('two');
        return builds;
    };
    /** A claim that waits until it is let go. */
    const heldClaim = () => {
        let go;
        claim.mockImplementationOnce(() => new Promise((resolve) => { go = resolve; }));
        return () => go();
    };

    it('are checked one after another, so the second one sees the first', async () => {
        const builds = await both();
        const release = heldClaim();
        const first = builds.approve('one', approval());
        const second = builds.approve('two', approval());
        await vi.waitFor(() => expect(claim).toHaveBeenCalledTimes(1));
        release();
        expect(await Promise.all([first, second])).toEqual(['ready', 'paidBefore']);
        expect(claim).toHaveBeenCalledTimes(1);
    });

    it('go on after one that failed', async () => {
        const list = vi.fn().mockRejectedValueOnce(new Error('locked')).mockResolvedValue([]);
        const builds = createSiteBuilds({ vault: { pendingTxs: { list } }, chainRegistry, sdkRegistry: { get: () => sdk }, freeCoins });
        for (const key of ['one', 'two']) {
            builds.open(key, {
                chainId: 'bitcoin-mainnet', address: 'own', approvedActionString: 'MINT|0|JDOG|1', claim,
                read: async () => ({ actionData: MINT, source: { address: 'own', publicKey: '02ab' } }),
            });
            await builds.show(key);
        }
        const first = builds.approve('one', approval());
        const second = builds.approve('two', approval());
        await expect(first).rejects.toThrow('locked');
        expect(await second).toBe('ready');
    });

    it('go on after one whose check never ends, and that one signs nothing when it ends late', async () => {
        const builds = await both();
        vi.useFakeTimers();
        const release = heldClaim();
        const first = builds.approve('one', approval());
        const second = builds.approve('two', approval());
        await vi.advanceTimersByTimeAsync(SITE_BUILD_TIMEOUT_MS);
        expect(await first).toBe('changed');
        expect(await second).toBe('ready');
        release();
        await vi.advanceTimersByTimeAsync(0);
        expect(builds.approved('one')).toBeNull();
        // It can be approved again, now under the line that the payment went out.
        expect(await builds.approve('one', approval())).toBe('paidBefore');
        expect(await builds.approve('one', approval({ paidBefore: 'two' }))).toBe('ready');
    });

    it('give nothing to a window that closed while it waited', async () => {
        const builds = await both();
        const release = heldClaim();
        const first = builds.approve('one', approval());
        const second = builds.approve('two', approval());
        await vi.waitFor(() => expect(claim).toHaveBeenCalledTimes(1));
        builds.close('one');
        builds.close('two');
        release();
        expect(await Promise.all([first, second])).toEqual(['changed', 'changed']);
        expect(claim).toHaveBeenCalledTimes(1);
    });
});

describe('a payment that already went out', () => {
    const verdict = async (records, shown, options) => {
        const builds = setup({ records, ...options });
        await builds.show('k');
        return [await builds.paidBefore('k'), await builds.approve('k', approval(shown))];
    };

    it('is signed only when the window named that very payment', async () => {
        expect(await verdict([sent()])).toEqual(['sent', 'paidBefore']);
        expect(claim).not.toHaveBeenCalled();
        expect(await verdict([sent()], { paidBefore: 'older' })).toEqual(['sent', 'paidBefore']);
        expect(await verdict([sent()], { paidBefore: 'sent' })).toEqual(['sent', 'ready']);
    });

    it.each(['signed', 'queued', 'broadcasting', 'broadcast', 'indexed'])('counts while it is %s', async (status) => {
        expect(await verdict([sent({ status })])).toEqual(['sent', 'paidBefore']);
    });

    it.each([
        ['it was never signed', { status: 'composing' }],
        ['it failed', { status: 'failed' }],
        ['another one replaced it', { status: 'rbf-replaced' }],
        ['it is older than a day', { createdAt: new Date(Date.now() - PAID_BEFORE_MS - 60_000).toISOString() }],
        ['another address paid it', { fromAddress: 'other' }],
        ['it went out on another chain', { chain: 'litecoin' }],
        ['it went out on another network', { network: 'testnet' }],
        ['it paid another amount', { params: { TICK: 'JDOG', AMOUNT: '2' } }],
        ['it cannot be read', { params: null }],
    ])('does not count when %s', async (_label, fields) => {
        expect(await verdict([sent(fields)])).toEqual([null, 'ready']);
    });

    it('is the newest one when there are several', async () => {
        const older = sent({ id: 'older', createdAt: new Date(Date.now() - 60_000).toISOString() });
        expect((await verdict([older, sent()]))[0]).toBe('sent');
    });

    it('counts while another window\'s approval is still being signed', async () => {
        const builds = setup({ keys: ['k', 'other'] });
        await builds.show('k');
        await builds.show('other');
        expect(await builds.approve('other', approval())).toBe('ready');
        expect(await builds.approve('k', approval())).toBe('paidBefore');
        builds.close('other');
        expect(await builds.approve('k', approval())).toBe('ready');
    });

    it('signs nothing when the stored payments cannot be read', async () => {
        const builds = createSiteBuilds({
            vault: { pendingTxs: { list: async () => { throw new Error('locked'); } } }, chainRegistry, sdkRegistry: { get: () => sdk }, freeCoins,
        });
        builds.open('k', {
            chainId: 'bitcoin-mainnet', address: 'own', approvedActionString: 'MINT|0|JDOG|1', claim,
            read: async () => ({ actionData: MINT, source: { address: 'own', publicKey: '02ab' } }),
        });
        await builds.show('k');
        await expect(builds.approve('k', approval())).rejects.toThrow('locked');
        expect(builds.approved('k')).toBeNull();
    });

    it('is told apart by what it pays, not by how that is written', () => {
        expect(paymentOf('SEND|0|BTC|0.010|bc1qab')).toBe(paymentOf('send|0|btc|0.01|BC1QAB'));
        expect(paymentOf('SEND|0|BTC|1.0|a')).toBe(paymentOf('SEND|0|BTC|1|a'));
        expect(paymentOf('SEND|0|BTC|100|a')).not.toBe(paymentOf('SEND|0|BTC|1|a'));
        expect(paymentOf('SEND|0|BTC|1|a|invoice 1')).not.toBe(paymentOf('SEND|0|BTC|1|a|invoice 2'));
        expect(paymentOf('BATCH|0|SEND|0|GOLD|1|a;MESSAGE|3|BTC|a|sealed1')).toBe(paymentOf('BATCH|0|SEND|0|GOLD|1|a;MESSAGE|3|BTC|a|sealed2'));
    });
});
