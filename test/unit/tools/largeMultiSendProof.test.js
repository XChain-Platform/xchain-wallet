// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import {
    buildTestnetTopUpRemoteCommand,
    generateRecipientRows,
    liveRuntime,
    reconcileRecipients,
    resumeWorker,
    waitForEncoderUtxo,
    xchainMintAmount,
} from '../../../tools/regtest/largeMultiSendProof.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const DRIVE = path.join(ROOT, 'tools/regtest/largeMultiSendProof.mjs');

function run(args, env = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [DRIVE, ...args], {
            cwd: ROOT,
            env: { ...process.env, ...env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let output = '';
        child.stdout.on('data', (chunk) => { output += chunk; });
        child.stderr.on('data', (chunk) => { output += chunk; });
        child.on('error', reject);
        child.on('close', (code, signal) => resolve({ code, signal, output }));
    });
}

function runShell(command, env = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn('sh', ['-c', command], {
            cwd: ROOT,
            env: { ...process.env, ...env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let output = '';
        child.stdout.on('data', (chunk) => { output += chunk; });
        child.stderr.on('data', (chunk) => { output += chunk; });
        child.on('error', reject);
        child.on('close', (code, signal) => resolve({ code, signal, output }));
    });
}

async function installFakeTopUpCli(scratch) {
    const fakeCli = path.join(scratch, 'fake-bitcoin-cli.sh');
    await writeFile(fakeCli, `#!/bin/sh
if [ "$1" = getblockchaininfo ]; then
    printf '{"chain":"%s"}\\n' "\${TOPUP_CHAIN:-testnet4}"
elif [ "$1" = validateaddress ]; then
    printf '{"isvalid":%s}\\n' "\${TOPUP_VALID:-true}"
else
    node -e 'require("node:fs").writeFileSync(process.env.TOPUP_CAPTURE, JSON.stringify(process.argv.slice(1)))' -- "$@"
fi
`);
    await chmod(fakeCli, 0o700);
    return fakeCli;
}

function liveSdkDouble({
    onConstruct = () => {},
    onDerive = () => {},
    getBalancesBatch = async () => ({}),
    getToken = async () => null,
    getUTXOs = async () => [],
    submitAction = async () => {},
} = {}) {
    return class FakeLiveSDK {
        constructor(options) {
            onConstruct(options);
            this.wallet = {
                generateKeyPair() {
                    return { publicKeyHex: `02${'11'.repeat(32)}`, wif: 'fake-regtest-wif' };
                },
                deriveAddress(publicKey, deriveOptions) {
                    onDerive(publicKey, deriveOptions);
                    return 'fake-regtest-address';
                },
            };
            this.getBalancesBatch = getBalancesBatch;
            this.getToken = getToken;
            this.getUTXOs = getUTXOs;
            this.submitAction = submitAction;
        }
    };
}

async function generateFakeRows(rows) {
    const priorFakeSdk = process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK;
    process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK = '1';
    try {
        return (await generateRecipientRows({ rows, runtime: {} })).rows;
    } finally {
        if (priorFakeSdk === undefined) delete process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK;
        else process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK = priorFakeSdk;
    }
}

describe('large multi-send proof drive', () => {
    it('reads 45 recipients and the sender within the SDK batch address limit', async () => {
        const generated = await generateFakeRows(46);
        const recipients = generated.slice(0, 45);
        const sender = generated[45].address;
        const quantities = new Map(recipients.map((row) => [row.address, row.amount]));
        quantities.set(sender, '0');
        const calls = [];
        let activeCalls = 0;
        let maximumActiveCalls = 0;
        const sdk = {
            async getBalancesBatch(addresses) {
                if (addresses.length > 20) throw new Error('SDK batch address limit exceeded');
                calls.push([...addresses]);
                activeCalls += 1;
                maximumActiveCalls = Math.max(maximumActiveCalls, activeCalls);
                await Promise.resolve();
                activeCalls -= 1;
                return Object.fromEntries(addresses.map((address) => [address, {
                    balances: { data: [{ tick: 'PROOF', quantity: quantities.get(address) }] },
                }]));
            },
        };
        const csv = `address,amount\n${recipients.map((row) => `${row.address},${row.amount}`).join('\n')}\n`;
        const senderBefore = recipients.reduce((sum, row) => sum + BigInt(row.amount), 0n).toString();

        const result = await reconcileRecipients({
            network: 'regtest', tick: 'PROOF', csv, sdk, sender, senderBefore,
        });

        expect(calls.map((addresses) => addresses.length)).toEqual([20, 20, 6]);
        expect(calls.every((addresses) => addresses.length <= 20)).toBe(true);
        expect(maximumActiveCalls).toBe(1);
        expect(result).toMatchObject({ recipients: 45, creditedOnce: 45, failures: [] });
    });

    it('retries an explorer 429 after the hinted delay plus one second', async () => {
        const [recipient, sender] = await generateFakeRows(2);
        const limited = Object.assign(
            new Error('Explorer returned HTTP 429 for /TBTC/api/balances; retry after 2 seconds'),
            { name: 'SDKRateLimitedError', status: 429, retryAfterSeconds: 2 },
        );
        const getBalancesBatch = vi.fn()
            .mockRejectedValueOnce(limited)
            .mockImplementation(async (addresses) => Object.fromEntries(addresses.map((address) => [
                address,
                { balances: { data: [{
                    tick: 'PROOF', quantity: address === recipient.address ? recipient.amount : '0',
                }] } },
            ])));
        const csv = `address,amount\n${recipient.address},${recipient.amount}\n`;

        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));
        const startedAt = Date.now();
        try {
            const reconciliation = reconcileRecipients({
                network: 'regtest', tick: 'PROOF', csv,
                sdk: { getBalancesBatch }, sender: sender.address, senderBefore: recipient.amount,
            });
            await Promise.resolve();
            await vi.advanceTimersByTimeAsync(2_999);
            expect(getBalancesBatch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            await expect(reconciliation).resolves.toMatchObject({ creditedOnce: 1, failures: [] });
            expect(getBalancesBatch).toHaveBeenCalledTimes(2);
            expect(Date.now() - startedAt).toBe(3_000);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not retry a non-429 balance error', async () => {
        const [recipient, sender] = await generateFakeRows(2);
        const failure = new Error('explorer connection failed');
        const getBalancesBatch = vi.fn().mockRejectedValue(failure);
        const csv = `address,amount\n${recipient.address},${recipient.amount}\n`;

        await expect(reconcileRecipients({
            network: 'regtest', tick: 'PROOF', csv,
            sdk: { getBalancesBatch }, sender: sender.address, senderBefore: recipient.amount,
        })).rejects.toBe(failure);
        expect(getBalancesBatch).toHaveBeenCalledTimes(1);
    });

    it('paces sequential balance chunks with XCHAIN_PROOF_BALANCE_PACE_MS', async () => {
        const generated = await generateFakeRows(21);
        const recipients = generated.slice(0, 20);
        const sender = generated[20];
        const quantities = new Map(recipients.map((row) => [row.address, row.amount]));
        quantities.set(sender.address, '0');
        const getBalancesBatch = vi.fn(async (addresses) => Object.fromEntries(
            addresses.map((address) => [address, {
                balances: { data: [{ tick: 'PROOF', quantity: quantities.get(address) }] },
            }]),
        ));
        const csv = `address,amount\n${recipients.map((row) => `${row.address},${row.amount}`).join('\n')}\n`;
        const senderBefore = recipients.reduce(
            (sum, row) => sum + BigInt(row.amount), 0n,
        ).toString();
        const priorPace = process.env.XCHAIN_PROOF_BALANCE_PACE_MS;
        process.env.XCHAIN_PROOF_BALANCE_PACE_MS = '250';
        vi.useFakeTimers();
        try {
            const reconciliation = reconcileRecipients({
                network: 'regtest', tick: 'PROOF', csv,
                sdk: { getBalancesBatch }, sender: sender.address, senderBefore,
            });
            await vi.advanceTimersByTimeAsync(0);
            expect(getBalancesBatch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(249);
            expect(getBalancesBatch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            await expect(reconciliation).resolves.toMatchObject({ creditedOnce: 20, failures: [] });
            expect(getBalancesBatch.mock.calls.map(([addresses]) => addresses.length)).toEqual([20, 1]);
        } finally {
            vi.useRealTimers();
            if (priorPace === undefined) delete process.env.XCHAIN_PROOF_BALANCE_PACE_MS;
            else process.env.XCHAIN_PROOF_BALANCE_PACE_MS = priorPace;
        }
    });

    it('passes configured localhost regtest endpoints to the live SDK', async () => {
        let receivedOptions;
        let receivedAddressType;
        const XChainSDK = liveSdkDouble({
            onConstruct(options) { receivedOptions = options; },
            onDerive(_publicKey, options) { receivedAddressType = options.type; },
        });

        await liveRuntime({ network: 'regtest' }, {
            XChainSDK,
            env: {
                XCHAIN_REGTEST_EXPLORER_PORT: '28080',
                XCHAIN_REGTEST_ENCODER_PORT: '4023',
                XCHAIN_REGTEST_HUB_PORT: '11000',
            },
        });

        expect(receivedOptions).toEqual({
            network: 'bitcoin-regtest',
            preflight: false,
            explorerUrl: 'localhost',
            explorerPort: 28080,
            encoderUrl: 'localhost',
            encoderPort: 4023,
            hubUrl: 'localhost',
            hubPort: 11000,
        });
        expect(receivedAddressType).toBe('p2wpkh');
    });

    it('waits for the encoder to see funding before the first MINT submit', async () => {
        const events = [];
        let clock = 0;
        let utxoCalls = 0;
        const XChainSDK = liveSdkDouble({
            async getUTXOs() {
                utxoCalls += 1;
                const found = utxoCalls >= 3;
                events.push(`utxos:${found ? 'found' : 'empty'}`);
                return found ? [{ txid: 'funding-tx' }] : [];
            },
            async submitAction({ action }) {
                events.push(`submit:${action}`);
                throw new Error('stop after first submit');
            },
        });
        const runtime = await liveRuntime({ network: 'regtest' }, {
            XChainSDK,
            env: {},
            async remoteBitcoin(args) {
                if (args[0] === 'sendtoaddress') {
                    events.push('fund');
                    return 'funding-tx';
                }
                events.push('mine');
                return 'block-hash';
            },
            waitForUtxoOptions: {
                now: () => clock,
                async sleep(milliseconds) {
                    events.push(`sleep:${milliseconds}`);
                    clock += milliseconds;
                },
            },
        });

        await expect(runtime.prepare({ total: '1', plan: {} })).rejects.toThrow('stop after first submit');
        expect(events).toEqual([
            'fund',
            'mine',
            'utxos:empty',
            'sleep:5000',
            'utxos:empty',
            'sleep:5000',
            'utxos:found',
            'mine',
            'utxos:found',
            'mine',
            'utxos:found',
            'utxos:found',
            'submit:MINT',
        ]);
    });

    it('names the encoder UTXO tracker timeout', async () => {
        await expect(waitForEncoderUtxo({
            sdk: { async getUTXOs() { return []; } },
            address: 'missing-address',
            label: 'regtest funding output block 1',
            timeoutMs: 0,
        })).rejects.toThrow(
            'regtest funding output block 1 did not reach the encoder UTXO tracker before timeout',
        );
    });

    it('preserves the remote sh -c script and positional argument boundaries', async () => {
        const scratchRoot = path.join(ROOT, 'tmp');
        await mkdir(scratchRoot, { recursive: true });
        const scratch = await mkdtemp(path.join(scratchRoot, 'large-multisend-topup-'));
        const fakeCli = await installFakeTopUpCli(scratch);
        const capture = path.join(scratch, 'capture.json');
        const address = `recipient 'quoted' $(exit 91)`;
        const amount = '0.00100000';
        const command = buildTestnetTopUpRemoteCommand({ address, amount, cli: fakeCli });
        const result = await runShell(command, { TOPUP_CAPTURE: capture });

        expect(result, result.output).toMatchObject({ code: 0, signal: null });
        expect(JSON.parse(await readFile(capture, 'utf8'))).toEqual([
            '-rpcwallet=testnet-distribution-stash', 'sendtoaddress', address, amount,
            '', '', 'false', 'false', 'null', 'unset', 'null', '3',
        ]);
    });

    it.each([
        { feeRate: undefined, expected: '3' },
        { feeRate: '7.5', expected: '7.5' },
    ])('passes the $expected sat/vB top-up fee rate', async ({ feeRate, expected }) => {
        const scratchRoot = path.join(ROOT, 'tmp');
        await mkdir(scratchRoot, { recursive: true });
        const scratch = await mkdtemp(path.join(scratchRoot, 'large-multisend-topup-rate-'));
        const fakeCli = await installFakeTopUpCli(scratch);
        const capture = path.join(scratch, 'capture.json');
        const command = buildTestnetTopUpRemoteCommand({
            address: 'recipient-address', amount: '0.00100000', cli: fakeCli, feeRate,
        });
        const result = await runShell(command, { TOPUP_CAPTURE: capture });

        expect(result, result.output).toMatchObject({ code: 0, signal: null });
        expect(JSON.parse(await readFile(capture, 'utf8')).at(-1)).toBe(expected);
    });

    it.each([
        { label: 'a non-testnet chain', chain: 'main', valid: 'true' },
        { label: 'an invalid destination', chain: 'testnet4', valid: 'false' },
    ])('blocks stash funding for $label', async ({ chain, valid }) => {
        const scratchRoot = path.join(ROOT, 'tmp');
        await mkdir(scratchRoot, { recursive: true });
        const scratch = await mkdtemp(path.join(scratchRoot, 'large-multisend-topup-guard-'));
        const fakeCli = await installFakeTopUpCli(scratch);
        const capture = path.join(scratch, 'capture.json');
        const command = buildTestnetTopUpRemoteCommand({
            address: 'recipient-address', amount: '0.00100000', cli: fakeCli,
        });
        const result = await runShell(command, {
            TOPUP_CAPTURE: capture, TOPUP_CHAIN: chain, TOPUP_VALID: valid,
        });

        expect(result.code).not.toBe(0);
        await expect(readFile(capture, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('caps the regtest XCHAIN mint at the hub token MAX_MINT', async () => {
        const submissions = [];
        const XChainSDK = liveSdkDouble({
            getToken: async () => ({ mints: { max: '37' } }),
            getUTXOs: async () => [{ txid: 'funding-tx' }],
            async submitAction(request) {
                submissions.push(request);
                throw new Error('stop after mint');
            },
        });
        const runtime = await liveRuntime({ network: 'regtest' }, {
            XChainSDK,
            env: {},
            remoteBitcoin: async () => 'funding-tx',
        });

        await expect(runtime.prepare({ total: '1', plan: {} })).rejects.toThrow('stop after mint');
        expect(submissions).toEqual([{
            action: 'MINT',
            params: { VERSION: '0', TICK: 'XCHAIN', AMOUNT: '37' },
        }]);
        expect(BigInt(submissions[0].params.AMOUNT)).toBeLessThanOrEqual(37n);
    });

    it.each([
        { balance: '0', expectedActions: ['MINT', 'ISSUE'] },
        { balance: '5', expectedActions: ['ISSUE'] },
    ])('funds a testnet sender holding $balance XCHAIN before ISSUE', async ({ balance, expectedActions }) => {
        const submissions = [];
        const XChainSDK = liveSdkDouble({
            getBalancesBatch: async (addresses) => Object.fromEntries(addresses.map((address) => [address, {
                balances: { data: [{ tick: 'XCHAIN', quantity: balance }] },
            }])),
            getToken: async () => ({ mints: { max: '10000.00000000' } }),
            getUTXOs: async () => [{ txid: 'funding-tx', value: 100_000_000 }],
            async submitAction(request) {
                submissions.push(request);
                if (request.action === 'ISSUE') throw new Error('stop after issue');
            },
        });
        const runtime = await liveRuntime({ network: 'testnet' }, {
            XChainSDK,
            env: {},
            loadTestnetKey: async () => ({
                publicKeyHex: `02${'11'.repeat(32)}`,
                wif: 'fake-testnet-wif',
            }),
        });
        const plan = {
            chain: 'bitcoin-testnet',
            carrier: 'data',
            batches: [{ actionString: 'SEND|0|PROOF|1|destination' }],
        };

        await expect(runtime.prepare({ total: '1', plan })).rejects.toThrow('stop after issue');
        expect(submissions.map(({ action }) => action)).toEqual(expectedActions);
        if (balance === '0') {
            expect(submissions[0]).toEqual({
                action: 'MINT',
                params: { VERSION: '0', TICK: 'XCHAIN', AMOUNT: '10000' },
            });
        }
    });

    it('uses the integer part of a decimal hub MAX_MINT', () => {
        expect(xchainMintAmount({ mints: { max: '10000.00000000' } })).toBe('10000');
    });

    it('refuses a fresh run when its named store already holds a job', async () => {
        const scratchRoot = path.join(ROOT, 'tmp');
        await mkdir(scratchRoot, { recursive: true });
        const scratch = await mkdtemp(path.join(scratchRoot, 'large-multisend-stale-store-'));
        const store = path.join(scratch, 'stale.store.json');
        const report = path.join(scratch, 'report.md');
        await writeFile(store, `${JSON.stringify([{ id: 'old-job' }])}\n`);

        const result = await run([
            '--network', 'regtest', '--rows', '1', '--chain', 'BTC',
            '--report', report, '--store', store,
        ], { XCHAIN_LARGE_MULTISEND_FAKE_SDK: '1' });

        expect(result.code).toBe(1);
        expect(result.output).toContain(store);
        expect(result.output).toContain('already holds a job');
    });

    it('resumes 500 fake-SDK rows with confirmed carriers from only the store and CSV', async () => {
        const scratchRoot = path.join(ROOT, 'tmp');
        await mkdir(scratchRoot, { recursive: true });
        const scratch = await mkdtemp(path.join(scratchRoot, 'large-multisend-proof-'));
        const report = path.join(scratch, 'report.md');
        const result = await run([
            '--network', 'regtest',
            '--rows', '500',
            '--chain', 'BTC',
            '--interrupt-after', '1',
            '--report', report,
        ], { XCHAIN_LARGE_MULTISEND_FAKE_SDK: '1' });

        expect(result, result.output).toMatchObject({ code: 0, signal: null });
        const text = await readFile(report, 'utf8');
        expect(text).toContain('large multisend regtest: PASS');
        expect(text).toContain('recipients=500 credited_once=500');
        expect(text).toContain('resume_input=store,csv');
        expect(text).toContain('resume_plan_source=job_store');
        expect(text).toContain('resume_received_plan=false');
        expect(text).toContain('resumed_stored_signed=1');
        expect(text).toContain('batches=3');
        expect(text).toContain('resume_sign_calls=2');
        expect(text).toContain('interrupt_after=1');

        const preparePid = Number(text.match(/^prepare_pid=(\d+)$/m)?.[1]);
        const resumePid = Number(text.match(/^resume_pid=(\d+)$/m)?.[1]);
        expect(preparePid).toBeGreaterThan(0);
        expect(resumePid).toBeGreaterThan(0);
        expect(resumePid).not.toBe(preparePid);

        const store = JSON.parse(await readFile(report.replace(/\.[^./]+$/, '.store.json'), 'utf8'));
        const job = store[0]?.params?.largeMultiSendJob;
        expect(job).toBeTruthy();
        expect(job.approvedPlan.proof.preparePid).toBe(preparePid);
        expect(job.batches.every((batch) => ['broadcast', 'confirmed'].includes(batch.state))).toBe(true);
    }, 120_000);

    it('waits beyond 11 minutes for a testnet resume to reach indexed balances', async () => {
        const scratchRoot = path.join(ROOT, 'tmp');
        await mkdir(scratchRoot, { recursive: true });
        const scratch = await mkdtemp(path.join(scratchRoot, 'large-multisend-testnet-index-'));
        const report = path.join(scratch, 'report.md');
        const store = path.join(scratch, 'store.json');
        const csv = path.join(scratch, 'recipients.csv');
        const env = {
            XCHAIN_LARGE_MULTISEND_FAKE_SDK: '1',
            XCHAIN_LARGE_MULTISEND_INTERNAL_PHASE: 'prepare',
        };
        const prepared = await run([
            '--network', 'testnet', '--rows', '1', '--chain', 'BTC',
            '--interrupt-after', '1', '--report', report, '--store', store, '--csv', csv,
        ], env);
        expect(prepared, prepared.output).toMatchObject({ code: 75, signal: null });

        const priorFakeSdk = process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK;
        const priorTimeout = process.env.XCHAIN_PROOF_INDEX_TIMEOUT_MS;
        process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK = '1';
        process.env.XCHAIN_PROOF_INDEX_TIMEOUT_MS = '720000';
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));
        const indexedAt = Date.now() + 11 * 60_000;
        let firstReadResolve;
        const firstRead = new Promise((resolve) => { firstReadResolve = resolve; });
        let reads = 0;
        try {
            const resumed = resumeWorker({
                network: 'testnet', chain: 'BTC', report, store, csv, interruptAfter: null,
            }, {
                async reconcile(options) {
                    reads += 1;
                    const sdk = Date.now() < indexedAt
                        ? { async getBalancesBatch() { return {}; } }
                        : options.sdk;
                    const result = await reconcileRecipients({ ...options, sdk });
                    if (reads === 1) firstReadResolve();
                    return result;
                },
            });
            await firstRead;
            await Promise.resolve();
            await vi.advanceTimersByTimeAsync(11 * 60_000);
            await resumed;
        } finally {
            vi.useRealTimers();
            if (priorFakeSdk === undefined) delete process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK;
            else process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK = priorFakeSdk;
            if (priorTimeout === undefined) delete process.env.XCHAIN_PROOF_INDEX_TIMEOUT_MS;
            else process.env.XCHAIN_PROOF_INDEX_TIMEOUT_MS = priorTimeout;
        }

        expect(reads).toBe(23);
        expect(await readFile(report, 'utf8')).toContain('large multisend testnet: PASS');
    }, 120_000);
});
