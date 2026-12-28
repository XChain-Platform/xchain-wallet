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
    WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS,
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

const PUBLIC_NETWORKS = [
    ['bitcoin-mainnet', 'BTC', 'BTC', 'LTC'],
    ['bitcoin-testnet', 'TBTC', 'BTC', 'LTC'],
    ['litecoin-mainnet', 'LTC', 'LTC', 'BTC'],
    ['litecoin-testnet', 'TLTC', 'LTC', 'BTC'],
    ['dogecoin-mainnet', 'DOGE', 'DOGE', 'BTC'],
    ['dogecoin-testnet', 'TDOGE', 'DOGE', 'BTC'],
];

function tradeText(giveCoin, getCoin) {
    return `ORDER|0|${giveCoin}|JDOG|1||${getCoin}|XCHAIN|2|||99999999`;
}

async function realReport({ chainId, explorerCoin, actionString, verdict }) {
    const networkSdk = new XChainSDK({ network: chainId, preflight: 'report' });
    Object.defineProperty(networkSdk, 'explorer', { value: {
        coin: explorerCoin,
        getPreflight: async () => ({ blockIndex: CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS[chainId], ...verdict }),
        getToken: async (tick) => ({ tick, decimals: 8 }),
        getBalances: async () => ({ data: [{ tick: 'JDOG', quantity: '500' }], total: 1 }),
    }, configurable: true });
    const raw = await networkSdk.preflight(actionString, {
        chain: chainId, preflight: 'report', bypassCache: true,
    });
    const result = await applyWalletPreflightPolicy({ sdk: networkSdk, chainId, actionString, report: raw });
    return { raw, result };
}

const errorsOf = (current) => current.findings.filter((finding) => finding.severity === 'error');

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

    it('reduces each candidate SDK closure report to one overridable notice on every public network', async () => {
        const cases = [
            ['bitcoin-mainnet', 'BTC', 'LTC'],
            ['bitcoin-testnet', 'TBTC', 'LTC'],
            ['litecoin-mainnet', 'LTC', 'BTC'],
            ['litecoin-testnet', 'TLTC', 'BTC'],
            ['dogecoin-mainnet', 'DOGE', 'BTC'],
            ['dogecoin-testnet', 'TDOGE', 'BTC'],
        ];
        for (const [chainId, explorerCoin, getCoin] of cases) {
            const candidateSdk = new XChainSDK({ network: chainId, preflight: 'report' });
            Object.defineProperty(candidateSdk, 'explorer', { value: {
                coin: explorerCoin,
                getPreflight: async () => ({
                    valid: false,
                    status: CROSS_CHAIN_OFFER_STATUS,
                    blockIndex: CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS[chainId],
                }),
                getToken: async (tick) => ({ tick, decimals: 8 }),
                getBalances: async () => ({ data: [{ tick: 'JDOG', quantity: '500' }], total: 1 }),
            }, configurable: true });
            const actionString = candidateSdk.actions.createAction({
                action: 'ORDER',
                params: {
                    VERSION: '0', GIVE_TICK: 'JDOG', GIVE_AMOUNT: '1',
                    GET_COIN: getCoin, GET_TICK: 'XCHAIN', GET_AMOUNT: '2', EXPIRATION: '99999999',
                },
            }).actionString;
            const raw = await candidateSdk.preflight(actionString, {
                chain: chainId, preflight: 'report', bypassCache: true,
            });
            expect(raw.findings.filter((finding) => finding.severity === 'error').map((finding) => finding.code))
                .toEqual(['VALIDATOR_SEMANTICS', 'DRYRUN_INVALID']);
            const result = await applyWalletPreflightPolicy({
                sdk: candidateSdk, chainId, actionString, report: raw,
            });
            expect(result.findings.filter((finding) => finding.severity === 'error')).toEqual([
                expect.objectContaining({
                    code: 'VALIDATOR_SEMANTICS',
                    overridable: true,
                    data: expect.objectContaining({ status: CROSS_CHAIN_OFFER_STATUS, chainId }),
                }),
            ]);
        }
    });

    it.each(PUBLIC_NETWORKS)('shows one overridable notice for a refused batch command on %s', async (
        chainId, explorerCoin, giveCoin, getCoin,
    ) => {
        const { raw, result } = await realReport({
            chainId,
            explorerCoin,
            actionString: `BATCH|0|${tradeText(giveCoin, getCoin)};${tradeText(giveCoin, giveCoin)}`,
            verdict: {
                valid: true,
                status: 'valid',
                subCommands: [
                    { position: 0, action: 'ORDER', status: CROSS_CHAIN_OFFER_STATUS },
                    { position: 1, action: 'ORDER', status: 'valid' },
                ],
            },
        });
        expect(errorsOf(raw).map((finding) => finding.code))
            .toEqual(['VALIDATOR_SEMANTICS', 'DRYRUN_SUBCOMMAND_INVALID']);
        expect(result.verdict).toBe('fail');
        expect(errorsOf(result)).toEqual([expect.objectContaining({
            overridable: true,
            data: expect.objectContaining({ status: CROSS_CHAIN_OFFER_STATUS, chainId, commandIndex: 0 }),
        })]);
    });

    it.each(PUBLIC_NETWORKS)('keeps every other refused batch command beside the notice on %s', async (
        chainId, explorerCoin, giveCoin, getCoin,
    ) => {
        const { result } = await realReport({
            chainId,
            explorerCoin,
            actionString: `BATCH|0|${tradeText(giveCoin, getCoin)};${tradeText(giveCoin, giveCoin)}`,
            verdict: {
                valid: true,
                status: 'valid',
                subCommands: [
                    { position: 0, action: 'ORDER', status: CROSS_CHAIN_OFFER_STATUS },
                    { position: 1, action: 'ORDER', status: 'invalid: TICK (reserved)' },
                ],
            },
        });
        expect(errorsOf(result).map((finding) => [finding.data.commandIndex, finding.data.status, finding.overridable]))
            .toEqual([
                [0, CROSS_CHAIN_OFFER_STATUS, true],
                [1, 'invalid: TICK (reserved)', false],
            ]);
    });

    it.each(PUBLIC_NETWORKS)('shows one overridable notice at the start height when the network accepts on %s', async (
        chainId, explorerCoin, giveCoin, getCoin,
    ) => {
        const trade = tradeText(giveCoin, getCoin);
        const accepted = { valid: true, status: 'valid' };
        const cases = [
            [trade, accepted, undefined],
            [`BATCH|0|${trade};${tradeText(giveCoin, giveCoin)}`, {
                ...accepted,
                subCommands: [0, 1].map((position) => ({ position, action: 'ORDER', status: 'valid' })),
            }, 0],
        ];
        for (const [actionString, verdict, commandIndex] of cases) {
            const { raw, result } = await realReport({ chainId, explorerCoin, actionString, verdict });
            expect(errorsOf(raw)).toEqual([]);
            expect(raw.findings).toContainEqual(expect.objectContaining({
                code: 'VALIDATOR_SEMANTICS', severity: 'info',
            }));
            expect(result.verdict).toBe('fail');
            expect(errorsOf(result)).toEqual([expect.objectContaining({
                code: CROSS_CHAIN_OFFER_FINDING,
                overridable: true,
                data: expect.objectContaining({ status: CROSS_CHAIN_OFFER_STATUS, chainId }),
            })]);
            expect(errorsOf(result)[0].data.commandIndex).toBe(commandIndex);
        }
    });

    it.each([
        ['DRYRUN_INVALID', null],
        ['DRYRUN_SUBCOMMAND_INVALID', 0],
        [CROSS_CHAIN_OFFER_FINDING, null],
    ])('makes an exact %s closure refusal the single overridable notice', async (code, commandIndex) => {
        const chainId = 'bitcoin-testnet';
        const trade = tradeText('BTC', 'LTC');
        const refusal = {
            code, severity: 'error', overridable: false,
            data: {
                status: CROSS_CHAIN_OFFER_STATUS,
                ...(commandIndex === null ? {} : { commandIndex }),
            },
        };
        const result = await applyWalletPreflightPolicy({
            sdk, chainId, actionString: commandIndex === null ? trade : `BATCH|0|${trade}`,
            report: report(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS[chainId], [refusal]),
        });
        expect(result.findings).toEqual([{
            ...refusal, overridable: true, data: { ...refusal.data, chainId },
        }]);
    });

    it.each(['DRYRUN_INVALID', 'DRYRUN_SUBCOMMAND_INVALID'])(
        'keeps a %s refusal with any other status as the network reported it',
        async (code) => {
            const chainId = 'bitcoin-mainnet';
            const refusal = {
                code, severity: 'error', overridable: false, data: { status: 'invalid: GET_COIN (unknown)' },
            };
            const result = await applyWalletPreflightPolicy({
                sdk, chainId, actionString: tradeText('BTC', 'BTC'),
                report: report(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS[chainId], [refusal]),
            });
            expect(result.findings).toEqual([refusal]);
        },
    );

    it('recognizes the SDK 1.0.10 refusal shape by code and exact status only', async () => {
        const start = CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet'];
        const oldShape = await applyWalletPreflightPolicy({
            sdk, chainId: 'bitcoin-mainnet', actionString: crossOrder(),
            report: report(start, [{
                code: 'DRYRUN_INVALID', severity: 'error', overridable: true,
                data: { status: CROSS_CHAIN_OFFER_STATUS },
            }]),
        });
        expect(oldShape.findings).toEqual([expect.objectContaining({
            code: 'DRYRUN_INVALID', overridable: true,
            data: expect.objectContaining({ status: CROSS_CHAIN_OFFER_STATUS }),
        })]);

        const hardStops = await applyWalletPreflightPolicy({
            sdk, chainId: 'bitcoin-mainnet', actionString: crossOrder(),
            report: report(start, [
                {
                    code: 'CONSENSUS_INVALID', severity: 'error', overridable: false,
                    data: { status: CROSS_CHAIN_OFFER_STATUS },
                },
                {
                    code: 'VALIDATOR_SEMANTICS', severity: 'error', overridable: false,
                    message: `A loose mention of ${CROSS_CHAIN_OFFER_STATUS}.`, data: { field: 'GET_COIN' },
                },
            ]),
        });
        expect(hardStops.findings.filter((finding) => finding.severity === 'error'))
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ code: 'CONSENSUS_INVALID', overridable: false }),
                expect.objectContaining({ code: 'VALIDATOR_SEMANTICS', overridable: false }),
            ]));
    });

    it('applies the next-block contract gas ceiling to direct and batched DEPLOY', async () => {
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
            const nextBlock = await applyWalletPreflightPolicy({
                sdk, chainId: 'bitcoin-mainnet', actionString, report: report(start - 1),
            });
            expect(nextBlock.findings.map((finding) => finding.code)).toContain(CONTRACT_GAS_LIMIT_FINDING);
            const before = await applyWalletPreflightPolicy({
                sdk, chainId: 'bitcoin-mainnet', actionString, report: report(start - 2),
            });
            expect(before.findings.map((finding) => finding.code)).not.toContain(CONTRACT_GAS_LIMIT_FINDING);
        }
        const exact = await applyWalletPreflightPolicy({
            sdk, chainId: 'bitcoin-mainnet', actionString: 'DEPLOY|0|00|250000', report: report(start),
        });
        expect(exact.findings).toEqual([]);
    });

    it.each(Object.entries(WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS)
        .filter(([chainId, start]) => chainId.includes('-') && Number(start) > 12))(
        'uses the scheduled next-block ceiling around %s',
        async (chainId, start) => {
            const actionString = 'DEPLOY|0|00|300000';
            for (const offset of [-13, -12, -2]) {
                const result = await applyWalletPreflightPolicy({
                    sdk, chainId, actionString, report: report(start + offset),
                });
                expect(result.findings.map((finding) => finding.code), `${chainId}:${offset}`)
                    .not.toContain(CONTRACT_GAS_LIMIT_FINDING);
            }
            for (const offset of [-1, 0, 1, 12]) {
                const result = await applyWalletPreflightPolicy({
                    sdk, chainId, actionString, report: report(start + offset),
                });
                expect(result.findings.map((finding) => finding.code), `${chainId}:${offset}`)
                    .toContain(CONTRACT_GAS_LIMIT_FINDING);
            }
        },
    );

    it('does not claim the closure started when the height cannot be read', async () => {
        const getStatus = vi.fn(async () => ({
            last_block: { BTC: CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet'] },
        }));
        const localSdk = { decoder: sdk.decoder, explorer: { coin: 'BTC' }, getStatus };
        const result = await applyWalletPreflightPolicy({
            sdk: localSdk,
            chainId: 'bitcoin-mainnet',
            actionString: crossOrder(),
            report: null,
            allowHeightRequest: false,
        });
        expect(getStatus).not.toHaveBeenCalled();
        expect(result).toBeNull();
        for (const chainId of Object.keys(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS)) {
            const unknown = await applyWalletPreflightPolicy({
                sdk, chainId, actionString: crossOrder(), report: report(undefined),
                allowHeightRequest: false,
            });
            expect(unknown.findings.map((finding) => finding.code)).not.toContain(CROSS_CHAIN_OFFER_FINDING);
        }
    });
});
