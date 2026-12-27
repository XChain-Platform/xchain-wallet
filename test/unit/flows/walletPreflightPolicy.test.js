// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { XChainSDK } from 'xchain-sdk';
import {
    applyWalletPreflightPolicy,
    CONTRACT_GAS_LIMIT_FINDING,
    CROSS_CHAIN_OFFER_FINDING,
    CROSS_CHAIN_OFFER_STATUS,
} from '../../../packages/core/src/flows/walletPreflightPolicy.js';
import {
    CONTRACT_CALL_GAS_LIMIT,
    CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS,
} from '../../../packages/core/src/flows/protocolActivations.js';

const sdk = new XChainSDK({ network: 'bitcoin-mainnet', preflight: false });

function report(stateHeight, findings = []) {
    return { schemaVersion: 1, verdict: 'pass', stateHeight, findings, checksRun: [] };
}

function crossOrder(params = {}) {
    return sdk.actions.createAction({
        action: 'ORDER',
        params: {
            VERSION: '0',
            GIVE_TICK: 'JDOG',
            GIVE_AMOUNT: '1',
            GET_COIN: 'LTC',
            GET_TICK: 'XCHAIN',
            GET_AMOUNT: '2',
            EXPIRATION: '99',
            ...params,
        },
    }).actionString;
}

describe('wallet pre-flight policy', () => {
    it('adds the overridable plain cross-chain notice at each public-network start height', async () => {
        for (const [chainId, start] of Object.entries(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS)) {
            const at = await applyWalletPreflightPolicy({
                sdk, chainId, actionString: crossOrder(), report: report(start),
            });
            expect(at.verdict).toBe('fail');
            expect(at.findings).toContainEqual(expect.objectContaining({
                code: CROSS_CHAIN_OFFER_FINDING,
                severity: 'error',
                overridable: true,
                data: expect.objectContaining({ status: CROSS_CHAIN_OFFER_STATUS }),
            }));
            const before = await applyWalletPreflightPolicy({
                sdk, chainId, actionString: crossOrder(), report: report(start - 1),
            });
            expect(before.findings).toEqual([]);
        }
    });

    it('judges the encoded fields after missing coins and alternate key spellings normalize', async () => {
        const missingGiveCoin = crossOrder();
        const aliases = crossOrder({
            GET_COIN: undefined,
            getCoin: 'DOGE',
            give_coin: 'BTC',
        });
        expect(sdk.decoder.parse(missingGiveCoin).params.GIVE_COIN).toBe('BTC');
        expect(sdk.decoder.parse(aliases).params).toMatchObject({ GIVE_COIN: 'BTC', GET_COIN: 'DOGE' });
        for (const actionString of [missingGiveCoin, aliases]) {
            const result = await applyWalletPreflightPolicy({
                sdk,
                chainId: 'bitcoin-mainnet',
                actionString,
                report: report(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet']),
            });
            expect(result.findings.map((finding) => finding.code)).toContain(CROSS_CHAIN_OFFER_FINDING);
        }
    });

    it.each(['', '00', '0.0'])('treats nested BATCH version %j as encoded version zero', async (version) => {
        const command = `ORDER|${version}|BTC|JDOG|1||LTC|XCHAIN|2|||99`;
        const actionString = `BATCH|0|${command}`;
        expect(sdk.decoder.parse(actionString).commands[0].version).toBe(0);
        const result = await applyWalletPreflightPolicy({
            sdk,
            chainId: 'bitcoin-mainnet',
            actionString,
            report: report(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet']),
        });
        expect(result.findings).toContainEqual(expect.objectContaining({
            code: CROSS_CHAIN_OFFER_FINDING,
            data: expect.objectContaining({ commandIndex: 0 }),
        }));
    });

    it('does not flag same-chain creates, cancels, regtest, or pre-start actions', async () => {
        const start = CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet'];
        const cases = [
            ['bitcoin-mainnet', crossOrder({ GET_COIN: 'BTC' }), start],
            ['bitcoin-mainnet', 'ORDER|1|123', start],
            ['bitcoin-regtest', crossOrder(), Number.MAX_SAFE_INTEGER],
            ['bitcoin-mainnet', crossOrder(), start - 1],
        ];
        for (const [chainId, actionString, stateHeight] of cases) {
            const result = await applyWalletPreflightPolicy({
                sdk, chainId, actionString, report: report(stateHeight),
            });
            expect(result.findings.map((finding) => finding.code)).not.toContain(CROSS_CHAIN_OFFER_FINDING);
        }
    });

    it('keeps an exact network refusal overridable and supplies local findings after a timeout', async () => {
        const start = CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet'];
        const network = await applyWalletPreflightPolicy({
            sdk,
            chainId: 'bitcoin-mainnet',
            actionString: crossOrder(),
            report: report(start, [{
                code: 'CONSENSUS_INVALID', severity: 'error', overridable: false,
                data: { status: CROSS_CHAIN_OFFER_STATUS },
            }]),
        });
        expect(network.findings[0].overridable).toBe(true);

        const timedOutSdk = {
            decoder: sdk.decoder,
            explorer: { coin: 'BTC' },
            getStatus: async () => { throw new Error('timeout'); },
        };
        const local = await applyWalletPreflightPolicy({
            sdk: timedOutSdk, chainId: 'bitcoin-mainnet', actionString: crossOrder(), report: null,
        });
        expect(local.findings.map((finding) => finding.code)).toContain(CROSS_CHAIN_OFFER_FINDING);
    });

    it('warns without failing direct and batched DEPLOY gas above 250000 from the start height', async () => {
        const start = CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet'];
        for (const actionString of [
            'DEPLOY|0|00|250001',
            'BATCH|0|DEPLOY|0|00|250001',
        ]) {
            const active = await applyWalletPreflightPolicy({
                sdk, chainId: 'bitcoin-mainnet', actionString, report: report(start),
            });
            expect(active.findings).toContainEqual(expect.objectContaining({
                code: CONTRACT_GAS_LIMIT_FINDING,
                severity: 'warning',
                data: expect.objectContaining({ limit: CONTRACT_CALL_GAS_LIMIT, requested: 250001 }),
            }));
            expect(active.verdict).toBe('warn');
            expect(active.findings.find((finding) => finding.code === CONTRACT_GAS_LIMIT_FINDING))
                .not.toHaveProperty('overridable');
            const before = await applyWalletPreflightPolicy({
                sdk, chainId: 'bitcoin-mainnet', actionString, report: report(start - 1),
            });
            expect(before.findings.map((finding) => finding.code)).not.toContain(CONTRACT_GAS_LIMIT_FINDING);
        }
        const exact = await applyWalletPreflightPolicy({
            sdk, chainId: 'bitcoin-mainnet', actionString: 'DEPLOY|0|00|250000', report: report(start),
        });
        expect(exact.findings).toEqual([]);
    });

    it('uses a local report height without making a height request', async () => {
        const getStatus = vi.fn(async () => ({ last_block: { BTC: 982_200 } }));
        const localSdk = { decoder: sdk.decoder, explorer: { coin: 'BTC' }, getStatus };
        const result = await applyWalletPreflightPolicy({
            sdk: localSdk,
            chainId: 'bitcoin-mainnet',
            actionString: crossOrder(),
            report: null,
            allowHeightRequest: false,
        });
        expect(getStatus).not.toHaveBeenCalled();
        expect(result.findings).toContainEqual(expect.objectContaining({
            code: CROSS_CHAIN_OFFER_FINDING,
        }));
    });
});
