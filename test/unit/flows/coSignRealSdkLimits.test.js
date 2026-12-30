// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: the limits of a stored agent account, judged by the installed SDK. The
// policy goes through the account schema and the vault first, because that is
// where a limit nobody set becomes null. No part of the SDK is mocked: the
// preview evaluates and the signing decision builds a co-signer and signs.

import { createCipheriv, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';
import { buildAccountWindowStore } from '../../../packages/core/src/cosigner/vaultWindowPersistence.js';
import { passiveCoSign } from '../../../packages/core/src/flows/passiveCoSign.js';
import { previewCoSignRequest } from '../../../packages/core/src/flows/previewCoSignRequest.js';
import { createCoSignerAccount } from '../../../packages/core/src/schemas/coSignerAccount.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import {
    buildPolicyDraft, draftFromAccount, emptyPolicyDraft,
} from '../../../packages/core/src/shared/routes/CoSignerPolicyEditor.jsx';

const sdkRequire = createRequire(createRequire(import.meta.url).resolve('../../../node_modules/xchain-sdk/package.json'));
const { XChainSDK } = sdkRequire('xchain-sdk');
const bitcoin = sdkRequire('bitcoinjs-lib');
const ecc = sdkRequire('@bitcoinerlab/secp256k1');
const MuSig2 = sdkRequire('./src/cosigner/musig2.js');
// The SDK refuses a malformed limit when it builds the co-signer since 1.0.13.
const refusesMalformedLimits = typeof sdkRequire('./src/cosigner/policy_evaluator.js').invalidCapEntries === 'function';

const CHAIN_ID = 'bitcoin-mainnet';
const NETWORK = bitcoin.networks.bitcoin;
const sdk = new XChainSDK({ network: CHAIN_ID });
const sdkRegistry = { get: () => sdk };

const agentSecret = Buffer.alloc(32, 0x11);
const daemonSecret = Uint8Array.from(Buffer.alloc(32, 0x22));
const pubkeyOf = (secret) => Buffer.from(ecc.pointFromScalar(secret, true)).toString('hex');
const AGENT = pubkeyOf(agentSecret);
const DAEMON = pubkeyOf(daemonSecret);
const RECOVERY = pubkeyOf(Buffer.alloc(32, 0x33));

async function openAccount(policy, { recovery = false } = {}) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(7) });
    await vault.open();
    const derived = recovery
        ? sdk.coSigner.deriveMuSig2P2TR2of3({ agent: AGENT, daemon: DAEMON, recovery: RECOVERY }, NETWORK)
        : sdk.coSigner.deriveMuSig2P2TR([AGENT, DAEMON], NETWORK);
    const created = createCoSignerAccount({
        walletId: 'wallet-1',
        chainId: CHAIN_ID,
        name: 'Agent',
        aggregateAddress: derived.address,
        agentPubkey: AGENT,
        daemonPubkey: DAEMON,
        daemonDerivationPath: "m/86'/0'/0'/0/0",
        publicKeyOrder: [AGENT, DAEMON],
        ...(recovery ? { recoveryPublicKey: RECOVERY } : {}),
        policy: { allowedActions: ['SEND'], ...policy },
        allowedOutputs: [],
    });
    await vault.coSignerAccounts.put(created);
    return { vault, id: created.id };
}

// A spend of the account carrying `action` the way the encoder writes it.
function request(address, action) {
    const script = bitcoin.address.toOutputScript(address, NETWORK);
    const hash = randomBytes(32);
    const key = Buffer.from(hash).reverse().toString('hex');
    const cipher = createCipheriv('aes-128-ctr', key.slice(0, 16), key.slice(16, 32));
    const carrier = Buffer.concat([
        cipher.update(Buffer.concat([Buffer.from('XCHN'), bitcoin.script.compile([Buffer.from(action)])])),
        cipher.final(),
    ]);
    const psbt = new bitcoin.Psbt({ network: NETWORK });
    psbt.addInput({ hash, index: 0, witnessUtxo: { script, value: 100000n } });
    psbt.addOutput({ script: bitcoin.payments.embed({ data: [carrier] }).output, value: 0n });
    psbt.addOutput({ script, value: 90000n });
    const nonce = new MuSig2().generateNonce({ publicKey: Buffer.from(AGENT, 'hex'), secretKey: agentSecret });
    return { psbt: psbt.toHex(), inputs: [{ index: 0, agentPublicNonce: Buffer.from(nonce).toString('hex') }] };
}

/** Preview, then decide, one request for `amount` TOK against the stored account. */
async function ask({ vault, id }, amount, { destination, action } = {}) {
    const account = await vault.coSignerAccounts.get(id);
    const to = destination ?? account.aggregateAddress;
    const req = request(account.aggregateAddress, action ?? `SEND|0|TOK|${amount}|${to}|memo`);
    const preview = await previewCoSignRequest({ vault, sdkRegistry, accountId: id, request: req })
        .catch((error) => ({ policyOk: false, policyReason: 'THROWN', error }));
    const verdict = await passiveCoSign({
        sdk,
        secretKey: daemonSecret,
        publicKeys: account.publicKeyOrder,
        policy: account.policy,
        windowStore: buildAccountWindowStore({ vault, account, accountLocked: true }),
        recoveryPublicKey: account.recoveryPublicKey,
        network: NETWORK,
        allowedOutputs: account.allowedOutputs,
        request: req,
    }).catch((error) => ({ approved: false, reason: 'THROWN', error }));
    return { preview, verdict };
}

async function expectSigned(opened, amount, opts) {
    const { preview, verdict } = await ask(opened, amount, opts);
    expect(verdict).toMatchObject({ approved: true });
    expect(verdict.signatures).toHaveLength(1);
    expect(preview).toMatchObject({ policyOk: true, policyReason: null, needsConfirmation: false });
}

async function expectRefused(opened, amount, reason, opts) {
    const { preview, verdict } = await ask(opened, amount, opts);
    expect(verdict).toMatchObject({ approved: false, reason });
    if (reason === 'CONFIRMATION_REQUIRED') expect(preview.needsConfirmation).toBe(true);
    else expect(preview).toMatchObject({ policyOk: false, policyReason: reason });
}

const PER_ACTION = { maxPerAction: { SEND: { TOK: '10' } } };
const WINDOW = { maxPerWindow: { hours: 24, perTick: { TOK: '10' } } };
const CONFIRM = { confirmAbove: { perTick: { TOK: '10' } } };

describe.each([
    ['2-of-2', {}],
    ['2-of-3 with a recovery key', { recovery: true }],
])('agent account limits against the installed SDK, %s', (_name, shape) => {
    it('signs any amount when no limit is set', async () => {
        await expectSigned(await openAccount({}, shape), '99999999');
    });

    it('binds a per-action limit on its own', async () => {
        const opened = await openAccount(PER_ACTION, shape);
        await expectSigned(opened, '9.99');
        await expectSigned(opened, '10');
        await expectRefused(opened, '10.01', 'POLICY_AMOUNT_EXCEEDED');
    });

    it('binds a rolling limit on its own', async () => {
        await expectSigned(await openAccount(WINDOW, shape), '10');
        await expectRefused(await openAccount(WINDOW, shape), '10.01', 'POLICY_WINDOW_AMOUNT_EXCEEDED');
        const opened = await openAccount(WINDOW, shape);
        await expectSigned(opened, '6');
        await expectRefused(opened, '4.01', 'POLICY_WINDOW_AMOUNT_EXCEEDED');
        await expectSigned(opened, '4');
    });

    it('binds a confirmation threshold on its own', async () => {
        const opened = await openAccount(CONFIRM, shape);
        await expectSigned(opened, '9.99');
        await expectSigned(opened, '10');
        await expectRefused(opened, '10.01', 'CONFIRMATION_REQUIRED');
    });

    it('binds every limit when all are set', async () => {
        const recipient = bitcoin.payments.p2wpkh({ pubkey: Buffer.from(RECOVERY, 'hex'), network: NETWORK }).address;
        const all = {
            allowedDestinations: [recipient],
            maxPerAction: { SEND: { TOK: '10' } },
            maxPerWindow: { hours: 24, maxActions: 3, perTick: { TOK: '12' } },
            confirmAbove: { perTick: { TOK: '8' } },
        };
        const opened = await openAccount(all, shape);
        await expectSigned(opened, '8', { destination: recipient });
        await expectRefused(opened, '1', 'POLICY_DESTINATION_DENIED');
        await expectRefused(opened, '10.01', 'POLICY_AMOUNT_EXCEEDED', { destination: recipient });
        await expectRefused(opened, '4.01', 'POLICY_WINDOW_AMOUNT_EXCEEDED', { destination: recipient });
        await expectSigned(opened, '2', { destination: recipient });
        await expectSigned(opened, '2', { destination: recipient });
        await expectRefused(opened, '0', 'POLICY_WINDOW_COUNT_EXCEEDED', { destination: recipient });
        await expectRefused(await openAccount(all, shape), '8.01', 'CONFIRMATION_REQUIRED', { destination: recipient });
    });
});

describe('empty limits keep their meaning', () => {
    it('counts actions when the rolling limit has no token amounts', async () => {
        const opened = await openAccount({ maxPerWindow: { hours: 24, maxActions: 1, perTick: null } });
        await expectSigned(opened, '500');
        await expectRefused(opened, '1', 'POLICY_WINDOW_COUNT_EXCEEDED');
    });

    it('treats a confirmation rule without token amounts as before', async () => {
        const opened = await openAccount({ confirmAbove: { perTick: null } });
        await expectSigned(opened, '500');
        // The rule is still there, so an action whose amount cannot be read is still refused.
        const sweep = await openAccount({ allowedActions: ['SWEEP'], confirmAbove: { perTick: null } });
        const { address } = bitcoin.payments.p2wpkh({ pubkey: Buffer.from(AGENT, 'hex'), network: NETWORK });
        await expectRefused(sweep, '', 'POLICY_UNBOUNDED_ACTION', { action: `SWEEP|0|${address}|1|0|0|0|0|memo` });
    });

    it.each([
        ['an empty table', {}],
        ['an empty action entry', { SEND: {} }],
    ])('accepts %s of per-action limits', async (_name, maxPerAction) => {
        await expectSigned(await openAccount({ maxPerAction }), '500');
    });

    it('refuses every recipient when the recipient list is empty', async () => {
        await expectRefused(await openAccount({ allowedDestinations: [] }), '1', 'POLICY_DESTINATION_DENIED');
    });

    it('refuses everything when the action count of the rolling limit is null', async () => {
        await expectRefused(await openAccount({ maxPerWindow: { hours: 24, maxActions: null } }), '1',
            'POLICY_WINDOW_COUNT_EXCEEDED');
    });
});

const LIMITS = [
    ['per-action', (cap) => ({ maxPerAction: { SEND: { TOK: cap } } }), 'POLICY_AMOUNT_EXCEEDED'],
    ['rolling', (cap) => ({ maxPerWindow: { hours: 24, perTick: { TOK: cap } } }), 'POLICY_WINDOW_AMOUNT_EXCEEDED'],
    ['confirmation', (cap) => ({ confirmAbove: { perTick: { TOK: cap } } }), 'CONFIRMATION_REQUIRED'],
];

describe.each(LIMITS)('limit texts saved by earlier editors, %s', (_name, policyWith, overReason) => {
    it.each([
        ['.5', '0.5', '0.51'],
        ['1.', '1', '1.01'],
        ['05', '5', '5.01'],
        [5, '5', '5.01'],
    ])('binds %j', async (cap, at, over) => {
        await expectSigned(await openAccount(policyWith(cap)), at);
        await expectRefused(await openAccount(policyWith(cap)), over, overReason);
    });

    it.each(['-1', 'abc', ' 5', '1,000', '5 TOK', '.', '', null])('never signs past the malformed limit %j', async (cap) => {
        const { verdict } = await ask(await openAccount(policyWith(cap)), '1');
        expect(verdict.approved).toBe(false);
        expect(verdict.signatures).toBeUndefined();
    });

    it.runIf(refusesMalformedLimits).each(['Infinity', 'NaN', '1e3', '+5', '0x10', '-0', '-1', 'abc', ' 5', '.', '', null])(
        'reports the malformed limit %j as an invalid policy', async (cap) => {
            const { verdict } = await ask(await openAccount(policyWith(cap)), '0');
            expect(verdict).toMatchObject({ approved: false, reason: 'POLICY_CONFIG_INVALID' });
            expect(verdict.detail.message).toContain('TOK=');
        },
    );
});

describe('the reviewed form of a new account', () => {
    it.each([
        ['no limits', {}],
        ['limits', {
            maxPerAction: [{ action: 'SEND', tick: 'TOK', cap: '10' }],
            windowEnabled: true,
            windowPerTick: [{ tick: 'TOK', cap: '20' }],
            confirmAbove: [{ tick: 'TOK', amount: '9' }],
        }],
    ])('saves, signs and opens for editing unchanged with %s', async (_name, rows) => {
        const built = buildPolicyDraft({ ...emptyPolicyDraft(), allowedActionsText: 'SEND', ...rows });
        const opened = await openAccount(built.policy);
        const before = await opened.vault.coSignerAccounts.get(opened.id);
        await expectSigned(opened, '5');
        const after = await opened.vault.coSignerAccounts.get(opened.id);
        expect(after.policy).toEqual(before.policy);
        expect(buildPolicyDraft(draftFromAccount(after)).policy).toEqual(built.policy);
    });
});
