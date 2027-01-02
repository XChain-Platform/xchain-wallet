// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: a site's request through the real bridge, the real window and the real
// signer over the installed SDK, up to the encoder. No request leaves the
// process.

import { createCipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
import React from 'react';
import { fireEvent, render, cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// jsdom brings its own typed arrays, which the SDK's byte checks refuse.
vi.hoisted(() => { globalThis.Uint8Array = Object.getPrototypeOf(Buffer); });

import { importMnemonic } from '../../../packages/core/src/flows/importMnemonic.js';
import { provisionCoSignerAccount } from '../../../packages/core/src/flows/provisionCoSignerAccount.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { createConnectedSite } from '../../../packages/core/src/schemas/connectedSite.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { SignApproval } from '../../../packages/core/src/shared/approval/SignApproval.jsx';
import { createInAppApprovals } from '../../../packages/core/src/site_request/inAppApprovals.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { inspectRequestLink } from '../../../packages/core/src/uri/requestLink.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { createSiteRequestRunner, installWebApprovalAdapter } from '../../../packages/web/src/approvalAdapter.js';

const sdkRequire = createRequire(createRequire(import.meta.url).resolve('../../../node_modules/xchain-sdk/package.json'));
const { XChainSDK } = sdkRequire('xchain-sdk');
const bitcoin = sdkRequire('bitcoinjs-lib');
const ecc = sdkRequire('@bitcoinerlab/secp256k1');

const CHAIN = 'bitcoin-regtest';
bitcoin.initEccLib(ecc);
const NETWORK = bitcoin.networks.regtest;
const PASSWORD = 'site-request-password';
const TXID = 'aa'.repeat(32);
const payee = (byte) => bitcoin.payments.p2wpkh({ hash: Buffer.alloc(20, byte), network: NETWORK }).address;
const RECIPIENT = payee(3);
const scriptPayee = (byte) => bitcoin.payments.p2sh({ hash: Buffer.alloc(20, byte), network: NETWORK }).address;
const witnessScriptPayee = (byte) => bitcoin.payments.p2wsh({ hash: Buffer.alloc(32, byte), network: NETWORK }).address;
const OWN_SCRIPT_ADDRESS = scriptPayee(5);

const chainRegistry = defaultRegistry();
const sdkRegistry = new SDKRegistry({ chainRegistry, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null });
const sdk = sdkRegistry.get(CHAIN);
const encoded = [];
let host;
let approvals;
let own;
let seed;
let agent;
let site = 0;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function send(type, request) {
    const answer = await host.handle({ type, request });
    if (answer.ok) return answer.result;
    throw Object.assign(new Error(answer.error?.message), answer.error);
}

beforeAll(async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    vi.stubGlobal('XMLHttpRequest', class {
        open() { this.readyState = 1; }
        setRequestHeader() {}
        addEventListener() {}
        getAllResponseHeaders() { return ''; }
        abort() {}
        send() { setTimeout(() => this.onerror?.(new Error('offline')), 0); }
    });
    vi.spyOn(window, 'close').mockImplementation(() => {});
    sdk.encoder.createTx = async (options) => {
        encoded.push(options.data);
        throw new Error('stopped at the encoder');
    };
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(43), autoSave: false });
    await vault.open();
    seed = await importMnemonic({
        password: PASSWORD,
        mnemonic: `${'abandon '.repeat(11)}about`,
        vault,
        chainRegistry,
        sdkRegistry,
        activeChainIds: [CHAIN],
        kdfParams: { algorithm: 'argon2id', salt: Buffer.alloc(16, 41).toString('base64'), iterations: 1, memory: 8192, parallelism: 1 },
    });
    own = seed.addresses[0].address;
    // The wallet holds one address of the script-hash type too.
    const record = await vault.addresses.get(own.id);
    await vault.addresses.put({ ...record, id: `${record.id}-script`, address: OWN_SCRIPT_ADDRESS });
    const settings = await vault.settings.get().catch(() => null);
    if (settings) await vault.settings.put({ ...settings, activeNetwork: 'regtest' });
    // One origin per request keeps the bridge's request limits out of the way.
    for (let i = 0; i < 240; i += 1) {
        await vault.connectedSites.put(createConnectedSite({
            origin: `https://app${i}.example`,
            appName: 'App',
            permissions: { chains: [CHAIN], accounts: [], canSignMessage: false, canSignAction: {} },
        }));
    }
    agent = await provisionCoSignerAccount({
        vault,
        sdkRegistry,
        walletId: seed.wallet.id,
        chainId: CHAIN,
        name: 'Agent',
        agentPubkey: Buffer.from(ecc.pointFromScalar(Buffer.alloc(32, 7), true)).toString('hex'),
        daemonPubkey: own.publicKey,
        daemonDerivationPath: own.derivationPath,
        policy: { allowedActions: ['SEND', 'DESTROY', 'DISPENSER', 'ISSUE'] },
        allowedOutputs: [{ address: RECIPIENT, maxValue: 60000 }],
    });
    approvals = createInAppApprovals({});
    host = createBackgroundHost({
        vault,
        chainRegistry,
        sdkRegistry,
        approvals,
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
    });
    installWebApprovalAdapter(send);
}, 60000);
afterAll(() => vi.unstubAllGlobals());
afterEach(() => {
    for (const entry of approvals.list()) approvals.resolve(entry.id, { approved: false });
});

/** The settled window for one waiting request, then the user's Approve. */
async function approve(entry) {
    render(<SignApproval id={entry.id} kind={entry.kind} payload={entry.payload} onReject={() => {}} />);
    let last = '';
    for (let i = 0, same = 0; i < 100 && same < 4; i += 1) {
        await wait(40);
        const text = document.body.textContent;
        same = text === last && !/Checking|Decoding/.test(text) ? same + 1 : 0;
        last = text;
    }
    const screen = document.body.textContent;
    const rows = Object.fromEntries([...document.querySelectorAll('dt')]
        .map((term) => [term.textContent.trim(), term.nextElementSibling?.textContent.trim()]));
    // What stands on the screen in full: the sentence, and every row that is not kept to one line.
    const whole = [document.querySelector('[data-testid="confirm-sentence"]'), ...document.querySelectorAll('dt, dd')]
        .filter((element) => element && !/oneLine/.test(element.className)).map((element) => element.textContent.trim());
    const password = document.querySelector('input[type=password]');
    if (password) fireEvent.change(password, { target: { value: PASSWORD } });
    // The window asked for its fee; what counts below is what the approval asks for.
    const forTheFee = encoded.splice(0);
    fireEvent.click([...document.querySelectorAll('button')].find((button) => /approve/i.test(button.textContent)));
    await wait(120);
    if (encoded.length) expect(encoded).toEqual(expect.arrayContaining(forTheFee));
    const taken = !approvals.fetch(entry.id);
    if (!taken) approvals.resolve(entry.id, { approved: false });
    cleanup();
    return { screen, rows, whole, taken };
}

async function waiting(call) {
    for (let i = 0; i < 200; i += 1) {
        const [entry] = approvals.list();
        if (entry) return entry;
        if (await Promise.race([call.then(() => true), wait(10).then(() => false)])) return null;
    }
    return null;
}

/** One site request, answered by a user who approves whatever can be approved. */
async function ask(type, request, answer = approve) {
    encoded.length = 0;
    const origin = `https://app${site}.example`;
    site += 1;
    const call = host.handle({ type, request: { chainId: CHAIN, ...request, origin } });
    const entry = await waiting(call);
    const window_ = entry ? await answer(entry) : null;
    return { asked: Boolean(entry), ...(window_ || {}), answer: await call, encoded: encoded.slice() };
}

/** The same request through a request link of the web wallet. */
async function askByLink(action, params) {
    encoded.length = 0;
    const request = {
        v: 1,
        id: Buffer.alloc(16, site + 1).toString('base64url'),
        exp: Date.now() + 60000,
        app: { name: 'App' },
        method: 'signAction',
        params: { chainId: CHAIN, from: own.address, action, params },
        return: `https://app${site}.example/back`,
    };
    site += 1;
    const parsed = inspectRequestLink(
        `xchain:request?v=1&req=${Buffer.from(JSON.stringify(request)).toString('base64url')}`, {},
    );
    expect(parsed.status).toBe('valid');
    const outcomes = [];
    const runner = createSiteRequestRunner({
        send,
        approvals,
        deliver: async (_request, outcome) => { outcomes.push(outcome); return { browserReturn: null }; },
        navigate: () => {},
    });
    const run = runner.run(parsed.request, {});
    const entry = await waiting(run.completed);
    const window_ = entry ? await approve(entry) : null;
    await run.completed;
    return { ...(window_ || {}), outcomes, encoded: encoded.slice() };
}

const signAction = (action, params) => ask('bridge.signAction', { from: own.address, action, params });

/** The whole sentence, without the site it is for. */
const sentenceOf = ({ whole }) => whole[0].replace(/ for app\d+\.example$/, '');
/** The labels of the rows that describe the action, in order. */
const actionLabels = ({ rows }) => Object.keys(rows).slice(0, Object.keys(rows).indexOf('Signing with'));

// One 1-of-3 output that holds the whole action text, as the encoder lays it out.
function dataKeys(text) {
    const body = Buffer.concat([Buffer.from('XCHN'), Buffer.from(bitcoin.script.compile([Buffer.from(text)]))]);
    const cipher = createCipheriv('aes-128-ctr', TXID.slice(0, 16), TXID.slice(16, 32));
    const data = Buffer.concat([cipher.update(Buffer.concat([body, Buffer.alloc(64 - body.length)])), cipher.final()]);
    const { OP_1, OP_3, OP_CHECKMULTISIG } = bitcoin.opcodes;
    return bitcoin.script.compile([
        OP_1,
        Buffer.concat([Buffer.from([2]), data.subarray(0, 32)]),
        Buffer.concat([Buffer.from([2]), data.subarray(32)]),
        Buffer.from(own.publicKey, 'hex'),
        OP_3,
        OP_CHECKMULTISIG,
    ]);
}

function psbtOf({ action, outputs = [], value = 100000n, script, dataValue }) {
    const psbt = new bitcoin.Psbt({ network: NETWORK });
    psbt.addInput({
        hash: TXID,
        index: 0,
        witnessUtxo: { script: script ?? bitcoin.address.toOutputScript(own.address, NETWORK), value },
    });
    if (dataValue === undefined) {
        const body = Buffer.concat([Buffer.from('XCHN'), Buffer.from(bitcoin.script.compile([Buffer.from(action)]))]);
        const cipher = createCipheriv('aes-128-ctr', TXID.slice(0, 16), TXID.slice(16, 32));
        psbt.addOutput({
            script: bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, Buffer.concat([cipher.update(body), cipher.final()])]),
            value: 0n,
        });
    } else {
        psbt.addOutput({ script: dataKeys(action), value: dataValue });
    }
    for (const [target, amount] of outputs) {
        psbt.addOutput(typeof target === 'string' ? { address: target, value: amount } : { script: target, value: amount });
    }
    return psbt.toHex();
}

const signPsbt = (action, outputs, dataValue) => ask('bridge.signPsbt', {
    psbtHex: psbtOf({ action, dataValue, outputs: outputs ?? [[own.address, 99000n]] }),
    signingPaths: [{ inputIndex: 0, address: own.address }],
});

function expectSignedPsbt(result) {
    expect(result.taken).toBe(true);
    expect(result.answer.result?.signedPsbtHex).toEqual(expect.any(String));
}

const DISPENSER = { GIVE_COIN: 'BTC', GIVE_TICK: 'GOLD', GET_COIN: 'BTC', GET_AMOUNT: '0.00012' };
const OWNERSHIP_SALE = 'DISPENSER|0|BTC|GOLD||1||BTC||0.00012';

describe('the summary names the ownership an action moves', () => {
    it('names the token and the price for a dispenser a site asks for', async () => {
        const result = await signAction('DISPENSER', { ...DISPENSER, GIVE_OWNERSHIP: '1' });
        expect(result.encoded).toEqual([OWNERSHIP_SALE]);
        expect(sentenceOf(result)).toBe('Sell ownership of GOLD for 0.00012 BTC');
    });

    it('names the token and the price for a dispenser inside a transaction', async () => {
        const result = await signPsbt(OWNERSHIP_SALE);
        expectSignedPsbt(result);
        expect(result.screen).toContain('Sell ownership of GOLD for 0.00012 BTC');
    });

    it('names the token and the price for a dispenser asked for by a link', async () => {
        const result = await askByLink('DISPENSER', { ...DISPENSER, GIVE_OWNERSHIP: '1' });
        expect(result.encoded).toEqual([OWNERSHIP_SALE]);
        expect(result.screen).toContain('Sell ownership of GOLD for 0.00012 BTC');
    });

    it('names the token and the price for a dispenser asked for in a group', async () => {
        const result = await ask('bridge.parallel', {
            actions: [{ chainId: CHAIN, from: own.address, action: 'DISPENSER', params: { ...DISPENSER, giveOwnership: '1' } }],
        });
        expect(result.encoded).toEqual([OWNERSHIP_SALE]);
        expect(result.screen).toContain('Sell ownership of GOLD for 0.00012 BTC');
    });

    it('names it for a co-signed dispenser', async () => {
        const result = await coSign(OWNERSHIP_SALE, { outputs: [[agent.aggregateAddress, 99000n]] });
        expect(result.screen).toContain('Sell ownership of GOLD for 0.00012 BTC');
    });

    it('names the new owner when an ISSUE also changes the token', async () => {
        const result = await signAction('ISSUE', { VERSION: '0', TICK: 'GOLD', DESCRIPTION: 'gold', TRANSFER: RECIPIENT });
        expect(result.encoded).toEqual([`ISSUE|0|GOLD||||gold||${RECIPIENT}`]);
        expect(result.screen).toContain(`Transfer ownership of GOLD to ${RECIPIENT} and change its settings`);
    });

    it.each([
        ['a sale', 'DISPENSER|0|BTC|GOLD||1||BTC||0.00012', false],
        ['a dispenser that gives an amount', 'DISPENSER|0|BTC|GOLD|1||10|BTC||0.00012', false],
        ['a dispenser that gives none', 'DISPENSER|0|BTC|GOLD|||10|BTC||0.00012', true],
    ])('warns about the amount %s gives only when one is due', async (_name, action, warned) => {
        const { screen } = await signPsbt(action);
        expect(screen.includes('Per-fill amount is not positive.')).toBe(warned);
        expect(screen).not.toContain('Amount for sale is not positive.');
    });

    it('names the address a dispenser pays', async () => {
        const sale = await signAction('DISPENSER', { ...DISPENSER, GIVE_OWNERSHIP: '1', GET_ADDRESS: RECIPIENT });
        expect(sale.encoded).toEqual([`${OWNERSHIP_SALE}|${RECIPIENT}`]);
        expect(sale.screen).toContain(`Sell ownership of GOLD for 0.00012 BTC, paid to ${RECIPIENT}`);
        const psbt = await signPsbt(`${OWNERSHIP_SALE}|${RECIPIENT}`);
        expectSignedPsbt(psbt);
        expect(psbt.screen).toContain(`Sell ownership of GOLD for 0.00012 BTC, paid to ${RECIPIENT}`);
        const agentSale = await coSign(`${OWNERSHIP_SALE}|${RECIPIENT}`, { outputs: [[agent.aggregateAddress, 99000n]] });
        expect(agentSale.answer.result).toMatchObject({ approved: true });
        expect(agentSale.screen).toContain(`Sell ownership of GOLD for 0.00012 BTC, paid to ${RECIPIENT}`);
        const ordinary = await signPsbt(`DISPENSER|0|BTC|GOLD|1||10|BTC||0.00012|${RECIPIENT}`);
        expect(ordinary.screen).toContain(`1 GOLD for 0.00012 BTC each, paid to ${RECIPIENT}`);
    });

    it('names no payee for a dispenser that pays the wallet itself', async () => {
        for (const address of [own.address, OWN_SCRIPT_ADDRESS]) {
            const result = await signPsbt(`${OWNERSHIP_SALE}|${address}`);
            expectSignedPsbt(result);
            expect(result.screen).toContain('Sell ownership of GOLD for 0.00012 BTC');
            expect(result.screen).not.toContain('paid to');
        }
    });

    it.each([
        ['alone', '', 'Keep ownership of GOLD at your own address'],
        ['with a new description', '||||gold', 'Keep ownership of GOLD at your own address and change its settings'],
    ])('says that an ISSUE to the address it comes from keeps the ownership, %s', async (_name, middle, sentence) => {
        const action = middle ? `ISSUE|0|GOLD${middle}||${own.address}` : `ISSUE|0|GOLD||||||${own.address}`;
        const result = await signPsbt(action);
        expectSignedPsbt(result);
        expect(sentenceOf(result)).toBe(sentence);
    });

    it('keeps the sentence of an ordinary dispenser and of an ownership order', async () => {
        const dispenser = await signPsbt('DISPENSER|0|BTC|GOLD|1||10|BTC||0.00012');
        expectSignedPsbt(dispenser);
        expect(dispenser.screen).toContain('put 10 GOLD up for sale, 1 GOLD for 0.00012 BTC each');
        const order = await signPsbt('ORDER|0|BTC|GOLD||1|BTC|SILVER|5|0');
        expectSignedPsbt(order);
        expect(order.screen).toContain('ownership of GOLD');
    });
});

const SILVER_SEND = `SEND|0|SILVER|1|${RECIPIENT}`;
const stepRows = ({ rows }) => Object.fromEntries(Object.entries(rows).filter(([label]) => /^Step \d+$/.test(label)));

describe('a BATCH is shown step by step', () => {
    const BATCHES = [
        ['an ownership sale and a SWEEP', [
            [OWNERSHIP_SALE, 'Sell ownership of GOLD for 0.00012 BTC on Bitcoin'],
            [`SWEEP|0|${RECIPIENT}`, `Sweep balances, ownerships on Bitcoin to ${RECIPIENT}`],
        ]],
        ['a SEND and a SWEEP', [
            [SILVER_SEND, `Send 1 SILVER on Bitcoin to ${RECIPIENT}`],
            [`SWEEP|0|${RECIPIENT}`, `Sweep balances, ownerships on Bitcoin to ${RECIPIENT}`],
        ]],
        ['a SEND and an ownership sale', [
            [SILVER_SEND, `Send 1 SILVER on Bitcoin to ${RECIPIENT}`],
            [`${OWNERSHIP_SALE}|${RECIPIENT}`, `Sell ownership of GOLD for 0.00012 BTC on Bitcoin, paid to ${RECIPIENT}`],
        ]],
        ['a transfer of ownership and a SEND', [
            [`ISSUE|0|GOLD||||gold||${RECIPIENT}`, `Transfer ownership of GOLD to ${RECIPIENT} and change its settings on Bitcoin`],
            [SILVER_SEND, `Send 1 SILVER on Bitcoin to ${RECIPIENT}`],
        ]],
    ];
    const expectSteps = (result, steps) => {
        expect(sentenceOf(result)).toBe(`Batch of ${steps.length} actions`);
        expect(stepRows(result)).toEqual(Object.fromEntries(steps.map(([, text], index) => [`Step ${index + 1}`, text])));
    };

    it.each(BATCHES)('in a transaction: %s', async (_name, steps) => {
        const result = await signPsbt(`BATCH|0|${steps.map(([text]) => text).join(';')}`);
        expectSignedPsbt(result);
        expectSteps(result, steps);
    });

    it.each(BATCHES)('asked for as an action: %s', async (_name, steps) => {
        const command = steps.map(([text]) => text).join(';');
        const result = await signAction('BATCH', { COMMAND: command });
        expect(result.encoded).toEqual([`BATCH|0|${command}`]);
        expectSteps(result, steps);
    });

    it('asked for by a link and in a group', async () => {
        const [, steps] = BATCHES[0];
        const command = steps.map(([text]) => text).join(';');
        expectSteps(await askByLink('BATCH', { COMMAND: command }), steps);
        expectSteps(await ask('bridge.parallel', {
            actions: [{ chainId: CHAIN, from: own.address, action: 'BATCH', params: { COMMAND: command } }],
        }), steps);
    });

    it('and is refused for an agent account in the window and by the signer', async () => {
        const batch = `BATCH|0|${SILVER_SEND};${OWNERSHIP_SALE}`;
        const outputs = [[agent.aggregateAddress, 99000n]];
        expect((await coSign(batch, { outputs })).taken).toBe(false);
        const signer = await coSign(batch, { outputs }, async (entry) => {
            approvals.resolve(entry.id, { approved: true, walletId: seed.wallet.id, password: PASSWORD });
        });
        expect(signer.answer.result).toMatchObject({ approved: false, reason: 'DECODE_BATCH_UNSUPPORTED' });
    });
});

describe('a co-signed action is named by what it does', () => {
    it('names a cancelled dispenser and the locks of a token', async () => {
        const outputs = [[agent.aggregateAddress, 99000n]];
        const cancel = await coSign('DISPENSER|1|44', { outputs });
        expect(cancel.screen).toContain('Cancel dispenser (#44)');
        const locks = await coSign('ISSUE|3|GOLD|1', { outputs });
        expect(locks.screen).toContain('Lock');
        expect(locks.answer.result).toMatchObject({ approved: true });
    });
});

const SWEEP = { VERSION: '0', DESTINATION: RECIPIENT };

describe('yes/no fields of a site request', () => {
    it('signs 0 and 1 as asked, as text and as numbers', async () => {
        const text = await signAction('SWEEP', { ...SWEEP, BALANCES: '1', OWNERSHIPS: '0' });
        expect(text.encoded).toEqual([`SWEEP|0|${RECIPIENT}|1|0`]);
        const number = await signAction('SWEEP', { ...SWEEP, BALANCES: 1, OWNERSHIPS: 0 });
        expect(number.encoded).toEqual([`SWEEP|0|${RECIPIENT}|1|0`]);
        const psbt = await signPsbt(`SWEEP|0|${RECIPIENT}|1|1|0`);
        expectSignedPsbt(psbt);
        expect(psbt.screen).toContain('Sweep balances, ownerships');
    });

    it('keeps true and false in a transfer SWEEP', async () => {
        const result = await ask('bridge.signAction', {
            action: 'SWEEP',
            params: { fromAddress: own.address, toAddress: RECIPIENT, balances: true, ownerships: false },
        });
        expect(result.encoded).toEqual([`SWEEP|0|${RECIPIENT}|1|0|0|0|0`]);
    });
});

const NONCE = [9, 11].map((byte) => Buffer.from(ecc.pointFromScalar(Buffer.alloc(32, byte), true)).toString('hex')).join('');

function coSign(action, { outputs, value } = {}, answer = approve) {
    return ask('bridge.coSign', {
        aggregateAddress: agent.aggregateAddress,
        psbtHex: psbtOf({
            action, outputs, value, script: bitcoin.address.toOutputScript(agent.aggregateAddress, NETWORK),
        }),
        agentPublicNonce: NONCE,
        inputIndex: 0,
    }, answer);
}

const TOKEN_SEND = `SEND|0|GOLD|5|${RECIPIENT}`;

describe('the coin side of a co-sign request', () => {
    const highFee = () => ({ value: 100000000n, outputs: [[agent.aggregateAddress, 1000n]] });

    it('holds the window to the network fee limit of the wallet', async () => {
        const result = await coSign(TOKEN_SEND, highFee());
        expect(result.asked).toBe(true);
        expect(result.taken).toBe(false);
        expect(result.screen).toContain('the network fee is higher than this wallet allows');
        expect(result.rows['Network fee']).toBe('0.99999 BTC');
        expect(JSON.stringify(result.answer)).not.toContain('"approved":true');
    });

    it('holds the signer to the network fee limit of the wallet', async () => {
        const result = await coSign(TOKEN_SEND, highFee(), async (entry) => {
            approvals.resolve(entry.id, { approved: true, walletId: seed.wallet.id, password: PASSWORD });
        });
        expect(result.answer.result).toMatchObject({ approved: false, reason: 'FEE_EXCEEDS_CAP' });
        expect(result.answer.result.signatures).toBeUndefined();
    });

    it('shows the coin that leaves and the network fee', async () => {
        const result = await coSign('DESTROY|0|GOLD|5', {
            outputs: [[RECIPIENT, 50000n], [agent.aggregateAddress, 49000n]],
        });
        expect(result.rows[`Pays to ${RECIPIENT}`]).toBe('0.0005 BTC');
        expect(result.rows['Network fee']).toBe('0.00001 BTC');
        expect(result.rows).not.toHaveProperty(`Pays to ${agent.aggregateAddress}`);
        expect(result.answer.result).toMatchObject({ approved: true });
    });

    it('signs a request with an ordinary network fee', async () => {
        const result = await coSign(TOKEN_SEND, { outputs: [[agent.aggregateAddress, 99000n]] });
        expect(result.taken).toBe(true);
        expect(result.answer.result).toMatchObject({ approved: true });
        expect(result.answer.result.signatures).toHaveLength(1);
    });
});

describe('the coin outputs of a transaction with an action', () => {
    it('signs coin for a script address the action names, and change to one the wallet holds', async () => {
        for (const address of [scriptPayee(6), witnessScriptPayee(6)]) {
            const named = await signPsbt(`SEND|0|GOLD|5|${address}`, [[address, 1000n], [own.address, 98000n]]);
            expectSignedPsbt(named);
            expect(named.rows[`Pays to ${address}`]).toBe('0.00001 BTC');
        }
        const change = await signPsbt(TOKEN_SEND, [[OWN_SCRIPT_ADDRESS, 99000n]]);
        expectSignedPsbt(change);
        expect(change.screen).not.toContain('Pays to');
    });

    it('signs a 1-of-3 data output with the coin the encoder puts on it', async () => {
        const signed = await signPsbt('DESTROY|0|GOLD|5', [[own.address, 98000n]], 786n);
        expectSignedPsbt(signed);
        expect(signed.rows['XChain data output']).toBe('0.00000786 BTC');
    });

    it('signs an action with only its data output and change', async () => {
        const result = await signPsbt(TOKEN_SEND);
        expectSignedPsbt(result);
        expect(Object.keys(result.rows)).toEqual(['To', 'Signing with', 'Signing paths', 'Network', 'Network fee']);
    });
});

const PAYEE = payee(4);
const OTHER_CHAIN_PAYEE = 'rltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9';
const showsWhole = ({ whole }, text) => whole.some((shown) => shown.includes(text));

describe('an order and a swap name each receiver in full', () => {
    const FORMS = [
        ['tokens for coin', 'GOLD|1000||BTC||0.5|', '1,000 GOLD for 0.5 BTC (native coin)'],
        ['an ownership for coin', 'GOLD||1|BTC||0.5|', 'ownership of GOLD for 0.5 BTC (native coin)'],
        ['tokens for tokens', 'GOLD|1000||BTC|SILVER|5|', '1,000 GOLD for 5 SILVER'],
        ['coin for an ownership', '|0.5||BTC|GOLD||1', '0.5 BTC (native coin) for ownership of GOLD'],
    ];
    const CASES = ['ORDER', 'SWAP'].flatMap((name) => FORMS.map(([what, terms, words]) => [name, what, terms, words]));

    it.each(CASES)('%s of %s', async (name, _what, terms, words) => {
        const result = await signPsbt(`${name}|0|BTC|${terms}|${PAYEE}`);
        expectSignedPsbt(result);
        expect(sentenceOf(result)).toBe(`Create ${name.toLowerCase()}: give ${words}, paid to ${PAYEE}`);
        expect(result.rows['Paid to']).toBe(PAYEE);
        expect(actionLabels(result)).toEqual(['From', 'Buyer pays', 'Paid to']);
    });

    it.each(['ORDER', 'SWAP'])('%s inside a BATCH', async (name) => {
        const result = await signPsbt(`BATCH|0|DESTROY|0|SILVER|5;${name}|0|BTC|GOLD||1|BTC||0.5||${PAYEE}`);
        expectSignedPsbt(result);
        expect(result.rows['Step 2']).toBe(`Create ${name.toLowerCase()} on Bitcoin: give ownership of GOLD for 0.5 BTC (native coin), paid to ${PAYEE}`);
        expect(result.rows['Paid to']).toBe(PAYEE);
        expect(sentenceOf(result)).toBe('Batch of 2 actions');
        expect(actionLabels(result)).toEqual(['From', 'Step 1', 'Token', 'Amount', 'Step 2', 'You send', 'Buyer pays', 'Paid to']);
    });

    it.each(['ORDER', 'SWAP'])('%s asked for as an action, by a link and for an agent account', async (name) => {
        const params = { GIVE_COIN: 'BTC', GIVE_TICK: 'GOLD', GIVE_AMOUNT: '1000', GET_COIN: 'BTC', GET_TICK: 'SILVER', GET_AMOUNT: '5', GET_ADDRESS: PAYEE };
        const action = `${name}|0|BTC|GOLD|1000||BTC|SILVER|5||${PAYEE}`;
        const asked = await signAction(name, params);
        const linked = await askByLink(name, params);
        const agentSide = await coSign(action, { outputs: [[agent.aggregateAddress, 99000n]] });
        expect([asked.encoded, linked.encoded]).toEqual([[action], [action]]);
        for (const result of [asked, linked, agentSide]) {
            expect(sentenceOf(result)).toBe(`Create ${name.toLowerCase()}: give 1,000 GOLD for 5 SILVER, paid to ${PAYEE}`);
            expect(result.rows).toMatchObject({ 'Buyer pays': '5 SILVER', 'Paid to': PAYEE });
            expect(actionLabels(result)).toEqual(['From', 'Buyer pays', 'Paid to']);
        }
    });

    it('states an address of another chain and signs', async () => {
        for (const action of ['SWAP|0|BTC|GOLD|1000||LTC||5||', 'BATCH|0|DESTROY|0|SILVER|5;SWAP|0|BTC|GOLD|1000||LTC||5||']) {
            const result = await signPsbt(`${action}${OTHER_CHAIN_PAYEE}`);
            expectSignedPsbt(result);
            expect(showsWhole(result, `for 5 LTC (native coin), paid to ${OTHER_CHAIN_PAYEE}`)).toBe(true);
            expect(result.rows['Paid to']).toBe(OTHER_CHAIN_PAYEE);
        }
        const order = await signPsbt(`ORDER|0|BTC|GOLD|1000||LTC||5||${OTHER_CHAIN_PAYEE}`);
        expect(showsWhole(order, `paid to ${OTHER_CHAIN_PAYEE}`)).toBe(true);
    });

    it.each(['ORDER', 'SWAP'])('%s that pays the signing address keeps its words', async (name) => {
        for (const address of ['', `||${own.address}`]) {
            const result = await signPsbt(`${name}|0|BTC|GOLD|1000||BTC||0.5${address}`);
            expectSignedPsbt(result);
            expect(result.screen).toContain('Buy 0.5 BTC (native coin) for 1,000 GOLD');
            expect(result.screen).not.toContain('paid to');
        }
    });
});

describe('an action names each receiver in full', () => {
    const SECOND = witnessScriptPayee(6);
    const KEY = 'ab'.repeat(32);
    it.each([
        ['SEND', `SEND|0|GOLD|5|${PAYEE}`],
        ['SEND to several', `SEND|1|GOLD|5|${PAYEE}|6|${SECOND}`],
        ['SEND of several tokens', `SEND|3|GOLD|5|${PAYEE}|a|SILVER|6|${SECOND}|b`],
        ['MINT', `MINT|0|GOLD|5|${PAYEE}`],
        ['SWEEP', `SWEEP|0|${PAYEE}`],
        ['ISSUE', `ISSUE|0|GOLD|1000||||1000|${PAYEE}|${SECOND}`],
        ['ISSUE of more supply', `ISSUE|2|GOLD||1000|${PAYEE}`],
        ['DISPENSER', `DISPENSER|0|BTC|GOLD|1||10|BTC|||${PAYEE}|USD||${SECOND}`],
        ['MESSAGE', `MESSAGE|3|BTC|${PAYEE}|hello`],
        ['LIST transfer', `LIST|3|44|${PAYEE}`],
        ['LIST', `LIST|0|2||${PAYEE}|${SECOND}`],
        ['DEPLOY', `DEPLOY|1|Y29kZQ==|500|${PAYEE}|100|${SECOND}`],
        ['EXECUTE', `EXECUTE|0|55|pay|${PAYEE}|${SECOND}`],
        ['VOTE delegation', `VOTE|3|GOLD|${PAYEE}`],
        ['VOTE with a callback', `VOTE|0|GOLD|900000|yes,no|1|1|1|||||why|9|77|settle|${PAYEE}|1|6|10`],
        ['XBRIDGE to another chain', `XBRIDGE|0|LTC|${OTHER_CHAIN_PAYEE}|5`],
        ['XBRIDGE back', `XBRIDGE|4|BTC.GOLD|${PAYEE}|5`],
        ['STAKE', `STAKE|2|5|${KEY}`],
        ['steps of a BATCH', `BATCH|0|MINT|0|GOLD|5|${PAYEE};DEPLOY|0|Y29kZQ==|500|${PAYEE}|${SECOND};EXECUTE|0|55|pay|${SECOND}`],
    ])('%s', async (_name, action) => {
        const result = await signPsbt(action);
        expectSignedPsbt(result);
        const named = [PAYEE, SECOND, OTHER_CHAIN_PAYEE, KEY].filter((value) => action.includes(value));
        expect(named.filter((value) => !showsWhole(result, value))).toEqual([]);
        // Each has a row of its own.
        expect(named.filter((value) => !result.whole.slice(1).some((text) => text.includes(value)))).toEqual([]);
    });

    it('SEND asked for as an action, and the coin a transaction pays', async () => {
        const asked = await signAction('SEND', { TICK: 'GOLD', AMOUNT: '5', DESTINATION: PAYEE });
        expect(asked.encoded).toEqual([`SEND|0|GOLD|5|${PAYEE}`]);
        expect(asked.whole).toContain(PAYEE);
        const paid = await signPsbt(`SEND|0|GOLD|5|${PAYEE}`, [[PAYEE, 1000n], [own.address, 98000n]]);
        expectSignedPsbt(paid);
        expect(paid.whole).toContain(`Pays to ${PAYEE}`);
        const agentSide = await coSign('DESTROY|0|GOLD|5', { outputs: [[RECIPIENT, 50000n], [agent.aggregateAddress, 49000n]] });
        expect(agentSide.whole).toContain(`Pays to ${RECIPIENT}`);
    });

    it('lists the terms of a token and the callback of a poll', async () => {
        const token = await signPsbt('ISSUE|0|GOLD|1000||||||||||||800000|SILVER|5|44|45');
        expect(token.rows).toMatchObject({
            'Callback at block': '800000', 'Callback token': 'SILVER', 'Callback amount': '5', 'Allow list': '44', 'Block list': '45',
        });
        const poll = await signPsbt('VOTE|0|GOLD|900000|yes,no|1|1|1|||||why|9|77|settle|x|1|6|10');
        expect(poll.rows).toMatchObject({
            Deposit: '9', 'Callback contract': '#77', 'Callback method': 'settle', 'Callback arguments': 'x', 'Gas escrow': '6',
        });
    });

    it.each([
        ['SEND', 'SEND|0|GOLD|5|^55'],
        ['SEND to several', 'SEND|1|GOLD|5|^55|6|^55'],
        ['MINT', 'MINT|0|GOLD|5|^55'],
        ['SWEEP', 'SWEEP|0|^55'],
        ['ISSUE', 'ISSUE|0|GOLD||||||^55'],
        ['DISPENSER', 'DISPENSER|0|BTC|GOLD|1||10|BTC||0.5|^55'],
        ['ORDER', 'ORDER|0|BTC|GOLD|1000||BTC||0.5||^55'],
        ['LIST transfer', 'LIST|3|44|^55'],
        ['steps of a BATCH', 'BATCH|0|SEND|0|GOLD|5|^55;SWEEP|0|^55'],
    ])('gives an address index in words: %s', async (_name, action) => {
        const result = await signPsbt(action);
        expectSignedPsbt(result);
        expect(showsWhole(result, "address index 55, which this wallet can't resolve")).toBe(true);
        expect(result.whole.join(' ')).not.toContain('^55');
    });
});
