// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// LedgerSigner (§17.4): wraps a Ledger Bitcoin app client (from
// `@ledgerhq/hw-app-btc`) talking over an injected Transport. Mirrors
// TrezorSigner's DI posture: the class itself imports nothing from
// Ledger's SDK; both `app` and `transport` are passed in by the
// per-target factory, so core stays testable without hardware.
//
// Per-target transports (§18.2):
//
//   packages/extension/src/signers/ledgerFactory.js              (WebHID)
//   packages/web/src/signers/ledgerFactory.js                    (WebHID)
//   packages/desktop/renderer/signerFactories/ledgerFactory.js   (WebHID)
//
// Ledger specifics that shape the surface:
//
//   - Ledger requires the user to open the correct coin app on the
//     device before signing. `getStatus()` returns `'wrong-app'` when
//     the user has the wrong app open, so the UI can prompt them.
//   - Ledger does not expose a stable device identifier via a standard
//     API (privacy). The factory computes one from a fingerprint of
//     the account-0 xpub and the class takes it as a parameter.
//   - Apps are per-coin (Bitcoin, Litecoin, Dogecoin). Each device call
//     gets a fresh Btc client for its chain's `currency` (from `getApp`),
//     because hw-app-btc never leaves the legacy protocol once one call
//     has used it, so a shared client would carry an LTC/DOGE call's
//     protocol into every later BTC call. The `chainId` -> `currency`
//     mapping mirrors Trezor's `chainIdToTrezorCoin`.
//
// HW Sign Step 3 wires signPsbt + signMessage: signPsbt pipes the PSBT
// through `sdk.wallet.decomposePsbt`, translates into the
// `createPaymentTransaction` envelope via `ledgerFormat.js`, runs the
// resulting prev-tx hexes through `app.splitTransaction`, and
// broadcasts whatever serializedTx the device produces. signMessage
// composes the device's `{ v, r, s }` result into the base64 compact
// Bitcoin-message signature xchain-sdk's `auth.verifyMessage`
// accepts.

// §9 / G002: this module lives in `@xchain-wallet/signers-ledger`
// (its own workspace package). The base `Signer` class is shared
// across vendors and stays in `@xchain-wallet/core/signers/Signer.js`;
// we reach it via a relative cross-package path so Node smoke tests
// resolve the module without depending on pnpm workspace symlinks
// (matches the convention in @xchain-wallet/signers-trezor).

import { sha256 } from '@noble/hashes/sha2';
// Resolved from the workspace root, as core/src/signers/verifyTxSignatures.js
// (already in this package's import graph) resolves it.
import { bech32 } from '@scure/base';
import {
    Signer, SignerStatusError, assertCannotSignEnvelopeReveal, assertFullInputCoverage,
    hardwareSigningError,
} from '../../core/src/signers/Signer.js';
import { assertSignedTxMatchesPsbt } from '../../core/src/signers/verifySignedTx.js';
import { assertInputSignaturesVerify } from '../../core/src/signers/verifyInputSignatures.js';
// Imported from validate.js rather than the registry barrel so this package
// does not pull the bundled descriptors in behind it.
import { FAMILY_MAINNET_COIN_TYPE_SLOT } from '../../core/src/registry/validate.js';
import {
    LEDGER_NETWORK_SUPPORT,
    addressTypeFromPath,
    chainIdToLedgerCurrency,
    composeBitcoinCompactSignature,
    toLedgerCreatePayment,
    unsupportedBitcoinNetworkError,
} from './ledgerFormat.js';
import { readLedgerAppInfo } from './appInfo.js';

/**
 * Minimal shape of the injected Ledger Bitcoin app instance.
 * Production code passes a real `@ledgerhq/hw-app-btc` client; tests
 * pass a hand-written fake. Every method LedgerSigner calls is listed;
 * keeping this narrow is what makes the mock surface tiny.
 *
 * Every name here must exist on the real `Btc` prototype. It did not
 * for two releases: the fakes were written from this typedef
 * and the typedef from our own call sites, so nothing compared either
 * against the shipped class. `test/unit/signers-ledger/hw-app-btc-surface.test.js`
 * now pins that comparison against the installed package.
 *
 * @typedef {Object} LedgerBtcApp
 * @property {(path: string, opts?: { verify?: boolean, format?: string }) => Promise<{ publicKey: string, bitcoinAddress: string, chainCode: string }>} getWalletPublicKey
 * @property {(path: string, messageHex: string) => Promise<{ v: number, r: string, s: string }>} signMessage
 * @property {(args: any) => Promise<string>} createPaymentTransaction
 * @property {(rawTxHex: string, isSegwitSupported?: boolean, hasExtraData?: boolean, additionals?: string[]) => any} splitTransaction
 */

/**
 * Ledger app names as the device reports them (see appInfo.js). Keyed by chainId
 * so getStatus and the sign-time check can confirm the right app is open. Each
 * coin runs its own device app.
 *
 * Bitcoin testnet and regtest both run in the Bitcoin Test app, at its own
 * coin type 1' (operator ruling 2026-11-15; see coinTypeFor). Litecoin and
 * Dogecoin ship no test network app, so their test networks are absent and
 * refused (LEDGER_NETWORK_SUPPORT). "Bitcoin Test" is the name the app reports,
 * as hw-app-btc's own Btc.changeImplIfNecessary switches on it.
 */
// Exported so the cross-signer parity suite can DERIVE its coverage set from
// the chains this seam actually supports. Hand-listing that set is how a newly
// supported family ships with no parity case at all: a silent no-op, not a
// visible gap.
export const LEDGER_APP_NAME_FOR_CHAIN = {
    'bitcoin-mainnet': 'Bitcoin',
    'bitcoin-testnet': 'Bitcoin Test',
    'bitcoin-regtest': 'Bitcoin Test',
    'litecoin-mainnet': 'Litecoin',
    'dogecoin-mainnet': 'Dogecoin',
};

/**
 * The chains this seam derives in the Bitcoin Test app, at coin type 1'.
 * @type {ReadonlySet<string>}
 */
export const LEDGER_TEST_CHAIN_IDS = Object.freeze(new Set(['bitcoin-testnet', 'bitcoin-regtest']));

/** The SLIP-44 coin type the Bitcoin Test app is restricted to, hardened. */
export const LEDGER_TEST_COIN_TYPE = "1'";

// Address prefixes the Bitcoin Test app can write: bech32 'tb1', base58
// P2PKH at version 111 ('m' or 'n') and P2SH at version 196 ('2').
const TEST_APP_ADDRESS = /^(tb1|[mn2])/i;

/**
 * The regtest form of an address the Bitcoin Test app wrote. The app encodes
 * with Bitcoin testnet parameters; regtest shares the base58 versions (111,
 * 196), so those come back as they are, and differs only in the segwit prefix,
 * tb against the SDK's bcrt, so a segwit address keeps its witness program and
 * gets the regtest prefix. Only witness v0 (bech32) is derivable here, so a
 * bech32m or malformed answer fails to decode and is refused.
 *
 * @param {string} address
 * @returns {string}
 */
export function regtestAddressFromTestApp(address) {
    if (!/^tb1/i.test(address)) return address;
    const { prefix, words } = bech32.decode(address);
    if (prefix !== 'tb') {
        throw new Error(`LedgerSigner: the Bitcoin Test app answered a "${prefix}" segwit address`);
    }
    return bech32.encode('bcrt', words);
}

// Plain-language error for the hardware MuSig2 gap: this message is what the
// sign screen renders directly, so it stays house-voice (no Class.method:
// breadcrumb, no repeated jargon). `err.code` gives callers a stable
// identifier to branch on; `err.cause` keeps the qualified technical string
// for logs.
function hwMusig2UnsupportedError(qualifiedMethod, detail) {
    const err = new Error(
        'This Ledger can\'t co-sign shared-wallet payments yet. Update its Bitcoin app, or sign with this wallet\'s built-in signer.',
        { cause: `${qualifiedMethod}: ${detail}` },
    );
    err.code = 'HW_MUSIG2_UNSUPPORTED';
    return err;
}

function chainIdToLedgerFormat(chainId) {
    switch (chainId) {
        case 'bitcoin-mainnet':
        case 'bitcoin-testnet':
        case 'bitcoin-regtest':
            return 'bech32';
        // DOGE + LTC default to legacy on Ledger; keep this in step with the
        // 44' default in bip44PurposeFor, or the device refuses the pair.
        case 'litecoin-mainnet':
        case 'dogecoin-mainnet':
            return 'legacy';
        default:
            throw unsupportedNetworkError(chainId);
    }
}

// Every XChain network Ledger cannot sign gets the typed vendor refusal from
// ledgerFormat.js (LEDGER_NETWORK_SUPPORT); an id the table does not know keeps
// the plain internal error.
function unsupportedNetworkError(chainId) {
    if (Object.prototype.hasOwnProperty.call(LEDGER_NETWORK_SUPPORT, chainId)) {
        return unsupportedBitcoinNetworkError(chainId);
    }
    return Object.assign(
        new Error(`LedgerSigner: unsupported chainId "${chainId}"`),
        { code: 'HW_NETWORK_UNSUPPORTED' },
    );
}

// Pick the client currency for a call: the chain's own when this seam supports
// it, else hw-app-btc's default 'bitcoin', which still drops to the legacy
// protocol by itself when the open app needs it (callers may omit chainId).
function clientCurrencyFor(chainId) {
    return Object.prototype.hasOwnProperty.call(LEDGER_APP_NAME_FOR_CHAIN, chainId)
        ? chainIdToLedgerCurrency(chainId)
        : 'bitcoin';
}

export class LedgerSigner extends Signer {
    /**
     * @param {Object} opts
     * @param {string} opts.id                 SignerRecord-derived id
     * @param {string} opts.displayName
     * @param {string} opts.model              Matches firmware-manifest keys (nanoS, nanoSP, nanoX, stax)
     * @param {string} opts.deviceIdentifier
     * @param {LedgerBtcApp} [opts.app]        One shared app client; used only when `getApp` is absent
     * @param {(currency: string) => LedgerBtcApp} [opts.getApp]   Builds a fresh client for a Ledger currency; called once per device call
     * @param {{ send: Function }} opts.transport   The same transport the app client talks over; getStatus reads the open app through it
     * @param {import('../../core/src/sdk/index.js').SDKRegistry} [opts.sdkRegistry]   Optional; required for signPsbt
     */
    constructor({ id, displayName, model, deviceIdentifier, app, getApp, transport, sdkRegistry }) {
        super();
        if (!id) throw new Error('LedgerSigner: id is required');
        if (!displayName) throw new Error('LedgerSigner: displayName is required');
        if (!model) throw new Error('LedgerSigner: model is required');
        if (!deviceIdentifier) throw new Error('LedgerSigner: deviceIdentifier is required');
        if (getApp !== undefined && typeof getApp !== 'function') {
            throw new Error('LedgerSigner: getApp must be a function');
        }
        if (!getApp && (!app || typeof app !== 'object')) {
            throw new Error('LedgerSigner: app is required');
        }
        // Required, not optional: the app client exposes no way to read the
        // open app (see appInfo.js), so a signer without a transport cannot
        // answer getStatus and would report every live device as
        // 'disconnected'.
        if (!transport || typeof transport.send !== 'function') {
            throw new Error('LedgerSigner: transport is required');
        }
        this._id = id;
        this._displayName = displayName;
        this._model = model;
        this._deviceIdentifier = deviceIdentifier;
        this._app = app;
        this._getApp = getApp || null;
        this._transport = transport;
        this._sdkRegistry = sdkRegistry;
        // The transport carries one exchange at a time and rejects a second
        // one that arrives while a signing prompt is open, so every read the
        // signer makes of its own is ordered around the device operations.
        this._deviceOps = 0;
        this._probeTail = Promise.resolve();
    }

    get id() { return this._id; }
    get displayName() { return this._displayName; }
    get kind() { return 'ledger'; }
    get requiresPhysicalConfirmation() { return true; }
    get model() { return this._model; }
    get deviceIdentifier() { return this._deviceIdentifier; }

    /**
     * Reads the currently-open app + version from the device. Returns:
     *   - `'available'`: expected app open; device responsive
     *   - `'wrong-app'`: device responsive but a different app open;
     *                    UI should prompt the user to open the right one
     *   - `'unsupported-network'`: a chainId was passed that the Ledger path
     *                    cannot derive (no Ledger app signs that network)
     *   - `'locked'`: the app-info read reports a locked device
     *   - `'disconnected'`: the app-info read throws after a cable or
     *                       transport failure
     *
     * `expectedApp` is optional: pass the chainId you care about, or
     * omit it to accept any app (useful for initial pairing before a
     * chain is chosen).
     *
     * @param {{ chainId?: string }} [opts]
     * @returns {Promise<import('../../core/src/signers/Signer.js').SignerStatus>}
     */
    async getStatus(opts = {}) {
        // A prompt is open on the device. Probing now would collide with it
        // (the transport refuses a second exchange) and would report a device
        // that is busy answering the user as one that is gone. The app was
        // verified when the operation began, so the last answer still holds.
        if (this._deviceOps !== 0) return 'available';
        let info;
        try {
            info = await this._probeApp();
        } catch (err) {
            if (hardwareSigningError(this._id, 'ledger', err).status === 'locked') {
                return 'locked';
            }
            return 'disconnected';
        }
        // An empty name is as unusable as a missing one: it can never match
        // an expected app, so treat it as no answer rather than 'available'.
        if (!info || !info.name) {
            return 'disconnected';
        }
        // A provided chainId absent from the app-name map is one the Ledger
        // path cannot derive (coinTypeFor / chainIdToLedgerFormat throw for it
        // at getAddresses/sign time). Surface that here rather than reporting
        // 'available' and letting the very next call fail, matching Trezor's
        // fail-early status gating. The omitted-chainId case still accepts any
        // open app.
        if (opts.chainId && !Object.prototype.hasOwnProperty.call(LEDGER_APP_NAME_FOR_CHAIN, opts.chainId)) {
            return 'unsupported-network';
        }
        const expected = opts.chainId ? LEDGER_APP_NAME_FOR_CHAIN[opts.chainId] : null;
        if (expected && info.name !== expected) {
            return 'wrong-app';
        }
        return 'available';
    }

    /**
     * Derive a range of addresses. One `getWalletPublicKey` call per
     * index. The user confirms on-device the first time the app is
     * addressed per session (Ledger caches the "unlocked" state while
     * the app is open).
     *
     * @param {import('../../core/src/signers/Signer.js').GetAddressesParams} params
     * @returns {Promise<import('../../core/src/signers/Signer.js').DerivedAddress[]>}
     */
    async getAddresses({ chainId, accountIndex, change, startIndex, count, addressType, verify }) {
        const format = ledgerFormatFor(addressType, chainId);
        const app = this._appFor(clientCurrencyFor(chainId));
        // A test network derives in the Bitcoin Test app only. Another app
        // answering a 1' path would write the address in its own coin's form
        // (bc1...), which a test-network record must never hold, so the open
        // app is confirmed before the first request. Mainnet makes no probe.
        const isTestNetwork = LEDGER_TEST_CHAIN_IDS.has(chainId);
        if (isTestNetwork) await this._assertAppOpenFor(chainId);
        const out = [];
        for (let i = 0; i < count; i += 1) {
            const index = startIndex + i;
            const path = formatBip44Path({
                purpose: bip44PurposeFor(addressType, chainId),
                chainId,
                accountIndex,
                change,
                index,
            });
            // verify: ask the Ledger to display the address on its trusted
            // screen and require on-device confirmation (defeats a
            // compromised host/transport substituting a receive address).
            // Off = silent derivation for gap-limit scanning.
            const res = await runLedger(
                this._id,
                'getWalletPublicKey',
                () => app.getWalletPublicKey(path, { verify: !!verify, format }),
            );
            out.push({
                index,
                address: isTestNetwork ? this._testNetworkAddress(chainId, res.bitcoinAddress) : res.bitcoinAddress,
                publicKey: res.publicKey,
                path,
            });
        }
        return out;
    }

    // The address a test-network record stores: the Test app's own answer,
    // refused unless it has a Bitcoin test form, with the regtest segwit prefix
    // when the chain is regtest (see regtestAddressFromTestApp).
    _testNetworkAddress(chainId, address) {
        if (typeof address !== 'string' || !TEST_APP_ADDRESS.test(address)) {
            throw new SignerStatusError(
                this._id, 'error',
                `getAddresses: the Ledger answered ${String(address)} on ${chainId}, which is not a Bitcoin test address`,
            );
        }
        return chainId === 'bitcoin-regtest' ? regtestAddressFromTestApp(address) : address;
    }

    /**
     * Fetch `{ publicKey, chainCode, fingerprint }` at a single path.
     * Used by the pairing flow to compute the `deviceIdentifier`
     * (factory-side) and by multisig setup in Phase 4+.
     *
     * @param {import('../../core/src/signers/Signer.js').GetPublicKeyParams} params
     * @returns {Promise<import('../../core/src/signers/Signer.js').GetPublicKeyReturn>}
     */
    async getPublicKey({ chainId, path }) {
        // The format is NOT optional in practice. Omitting it makes
        // hw-app-btc default to 'legacy', and the Bitcoin app rejects a
        // legacy request on a segwit path with 0x6a80 "Invalid data
        // received" (verified on Speculos against app 2.5.0: 84' and 49'
        // paths both fail without it, 44' is the only purpose that
        // survives). getAddresses always passed a format, which is why
        // only this method was broken. Derive it from the path's purpose,
        // which is the same thing the caller already encoded there.
        const format = ledgerFormatFor(addressTypeFromPath(path), chainId);
        const app = this._appFor(clientCurrencyFor(chainId));
        const res = await runLedger(
            this._id,
            'getWalletPublicKey',
            () => app.getWalletPublicKey(path, { verify: false, format }),
        );
        return {
            publicKey: res.publicKey,
            chainCode: res.chainCode,
            // Ledger's getWalletPublicKey does not expose a BIP32
            // fingerprint directly. It's derivable from the pubkey
            // via hash160, but that computation lives at a higher
            // layer (xchain-sdk or a dedicated helper). Returning an
            // empty string here keeps the return shape aligned with
            // the Signer contract without lying about the value.
            fingerprint: '',
        };
    }

    /**
     * PSBT signing. Pipes the PSBT through `sdk.wallet.decomposePsbt`,
     * translates via `toLedgerCreatePayment` into the Ledger envelope,
     * splits each input's prev-tx hex via `app.splitTransaction`, and
     * returns the signed raw transaction the device produces.
     * `signedPsbtHex` is returned empty because Ledger hands back a
     * fully serialized tx, not a PSBT.
     *
     * @param {import('../../core/src/signers/Signer.js').SignPsbtParams} params
     * @returns {Promise<import('../../core/src/signers/Signer.js').SignPsbtReturn>}
     */
    async signPsbt({ psbtHex, chainId, signingPaths, changeOutputs, envelopeReveal }) {
        // The renderer registers THIS class as the live signer, so the
        // RemoteSigner backstop is not in the path on desktop or the popup.
        // Without this the flag was ignored and the request failed later at
        // `input has only a witnessUtxo`, which reads as a broken PSBT rather
        // than as the capability limit it is.
        assertCannotSignEnvelopeReveal(this._id, { envelopeReveal });
        this._assertSdkRegistry('signPsbt');
        if (typeof psbtHex !== 'string' || psbtHex.length === 0) {
            throw new Error('LedgerSigner.signPsbt: psbtHex is required');
        }
        // Refuse an unsupported network before any input is examined, as
        // TrezorSigner.signPsbt does, so both vendors fail with the same message.
        const currency = chainIdToLedgerCurrency(chainId);
        const sdk = this._sdkRegistry.get(chainId);
        const decomposed = sdk.wallet.decomposePsbt(psbtHex);
        // All-or-refuse: a mixed-input (co-signed) PSBT gets the capability
        // message here, not the converter's `no signingPath for input index N`.
        assertFullInputCoverage(this._id, decomposed.inputs.length, signingPaths);
        const payload = toLedgerCreatePayment({
            decomposed, chainId, signingPaths, changeOutputs,
        });
        const app = this._appFor(currency);

        const splitInputs = payload.inputs.map((i) => {
            // FOUR args, not five: hw-app-btc v10 dropped the `hasTimestamp`
            // parameter, so the old call shifted `hasExtraData` into it,
            // `false` into `additionals` (which then failed
            // `additionals.includes`), and dropped the real additionals
            // array entirely. Signature is now
            // (transactionHex, isSegwitSupported, hasExtraData, additionals).
            const split = app.splitTransaction(
                i.prevTxHex, true, false, payload.additionals,
            );
            const entry = [split, i.vout];
            if (i.redeemScriptHex) entry.push(i.redeemScriptHex);
            else entry.push(undefined);
            entry.push(i.sequence);
            return entry;
        });

        const txHex = await this._deviceOperation(async () => {
            await this._assertAppOpenFor(chainId);
            return runLedger(this._id, 'createPaymentTransaction', () =>
                app.createPaymentTransaction({
                    inputs: splitInputs,
                    associatedKeysets: payload.associatedKeysets,
                    outputScriptHex: payload.outputScriptHex,
                    lockTime: payload.lockTime,
                    segwit: payload.segwit,
                    additionals: payload.additionals,
                    ...(payload.changePath ? { changePath: payload.changePath } : {}),
                }),
            );
        });
        if (typeof txHex !== 'string' || txHex.length === 0) {
            throw new SignerStatusError(
                this._id, 'error', 'createPaymentTransaction: Ledger returned no signed tx',
            );
        }
        // The device never saw the PSBT; it signed the transaction
        // toLedgerCreatePayment REBUILT from `decomposed`, so the confirm-time
        // output-set checks covered bytes that are not these ones. Compare the
        // reply back to the PSBT before its txid escapes this method, because
        // every caller downstream treats txHex as the approved transaction.
        assertSignedTxMatchesPsbt({ txHex, decomposed, signerId: this._id });
        // Matching fields prove where the money goes, not that the signatures
        // spend it: verify each one against the prevout and amount the user approved.
        assertInputSignaturesVerify({ txHex, decomposed, signerId: this._id });
        const txid = sdk.wallet.txidOf(txHex);
        return { signedPsbtHex: '', txHex, txid };
    }

    /**
     * Message signing via Ledger's `signMessage`. The device
     * returns `{ v, r, s }` as the compact ECDSA signature plus
     * recovery id; `composeBitcoinCompactSignature` packs these into
     * the 65-byte base64 envelope xchain-sdk's `auth.verifyMessage`
     * accepts. The header byte's script-type base (31 / 35 / 39) is
     * derived from the BIP44 purpose on the path.
     *
     * @param {import('../../core/src/signers/Signer.js').SignMessageParams} params
     * @returns {Promise<import('../../core/src/signers/Signer.js').SignMessageReturn>}
     */
    async signMessage({ message, path, chainId }) {
        if (typeof message !== 'string') {
            throw new Error('LedgerSigner.signMessage: message is required');
        }
        if (typeof path !== 'string' || !path.startsWith('m/')) {
            throw new Error('LedgerSigner.signMessage: path is required');
        }
        // Bind the request to the named chain's app, since the app decides the
        // message prefix; a caller that omits chainId keeps the unchecked path.
        const currency = chainId === undefined ? 'bitcoin' : chainIdToLedgerCurrency(chainId);
        const app = this._appFor(currency);
        const messageHex = messageToHex(message);
        // `signMessage`, not `signMessageNew`: hw-app-btc v10 renamed it, and
        // the old name is absent from the shipped class.
        const sig = await this._deviceOperation(async () => {
            if (chainId !== undefined) await this._assertAppOpenFor(chainId);
            return runLedger(this._id, 'signMessage', () => app.signMessage(path, messageHex));
        });
        const signature = composeBitcoinCompactSignature(sig, path);
        return { signature };
    }

    _assertSdkRegistry(method) {
        if (!this._sdkRegistry) {
            throw new Error(
                `LedgerSigner.${method}: requires an sdkRegistry; construct with { ..., sdkRegistry }`,
            );
        }
    }

    // Build a fresh client per device call when the factory supplied getApp,
    // so one call's protocol choice never leaks into the next; else fall back
    // to the single client older constructions pass as `app`.
    _appFor(currency) {
        if (!this._getApp) return this._app;
        const app = this._getApp(currency);
        if (!app || typeof app !== 'object') {
            throw new Error(`LedgerSigner: getApp returned no client for currency "${currency}"`);
        }
        return app;
    }

    // Marks a span in which the device may hold a prompt for the user, so
    // getStatus leaves the transport alone until it ends.
    async _deviceOperation(fn) {
        this._deviceOps += 1;
        try {
            return await fn();
        } finally {
            this._deviceOps -= 1;
        }
    }

    // Reads the open app one read at a time, so a status poll still in flight
    // when a signing begins finishes before the signing's own read.
    _probeApp() {
        const run = this._probeTail.then(() => readLedgerAppInfo(this._transport));
        this._probeTail = run.then(() => undefined, () => undefined);
        return run;
    }

    // Refuse to sign unless the app for this chain is open, the same check
    // getStatus makes, so a request is never sent to another coin's app.
    async _assertAppOpenFor(chainId) {
        let info;
        try {
            info = await this._probeApp();
        } catch (err) {
            const failure = hardwareSigningError(this._id, 'ledger', err);
            if (failure.status !== 'error') throw failure;
            throw hardwareSigningError(this._id, 'ledger', {
                name: 'Device_Disconnected',
                message: 'The Ledger app probe disconnected',
                cause: err,
            });
        }
        if (!info || !info.name) {
            throw hardwareSigningError(this._id, 'ledger', {
                name: 'Device_Disconnected',
                message: 'The Ledger reported no open app',
            });
        }
        const expected = LEDGER_APP_NAME_FOR_CHAIN[chainId];
        if (info.name !== expected) {
            throw hardwareSigningError(this._id, 'ledger', {
                name: 'WrongAppError',
                message: `Wrong app is open: ${info.name} instead of ${expected}`,
            });
        }
    }

    // §22.3 + §42.9 multisig-cosigner methods. The Ledger Bitcoin app
    // gained taproot + MuSig2 primitives at v2.4.0, but the
    // @ledgerhq/hw-app-btc client surface used here does not yet
    // expose nonce generation or partial signing as first-class
    // methods. Surface a clear error so the sign screen can prompt
    // the user to update or fall back to the wallet's software signer.
    //
    // The message itself is what the sign screen renders, so it stays
    // plain-language (house voice: no jargon without translation, no
    // Class.method: developer breadcrumb). `err.code` carries the typed
    // identifier for any caller that wants to branch on it; the original
    // qualified string survives as `err.cause` for logs.
    /** @returns {Promise<import('../../core/src/signers/Signer.js').SignMusig2Round1Return>} */
    async signMusig2Round1() {
        throw hwMusig2UnsupportedError('LedgerSigner.signMusig2Round1',
            'hardware MuSig2 is not supported on this Ledger Bitcoin app. Update firmware to use MuSig2 on this device, or use the wallet\'s software signer for the MuSig2 cosigner.');
    }

    /** @returns {Promise<import('../../core/src/signers/Signer.js').SignMusig2Round2Return>} */
    async signMusig2Round2() {
        throw hwMusig2UnsupportedError('LedgerSigner.signMusig2Round2',
            'hardware MuSig2 is not supported on this Ledger Bitcoin app. Update firmware to use MuSig2 on this device, or use the wallet\'s software signer for the MuSig2 cosigner.');
    }

    // P2SH / P2WSH classical multisig signing on Ledger goes through
    // the full createPaymentTransaction + registerWallet flow, not a
    // raw msgHash. Surface the limit until the proper hardware
    // multisig PSBT path lands (Step 22+).
    /** @returns {Promise<import('../../core/src/signers/Signer.js').SignMultisigClassicalReturn>} */
    async signMultisigClassical() {
        throw new Error(
            'LedgerSigner.signMultisigClassical: classical multisig signing on Ledger is not yet wired. Use the wallet\'s software signer for this cosigner, or wait for the §22 hardware-multisig PSBT path.',
        );
    }

    // Ledger's Bitcoin app requires a registered wallet policy
    // (registerWallet + the resulting policy hmac) before it will
    // sign a multisig PSBT. The app gained the wallet-policy API at
    // 2.1.0 but registering + storing the hmac is a separate
    // provisioning flow the wallet hasn't built yet. Surface the
    // limit with guidance until the provisioning flow lands.
    /** @returns {Promise<import('../../core/src/signers/Signer.js').SignMultisigPsbtReturn>} */
    async signMultisigPsbt() {
        throw new Error(
            'LedgerSigner.signMultisigPsbt: hardware multisig PSBT signing on Ledger requires a registered wallet policy (Bitcoin app >= 2.1.0 registerWallet flow) which this wallet hasn\'t provisioned yet. Use the wallet\'s software signer for this cosigner.',
        );
    }
}

/**
 * UTF-8 encode a message string into a hex blob Ledger accepts.
 *
 * @param {string} message
 * @returns {string}
 */
function messageToHex(message) {
    const bytes = new TextEncoder().encode(message);
    let out = '';
    for (const b of bytes) out += b.toString(16).padStart(2, '0');
    return out;
}

// The address types this seam can derive. The chain descriptors list p2tr as a
// first-class bitcoin type (registry/descriptors/bitcoin.js, template m/86'),
// and SoftwareSigner.getAddresses validates a request against them; the maps
// below are a local re-implementation that never learned about it, so a p2tr
// request fell through to the segwit-v0 default and returned a bc1q address on
// an 84' path which the caller then recorded as p2tr. Refuse instead: the Add
// Address dropdown builds itself straight from descriptor.addressTypes with no
// hardware filter, so this IS user-reachable, and a mislabeled record also
// collides in receiveAddress's per-type index space (a later p2wpkh request
// re-issues that same m/84'/.../0 address under a second label). Do NOT "fix"
// this by adding an 86' branch: createPaymentTransaction cannot sign taproot,
// so that only moves the failure to spend time, on funds already received.
const LEDGER_DERIVABLE_ADDRESS_TYPES = new Set(['p2pkh', 'p2sh-p2wpkh', 'p2wpkh']);

// An OMITTED addressType keeps its existing per-chain default and is not an
// error; only an explicitly requested type this seam cannot derive is refused.
function assertDerivableAddressType(addressType) {
    if (addressType === undefined || addressType === null) return;
    if (LEDGER_DERIVABLE_ADDRESS_TYPES.has(addressType)) return;
    throw new Error(
        `This hardware device can't derive ${String(addressType).toUpperCase()} addresses in this `
        + 'wallet - use a software wallet for this address type. (The device would derive at a '
        + 'different BIP44 purpose than the rest of the wallet, so the address would not be '
        + 'recognized later.)',
    );
}

function ledgerFormatFor(addressType, chainId) {
    // Ledger's `format` option: 'legacy' | 'p2sh' | 'bech32' | 'bech32m' | 'cashaddr'.
    assertDerivableAddressType(addressType);
    if (addressType === 'p2wpkh') return 'bech32';
    if (addressType === 'p2sh-p2wpkh') return 'p2sh';
    if (addressType === 'p2pkh') return 'legacy';
    return chainIdToLedgerFormat(chainId);
}

function bip44PurposeFor(addressType, chainId) {
    assertDerivableAddressType(addressType);
    if (addressType === 'p2wpkh') return "84'";
    if (addressType === 'p2sh-p2wpkh') return "49'";
    if (addressType === 'p2pkh') return "44'";
    if (chainId === 'dogecoin-mainnet' || chainId === 'litecoin-mainnet') return "44'";
    return "84'";
}

function formatBip44Path({ purpose, chainId, accountIndex, change, index }) {
    const coinType = coinTypeFor(chainId);
    return `m/${purpose}/${coinType}/${accountIndex}'/${change}/${index}`;
}

// The SLIP-44 coin type for a chain. Mainnet chains take their family's mainnet
// slot, matching the chain descriptors' parity anchor, so a mainnet hardware
// account derives the same addresses as the software signer. The Bitcoin test
// networks take the Bitcoin Test app's own 1' (operator ruling 2026-11-15: a
// hardware wallet uses the device's native test derivation; the app is
// OS-restricted to */1' paths, app-bitcoin-new Makefile PATH_APP_LOAD_PARAMS).
// A software wallet on the same seed derives those networks at 0', so its
// testnet addresses differ from the device's; that is the accepted cost.
//
// The mainnet slot VALUES are read from the registry's
// FAMILY_MAINNET_COIN_TYPE_SLOT, the one copy the cross-repo parity test binds
// to the SDK's FAMILY_SLIP44. A hand-copied literal here would be a second
// copy bound to nothing, free to drift from the descriptors the software
// signer derives against.
//
// ORDER IS LOAD BEARING. The membership throw and the test-network branch must
// come BEFORE the family lookup: bitcoin-testnet splits to family `bitcoin`
// and would otherwise resolve to 0', a path the Test app refuses. Membership
// is decided by LEDGER_APP_NAME_FOR_CHAIN, never by the family prefix, so
// support stays fail-closed by absence.
export function coinTypeFor(chainId) {
    if (!Object.prototype.hasOwnProperty.call(LEDGER_APP_NAME_FOR_CHAIN, chainId)) {
        throw unsupportedNetworkError(chainId);
    }
    if (LEDGER_TEST_CHAIN_IDS.has(chainId)) return LEDGER_TEST_COIN_TYPE;
    const family = String(chainId).split('-')[0];
    const slot = FAMILY_MAINNET_COIN_TYPE_SLOT[family];
    if (!slot) {
        throw new Error(
            `LedgerSigner: no mainnet coin-type slot registered for chain family "${family}"`,
        );
    }
    return slot;
}

/**
 * Helper that wraps a Ledger SDK call and converts thrown errors
 * (HID transport issues, app-level errors with statusCode) into a
 * SignerStatusError the rest of the wallet can branch on.
 */
async function runLedger(signerId, method, fn) {
    try {
        return await fn();
    } catch (err) {
        throw hardwareSigningError(signerId, 'ledger', err);
    }
}

/**
 * Ledger does not expose a stable, privacy-safe device serial number.
 * The convention across wallets (Sparrow, Ledger Live itself in some
 * contexts) is to fingerprint the account-0 xpub. This helper takes
 * the `publicKey` returned at path `m/44'/0'/0'` (or equivalent for
 * other chains) and returns its SHA-256 truncated to 16 hex chars.
 *
 * Factory code runs this during pairing and passes the result into
 * `LedgerSigner`'s constructor.
 *
 * @param {string} publicKeyHex
 * @returns {Promise<string>}
 */
export async function deriveLedgerDeviceIdentifier(publicKeyHex) {
    if (typeof publicKeyHex !== 'string' || publicKeyHex.length === 0) {
        throw new Error('deriveLedgerDeviceIdentifier: publicKeyHex is required');
    }
    // Pure-JS SHA-256 via `@noble/hashes` keeps device identification
    // independent of SubtleCrypto availability. The web shell owns origin
    // policy rather than coupling it to this primitive.
    const bytes = hexToBytes(publicKeyHex);
    const view = sha256(bytes);
    let out = '';
    for (let i = 0; i < 8; i += 1) {
        out += view[i].toString(16).padStart(2, '0');
    }
    return out;
}

function hexToBytes(hex) {
    const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
    if (clean.length % 2 !== 0) {
        throw new Error('deriveLedgerDeviceIdentifier: publicKeyHex must have an even length');
    }
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = parseInt(clean.substr(i * 2, 2), 16);
    }
    return bytes;
}

const LEDGER_MODEL_CODES = new Set(['nanoS', 'nanoSP', 'nanoX', 'stax', 'europa', 'apex']);

/**
 * Map Ledger's reported model flag (when the wallet exposes it via
 * transport.deviceModel) to the model code the signer records. Each known
 * @ledgerhq/devices id keeps its own code (nanoS, nanoSP, nanoX, stax, europa
 * for the Flex, apex for the Nano Gen5), which hardwareModelName names. An
 * absent or unrecognised id stores the neutral 'unknown' code, never another
 * model's code.
 *
 * @param {unknown} deviceModel
 * @returns {string}
 */
export function modelFromLedgerTransport(deviceModel) {
    if (deviceModel && typeof deviceModel === 'object' && typeof /** @type {any} */ (deviceModel).id === 'string') {
        const id = /** @type {any} */ (deviceModel).id;
        if (LEDGER_MODEL_CODES.has(id)) return id;
        if (id === 'flex') return 'europa';
    }
    return 'unknown';
}
