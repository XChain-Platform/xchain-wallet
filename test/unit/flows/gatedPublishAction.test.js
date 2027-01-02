// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit tests for gatedPublishAction (PC-25). The composition is the
// security-critical surface: the BATCH must bind the published
// ciphertext to sha256(K) via KEY_HASH, carry the self-addressed
// ECIES handoff in the SAME transaction, and K must be durably in the
// vault after a successful broadcast (an HW issuer can never recover K
// from the on-chain envelope).

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../packages/core/src/flows/submitAction.js', () => ({
    submitAction: vi.fn(async () => ({ txid: 'txid-1', actionString: 'BATCH|0|...' })),
}));
vi.mock('../../../packages/core/src/flows/buildActionPsbt.js', () => ({
    buildActionPsbt: vi.fn(async () => ({ psbtHex: 'deadbeef', encoding: 'p2wsh' })),
}));
vi.mock('../../../packages/core/src/flows/composeActionForConfirm.js', () => ({
    composeActionForConfirm: vi.fn(async () => ({
        psbt: 'confirm-psbt', encoding: 'P2WSH', actionString: 'BATCH|0|...', version: '0',
    })),
}));

import {
    gatedPublishAction,
    buildGatedPublishPsbtRequest,
    clearPendingGeneratedKeysForWallet,
    composeGatedPublishForConfirm,
    MAX_GATED_PLAINTEXT_BYTES,
} from '../../../packages/core/src/flows/gatedPublishAction.js';
import { maxGatedPlaintextBytes, gatedBatchActionString } from '../../../packages/core/src/flows/fileSizeLimits.js';
import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { buildActionPsbt } from '../../../packages/core/src/flows/buildActionPsbt.js';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';

// --- Deterministic fake SDK crypto -----------------------------------
// Real shapes (Buffer in/out, hex hashes) with predictable contents so
// the BATCH string can be asserted byte-for-byte.
const FIXED_KEY = Buffer.alloc(32, 7);
const FIXED_KEY_HASH = 'a'.repeat(64);

function makeSdk() {
    return {
        gatedFile: {
            generateKey: vi.fn(() => ({ key: FIXED_KEY, keyHash: FIXED_KEY_HASH })),
            encryptWithKey: vi.fn((plaintext) => Buffer.concat([Buffer.from('IV__________TAG_____________'), Buffer.from(plaintext)])),
            serializeKeyPayload: vi.fn((keys) => Buffer.concat([Buffer.from([0x01]), ...keys])),
            verifyKey: vi.fn((key, hash) => key.equals(FIXED_KEY) && hash === FIXED_KEY_HASH),
        },
        messaging: {
            eciesEncryptBytes: vi.fn(() => ({ ciphertext: 'ec1e5c1pher' })),
        },
    };
}

function makeVault() {
    const store = new Map();
    return {
        store,
        gatedKeys: {
            get: vi.fn(async (id) => store.get(id) || null),
            put: vi.fn(async (record) => { store.set(record.id, record); }),
            list: vi.fn(async () => [...store.values()]),
        },
    };
}

function makeOpts(overrides = {}) {
    const sdk = overrides.sdk || makeSdk();
    return {
        vault: overrides.vault || makeVault(),
        walletId: 'w1',
        password: 'pw',
        chainRegistry: { get: () => ({ coin: 'bitcoin' }) },
        sdkRegistry: { get: () => sdk },
        chainId: 'btc-regtest',
        from: { address: 'bcrt1qissuer', publicKey: '02'.padEnd(66, 'ab'), derivationPath: "m/84'/1'/0'/0/0" },
        gateTicker: 'mytoken',
        name: 'album.zip',
        type: 'application/zip',
        title: 'Album',
        memo: '',
        plainData: 'PLAINTEXT-BYTES',
        sdk,
        ...overrides,
    };
}

beforeEach(() => {
    vi.mocked(submitAction).mockClear();
    vi.mocked(buildActionPsbt).mockClear();
    vi.mocked(composeActionForConfirm).mockClear();
});

describe('gatedPublishAction validation', () => {
    it('rejects missing gateTicker / name / type / plainData', async () => {
        await expect(gatedPublishAction(makeOpts({ gateTicker: '' }))).rejects.toThrow(/gateTicker is required/);
        await expect(gatedPublishAction(makeOpts({ name: undefined }))).rejects.toThrow(/name must be text/);
        await expect(gatedPublishAction(makeOpts({ type: '' }))).rejects.toThrow(/type \(MIME\)/);
        await expect(gatedPublishAction(makeOpts({ plainData: '' }))).rejects.toThrow(/plainData/);
    });

    it('publishes a file with an empty name, as the chain allows', async () => {
        await gatedPublishAction(makeOpts({ name: '  ' }));
        const sent = vi.mocked(submitAction).mock.calls[0][0];
        expect(sent.actionData.params.COMMANDS ?? JSON.stringify(sent.actionData)).toContain('FILE|0||');
    });

    it('rejects delimiter injection in every serialized text field', async () => {
        await expect(gatedPublishAction(makeOpts({ name: 'a|b' }))).rejects.toThrow(/cannot contain/);
        await expect(gatedPublishAction(makeOpts({ title: 'a;b' }))).rejects.toThrow(/cannot contain/);
        await expect(gatedPublishAction(makeOpts({ memo: 'a|b' }))).rejects.toThrow(/cannot contain/);
        await expect(gatedPublishAction(makeOpts({ gateTicker: 'TI|CK' }))).rejects.toThrow(/cannot contain/);
    });

    it('rejects plaintext past the encoding-aware ceiling (PC-28)', async () => {
        // The computed ceiling for this metadata sits between the legacy
        // 6500-byte floor and the 8192-byte compiled push: a payload at
        // the old floor+1 now FITS, one past the compiled push never can.
        const cap = maxGatedPlaintextBytes({
            name: 'album.zip',
            type: 'application/zip',
            title: 'Album',
            memo: '',
            gateTicker: 'MYTOKEN',
            coin: 'BTC',
            address: 'bcrt1qissuer',
        });
        expect(cap).toBeGreaterThan(MAX_GATED_PLAINTEXT_BYTES);
        expect(cap).toBeLessThan(8192);
        await expect(gatedPublishAction(makeOpts({ plainData: 'x'.repeat(cap) })))
            .resolves.toBeTruthy();
        await expect(gatedPublishAction(makeOpts({ plainData: 'x'.repeat(cap + 1) })))
            .rejects.toThrow(/ceiling is \d+ bytes/);
    });
});

describe('gatedPublishAction composition', () => {
    it('clears only the removed wallet pending generated keys', async () => {
        const first = makeOpts({ walletId: 'removed-wallet' });
        const second = makeOpts({ walletId: 'kept-wallet' });
        const removed = await composeGatedPublishForConfirm(first);
        const kept = await composeGatedPublishForConfirm(second);

        clearPendingGeneratedKeysForWallet('removed-wallet');

        await expect(gatedPublishAction({
            ...first,
            prebuiltPsbt: { psbtHex: removed.psbt },
            prebuiltActionData: removed.gatedPublish.actionData,
            prebuiltKeyHash: removed.gatedPublish.keyHash,
        })).rejects.toThrow(/prepared pack key is unavailable/);
        await expect(gatedPublishAction({
            ...second,
            prebuiltPsbt: { psbtHex: kept.psbt },
            prebuiltActionData: kept.gatedPublish.actionData,
            prebuiltKeyHash: kept.gatedPublish.keyHash,
        })).resolves.toBeTruthy();
    });

    it('composes once for confirmation and signs those prepared bytes', async () => {
        const sdk = makeSdk();
        const vault = makeVault();
        const opts = makeOpts({ sdk, vault });
        const composed = await composeGatedPublishForConfirm({ ...opts, ownAddresses: [opts.from.address] });

        expect(composed.psbt).toBe('confirm-psbt');
        expect(composed.gatedPublish.keyHash).toBe(FIXED_KEY_HASH);
        expect(vault.gatedKeys.put).not.toHaveBeenCalled();
        const prepared = composed.gatedPublish;
        await gatedPublishAction({
            ...opts,
            prebuiltPsbt: { psbtHex: composed.psbt, encoding: composed.encoding },
            prebuiltActionData: prepared.actionData,
            prebuiltKeyHash: prepared.keyHash,
            prebuiltCiphertextLength: prepared.ciphertextLength,
        });

        expect(sdk.gatedFile.generateKey).toHaveBeenCalledOnce();
        expect(vault.gatedKeys.put).toHaveBeenCalledOnce();
        const submit = vi.mocked(submitAction).mock.calls[0][0];
        expect(submit.prebuiltPsbt.psbtHex).toBe('confirm-psbt');
        expect(submit.actionData).toEqual(prepared.actionData);
    });

    it('composes BATCH(FILE gated fields, MESSAGE v2 to self) with ciphertext as rawData', async () => {
        const opts = makeOpts();
        const result = await gatedPublishAction(opts);

        expect(result.keyHash).toBe(FIXED_KEY_HASH);
        const call = vi.mocked(submitAction).mock.calls[0][0];
        expect(call.actionData.action).toBe('BATCH');
        expect(call.actionData.params.VERSION).toBe('0');
        // Exact wire string: gate uppercased, ENCRYPTION_METHOD pinned to
        // 1, KEY_HASH from the generated key, MESSAGE addressed to SELF.
        expect(call.actionData.params.COMMAND).toBe(
            `FILE|0|album.zip|application/zip|Album||MYTOKEN|1|${FIXED_KEY_HASH}`
            + ';MESSAGE|2|BTC|bcrt1qissuer|ec1e5c1pher',
        );
        // rawData is the AES ciphertext, binary-string encoded.
        expect(call.encoderOpts.rawData).toBe(
            Buffer.concat([Buffer.from('IV__________TAG_____________'), Buffer.from('PLAINTEXT-BYTES')]).toString('binary'),
        );
        expect(call.encoderOpts.pubkey).toBe(opts.from.publicKey);
    });

    it('composes a BATCH string whose length matches the fileSizeLimits mirror (PC-28 drift guard)', async () => {
        // Realistic-width crypto artifacts: 64-hex keyHash (already the
        // fixture) and a 190-hex ECIES handoff, the widths the mirror's
        // placeholders assume. Any change to the compose shape on either
        // side breaks the byte-length equality.
        const sdk = makeSdk();
        sdk.messaging.eciesEncryptBytes.mockReturnValue({ ciphertext: 'e'.repeat(190) });
        await gatedPublishAction(makeOpts({ sdk }));
        const call = vi.mocked(submitAction).mock.calls[0][0];
        const actual = `BATCH|0|${call.actionData.params.COMMAND}`;
        const mirror = gatedBatchActionString({
            name: 'album.zip',
            type: 'application/zip',
            title: 'Album',
            memo: '',
            gateTicker: 'MYTOKEN',
            coin: 'BTC',
            address: 'bcrt1qissuer',
        });
        expect(new TextEncoder().encode(actual).length)
            .toBe(new TextEncoder().encode(mirror).length);
    });

    it('ECIES-encrypts the 0x01||K handoff to the ISSUER pubkey', async () => {
        const sdk = makeSdk();
        await gatedPublishAction(makeOpts({ sdk }));
        const [payload, pubkey] = sdk.messaging.eciesEncryptBytes.mock.calls[0];
        expect(payload).toEqual(Buffer.concat([Buffer.from([0x01]), FIXED_KEY]));
        expect(pubkey).toBe('02'.padEnd(66, 'ab'));
    });

    it('persists K to the vault after submitAction succeeds', async () => {
        const vault = makeVault();
        const order = [];
        vault.gatedKeys.put.mockImplementation(async (record) => {
            order.push('vault-put');
            vault.store.set(record.id, record);
        });
        vi.mocked(submitAction).mockImplementation(async () => {
            order.push('submit');
            return { txid: 't' };
        });
        await gatedPublishAction(makeOpts({ vault }));
        expect(order).toEqual(['submit', 'vault-put']);

        const [record] = [...vault.store.values()];
        expect(record).toMatchObject({
            walletId: 'w1',
            chainId: 'btc-regtest',
            gateTicker: 'MYTOKEN',
            keyHash: FIXED_KEY_HASH,
            keyHex: FIXED_KEY.toString('hex'),
            source: 'published',
        });
    });

    it('reuses the stored pack key for existingKeyHash and never regenerates', async () => {
        const sdk = makeSdk();
        const vault = makeVault();
        vault.store.set(`w1::btc-regtest::MYTOKEN::${FIXED_KEY_HASH}`, {
            id: `w1::btc-regtest::MYTOKEN::${FIXED_KEY_HASH}`,
            walletId: 'w1',
            chainId: 'btc-regtest',
            gateTicker: 'MYTOKEN',
            keyHash: FIXED_KEY_HASH,
            keyHex: FIXED_KEY.toString('hex'),
            source: 'published',
        });
        const result = await gatedPublishAction(makeOpts({ sdk, vault, existingKeyHash: FIXED_KEY_HASH }));
        expect(result.keyHash).toBe(FIXED_KEY_HASH);
        expect(sdk.gatedFile.generateKey).not.toHaveBeenCalled();
        expect(sdk.gatedFile.encryptWithKey.mock.calls[0][1]).toEqual(FIXED_KEY);
    });

    it('refuses existingKeyHash with no stored key (pack extension needs the vault key)', async () => {
        await expect(gatedPublishAction(makeOpts({ existingKeyHash: 'b'.repeat(64) })))
            .rejects.toThrow(/no stored key for pack/);
        expect(vi.mocked(submitAction)).not.toHaveBeenCalled();
    });

    it('refuses a stored key that fails its hash re-check', async () => {
        const sdk = makeSdk();
        sdk.gatedFile.verifyKey.mockReturnValue(false);
        const vault = makeVault();
        vault.store.set(`w1::btc-regtest::MYTOKEN::${FIXED_KEY_HASH}`, {
            id: `w1::btc-regtest::MYTOKEN::${FIXED_KEY_HASH}`,
            keyHex: FIXED_KEY.toString('hex'),
            keyHash: FIXED_KEY_HASH,
        });
        await expect(gatedPublishAction(makeOpts({ sdk, vault, existingKeyHash: FIXED_KEY_HASH })))
            .rejects.toThrow(/fails its hash check/);
        expect(vi.mocked(submitAction)).not.toHaveBeenCalled();
    });
});

// --- Issue #37: the encoder refuses to build without a change address ---
// fee_settlement.js throws CHANGE_ADDRESS_REQUIRED as soon as the leftover
// clears dust and no `change` was supplied; it will not silently burn it as
// fee. So a funded address with one large UTXO fails every time, which is
// what made Encrypted & token-gated publishing unusable from both signer
// kinds while the public lane worked.
//
// The public FILE lane never hit this because its confirm lane injects the
// pair. BATCH is fee-quote denied by design, so the gated form has no confirm
// lane and always builds live here, which is why this flow has to supply them
// itself. `change` is set to the spender so submitAction can then rotate the
// self-change default onto a fresh internal address.
describe('gated publish funding (issue #37)', () => {
    it('selects funding by address and returns change to the spender', async () => {
        const opts = makeOpts();
        await gatedPublishAction(opts);

        const { encoderOpts } = vi.mocked(submitAction).mock.calls[0][0];
        expect(encoderOpts.sourceAddress).toBe(opts.from.address);
        expect(encoderOpts.change).toBe(opts.from.address);
    });

    it('still carries the ciphertext and pubkey alongside the funding pair', async () => {
        // Guards the shape of the fix rather than only its presence: adding
        // the pair must not displace what the encoder already needed.
        const opts = makeOpts();
        await gatedPublishAction(opts);

        const { encoderOpts } = vi.mocked(submitAction).mock.calls[0][0];
        expect(encoderOpts.pubkey).toBe(opts.from.publicKey);
        expect(typeof encoderOpts.rawData).toBe('string');
        expect(encoderOpts.rawData.length).toBeGreaterThan(0);
    });

    it('supplies the pair on the watcher path too', async () => {
        // buildGatedPublishPsbtRequest shares prepareGatedPublish, so the
        // encode-only lane must carry the same funding instructions.
        await buildGatedPublishPsbtRequest(makeOpts());
        const call = vi.mocked(buildActionPsbt).mock.calls[0][0];
        const opts = makeOpts();
        expect(call.encoderOpts?.sourceAddress ?? call.sourceAddress).toBe(opts.from.address);
        expect(call.encoderOpts?.change ?? call.change).toBe(opts.from.address);
    });
});

describe('buildGatedPublishPsbtRequest (watcher path)', () => {
    it('runs the same composition and returns the PSBT request + keyHash', async () => {
        const vault = makeVault();
        const result = await buildGatedPublishPsbtRequest(makeOpts({ vault }));
        expect(result.psbtHex).toBe('deadbeef');
        expect(result.keyHash).toBe(FIXED_KEY_HASH);
        // K persisted on the encode-only path too: the watcher wallet owns
        // the pack; the paired signer only signs.
        expect(vault.gatedKeys.put).toHaveBeenCalledOnce();
        const call = vi.mocked(buildActionPsbt).mock.calls[0][0];
        expect(call.actionData.action).toBe('BATCH');
        expect(call.actionData.params.COMMAND).toMatch(/^FILE\|0\|.*;MESSAGE\|2\|BTC\|/);
        expect(vi.mocked(submitAction)).not.toHaveBeenCalled();
    });
});

// --- PC-29: unlock threshold emission gate ----------------------------
// GATE_MIN_AMOUNT may only ride the FILE sub-command once the chain's
// activation height (train) is live; the flow enforces that
// itself so no caller can emit early. Activation is forced in tests via
// the `_activationHeights` override plus a getStatus watermark.
describe('gateMinAmount (PC-29)', () => {
    const ACTIVE = { 'btc-regtest': 100 };

    function activeSdk() {
        const sdk = makeSdk();
        sdk.getStatus = vi.fn(async () => ({ last_block: { RBTC: 500 } }));
        return sdk;
    }

    it('refuses to emit while the chain has no live activation (shipped map)', async () => {
        const sdk = activeSdk();
        const vault = makeVault();
        await expect(gatedPublishAction(makeOpts({ sdk, vault, gateMinAmount: '5' })))
            .rejects.toThrow(/not active on this chain/);
        // Refused BEFORE any key was generated or persisted.
        expect(sdk.gatedFile.generateKey).not.toHaveBeenCalled();
        expect(vault.gatedKeys.put).not.toHaveBeenCalled();
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('refuses below the scheduled height even with the override', async () => {
        const sdk = makeSdk();
        sdk.getStatus = vi.fn(async () => ({ last_block: { RBTC: 99 } }));
        await expect(gatedPublishAction(makeOpts({ sdk, gateMinAmount: '5', _activationHeights: ACTIVE })))
            .rejects.toThrow(/not active on this chain/);
    });

    it('rejects a malformed threshold before touching activation', async () => {
        await expect(gatedPublishAction(makeOpts({ gateMinAmount: 'abc' })))
            .rejects.toThrow(/positive decimal/);
        await expect(gatedPublishAction(makeOpts({ gateMinAmount: '0' })))
            .rejects.toThrow(/positive decimal/);
        await expect(gatedPublishAction(makeOpts({ gateMinAmount: '01' })))
            .rejects.toThrow(/leading zeros/);
        await expect(gatedPublishAction(makeOpts({ gateMinAmount: '1'.repeat(41) })))
            .rejects.toThrow(/at most 40 characters/);
        await expect(gatedPublishAction(makeOpts({ gateMinAmount: `0.${'1'.repeat(19)}` })))
            .rejects.toThrow(/at most 18 decimal places/);
    });

    it('emits the ninth FILE field byte-exactly when active', async () => {
        const sdk = activeSdk();
        await gatedPublishAction(makeOpts({ sdk, gateMinAmount: '2.5', _activationHeights: ACTIVE }));
        const { actionData } = vi.mocked(submitAction).mock.calls[0][0];
        expect(actionData.action).toBe('BATCH');
        expect(actionData.params.COMMAND).toBe(
            `FILE|0|album.zip|application/zip|Album||MYTOKEN|1|${FIXED_KEY_HASH}|2.5`
            + ';MESSAGE|2|BTC|bcrt1qissuer|ec1e5c1pher',
        );
    });

    it('stays byte-identical to the 8-field form when no threshold is given', async () => {
        const sdk = activeSdk();
        await gatedPublishAction(makeOpts({ sdk, _activationHeights: ACTIVE }));
        const { actionData } = vi.mocked(submitAction).mock.calls[0][0];
        expect(actionData.params.COMMAND).toBe(
            `FILE|0|album.zip|application/zip|Album||MYTOKEN|1|${FIXED_KEY_HASH}`
            + ';MESSAGE|2|BTC|bcrt1qissuer|ec1e5c1pher',
        );
    });

    it('counts the threshold field against the plaintext ceiling', async () => {
        const sdk = activeSdk();
        const meta = {
            name: 'album.zip', type: 'application/zip', title: 'Album', memo: '',
            gateTicker: 'MYTOKEN', coin: 'BTC', address: 'bcrt1qissuer',
        };
        const cap = maxGatedPlaintextBytes({ ...meta, gateMinAmount: '2.5' });
        // Exactly at the threshold-adjusted cap: composes.
        await gatedPublishAction(makeOpts({
            sdk, gateMinAmount: '2.5', _activationHeights: ACTIVE,
            plainData: 'x'.repeat(cap),
        }));
        // One byte past it: refused with the computed ceiling named.
        await expect(gatedPublishAction(makeOpts({
            sdk: activeSdk(), gateMinAmount: '2.5', _activationHeights: ACTIVE,
            plainData: 'x'.repeat(cap + 1),
        }))).rejects.toThrow(new RegExp(`ceiling is ${cap} bytes`));
    });
});
