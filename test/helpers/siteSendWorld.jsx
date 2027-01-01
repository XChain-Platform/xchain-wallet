// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Websites that ask one single-coin address to send: the real bridge, broker,
// approval window and signer over a coin list the test moves on by hand. The
// encoder builds real transactions and the node keeps every one it is given.

import { createRequire } from 'node:module';
import React from 'react';
import { act, render, within, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import { importMnemonic } from '../../packages/core/src/flows/importMnemonic.js';
import { defaultRegistry } from '../../packages/core/src/registry/index.js';
import { createConnectedSite } from '../../packages/core/src/schemas/connectedSite.js';
import { adaptXChainSDK } from '../../packages/core/src/sdk/defaultFactory.js';
import { SDKRegistry } from '../../packages/core/src/sdk/SDKRegistry.js';
import { SignApproval } from '../../packages/core/src/shared/approval/SignApproval.jsx';
import { InMemoryBackend } from '../../packages/core/src/storage/backend.js';
import { Vault } from '../../packages/core/src/storage/Vault.js';
import { ApprovalBroker } from '../../packages/extension/src/background/approvalBroker.js';
import { createBackgroundHost } from '../../packages/extension/src/background/createBackgroundHost.js';
import '../../packages/extension/src/approval/messaging.js';

const sdkRequire = createRequire(createRequire(import.meta.url).resolve('../../node_modules/xchain-sdk/package.json'));
const { XChainSDK } = sdkRequire('xchain-sdk');
export const bitcoin = sdkRequire('bitcoinjs-lib');
bitcoin.initEccLib(sdkRequire('@bitcoinerlab/secp256k1'));

export const CHAIN = 'bitcoin-regtest';
export const PASSWORD = 'site-change-password';
export const ONE = 'https://one.example';
export const TWO = 'https://two.example';
const NETWORK = bitcoin.networks.regtest;
export const payee = (byte, network = NETWORK) => bitcoin.payments[network.bech32 ? 'p2wpkh' : 'p2pkh']({ hash: Buffer.alloc(20, byte), network }).address;
const TICKERS = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };
const realTick = () => new Promise((resolve) => { setImmediate(resolve); });

/** Move the clock on and let the signer and the vault, which run outside it, finish too. */
export async function advance(ms = 0) {
    await act(async () => {
        const until = Date.now() + ms;
        do {
            await vi.advanceTimersByTimeAsync(Math.min(1_000, until - Date.now()));
            await realTick();
        } while (Date.now() < until);
        for (let i = 0; i < 12; i += 1) {
            await realTick();
            await vi.advanceTimersByTimeAsync(5);
        }
    });
}

export function offline() {
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    vi.stubGlobal('XMLHttpRequest', class {
        open() { this.readyState = 1; }
        setRequestHeader() {}
        addEventListener() {}
        getAllResponseHeaders() { return ''; }
        abort() {}
        send() { queueMicrotask(() => this.onerror?.(new Error('offline'))); }
    });
}

export async function siteSendWorld(chain = CHAIN) {
    const chainRegistry = defaultRegistry();
    const sdkRegistry = new SDKRegistry({ chainRegistry, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null });
    const sdk = sdkRegistry.get(chain);
    const network = chain === CHAIN ? NETWORK : sdk.wallet.resolveNet();
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(43), autoSave: false });
    await vault.open();
    const seed = await importMnemonic({
        password: PASSWORD,
        mnemonic: `${'abandon '.repeat(11)}about`,
        vault,
        chainRegistry,
        sdkRegistry,
        activeChainIds: [chain],
        kdfParams: { algorithm: 'argon2id', salt: Buffer.alloc(16, 41).toString('base64'), iterations: 1, memory: 8192, parallelism: 1 },
    });
    const own = seed.addresses[0].address;
    const script = bitcoin.address.toOutputScript(own.address, network);
    await vault.settings.put({ ...await vault.settings.get(), activeNetwork: 'regtest' });
    for (const origin of [ONE, TWO]) {
        await vault.connectedSites.put(createConnectedSite({
            origin, appName: 'App', permissions: { chains: [chain], accounts: [], canSignMessage: false, canSignAction: {} },
        }));
    }

    // An address without SegWit signs over the whole transaction that paid it.
    const segwit = script.length === 22;
    const known = new Map();
    const paying = new bitcoin.Transaction();
    paying.addInput(Buffer.alloc(32, 7), 0);
    paying.addOutput(script, 100_000_000n);
    known.set(paying.getId(), paying);
    const first = { txid: segwit ? 'aa'.repeat(32) : paying.getId(), vout: 0, value: 100_000_000 };
    const w = {
        chain, network, own: own.address, ownRecord: own, accountId: own.accountId, walletId: seed.wallet.id, vault, sdk,
        // What the coin list answers, and what left the wallet.
        listed: [first], builds: [], sent: [], windows: [], balance: '1', fee: 1_000n, released: [],
    };
    sdk.encoder.getUTXOs = vi.fn(async () => structuredClone(w.listed));
    sdk.encoder.createTx = async (options) => {
        const coin = (options.utxos ?? w.listed)[0];
        const paid = (options.customOutputs ?? []).map((out) => ({ address: out.address, value: BigInt(out.value) }));
        const psbt = new bitcoin.Psbt({ network });
        psbt.addInput({
            hash: coin.txid,
            index: coin.vout,
            ...(segwit ? { witnessUtxo: { script, value: BigInt(coin.value) } } : { nonWitnessUtxo: known.get(coin.txid).toBuffer() }),
        });
        for (const out of paid) psbt.addOutput(out);
        const change = BigInt(coin.value) - paid.reduce((sum, out) => sum + out.value, w.fee);
        psbt.addOutput({ address: own.address, value: change });
        w.builds.push(`${coin.txid}:${coin.vout}`);
        return { psbt: psbt.toHex(), encoding: null, reservation: { id: `r${w.builds.length}` } };
    };
    sdk.encoder.releaseInputs = async (id) => { w.released.push(id); };
    sdk.encoder.broadcastTx = async (txHex) => {
        const tx = bitcoin.Transaction.fromHex(txHex);
        known.set(tx.getId(), tx);
        const spends = Buffer.from(tx.ins[0].hash).reverse().toString('hex');
        const vout = tx.outs.length - 1;
        w.sent.push({ txid: tx.getId(), spends, change: { txid: tx.getId(), vout, value: Number(tx.outs[vout].value) } });
        return { txid: tx.getId() };
    };
    sdk.getAddress = async () => ({ balances: { confirmed: w.balance } });
    sdk.getBalances = async () => ({ data: [] });

    let host;
    let broker;
    w.startBackground = () => {
        broker = new ApprovalBroker({
            action: { setBadgeText: async () => {} },
            getUrl: (path) => path,
            tabs: {},
            windows: {
                create: async ({ url }) => {
                    const entry = { windowId: w.windows.length + 1, id: new URLSearchParams(url.split('?')[1]).get('id'), open: true };
                    w.windows.push(entry);
                    return { id: entry.windowId };
                },
                remove: async (windowId) => {
                    const entry = w.windows.find((row) => row.windowId === windowId);
                    entry.open = false;
                    entry.close?.();
                },
                onRemoved: { addListener: (listener) => { w.closedByPerson = listener; } },
            },
        });
        w.broker = broker;
        host = createBackgroundHost({
            vault, chainRegistry, sdkRegistry, approvals: broker,
            broadcastQueueStorage: null, signThrottleStorage: null, logConsoleStorage: null,
            bridgeEvents: {}, getDiagnosticContext: () => ({}),
        });
        w.host = host;
    };
    w.startBackground();
    w.messages = [];
    // jsdom would close the whole test page.
    vi.spyOn(window, 'close').mockImplementation(() => {});
    vi.stubGlobal('chrome', {
        ...globalThis.chrome,
        runtime: {
            lastError: undefined,
            sendMessage: (message, reply) => {
                w.messages.push(message);
                host.handle(structuredClone(message)).then((answer) => reply(structuredClone(answer)));
            },
        },
    });

    w.listChange = () => { w.listed = [w.sent.at(-1).change]; };
    w.call = (type, request = {}) => host.handle({ type, request });
    /** A site's request; \`reply.answer\` is set once the site hears back. */
    w.page = async (type, request) => {
        const reply = {};
        void host.handle({ type, request: { origin: ONE, ...request } }).then((answer) => { reply.answer = answer; });
        await advance();
        return reply;
    };
    w.ask = (action, params, origin = ONE) => w.page('bridge.signAction', {
        origin, chainId: chain, from: own.address, action, params,
    });
    w.request = (to = payee(3, network), origin = ONE) => w.ask('SEND', {
        TICK: TICKERS[chain.split('-')[0]], AMOUNT: '0.01', DESTINATION: to,
    }, origin);
    /** Draw the newest approval window, or the one named. */
    w.show = async (entry = w.windows.at(-1)) => {
        const { kind, payload } = broker.fetch(entry.id);
        const view = render(<SignApproval id={entry.id} kind={kind} payload={payload} onReject={() => {
            void broker.resolve(entry.id, { approved: false });
        }} />);
        entry.close = view.unmount;
        await advance();
        const screen = within(view.container);
        return {
            entry,
            screen,
            waiting: () => screen.queryByTestId('change-wait') !== null,
            text: () => view.container.textContent,
            balanceAfter: () => /Balance after \(BTC\)([\d.]+)/.exec(view.container.textContent)?.[1],
            password: () => view.container.querySelector('input[type=password]')?.value,
            type: () => fireEvent.change(view.container.querySelector('input[type=password]'), { target: { value: PASSWORD } }),
            press: () => fireEvent.click(screen.getByTestId('confirm-approve')),
            async approve() {
                this.type();
                this.press();
                await advance(2_000);
            },
        };
    };
    /** The send before: approved in its own window, out on the network, its change not listed yet. */
    w.afterASend = async () => {
        const reply = await w.request(payee(1), TWO);
        if (w.windows.length === 0) throw new Error(`no window opened: ${JSON.stringify(reply)}`);
        await (await w.show()).approve();
        if (w.sent.length !== 1) throw new Error(`the first send did not go out: ${JSON.stringify(reply)}`);
        return w;
    };
    return w;
}
