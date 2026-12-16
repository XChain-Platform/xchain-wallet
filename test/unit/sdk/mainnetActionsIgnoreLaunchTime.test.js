// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { composeForConfirm } from '../../../packages/core/src/flows/composeForConfirm.js';
import { prebuiltPsbtFromComposed } from '../../../packages/core/src/flows/prebuiltPsbtFromComposed.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';

const BEFORE_LAUNCH_MS = 1798761599000;
const CHAIN_ID = 'bitcoin-mainnet';
const SOURCE = 'bc1qunlistedsource';

const CASES = [
    {
        label: 'STAKE v1',
        actionData: { action: 'STAKE', params: { VERSION: '1', TICK: 'JDOG', AMOUNT: '10', DURATION: '30' } },
        actionString: 'STAKE|1|JDOG|10|30',
        version: 1,
    },
    {
        label: 'ISSUE',
        actionData: { action: 'ISSUE', params: { TICK: 'JDOG', MAX: '1000', DIVISIBLE: '1' } },
        actionString: 'ISSUE|0|JDOG|1000|1',
        version: 0,
    },
];

function harness(testCase) {
    const createTx = vi.fn(async () => ({ psbt: `PSBT-${testCase.actionData.action}`, encoding: 'OP_RETURN' }));
    const broadcastTx = vi.fn(async () => ({ txid: `txid-${testCase.actionData.action}` }));
    const createAction = vi.fn(() => ({
        actionString: testCase.actionString,
        action: testCase.actionData.action,
        version: testCase.version,
    }));
    const sdk = {
        actions: { createAction },
        encoder: { createTx, broadcastTx },
        wallet: {
            getBitcoinNetwork: () => ({ dustThreshold: 546 }),
            decomposePsbt: () => ({ inputs: [{}], outputs: [] }),
        },
    };
    const descriptor = { id: CHAIN_ID, coin: 'bitcoin', networkKind: 'mainnet' };
    const settings = createDefaultSettings();
    settings.ads = { ...settings.ads, perTransaction: '0' };
    return {
        sdk,
        createTx,
        broadcastTx,
        createAction,
        sdkRegistry: { get: () => sdk },
        chainRegistry: { get: () => descriptor },
        vault: { settings: { get: async () => structuredClone(settings) } },
        signer: {
            kind: 'software',
            signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: `txid-${testCase.actionData.action}` })),
        },
    };
}

afterEach(() => vi.useRealTimers());

describe('mainnet actions before the former launch time', () => {
    it.each(CASES)('composes, signs and broadcasts $label', async (testCase) => {
        vi.useFakeTimers();
        vi.setSystemTime(BEFORE_LAUNCH_MS);
        const h = harness(testCase);
        const encoderOpts = { pubkey: '02aa', change: SOURCE, sourceAddress: SOURCE };
        const composed = await composeForConfirm({
            sdkRegistry: h.sdkRegistry,
            chainRegistry: h.chainRegistry,
            vault: h.vault,
            chainId: CHAIN_ID,
            actionData: testCase.actionData,
            encoderOpts,
            source: SOURCE,
        });

        const result = await submitWithSigner({
            sdkRegistry: h.sdkRegistry,
            chainRegistry: h.chainRegistry,
            chainId: CHAIN_ID,
            actionData: testCase.actionData,
            encoderOpts,
            signer: h.signer,
            signingPaths: [{ inputIndex: 0, path: 'm/0' }],
            prebuiltPsbt: prebuiltPsbtFromComposed(composed),
        });

        expect(h.createAction).toHaveBeenCalledOnce();
        expect(h.createTx).toHaveBeenCalledOnce();
        expect(h.signer.signPsbt).toHaveBeenCalledOnce();
        expect(h.broadcastTx).toHaveBeenCalledWith(`TX(PSBT-${testCase.actionData.action})`);
        expect(result.txid).toBe(`txid-${testCase.actionData.action}`);
    });

    it('contains no wallet runtime launch-time gate', () => {
        const roots = [join(process.cwd(), 'packages', 'core', 'src'), join(process.cwd(), 'packages', 'extension', 'src')];
        const sourceFiles = [];
        const collect = (dir) => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                const path = join(dir, entry.name);
                if (entry.isDirectory()) collect(path);
                else if (/\.(?:c|m)?jsx?$/.test(entry.name)) sourceFiles.push(path);
            }
        };
        roots.forEach(collect);
        const forbidden = /mainnetPrelaunch|assertMainnetActionAllowed|MainnetPrelaunchError|MAINNET_PRELAUNCH|MAINNET_LAUNCH_(?:EPOCH|TIME)|1798761600|PRELAUNCH_SEED_SOURCES/;
        const hits = sourceFiles.filter((path) => forbidden.test(readFileSync(path, 'utf8')));
        expect(hits).toEqual([]);
    });
});
