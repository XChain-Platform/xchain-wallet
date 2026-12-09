// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Desktop renderer messaging helpers. Parity with
// `packages/extension/src/popup/messaging.js` +
// `packages/web/src/messaging.js` so shared routes under
// `@xchain-wallet/core/shared/routes/*` render unchanged.
//
// All traffic routes through `sendMessage` → preload's
// `window.xchainWalletBridge.sendMessage` → main-process
// `ipcMain.handle(IPC_CHANNEL, …)` → MessageHost.

import { getRecentShellErrors } from './errorCapture.js';
import { sendMessage } from './bridgeMessaging.js';
import { desktopFileRefOf } from './desktopFileRef.js';

export { sendMessage };

/** @returns {Promise<{ hasWallet: boolean, hasSession: boolean, state: 'no-wallet' | 'locked' | 'unlocked' }>} */
export function getSessionStatus() {
    return /** @type {any} */ (sendMessage('session.status'));
}

/** @param {string} password */
/**
 * @param {string} password
 * @param {{ bip39Passphrase?: string }} [opts]   the §15.6 25th word, for wallets created with one
 */
export function unlockWallet(password, opts) {
    const bip39Passphrase = typeof opts?.bip39Passphrase === 'string' && opts.bip39Passphrase.length > 0
        ? opts.bip39Passphrase
        : undefined;
    return /** @type {any} */ (sendMessage('wallet.unlock', bip39Passphrase ? { password, bip39Passphrase } : { password }));
}

export function lockWallet() {
    return /** @type {any} */ (sendMessage('wallet.lock'));
}

/** Locked screen (PC-16 Phase B): is auto pay still paying, for how many orders, up to how much. */
export function lockedAutopayStatus() {
    return /** @type {any} */ (sendMessage('autopay.locked.status'));
}

/** Locked screen Stop for auto pay; no password. */
export function stopLockedAutopay() {
    return /** @type {any} */ (sendMessage('autopay.locked.stop'));
}

/**
 * §26 auto-lock: hand the main process the arm decision and the idle
 * threshold, so the window the user configured survives a QUIT.
 *
 * The shared `useAutoLockPolicy` hook calls this on any shell that
 * implements it; the foreground timer it also drives dies with the
 * renderer, which is exactly the gap this closes. Desktop's record is
 * file-backed (main/autoLockState.js) rather than session-scoped, because
 * the question it answers is what happened across process life.
 *
 * @param {{ armed: boolean, idleMs: number }} signal
 */
export function reportAutoLock(signal) {
    return /** @type {any} */ (sendMessage('session.autolock', signal));
}

/** @param {object} opts */
export function createWallet(opts) {
    return /** @type {any} */ (sendMessage('wallet.create', opts));
}

/**
 * @param {object} opts
 * @param {string} [opts.wif]
 * @param {string} [opts.chainId]
 * @param {string} [opts.addressType]
 */
export function importMnemonic(opts) {
    return /** @type {any} */ (sendMessage('wallet.import', opts));
}

/** @param {{ token: string }} opts */
export function labelSyncRestoreResult(opts) {
    return /** @type {any} */ (sendMessage('wallet.labelSyncRestoreResult', opts));
}

/** @param {{ walletId?: string }} [opts] */
export function discoverAddresses(opts) {
    return /** @type {any} */ (sendMessage('wallet.discoverAddresses', opts || {}));
}

export function addressDiscoveryStatus() {
    return /** @type {any} */ (sendMessage('wallet.addressDiscoveryStatus', {}));
}

/** @param {{ id: number }} opts */
export function addressDiscoveryDismiss(opts) {
    return /** @type {any} */ (sendMessage('wallet.addressDiscoveryDismiss', opts));
}

/**
 * Restore an encrypted backup onto a FRESH install (no vault yet).
 * Pre-host, and named apart from `importBackupRequest` because that one adds
 * a wallet to an OPEN vault through the host - a host a fresh install has not
 * built yet.
 *
 * @param {{ password: string, backupPassword: string, walletPassword: string, fileContent?: string, pointer?: object }} opts
 */
export function importBackupFresh(opts) {
    return /** @type {any} */ (sendMessage('wallet.importBackup.fresh', opts));
}

/**
 * Forgot Password (operator ruling 2026-11-16): which ways back this device
 * offers. Pre-host; answers with the vault closed.
 *
 * @returns {Promise<{ hasWallet: boolean, phraseReset: boolean }>}
 */
export function recoveryStatus() {
    return /** @type {any} */ (sendMessage('wallet.recovery.status'));
}

/**
 * Reset the unlock password with one wallet's recovery phrase, erasing
 * nothing, then unlock with the new password. Resolves with the unlock reply.
 *
 * @param {{ phrase: string, newPassword: string }} opts
 */
export function resetPasswordWithPhrase(opts) {
    return /** @type {any} */ (sendMessage('wallet.recovery.resetWithPhrase', opts));
}

/**
 * Prove a backup file would restore (file password, payload, wallet seals)
 * without touching the vault. Forgot Password erases only after this resolves.
 *
 * @param {{ fileContent: string, password: string, walletPassword?: string }} opts
 * @returns {Promise<{ verified: true, walletName: string, belongsToVault: boolean }>}
 */
export function verifyBackupForRestore(opts) {
    return /** @type {any} */ (sendMessage('wallet.recovery.verifyBackup', opts));
}

export function listWallets() {
    return /** @type {any} */ (sendMessage('wallet.list'));
}

/** @param {{ walletId: string, currentPassword: string, newPassword: string }} opts */
export function changePassword(opts) {
    return /** @type {any} */ (sendMessage('wallet.changePassword', opts));
}

/** @param {object} opts */
export function addImportedWallet(opts) {
    return /** @type {any} */ (sendMessage('wallet.add.import', opts));
}

/**
 * Add a hardware wallet (keys stay on the device) to the open vault.
 *
 * @param {{ name: string, device: { vendor: string, model: string, deviceIdentifier: string, firmwareVersion: string | null },
 *   accounts: Array<{ chainId: string, accountIndex: number, address: string, publicKey: string, derivationPath: string, addressType: string }> }} opts
 * @returns {Promise<{ wallet: object, signer: object, accounts: object[], addresses: object[] }>}
 */
export function addHardwareWallet(opts) {
    return /** @type {any} */ (sendMessage('wallet.hardware.add', opts));
}

/**
 * Create a fresh vault holding one hardware wallet (pre-host, like
 * `wallet.create`).
 *
 * @param {{ password: string, name: string, device: object, accounts: object[] }} opts
 * @returns {Promise<{ wallet: object, signer: object, accounts: object[], addresses: object[] }>}
 */
export function createHardwareWallet(opts) {
    return /** @type {any} */ (sendMessage('wallet.create.hardware', opts));
}

/**
 * Balances for addresses a hardware wallet reported before it is saved.
 *
 * @param {{ items: Array<{ chainId: string, address: string }> }} opts
 * @returns {Promise<Array<{ chainId: string, address: string, balance: string, fiat: string | null }>>}
 */
export function hardwareBalances(opts) {
    return /** @type {any} */ (sendMessage('wallet.hardware.balances', opts));
}

/**
 * §15.5 / G020: add a single imported WIF to an existing HD wallet.
 * @param {{ walletId: string, password: string, chainId: string, wif: string, addressType?: string, label?: string }} opts
 */
export function importWifRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.importWif', opts));
}

/**
 * §19.4 / G036: restore an encrypted backup envelope.
 * @param {{ fileContent: string, password: string, onConflict?: 'overwrite' | 'preserve' | 'error' }} opts
 */
export function importBackupRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.importBackup', opts));
}

/**
 * §15.4 QR-from-backup-pointer restore.
 * @param {{ pointer: object, password: string, onConflict?: 'overwrite' | 'preserve' | 'error', mode?: 'fresh' | 'add' }} opts
 */
export function importBackupPointerRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.importBackupPointer', opts));
}

/** §48.3 / G149: runtime chain activation. */
export function activateChainRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.activateChain', opts));
}

/** @param {{ walletId: string }} req */
export function removeWallet(req) {
    return /** @type {any} */ (sendMessage('wallet.remove', req));
}

/** §50 / G156: diagnostic dump for support copy-paste. */
export function getDiagnosticDump() {
    return /** @type {any} */ (sendMessage('diagnostic.dump', { recentErrors: getRecentShellErrors() }));
}

/**
 * Store a legacy wallet's BIP39 passphrase on its record, once (§3.4).
 * Rejects with PassphraseMismatchError when the passphrase does not own the
 * wallet's addresses, and stores nothing in that case.
 *
 * @param {{ walletId: string, password: string, bip39Passphrase: string }} opts
 */
export function capturePassphrase(opts) {
    return /** @type {any} */ (sendMessage('wallet.passphrase.capture', opts));
}

/** @param {object} opts */
export function renameWallet(opts) {
    return /** @type {any} */ (sendMessage('wallet.rename', opts));
}

/** @param {{ accountId: string, name: string }} opts */
export function renameAccount(opts) {
    return /** @type {any} */ (sendMessage('account.rename', opts));
}

/** @param {string} walletId */
export function listAccounts(walletId) {
    return /** @type {any} */ (sendMessage('account.list', { walletId }));
}

/**
 * Tell the host which wallet the user just selected, so connected dApps get
 * accountsChanged for it.
 *
 * @param {string} walletId
 */
export function setActiveWallet(walletId) {
    return /** @type {any} */ (sendMessage('wallet.setActive', { walletId }));
}

/** @param {object} opts */
export function createAccount(opts) {
    return /** @type {any} */ (sendMessage('account.create', opts));
}

/** @param {string} walletId @param {string} [accountId] @param {string} [chainId] @param {{ fresh?: boolean }} [opts] */
export function getWalletBalances(walletId, accountId, chainId, opts) {
    return /** @type {any} */ (sendMessage('balances.wallet', {
        walletId, accountId, ...(chainId ? { chainId } : {}), ...(opts ? { opts } : {}),
    }));
}

/** @param {string} walletId @param {string} [accountId] */
export function getAddressesByChain(walletId, accountId) {
    return /** @type {any} */ (sendMessage('addresses.byChain', { walletId, accountId }));
}

/** Every wallet's public addresses in one read: { [walletId]: string[] }. */
export function getAddressesByWallet() {
    return /** @type {Promise<Record<string, string[]>>} */ (sendMessage('addresses.byWallet', {}));
}

/** @param {string} walletId @param {string} chainId @param {string} [accountId] */
export function getNewestAddress(walletId, chainId, accountId) {
    return /** @type {any} */ (sendMessage('addresses.newest', { walletId, chainId, accountId }));
}

/** Which registry address types the installed SDK can generate on a chain. @param {string} chainId */
export function getSupportedAddressTypes(chainId) {
    return /** @type {any} */ (sendMessage('sdk.addressTypes', { chainId }));
}

/** Rename an address (set its label). @param {string} id @param {string} label */
export function setAddressLabel(id, label) {
    return /** @type {any} */ (sendMessage('addresses.setLabel', { id, label }));
}

/** Hide or unhide an address. @param {string} id @param {boolean} hidden */
export function setAddressHidden(id, hidden) {
    return /** @type {any} */ (sendMessage('addresses.setHidden', { id, hidden }));
}

/** Delete an address record by id. @param {string} id */
export function deleteAddress(id) {
    return /** @type {any} */ (sendMessage('addresses.delete', { id }));
}

/**
 * Put a deleted Address record back (§37.2 delete-address Undo toast).
 * The caller passes the record it snapshotted before deleteAddress.
 * @param {any} address
 */
export function restoreAddress(address) {
    return /** @type {any} */ (sendMessage('addresses.restore', { address }));
}

/** Resolve the active address per chain for an account. @param {string} walletId @param {string} [accountId] */
export function getActiveAddresses(walletId, accountId) {
    return /** @type {any} */ (sendMessage('addresses.active', { walletId, accountId }));
}

/** Set the active address for one account or key-only wallet. */
export function setActiveAddress(accountId, chainId, addressId, walletId) {
    return /** @type {any} */ (sendMessage('addresses.setActive', {
        accountId, chainId, addressId, walletId,
    }));
}

/** @param {object} opts */
export function generateReceiveAddress(opts) {
    return /** @type {any} */ (sendMessage('receive.getAddress', opts));
}

/**
 * §17.6: confirm a persisted HARDWARE receive address on the device's
 * trusted screen and cross-check it. Rejects on mismatch.
 * @param {{ walletId: string, chainId: string, addressId: string, signerId: string }} opts
 */
export function verifyReceiveAddress(opts) {
    return /** @type {any} */ (sendMessage('receive.verifyAddress', opts));
}

/** Derive the next role='dispenser' external address under an account (§16). @param {object} opts */
export function generateDispenserAddress(opts) {
    return /** @type {any} */ (sendMessage('dispenser.getAddress', opts));
}

/** @param {object & { holdId?: string, undoSeconds?: number }} opts */
export function sendToken(opts) {
    return /** @type {any} */ (sendMessage('action.send', opts));
}

/**
 * @param {import('@xchain-wallet/core/flows/rbfReplace.js').RbfRequest} opts
 * @returns {Promise<import('@xchain-wallet/core/flows/rbfReplace.js').RbfResult>}
 */
export function replaceTx(opts) {
    return /** @type {any} */ (sendMessage('tx.replace', opts));
}

/**
 * §20 / G040: Watcher-mode encode-only helper.
 * @param {object} opts
 */
export function buildSendPsbtRequest(opts) {
    return /** @type {any} */ (sendMessage('action.send.psbt', opts));
}

/**
 * Host half of the single-encode pipeline. Compose the ONE
 * PSBT the ConfirmActionModal previews and signs, resolve fee + ADS, and
 * run the tamper check host-side. Resolves with a serializable, tamper-
 * verified HostComposeEnvelope; rejects on tamper / compose failure.
 *
 * The envelope is declared ONCE, beside the return that builds it. This
 * declared no return type at all, which is how the same route ended up
 * described three different ways across three shells.
 *
 * @param {object} opts   SEND base shape or { actionData, encoderOpts, from }
 * @returns {Promise<import('@xchain-wallet/core/flows/composeActionForConfirm.js').HostComposeWireEnvelope>}
 */
export function composeForConfirm(opts) {
    return /** @type {any} */ (sendMessage('action.composeForConfirm', opts));
}

/**
 * The amount the Max button may offer on a native-coin send, priced by
 * the encoder that will build the transaction rather than by a static assumed
 * vsize. Resolves null when the encoder could not be made to answer, which the
 * form reads as "keep the tier estimate".
 *
 * @param {{ walletId?: string, chainId: string, from: object, to: string, feePerKb?: number, rbf?: boolean }} opts
 * @returns {Promise<{ maxSats: string, feeSats: string, inputSats: string, otherOutputSats: string, source: 'encoder-quote' } | null>}
 */
export function quoteMaxSendable(opts) {
    return /** @type {any} */ (sendMessage('action.quoteMaxSendable', opts));
}

/**
 * Run sdk.preflight host-side and return the report.
 * @param {{ chainId: string, actionString: string, source?: string, localDeltas?: Array<{tick:string,amount:string}>, bypassCache?: boolean, mode?: 'report'|'enforce'|'local' }} opts
 */
export function preflight(opts) {
    return /** @type {any} */ (sendMessage('action.preflight', opts));
}

/**
 * Register / release an in-flight approval reservation on the
 * host-shared ledger so concurrent confirm flows net each other.
 * @param {{ id: string, chainId: string, tick: string, amount: string }} opts
 */
export function reserve(opts) {
    return /** @type {any} */ (sendMessage('action.reserve', opts));
}
/** @param {{ id: string }} opts */
export function releaseReservation(opts) {
    return /** @type {any} */ (sendMessage('action.releaseReservation', opts));
}
/** Redeem the host's releaseEncoderInputsToken so the encoder frees an abandoned compose's inputs. @param {{ token: string }} opts */
export function releaseEncoderInputs(opts) {
    return /** @type {any} */ (sendMessage('action.releaseEncoderInputs', opts));
}

/**
 * Are the coins the held PSBT spends still unspent? This is the other half of
 * the Approve-time re-check for a confirmation left open long enough for a
 * competing transaction to spend one of its inputs.
 *
 * Answers `unknown` rather than `spent` for anything it could not observe, so
 * a dead explorer can never hard-block a good transaction (§4.2).
 *
 * @param {{ chainId: string, psbtHex: string }} opts
 * @returns {Promise<{ verdict: 'live'|'spent'|'unknown', spent: Array<{txid:string,vout:number}>, unknown: Array<{txid:string,vout:number}> }>}
 */
export function checkInputLiveness(opts) {
    return /** @type {any} */ (sendMessage('action.inputLiveness', opts));
}

/**
 * Re-price a composed action's native-coin protocol fee at Approve
 * time. The fee output was sized at COMPOSE from an oracle price, and the
 * amount consensus requires moves inversely with the coin price, so a move of
 * a little over 5 % while the confirm screen sits open leaves the attached
 * output short - which the chain rejects while KEEPING the fee.
 *
 * Quoted from the composed action string, so the answer prices the exact bytes
 * about to be broadcast.
 *
 * @param {{ chainId: string, actionString: string, source?: string }} opts
 * @returns {Promise<object>}   an sdk.quoteNativeFee answer
 */
export function requoteNativeFee(opts) {
    return /** @type {any} */ (sendMessage('action.requoteNativeFee', opts));
}

/**
 * Price a draft action's protocol fee for display before review.
 *
 * @param {{ chainId: string, source?: string, actionData: { action: string, params: object } }} opts
 * @returns {Promise<object|null>} an sdk.quoteNativeFee answer when available
 */
export function quoteProtocolFee(opts) {
    return /** @type {any} */ (sendMessage('action.quoteProtocolFee', opts));
}

/**
 * The chain's published fee schedule (gas table, gas price, oracle prices).
 *
 * @param {{ chainId: string }} opts
 * @returns {Promise<object|null>} an sdk.getFeeSchedule answer, or null
 */
export function getFeeSchedule(opts) {
    return /** @type {any} */ (sendMessage('sdk.getFeeSchedule', opts));
}

/** Suggested network fee tiers from the chain encoder. @param {{ chainId: string }} opts */
export function estimateFee(opts) {
    return /** @type {any} */ (sendMessage('sdk.estimateFee', opts));
}

/**
 * §20 / Cluster W FOLLOWUP 5: generic watcher-mode encode-only helper
 * for the non-Send action surface.
 * @param {object} opts
 */
export function buildActionPsbtRequest(opts) {
    return /** @type {any} */ (sendMessage('action.psbt', opts));
}

/**
 * §20 / G040 FOLLOWUP 1: broadcast a signed transaction.
 * @param {{ chainId: string, txHex: string }} opts
 */
export function broadcastSignedTxRequest(opts) {
    return /** @type {any} */ (sendMessage('broadcast.signedTx', opts));
}

/**
 * §20.5: export this wallet's pairing payload (account-level
 * PUBLIC key material only) for its watcher/signer partner to scan.
 * @param {{ walletId: string, walletMode?: 'watcher' | 'signer', password?: string, bip39Passphrase?: string, label?: string, chainIds?: string[] }} opts
 */
export function pairingPayloadRequest(opts) {
    return /** @type {any} */ (sendMessage('pairing.payload', opts));
}

/**
 * §20.5: verify the partner's payload against this wallet and
 * persist the pairing.
 * @param {{ walletId: string, walletMode?: 'watcher' | 'signer', partner: string | object, password?: string, bip39Passphrase?: string, label?: string }} opts
 */
export function pairPartnerRequest(opts) {
    return /** @type {any} */ (sendMessage('pairing.pair', opts));
}

/**
 * §20.5: forget the paired partner wallet.
 */
export function unpairPartnerRequest() {
    return /** @type {any} */ (sendMessage('pairing.unpair', {}));
}

/**
 * §30.4 / G088: read-only PSBT decompose for the paste-in form.
 * @param {{ chainId: string, psbtHex: string }} opts
 * @returns {Promise<import('@xchain-wallet/extension/src/background/createBackgroundHost.js').ParsedPsbtResult>}
 */
export function parsePsbtRequest(opts) {
    return /** @type {any} */ (sendMessage('psbt.parse', opts));
}

/**
 * §30.4 / G088: user-initiated PSBT signing (software signers).
 * @param {{ walletId: string, addressId: string, password: string, psbtHex: string, bip39Passphrase?: string }} opts
 */
export function signPsbtUserInitiated(opts) {
    return /** @type {any} */ (sendMessage('auth.signPsbt', opts));
}

/**
 * §30.4 / Cluster E FOLLOWUP 1: HW variant of `signPsbtUserInitiated`.
 * @param {{ walletId: string, addressId: string, psbtHex: string }} opts
 */
export function signPsbtUserInitiatedHw(opts) {
    return /** @type {any} */ (sendMessage('auth.signPsbt.hw', opts));
}

/**
 * §49.5 / G154: queued broadcast list / broadcast / discard / enqueue.
 *
 * @param {{ walletId: string }} opts
 */
export function listQueuedBroadcasts(opts) {
    return /** @type {any} */ (sendMessage('broadcast.queue.list', opts));
}
/** @param {{ walletId: string, id: string }} opts */
export function broadcastQueuedRequest(opts) {
    return /** @type {any} */ (sendMessage('broadcast.queue.broadcast', opts));
}
/** @param {{ walletId: string, id: string }} opts */
export function discardQueuedRequest(opts) {
    return /** @type {any} */ (sendMessage('broadcast.queue.discard', opts));
}
/** Sends of this wallet that settled while another window had locked it. @param {{ walletId: string }} opts */
export function listLockedSendOutcomes(opts) {
    return /** @type {any} */ (sendMessage('send.lockedOutcomes.list', opts));
}
/** @param {{ ids: string[] }} opts */
export function clearLockedSendOutcomes(opts) {
    return /** @type {any} */ (sendMessage('send.lockedOutcomes.clear', opts));
}
/**
 * Cluster G FOLLOWUP 1: push a signed-but-unbroadcast tx onto the
 * queue. Action handlers auto-enqueue on broadcast failure server-
 * side; this shim is for explicit caller use.
 *
 * @param {{ walletId: string, chainId: string, signedTxHex: string, summary?: string, signedAt?: number, txid?: string }} opts
 */
export function enqueueBroadcastRequest(opts) {
    return /** @type {any} */ (sendMessage('broadcast.queue.enqueue', opts));
}

/** @param {object} opts */
export function sendAssetHw(opts) {
    return /** @type {any} */ (sendMessage('action.send.hw', opts));
}

/** @param {{ signerId: string, chainId?: string }} opts */
export function getSignerStatus(opts) {
    return /** @type {any} */ (sendMessage('signer.status', opts));
}

/** @param {object} opts */
export function issueTokenHw(opts) { return /** @type {any} */ (sendMessage('action.issue.hw', opts)); }
/** @param {object} opts */
export function mintAssetHw(opts) { return /** @type {any} */ (sendMessage('action.mint.hw', opts)); }
/** @param {object} opts */
export function destroyAssetHw(opts) { return /** @type {any} */ (sendMessage('action.destroy.hw', opts)); }
/** @param {object} opts */
export function broadcastActionHw(opts) { return /** @type {any} */ (sendMessage('action.broadcast.hw', opts)); }
/** @param {object} opts */
export function dispenserActionHw(opts) { return /** @type {any} */ (sendMessage('action.dispenser.hw', opts)); }
/** @param {object} opts */
export function dividendActionHw(opts) { return /** @type {any} */ (sendMessage('action.dividend.hw', opts)); }
/** @param {object} opts */
export function createListHw(opts) { return /** @type {any} */ (sendMessage('action.createList.hw', opts)); }
/** @param {object} opts */
export function airdropActionHw(opts) { return /** @type {any} */ (sendMessage('action.airdrop.hw', opts)); }
/** @param {object} opts */
export function advancedActionHw(opts) { return /** @type {any} */ (sendMessage('action.advanced.hw', opts)); }

/** @param {object} opts */
export function issueToken(opts) {
    return /** @type {any} */ (sendMessage('action.issue', opts));
}

/** @param {object} opts */
export function mintToken(opts) {
    return /** @type {any} */ (sendMessage('action.mint', opts));
}

/** @param {object} opts */
export function destroyToken(opts) {
    return /** @type {any} */ (sendMessage('action.destroy', opts));
}

/**
 * Build, sign, and broadcast a CALLBACK action (PC-03): the token owner
 * force-recalls all supply, paying holders CALLBACK_AMOUNT of
 * CALLBACK_TICK per unit. Owner-only; only valid after CALLBACK_BLOCK.
 *
 * @param {object} opts
 * @returns {Promise<any>}
 */
export function callbackAction(opts) {
    return /** @type {any} */ (sendMessage('action.callback', opts));
}

/**
 * Build, sign, and broadcast a SLEEP action (PC-05): pause a tick (v1,
 * owner-only) or self-lock the source address (v0). Software-signer path.
 *
 * @param {object} opts
 * @returns {Promise<any>}
 */
export function sleepAction(opts) {
    return /** @type {any} */ (sendMessage('action.sleep', opts));
}

/** @param {object} opts hardware-signer SLEEP */
export function sleepActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.sleep.hw', opts));
}

/** @param {{ chainId: string, query: string, type: 'token' | 'address' }} req PC-05: current pause state (latest SLEEP row) */
export function sleepState(req) {
    return /** @type {any} */ (sendMessage('sleep.state', req));
}

/** @param {object} opts hardware-signer CALLBACK */
export function callbackActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.callback.hw', opts));
}

/** @param {{ chainId: string, tick: string, owner?: string|null, callbackAmount?: string|null, callbackDecimals?: number }} req PC-03: holder distribution summary (count + isDistributed + CALLBACK payout) */
export function tokenHolderSummary(req) {
    return /** @type {any} */ (sendMessage('token.holderSummary', req));
}

/**
 * Build, sign, and broadcast a SWEEP action (PC-34): move token
 * balances / ownerships and optionally force-close open offers,
 * routing escrow to the destination. Software-signer path.
 *
 * @param {object} opts
 * @returns {Promise<any>}
 */
export function sweepToken(opts) {
    return /** @type {any} */ (sendMessage('action.sweep', opts));
}

/** @param {object} opts hardware-signer SWEEP */
export function sweepTokenHw(opts) {
    return /** @type {any} */ (sendMessage('action.sweep.hw', opts));
}

/** @param {{ chainId: string, address: string }} req PC-34: indicative preview of what a SWEEP would move */
export function sweepPreview(req) {
    return /** @type {any} */ (sendMessage('sweep.preview', req));
}

/** @param {{ chainId: string, address: string }} req Home: per-tick escrow in this address's own open offers */
export function getEscrowedTokens(req) {
    return /** @type {any} */ (sendMessage('balances.escrowed', req));
}

/** @param {{ fromWalletId: string, toWalletId: string, chainId?: string }} req PC-34 migrate gate: re-scope stored gated keys to the target wallet (counts only) */
export function copyGatedKeysToWallet(req) {
    return /** @type {any} */ (sendMessage('gatedKeys.copyToWallet', req));
}

/** @param {object} opts */
export function broadcastAction(opts) {
    return /** @type {any} */ (sendMessage('action.broadcast', opts));
}

/**
 * Publish a PRICE v1 user oracle quote (PC-30). Effective 24h after the
 * block it lands in, with no way to retract it in between.
 * @param {object} opts
 */
export function oraclePriceAction(opts) {
    return /** @type {any} */ (sendMessage('action.oraclePrice', opts));
}

/** @param {object} opts hardware-signer PRICE v1 publish */
export function oraclePriceActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.oraclePrice.hw', opts));
}

/**
 * Oracle feeds published by an address, each with its live quote and any
 * still-maturing one.
 * @param {{ chainId: string, address: string }} req
 */
export function oracleFeeds(req) {
    return /** @type {any} */ (sendMessage('oracle.feeds', req));
}

/**
 * Dispensers currently priced by an oracle address.
 * @param {{ chainId: string, address: string }} req
 */
export function oracleConsumers(req) {
    return /** @type {any} */ (sendMessage('oracle.consumers', req));
}

/**
 * Write ADDRESS v0 on-chain preferences (PC-32). Always carries all three
 * fields; a blank FEE_PREFERENCE / REQUIRE_MEMO on the wire silently
 * reverts to default, so the flow refuses blanks.
 * @param {object} opts
 */
export function addressPreferencesAction(opts) {
    return /** @type {any} */ (sendMessage('action.addressPrefs', opts));
}

/** @param {object} opts hardware-signer ADDRESS v0 preferences write */
export function addressPreferencesActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.addressPrefs.hw', opts));
}

/**
 * Current effective on-chain preferences for an address (consensus fold of
 * its valid ADDRESS v0 history; protocol defaults when none).
 * @param {{ chainId: string, address: string }} req
 */
export function getAddressPreferences(req) {
    return /** @type {any} */ (sendMessage('address.preferences', req));
}

/**
 * PC-38: contract-template library (audited scaffolds shipped in the SDK).
 * @param {{ chainId: string }} req
 */
export function listContractTemplates(req) {
    return /** @type {any} */ (sendMessage('contracts.listTemplates', req));
}

/** @param {{ chainId: string, name: string }} req */
export function scaffoldContract(req) {
    return /** @type {any} */ (sendMessage('contracts.scaffold', req));
}

/**
 * PC-38: single-shot vs chunked deploy plan for this source (read-only).
 * @param {{ chainId: string, code: string, gasLimit?: string, constructorParams?: string }} req
 */
export function planDeploy(req) {
    return /** @type {any} */ (sendMessage('deploy.plan', req));
}

/** PC-38: run or resume a chunked deploy (N+1 sequential signed legs). */
export function deployChunked(opts) {
    return /** @type {any} */ (sendMessage('action.deployChunked', opts));
}

/** @param {object} opts hardware-signer chunked deploy */
export function deployChunkedHw(opts) {
    return /** @type {any} */ (sendMessage('action.deployChunked.hw', opts));
}

/** PC-38: in-flight chunked deploys (chunks already paid for on chain). */
export function listPendingDeploys(req) {
    return /** @type {any} */ (sendMessage('pendingDeploys.listForWallet', req));
}

/** Multi-part file upload or resume. */
export async function fileMultipart(opts) {
    const inlineFile = opts?.fileRef?.kind === 'inline' ? opts.fileRef.blob : null;
    const pickedRef = inlineFile
        ? await desktopFileRefOf(inlineFile, /** @type {any} */ (globalThis).xchainWalletBridge)
        : null;
    return /** @type {any} */ (sendMessage('action.fileMultipart', pickedRef
        ? { ...opts, fileRef: pickedRef }
        : opts));
}

/** Start a large multi-send job. */
export function largeMultiSendStart(req) {
    return /** @type {any} */ (sendMessage('largeMultiSend.start', req));
}

/** Get a large multi-send job's status. */
export function largeMultiSendStatus(req) {
    return /** @type {any} */ (sendMessage('largeMultiSend.status', req));
}

/** Resume a large multi-send job. */
export function largeMultiSendResume(req) {
    return /** @type {any} */ (sendMessage('largeMultiSend.resume', req));
}

/** List large multi-send jobs for a wallet. */
export function largeMultiSendList(req) {
    return /** @type {any} */ (sendMessage('largeMultiSend.list', req));
}

/** In-flight multi-part file uploads for a wallet. */
export function listPendingFileUploads(req) {
    return /** @type {any} */ (sendMessage('pendingFileUploads.listForWallet', req));
}

/** Discard a saved multi-part file upload. */
export function discardPendingFileUpload(req) {
    return /** @type {any} */ (sendMessage('pendingFileUploads.discard', req));
}

/** @param {{ id: string }} req */
export function clearPendingDeploy(req) {
    return /** @type {any} */ (sendMessage('pendingDeploys.clear', req));
}

/** @param {object} opts */
export function dispenserAction(opts) {
    return /** @type {any} */ (sendMessage('action.dispenser', opts));
}

/** @param {object} req */
export function getDispensersForSource(req) {
    return /** @type {any} */ (sendMessage('dispensers.forSource', req));
}

/** @param {object} req */
export function getDispensersForAddress(req) {
    return /** @type {any} */ (sendMessage('dispensers.forAddress', req));
}

/** @param {object} req */
export function getDispensersForToken(req) {
    return /** @type {any} */ (sendMessage('dispensers.forToken', req));
}

/** @param {object} req */
export function getDispenserByActionIndex(req) {
    return /** @type {any} */ (sendMessage('dispensers.byActionIndex', req));
}

/** @param {object} req */
export function getDispenses(req) {
    return /** @type {any} */ (sendMessage('dispenses.query', req));
}

export function getDispenserLifecycle(req) {
    return /** @type {any} */ (sendMessage('dispensers.lifecycle', req));
}

/** @param {object} req */
export function getContractsForSource(req) {
    return /** @type {any} */ (sendMessage('contracts.forSource', req));
}

/** @param {object} req */
export function getContractsForAddress(req) {
    return /** @type {any} */ (sendMessage('contracts.forAddress', req));
}

/** @param {object} req */
export function getContractsBrowseAll(req) {
    return /** @type {any} */ (sendMessage('contracts.browseAll', req));
}

/** @param {object} req */
export function getDepositsForAddress(req) {
    return /** @type {any} */ (sendMessage('deposits.forAddress', req));
}

/** @param {object} req */
export function getWithdrawalsForAddress(req) {
    return /** @type {any} */ (sendMessage('withdrawals.forAddress', req));
}

/** @param {object} req */
export function getContractByActionIndex(req) {
    return /** @type {any} */ (sendMessage('contracts.byActionIndex', req));
}

/**
 * Phase F: a contract's permissions manifest for the inline consent
 * disclosure. Resolves `{ permissions, maxTakeBps }`; never rejects on
 * a missing/undeclared manifest (host flow degrades to nulls).
 *
 * @param {{ chainId: string, contractActionIndex: string }} req
 */
export function getContractManifest(req) {
    return /** @type {any} */ (sendMessage('contracts.manifest', req));
}

/**
 * Phase F: canonical controller action-class list for the bind form's
 * dropdown. Resolves `{ actionClasses: string[] }`.
 *
 * @param {{ chainId: string }} req
 */
export function getControllerActionClasses(req) {
    return /** @type {any} */ (sendMessage('controller.actionClasses', req));
}

/**
 * Phase F: build the `{ action, params }` for a controller bind/unbind
 * via the SDK's controller helper (host-side). Rejects with a clear
 * message when the installed SDK lacks the controller helper.
 *
 * @param {object} req
 */
export function buildControllerBindParams(req) {
    return /** @type {any} */ (sendMessage('controller.buildParams', req));
}

/** @param {object} req */
export function getActionByIndex(req) {
    return /** @type {any} */ (sendMessage('actions.byIndex', req));
}

/** @param {object} req */
export function getContractState(req) {
    return /** @type {any} */ (sendMessage('contracts.state', req));
}

/** @param {object} req */
export function getContractBalance(req) {
    return /** @type {any} */ (sendMessage('contracts.balance', req));
}

/** @param {object} req */
export function getExecutionsForContract(req) {
    return /** @type {any} */ (sendMessage('executions.forContract', req));
}

/** @param {object} opts */
export function deployAction(opts) {
    return /** @type {any} */ (sendMessage('action.deploy', opts));
}

/** @param {object} opts */
export function deployActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.deploy.hw', opts));
}

/** @param {object} opts */
export function executeAction(opts) {
    return /** @type {any} */ (sendMessage('action.execute', opts));
}

/** @param {object} opts */
export function executeActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.execute.hw', opts));
}

/** @param {object} opts */
export function depositAction(opts) {
    return /** @type {any} */ (sendMessage('action.deposit', opts));
}

/** @param {object} opts */
export function depositActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.deposit.hw', opts));
}

/** @param {object} opts */
export function withdrawAction(opts) {
    return /** @type {any} */ (sendMessage('action.withdraw', opts));
}

/** @param {object} opts */
export function withdrawActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.withdraw.hw', opts));
}

/** @param {object} req */
export function getStakesForAddress(req) {
    return /** @type {any} */ (sendMessage('stakes.forAddress', req));
}

/** @param {object} req */
export function getDelegationsForAddress(req) {
    return /** @type {any} */ (sendMessage('delegations.forAddress', req));
}

/** @param {object} req */
export function getRewardsForAddress(req) {
    return /** @type {any} */ (sendMessage('rewards.forAddress', req));
}

/** PC-47: COLLECT events, the subtrahend in the unclaimed-rewards sum.
 *  @param {object} req */
export function getRewardClaimsForAddress(req) {
    return /** @type {any} */ (sendMessage('rewardClaims.forAddress', req));
}

/** @param {object} req */
export function getValidatorsForChain(req) {
    return /** @type {any} */ (sendMessage('validators.forChain', req));
}

/** @param {{ chainId: string }} req */
export function getCapabilityThresholds(req) {
    return /** @type {any} */ (sendMessage('capabilities.thresholds', req));
}

/** @param {object} opts */
export function stakeAction(opts) {
    return /** @type {any} */ (sendMessage('action.stake', opts));
}

/** @param {object} opts */
export function stakeActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.stake.hw', opts));
}

/** @param {object} opts */
export function unstakeAction(opts) {
    return /** @type {any} */ (sendMessage('action.unstake', opts));
}

/** @param {object} opts */
export function unstakeActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.unstake.hw', opts));
}

/** @param {object} req */
export function getContractStakesForAddress(req) {
    return /** @type {any} */ (sendMessage('contract_stakes.forAddress', req));
}

/** @param {object} req */
export function getContractUnstakesForAddress(req) {
    return /** @type {any} */ (sendMessage('contract_unstakes.forAddress', req));
}

/** @param {object} req */
export function getSlashEventsForAddress(req) {
    return /** @type {any} */ (sendMessage('slash_events.forAddress', req));
}

/** @param {object} opts */
export function contractStakeAction(opts) {
    return /** @type {any} */ (sendMessage('action.contractStake', opts));
}

/** @param {object} opts */
export function contractStakeActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.contractStake.hw', opts));
}

/** @param {object} opts */
export function collectAction(opts) {
    return /** @type {any} */ (sendMessage('action.collect', opts));
}

/** @param {object} opts */
export function collectActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.collect.hw', opts));
}

/** @param {object} opts */
export function delegateAction(opts) {
    return /** @type {any} */ (sendMessage('action.delegate', opts));
}

/** @param {object} opts */
export function delegateActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.delegate.hw', opts));
}

/** @param {object} opts */
export function revokeDelegationAction(opts) {
    return /** @type {any} */ (sendMessage('action.revokeDelegation', opts));
}

/** @param {object} opts */
export function revokeDelegationActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.revokeDelegation.hw', opts));
}

// VOTE governance authoring (v0 create poll, v1 cast ballot, v3 delegate / clear).
// Software + .hw twins mirror the delegate lane above.
export function createPollAction(opts) {
    return /** @type {any} */ (sendMessage('action.createPoll', opts));
}

export function createPollActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.createPoll.hw', opts));
}

export function castBallotAction(opts) {
    return /** @type {any} */ (sendMessage('action.castBallot', opts));
}

export function castBallotActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.castBallot.hw', opts));
}

export function delegateVoteAction(opts) {
    return /** @type {any} */ (sendMessage('action.delegateVote', opts));
}

export function delegateVoteActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.delegateVote.hw', opts));
}

export function clearVoteDelegationAction(opts) {
    return /** @type {any} */ (sendMessage('action.clearVoteDelegation', opts));
}

export function clearVoteDelegationActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.clearVoteDelegation.hw', opts));
}

// VOTE governance reads (no signing): poll list / detail / frozen results / ballots.
export function governancePolls(req) {
    return /** @type {any} */ (sendMessage('governance.polls', req));
}

// BET writes. Each format gets its own route: a resolve and a place-bet differ
// on the wire only by AMOUNT, so the version is never inferred at this boundary.
export function createMarketAction(opts) {
    return /** @type {any} */ (sendMessage('action.createMarket', opts));
}

export function createMarketActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.createMarket.hw', opts));
}

export function placeBetAction(opts) {
    return /** @type {any} */ (sendMessage('action.placeBet', opts));
}

export function placeBetActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.placeBet.hw', opts));
}

export function resolveMarketAction(opts) {
    return /** @type {any} */ (sendMessage('action.resolveMarket', opts));
}

export function resolveMarketActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.resolveMarket.hw', opts));
}

export function cancelMarketAction(opts) {
    return /** @type {any} */ (sendMessage('action.cancelMarket', opts));
}

export function cancelMarketActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.cancelMarket.hw', opts));
}

export function editBetFeedListsAction(opts) {
    return /** @type {any} */ (sendMessage('action.editBetFeedLists', opts));
}

export function editBetFeedListsActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.editBetFeedLists.hw', opts));
}

/**
 * Compose a BET action through the allow-listed sdk.betting.*Params builder
 * host-side, so the confirm page previews the wire params the encoder will see.
 * Resolves with the same envelope as composeForConfirm plus those params.
 *
 * @param {object} opts
 * @returns {Promise<import('@xchain-wallet/core/flows/composeActionForConfirm.js').HostComposeWireEnvelope & { betParams: object }>}
 */
export function composeBetForConfirm(opts) {
    return /** @type {any} */ (sendMessage('action.bet.composeForConfirm', opts));
}

export function buildBetActionPsbtRequest(opts) {
    return /** @type {any} */ (sendMessage('action.bet.psbt', opts));
}

// BET reads (no signing): market list / one market with pools + timeline / placed
// bets / an oracle track record.
export function betFeeds(req) {
    return /** @type {any} */ (sendMessage('bet.feeds', req));
}

export function betFeed(req) {
    return /** @type {any} */ (sendMessage('bet.feed', req));
}

export function bets(req) {
    return /** @type {any} */ (sendMessage('bet.bets', req));
}

export function betOracle(req) {
    return /** @type {any} */ (sendMessage('bet.oracle', req));
}

export function betProjectPayout(req) {
    return /** @type {any} */ (sendMessage('bet.projectPayout', req));
}
export function betProjectFeedCreateFee(req) {
    return /** @type {any} */ (sendMessage('bet.projectFeedCreateFee', req));
}

export function governancePoll(req) {
    return /** @type {any} */ (sendMessage('governance.poll', req));
}

export function governancePollResults(req) {
    return /** @type {any} */ (sendMessage('governance.pollResults', req));
}

export function governanceVotes(req) {
    return /** @type {any} */ (sendMessage('governance.votes', req));
}

/** One address's live vote delegations. @param {{ chainId: string, address: string }} req */
export function governanceVoteDelegations(req) {
    return /** @type {any} */ (sendMessage('governance.voteDelegations', req));
}

/** @param {{ chainId: string, address: string, opts?: object }} req */
export function getBroadcastsForAddress(req) {
    return /** @type {any} */ (sendMessage('broadcasts.forAddress', req));
}

/** @param {{ chainId: string, address: string, opts?: object }} req */
export function getAddressHistory(req) {
    return /** @type {any} */ (sendMessage('history.address', req));
}

/**
 * One page of up to 20 addresses' token history, newest first, each action
 * with its per-address balance effects (explorer POST /history). Home's value
 * chart pages it by `before` (the previous page's next_cursor).
 *
 * @param {{ chainId: string, addresses: string[], before?: string, since?: number, until?: number, limit?: number }} req
 */
export function getWalletHistoryBatch(req) {
    return /** @type {any} */ (sendMessage('history.walletBatch', req));
}

/**
 * One page of up to 20 addresses' native coin history (explorer POST
 * /native_history, the UTXO tracker's own answer), paged by `cursor`.
 *
 * @param {{ chainId: string, addresses: string[], cursor?: string, from_height?: number, from_time?: number, to_time?: number, limit?: number }} req
 */
export function getNativeHistoryBatch(req) {
    return /** @type {any} */ (sendMessage('history.nativeBatch', req));
}

/**
 * Unconfirmed (mempool) actions touching `address` as either party, in the
 * explorer's own vocabulary: `{tx_hash, source, action, data, first_seen,
 * destinations[]}`. Resolves `[]` rather than rejecting when the chain's
 * explorer or SDK predates the unconfirmed surface.
 *
 * @param {{ chainId: string, address: string, opts?: object }} req
 */
export function getAddressMempool(req) {
    return /** @type {any} */ (sendMessage('mempool.address', req));
}

/**
 * This wallet's own in-flight sends for a chain (broadcast but not yet
 * confirmed), as summaries. History merges them with the mempool rows so a
 * freshly broadcast transaction is visible immediately, before the network
 * has been polled.
 *
 * @param {{ chainId: string, address?: string }} req
 */
export function getPendingTxsForAddress(req) {
    return /** @type {any} */ (sendMessage('pendingTxs.forAddress', req));
}

/**
 * Remove a FAILED local send from History. The host refuses any record that
 * is not `failed`, so this can never hide a send that is on the network.
 *
 * @param {{ pendingTxId: string }} req
 * @returns {Promise<{ removed: boolean }>}
 */
export function dismissFailedPendingTx(req) {
    return /** @type {any} */ (sendMessage('pendingTxs.dismissFailed', req));
}

/** @param {{ chainId: string, address: string, opts?: object }} req */
export function getLinksForAddress(req) {
    return /** @type {any} */ (sendMessage('links.address', req));
}

/**
 * Latest block the indexer has processed for a chain (§28.3 "Indexed"
 * timeline stage). Resolves `{ chainId, watermark }` where watermark is
 * null when the explorer can't report it.
 *
 * @param {{ chainId: string }} req
 */
export function getIndexerWatermark(req) {
    return /** @type {any} */ (sendMessage('indexer.watermark', req));
}

/**
 * PC-42: block time of a chain's latest indexed block. Callers gate
 * timestamp-scheduled protocol fields on this rather than the local clock;
 * a null blockTime means "treat the flag-day as not yet active".
 *
 * @param {{ chainId: string }} req
 */
export function getChainTipBlockTime(req) {
    return /** @type {any} */ (sendMessage('chain.tipBlockTime', req));
}

/** @param {object} req */
export function createMultisigConfig(req) {
    return /** @type {any} */ (sendMessage('multisig.create', req));
}

/**
 * §22.2 cosigner fields for one of the wallet's own addresses: master
 * fingerprint, account xpub, derivation path and pubkey. Public data only.
 *
 * @param {{ walletId: string, addressId: string }} req
 */
export function getMultisigCosignerInfo(req) {
    return /** @type {any} */ (sendMessage('multisig.cosignerInfo', req));
}

// §22 / P4 passive co-signer (agent account) management.
/** @param {object} req */
export function provisionCoSignerAccount(req) {
    return /** @type {any} */ (sendMessage('coSigner.provision', req));
}

/** @param {{ walletId: string }} req */
export function listCoSignerAccounts(req) {
    return /** @type {any} */ (sendMessage('coSigner.list', req));
}

/** @param {{ walletId: string }} req */
export function getCoSignerAccountBalances(req) {
    return /** @type {any} */ (sendMessage('coSigner.balances', req));
}

/** @param {{ chainId: string, ticks: string[] }} req */
export function resolveCoSignerTokenIds(req) {
    return /** @type {any} */ (sendMessage('coSigner.resolveTokenIds', req));
}

/** Co-sign requests waiting on the owner for one agent account. @param {{ accountId: string }} req */
export function listCoSignRequests(req) {
    return /** @type {any} */ (sendMessage('coSign.pending', req));
}

/** @param {{ id: string }} req */
export function refuseCoSignRequest(req) {
    return /** @type {any} */ (sendMessage('coSign.refuse', req));
}

/** Bring the request's approval window forward to approve it there. @param {{ id: string }} req */
export function focusCoSignRequest(req) {
    return /** @type {any} */ (sendMessage('coSign.focus', req));
}

/** @param {{ id: string }} req */
export function getCoSignerAccount(req) {
    return /** @type {any} */ (sendMessage('coSigner.get', req));
}

/** @param {{ id: string, patch: object }} req */
export function updateCoSignerAccount(req) {
    return /** @type {any} */ (sendMessage('coSigner.update', req));
}

/** @param {{ walletId: string, chainId: string }} req */
export function getMultisigReceiveAddress(req) {
    return /** @type {any} */ (sendMessage('multisig.receiveAddress', req));
}

/** @param {{ walletId: string, chainId: string }} req */
export function listMultisigReceiveAddresses(req) {
    return /** @type {any} */ (sendMessage('multisig.listAddresses', req));
}

// §22.3 + §42.9 multisig sign-round persistence (Phase 4 Step 19).
/** @param {object} req */
export function startMultisigSigningSession(req) {
    return /** @type {any} */ (sendMessage('multisigSign.start', req));
}

/** @param {object} req */
export function startMultisigSend(req) {
    return /** @type {any} */ (sendMessage('multisigSign.startSend', req));
}

/** @param {{ walletId: string, envelope: object }} req */
export function importMultisigSigningRequest(req) {
    return /** @type {any} */ (sendMessage('multisigSign.importRequest', req));
}

/** @param {{ sessionId: string }} req */
export function getMultisigSigningSession(req) {
    return /** @type {any} */ (sendMessage('multisigSign.get', req));
}

/** @param {{ walletId: string }} req */
export function listMultisigSigningSessions(req) {
    return /** @type {any} */ (sendMessage('multisigSign.list', req));
}

/** @param {{ sessionId: string }} req */
export function cancelMultisigSigningSession(req) {
    return /** @type {any} */ (sendMessage('multisigSign.cancel', req));
}

/** @param {{ sessionId: string, pubkey: string, publicNonceHex: string }} req */
export function contributeMultisigNonce(req) {
    return /** @type {any} */ (sendMessage('multisigSign.contributeNonce', req));
}

/** @param {{ sessionId: string, pubkey: string, signatureHex: string }} req */
export function contributeMultisigSignature(req) {
    return /** @type {any} */ (sendMessage('multisigSign.contributeSignature', req));
}

/** @param {{ sessionId: string }} req */
export function aggregateMultisigSession(req) {
    return /** @type {any} */ (sendMessage('multisigSign.aggregate', req));
}

/** @param {{ sessionId: string, finalizedTxHex: string, txid?: string }} req */
export function finalizeMultisigSigningSession(req) {
    return /** @type {any} */ (sendMessage('multisigSign.finalize', req));
}

/** @param {{ sessionId: string, password: string, bip39Passphrase?: string }} req */
export function signMultisigLocally(req) {
    return /** @type {any} */ (sendMessage('multisigSign.signLocally', req));
}

/** @param {object} req */
export function validateContractCode(req) {
    return /** @type {any} */ (sendMessage('contracts.validate', req));
}

/** @param {object} req */
export function checkContractCodeSize(req) {
    return /** @type {any} */ (sendMessage('contracts.checkCodeSize', req));
}

/** @param {{ chainId: string, code: string }} req */
export function getContractExportedMeta(req) {
    return /** @type {any} */ (sendMessage('contracts.getExportedMeta', req));
}

/** @param {object} req */
export function suggestContractGasLimit(req) {
    return /** @type {any} */ (sendMessage('contracts.suggestGasLimit', req));
}

/** @param {object} opts */
export function dividendAction(opts) {
    return /** @type {any} */ (sendMessage('action.dividend', opts));
}

/** @param {object} req */
export function getHoldersForToken(req) {
    return /** @type {any} */ (sendMessage('holders.forTick', req));
}

/** @param {{ chainId: string, tick: string }} req */
export function getTokenInfo(req) {
    return /** @type {any} */ (sendMessage('token.info', req));
}

/**
 * Supply-over-time series for one issued token, for TokenDetail's chart.
 *
 * @param {{ chainId: string, tick: string, opts?: object }} req
 */
export function getSupplyHistory(req) {
    return /** @type {any} */ (sendMessage('token.supplyHistory', req));
}

/** @param {{ chainId: string, address: string, tick: string }} req */
export function getMintedAmountForAddress(req) {
    return /** @type {any} */ (sendMessage('token.mintedAmountForAddress', req));
}

/** @param {{ chainId: string, query: string, limit?: number }} req */
export function searchTokens(req) {
    return /** @type {any} */ (sendMessage('tokens.search', req));
}

/** @param {{ chainId: string, address: string, limit?: number }} req */
export function getOwnedTokens(req) {
    return /** @type {any} */ (sendMessage('tokens.owned', req));
}

/** @param {{ chainId: string, tick: string, opts?: object }} req */
export function getOrdersForToken(req) {
    return /** @type {any} */ (sendMessage('orders.forToken', req));
}

export function getOrdersForAddress(req) {
    return /** @type {any} */ (sendMessage('orders.forAddress', req));
}

export function getOrderCancelsForAddress(req) {
    return /** @type {any} */ (sendMessage('orders.cancelsForAddress', req));
}

export function getOrderDetail(req) {
    return /** @type {any} */ (sendMessage('orders.detail', req));
}

/** @param {{ chainId: string, kind: 'edits' | 'matches' | 'expires' | 'cancels', query?: string, type?: string, opts?: object }} req */
export function getOrderLifecycle(req) {
    return /** @type {any} */ (sendMessage('orders.lifecycle', req));
}

/** @param {{ chainId: string, tick: string, opts?: object }} req */
export function getSwapsForToken(req) {
    return /** @type {any} */ (sendMessage('swaps.forToken', req));
}

export function getSwapsForAddress(req) {
    return /** @type {any} */ (sendMessage('swaps.forAddress', req));
}

export function getSwapCancelsForAddress(req) {
    return /** @type {any} */ (sendMessage('swaps.cancelsForAddress', req));
}

export function getSwapDetail(req) {
    return /** @type {any} */ (sendMessage('swaps.detail', req));
}

/** @param {{ chainId: string, kind: 'edits' | 'matches' | 'expires' | 'cancels', query?: string, type?: string, opts?: object }} req */
export function getSwapLifecycle(req) {
    return /** @type {any} */ (sendMessage('swaps.lifecycle', req));
}

/** @param {{ chainId: string, tick: string, opts?: object }} req */
export function getHistoryForToken(req) {
    return /** @type {any} */ (sendMessage('history.forToken', req));
}

/** @param {{ chainId: string, tick: string, opts?: object }} req */
export function getGenesisForToken(req) {
    return /** @type {any} */ (sendMessage('genesis.forToken', req));
}

/** @param {{ chainId: string, tick: string, opts?: object }} req */
export function getSubassetsForToken(req) {
    return /** @type {any} */ (sendMessage('tokens.subassets', req));
}

/** @param {{ chainId: string, tick: string }} req */
export function listGatedContent(req) {
    return /** @type {any} */ (sendMessage('gatedContent.list', req));
}

/** @param {{ walletId: string, password: string, bip39Passphrase?: string, addressId: string, actionIndex: string | number, keyHash: string }} req */
export function unlockGatedContent(req) {
    return /** @type {any} */ (sendMessage('gatedContent.unlock', req));
}

/** @param {{ walletId: string, chainId: string, tick: string, sourceAddress?: string, to?: string, amount?: string }} req PC-26: secret-free gated-send readiness (state + per-pack haveKey); to+amount feed the PC-29 threshold lane */
export function gatedSendReadiness(req) {
    return /** @type {any} */ (sendMessage('gatedContent.sendReadiness', req));
}

/** @param {{ walletId: string, password: string, bip39Passphrase?: string, chainId: string, tick: string }} req PC-26: key-recovery scan, vault-persisted */
export function gatedContentScan(req) {
    return /** @type {any} */ (sendMessage('gatedContent.scan', req));
}

/** @param {object} opts PC-25: publish gated file, atomic BATCH(FILE, MESSAGE-to-self) */
export function gatedPublishAction(opts) {
    return /** @type {any} */ (sendMessage('action.gatedPublish', opts));
}

/** @param {object} opts */
export function gatedPublishActionHw(opts) {
    return /** @type {any} */ (sendMessage('action.gatedPublish.hw', opts));
}

/**
 * Gated publish compose for the shared confirm page. Resolves with the same
 * envelope as composeForConfirm plus the prepared action approval signs.
 *
 * @param {object} opts
 * @returns {Promise<import('@xchain-wallet/core/flows/composeActionForConfirm.js').HostComposeWireEnvelope & { gatedPublish: { actionData: object, keyHash: string, ciphertextLength: number } }>}
 */
export function composeGatedPublishForConfirm(opts) {
    return /** @type {any} */ (sendMessage('action.gatedPublish.composeForConfirm', opts));
}

/** @param {object} opts watcher-mode encode-only gated publish */
export function buildGatedPublishPsbtRequest(opts) {
    return /** @type {any} */ (sendMessage('action.gatedPublish.psbt', opts));
}

/** @param {{ walletId: string, chainId?: string, gateTicker?: string }} req  metadata only, never the key */
export function listGatedKeys(req) {
    return /** @type {any} */ (sendMessage('gatedKeys.list', req));
}

/** @param {object} opts */
export function createList(opts) {
    return /** @type {any} */ (sendMessage('action.createList', opts));
}

/** @param {object} opts */
export function airdropAction(opts) {
    return /** @type {any} */ (sendMessage('action.airdrop', opts));
}

/** @param {object} req */
export function getActionByTxid(req) {
    return /** @type {any} */ (sendMessage('actions.byTxid', req));
}

/** @param {object} req */
export function getListByActionIndex(req) {
    return /** @type {any} */ (sendMessage('lists.byActionIndex', req));
}

/** @param {{ chainId: string }} req */
export function getSharedLists(req) {
    return /** @type {any} */ (sendMessage('lists.shared', req));
}

/** @param {{ chainId: string, address: string }} req */
export function getListsForSource(req) {
    return /** @type {any} */ (sendMessage('lists.forSource', req));
}

/** @param {object} req */
export function savePendingAirdrop(req) {
    return /** @type {any} */ (sendMessage('pendingAirdrops.save', req));
}

/** @param {object} req */
export function listPendingAirdropsForWallet(req) {
    return /** @type {any} */ (sendMessage('pendingAirdrops.listForWallet', req));
}

/** @param {object} req */
export function updatePendingAirdrop(req) {
    return /** @type {any} */ (sendMessage('pendingAirdrops.update', req));
}

/** @param {object} req */
export function clearPendingAirdrop(req) {
    return /** @type {any} */ (sendMessage('pendingAirdrops.clear', req));
}

// §41.2–§41.3 DEX market queries + watchlist CRUD
/** @param {{ chainId: string, tick?: string }} req */
export function getMarkets(req) { return /** @type {any} */ (sendMessage('markets.list', req)); }
/** @param {{ chainId: string, tick1: string, tick2: string }} req */
export function getMarket(req) { return /** @type {any} */ (sendMessage('markets.byPair', req)); }
/** @param {{ chainId: string, tick1: string, tick2: string, address?: string, opts?: object }} req */
export function getMarketHistory(req) { return /** @type {any} */ (sendMessage('markets.history', req)); }
/** @param {{ chainId: string, tick1: string, tick2: string, address?: string, opts?: object }} req */
export function getMarketOrders(req) { return /** @type {any} */ (sendMessage('markets.orders', req)); }
/** @param {{ chainId: string, tick1: string, tick2: string }} req */
export function getOrderbook(req) { return /** @type {any} */ (sendMessage('markets.orderbook', req)); }
/** @param {{ walletId: string }} req */
export function listWatchlistForWallet(req) { return /** @type {any} */ (sendMessage('watchlist.listForWallet', req)); }
/** @param {{ walletId: string, chainId: string, tick1: string, tick2: string }} req */
export function saveWatchlistEntry(req) { return /** @type {any} */ (sendMessage('watchlist.save', req)); }
/** @param {{ id: string }} req */
export function clearWatchlistEntry(req) { return /** @type {any} */ (sendMessage('watchlist.clear', req)); }
// §46 price-alert CRUD
/** @param {{ walletId: string }} req */
export function listPriceAlertsForWallet(req) { return /** @type {any} */ (sendMessage('priceAlert.listForWallet', req)); }
/** @param {{ walletId: string, chainId: string, direction: 'above'|'below', targetFiat: number, fiatCurrency: string }} req */
export function savePriceAlert(req) { return /** @type {any} */ (sendMessage('priceAlert.save', req)); }
/** @param {{ id: string }} req */
export function clearPriceAlert(req) { return /** @type {any} */ (sendMessage('priceAlert.clear', req)); }
/** @param {{ id: string }} req */
export function rearmPriceAlert(req) { return /** @type {any} */ (sendMessage('priceAlert.rearm', req)); }
export function listAlertInbox() { return /** @type {any} */ (sendMessage('alertInbox.list', {})); }
export function markAlertRead(req) { return /** @type {any} */ (sendMessage('alertInbox.markRead', req)); }
export function markAllAlertsRead() { return /** @type {any} */ (sendMessage('alertInbox.markAllRead', {})); }

// §41.3.4 ORDER + §41.3.5 CANCEL
/** @param {object} opts */
export function orderAction(opts) { return /** @type {any} */ (sendMessage('action.order', opts)); }
/** @param {object} opts */
export function orderActionHw(opts) { return /** @type {any} */ (sendMessage('action.order.hw', opts)); }
/** @param {object} opts */
export function cancelOrder(opts) { return /** @type {any} */ (sendMessage('action.cancelOrder', opts)); }
/** @param {object} opts */
export function cancelOrderHw(opts) { return /** @type {any} */ (sendMessage('action.cancelOrder.hw', opts)); }

export function editOrder(opts) { return /** @type {any} */ (sendMessage('action.editOrder', opts)); }

export function editOrderHw(opts) { return /** @type {any} */ (sendMessage('action.editOrder.hw', opts)); }

// §41.4 COINPAY
/** @param {object} opts */
export function coinpayAction(opts) { return /** @type {any} */ (sendMessage('action.coinpay', opts)); }
/** @param {object} opts */
export function coinpayActionHw(opts) { return /** @type {any} */ (sendMessage('action.coinpay.hw', opts)); }
// Watcher-mode COINPAY: verifies the obligation, then encodes. Use this
// rather than buildActionPsbtRequest, which would skip the verification.
/** @param {object} opts */
export function buildCoinpayPsbtRequest(opts) { return /** @type {any} */ (sendMessage('action.coinpay.psbt', opts)); }
/** @param {{ chainId: string, address: string, opts?: object }} req */
export function getCoinpayObligationsForAddress(req) { return /** @type {any} */ (sendMessage('coinpays.obligationsForAddress', req)); }
/** @param {{ obligations: Array<{ chainId: string, address: string, orderMatchActionIndex: string, coinAmount: unknown, coinTicker?: string }> }} req */
export function getCoinpayMatchSides(req) { return /** @type {any} */ (sendMessage('coinpays.matchSides', req)); }
/** @param {{ chainId: string, address: string, opts?: object }} req */
export function getCoinpaysForAddress(req) { return /** @type {any} */ (sendMessage('coinpays.forAddress', req)); }
// PC-16 CoinPay auto-pay: consent records, exposure, armed/disarmed status.
/** @param {{ walletId?: string, chainId?: string }} req */
export function listAutopayOrders(req) { return /** @type {any} */ (sendMessage('autopay.list', req)); }
/** @param {{ id?: string, chainId?: string, txid?: string, enabled: boolean }} req */
export function setAutopayEnabled(req) { return /** @type {any} */ (sendMessage('autopay.setEnabled', req)); }
/** @param {{ walletId?: string }} req */
export function getAutopayExposure(req) { return /** @type {any} */ (sendMessage('autopay.exposure', req)); }
/** @param {{ walletId?: string }} req */
export function resolveAutopayIndexes(req) { return /** @type {any} */ (sendMessage('autopay.resolveIndexes', req)); }
/** @param {{ walletId?: string }} req */
export function getAutopayStatus(req) { return /** @type {any} */ (sendMessage('autopay.status', req)); }

// §41.5 SWAP
/** @param {object} opts */
export function swapAction(opts) { return /** @type {any} */ (sendMessage('action.swap', opts)); }
/** @param {object} opts */
export function swapActionHw(opts) { return /** @type {any} */ (sendMessage('action.swap.hw', opts)); }

// §42.8.1 LINK
/** @param {object} opts */
export function linkAction(opts) { return /** @type {any} */ (sendMessage('action.link', opts)); }
/** @param {object} opts */
export function linkActionHw(opts) { return /** @type {any} */ (sendMessage('action.link.hw', opts)); }

// FILE: public on-chain file upload (NFT artwork attachment)
/** @param {object} opts */
export function fileAction(opts) { return /** @type {any} */ (sendMessage('action.file', opts)); }
/** @param {object} opts */
export function fileActionHw(opts) { return /** @type {any} */ (sendMessage('action.file.hw', opts)); }

// Project registry: current roster lookup
/** @param {object} opts */
export function getProjectForToken(opts) { return /** @type {any} */ (sendMessage('projects.byTick', opts)); }

// §41.7.2 Messaging inbox
/** @param {object} opts */
export function getMessagingInbox(opts) { return /** @type {any} */ (sendMessage('messaging.inbox', opts)); }
export function getMessagingInboxSweep(opts) { return /** @type {any} */ (sendMessage('messaging.inboxSweep', opts)); }
/** Whether the active wallet can sign without a password right now (unlocked session with a pooled signer). */
export function signerReady(opts) { return /** @type {any} */ (sendMessage('wallet.signerReady', opts)); }

// §41.7.3 Compose
/** @param {object} opts */
export function messageAction(opts) { return /** @type {any} */ (sendMessage('action.message', opts)); }
// Switch network AND derive the first address on each of its chains,
// so a switch cannot leave the wallet with no addresses and no way to make one.
export function setActiveNetwork(opts) {
    return /** @type {any} */ (sendMessage('settings.setActiveNetwork', opts));
}

/**
 * Compose a VOTE through the SDK's own sdk.voting.*Params builder
 * host-side, so the confirm page previews the wire params the encoder will
 * actually see instead of a client-side mirror of that encoding. Resolves with
 * the same envelope as composeForConfirm plus the params the encoder saw.
 *
 * @param {object} opts
 * @returns {Promise<import('@xchain-wallet/core/flows/composeActionForConfirm.js').HostComposeWireEnvelope & { voteParams: object }>}
 */
export function composeVoteForConfirm(opts) {
    return /** @type {any} */ (sendMessage('action.vote.composeForConfirm', opts));
}

/**
 * §5.6 slice 3: encrypt host-side, then compose the one PSBT over that
 * ciphertext (MESSAGE params cannot be built client-side). Resolves with the
 * same envelope as composeForConfirm plus the params the encoder saw.
 *
 * @param {object} opts
 * @returns {Promise<import('@xchain-wallet/core/flows/composeActionForConfirm.js').HostComposeWireEnvelope & { messageParams: object }>}
 */
export function composeMessageForConfirm(opts) {
    return /** @type {any} */ (sendMessage('action.message.composeForConfirm', opts));
}
/** @param {object} opts */
export function messageActionHw(opts) { return /** @type {any} */ (sendMessage('action.message.hw', opts)); }
export function sendHandshake(opts) { return /** @type {any} */ (sendMessage('messaging.handshake', opts)); }
export function sendHandshakeHw(opts) { return /** @type {any} */ (sendMessage('messaging.handshake.hw', opts)); }
/** @param {{ chainId: string, address: string }} req */
export function getRecipientPubkey(req) { return /** @type {any} */ (sendMessage('messaging.pubkey', req)); }

// §41.7.4 Contacts
export function listContacts() { return /** @type {any} */ (sendMessage('contacts.list', {})); }
/** @param {{ chain: string, address: string }} req */
export function findContactByAddress(req) { return /** @type {any} */ (sendMessage('contacts.findByAddress', req)); }
/** @param {object} opts */
export function saveContact(opts) { return /** @type {any} */ (sendMessage('contacts.save', opts)); }
/** @param {{ records: object[] }} opts */
export function saveContacts(opts) { return /** @type {any} */ (sendMessage('contacts.saveMany', opts)); }
/** @param {{ id: string }} req */
export function deleteContact(req) { return /** @type {any} */ (sendMessage('contacts.delete', req)); }

/** @param {object} opts */
export function advancedAction(opts) {
    return /** @type {any} */ (sendMessage('action.advanced', opts));
}

/** @param {object} req */
export function listActions(req) {
    return /** @type {any} */ (sendMessage('sdk.listActions', req));
}

/** PC-36: build a BATCH COMMAND from queued sub-actions (compose only, no signing).
 * @param {{ chainId: string, subActions: Array<{ action: string, params: Record<string, unknown> }> }} req */
export function buildBatchCommand(req) {
    return /** @type {any} */ (sendMessage('batch.buildCommand', req));
}

/** @param {object} req */
export function getActionFormats(req) {
    return /** @type {any} */ (sendMessage('sdk.getActionFormats', req));
}

/**
 * The coins whose addresses an address LIST on the chain accepts once
 * token-policy inheritance is active, read from the explorer's gate flag.
 * Answers [] when the gate is off or on any failure.
 *
 * @param {{ chainId: string, coin: string, networkKind: string }} req
 */
export function listAnyCoinItems(req) {
    return /** @type {any} */ (sendMessage('sdk.listAnyCoinItems', req));
}

/**
 * Whether the chain has reached the list tick-coin activation, so the create
 * form may offer coin-qualified ticker items. Answers false on any failure.
 *
 * @param {{ chainId: string }} req
 */
export function isListTickCoinActive(req) {
    return /** @type {any} */ (sendMessage('sdk.isListTickCoinActive', req));
}

/** @param {object} req */
export function getActionFields(req) {
    return /** @type {any} */ (sendMessage('sdk.getActionFields', req));
}

/** @param {object} req */
export function validateAction(req) {
    return /** @type {any} */ (sendMessage('sdk.validateAction', req));
}

/** @param {object} opts */
export function registerSigner(opts) {
    return /** @type {any} */ (sendMessage('signer.register', opts));
}

/** @param {string} walletId */
export function listSigners(walletId) {
    return /** @type {any} */ (sendMessage('signer.list', { walletId }));
}

/** @param {string} signerId */
export function unregisterSigner(signerId) {
    return /** @type {any} */ (sendMessage('signer.unregister', { signerId }));
}

/** @param {object} opts */
export function exportPrivateKey(opts) {
    return /** @type {any} */ (sendMessage('wallet.exportPrivateKey', opts));
}

/** Live sign-request throttle: limits plus each site's used count and wait. */
export function getSignThrottleStatus() {
    return /** @type {Promise<{ burst: number, windowMs: number, sites: Array<{ origin: string, used: number, waitMs: number }> }>} */ (sendMessage('sites.throttleStatus'));
}

// §12 / G009: origin blocklist.
export function listBlockedOrigins() {
    return /** @type {Promise<string[]>} */ (sendMessage('sites.listBlocked'));
}
/** @param {{ origin: string }} req */
export function blockOrigin(req) {
    return /** @type {any} */ (sendMessage('sites.block', req));
}
/** @param {{ origin: string }} req */
export function unblockOrigin(req) {
    return /** @type {any} */ (sendMessage('sites.unblock', req));
}

// §9.7 / G007: runtime chain-registry refresh from hub.
export function getChainRegistryStatus() {
    return /** @type {any} */ (sendMessage('chainRegistry.status'));
}
export function refreshChainRegistry() {
    return /** @type {any} */ (sendMessage('chainRegistry.refresh'));
}

// §9.7 / Cluster Q FOLLOWUP 2: Developer Mode custom chain registry.
export function listCustomChains() {
    return /** @type {Promise<{ descriptors: object[] }>} */ (sendMessage('chainRegistry.listCustomChains'));
}
export function addCustomChain(req) {
    return /** @type {Promise<import('@xchain-wallet/core/flows/customChains.js').AddCustomChainResult>} */ (sendMessage('chainRegistry.addCustomChain', req));
}
export function replaceCustomChain(req) {
    return /** @type {Promise<import('@xchain-wallet/core/flows/customChains.js').ReplaceCustomChainResult>} */ (sendMessage('chainRegistry.replaceCustomChain', req));
}
export function removeCustomChain(req) {
    return /** @type {Promise<{ removed: boolean }>} */ (sendMessage('chainRegistry.removeCustomChain', req));
}

// §31.4 / Cluster O FOLLOWUP 2: DIVIDEND / AIRDROP recipient resolution.
export function getDividendRecipients(req) {
    return /** @type {Promise<{ recipients: object[], tick: string, source?: string | null, snapshotNote: string }>} */ (
        sendMessage('history.getDividendRecipients', req)
    );
}
export function getAirdropRecipients(req) {
    return /** @type {Promise<{ recipients: object[], listActionIndex: string, listType: string | null }>} */ (
        sendMessage('history.getAirdropRecipients', req)
    );
}

/**
 * Native-coin price oracle (see web shell for shape). Gated on
 * settings.privacy.priceDataEnabled; returns `{ disabled: true }` when
 * the user has opted out.
 *
 * @param {{ chainIds: string[], includeSparkline?: boolean, includeHistory?: boolean }} opts
 */
export function getNativePricesRequest(opts) {
    return /** @type {any} */ (sendMessage('prices.native', opts));
}

// ---------------------------------------------------------------------
// row 105: the calls this file's own header promised and did not
// have.
//
// Measured 2026-08-07 by driving the real app for the first time (which
// only became possible once row 102's fix made the window render at all):
// every section of Settings painted "Settings unavailable:
// messaging.getSettings is not available in this shell", the message
// core/shared/hooks/useSettings.js raises when the wrapper is absent.
// Appearance, Language & Region, Privacy, Safety, Wallet Mode, Backup,
// Fees, Network and Notifications were all dead on the desktop shell, and
// so were encrypted backup export, mnemonic reveal, dry-run restore,
// label publishing, message signing and verification, the connected-sites
// list and the blocklist audit log.
//
// Nothing in the main process was missing. Desktop wires the SAME
// `createBackgroundHost` the extension service worker does
// (main/messageHost.js), and every message type below is registered
// there - the renderer simply never asked. Seventeen wrappers, each one
// the web shell's implementation verbatim, because both shells talk to
// the same host and a second opinion about the wire format is a defect
// waiting to happen.
//
// The drift is held shut from here on by
// test/smoke/shells/desktop-messaging-parity.smoke.js.
// ---------------------------------------------------------------------

// §35 Settings: read + patch the per-vault Settings record. Patch is a
// deep-merge body; see flows/settings.js for the merge semantics.
export function getSettings() {
    return /** @type {any} */ (sendMessage('settings.get'));
}

/** @param {Record<string, unknown>} patch */
export function updateSettings(patch) {
    return /** @type {any} */ (sendMessage('settings.update', { patch }));
}

/**
 * §19.4 encrypted backup. Resolves to `{ fileContent }`: the
 * pretty-printed JSON envelope ready to write to disk.
 *
 * @param {{ walletId: string, password: string, includePendingTxs?: boolean }} opts
 * @returns {Promise<{ fileContent: string }>}
 */
export function exportBackupFile(opts) {
    return /** @type {any} */ (sendMessage('wallet.exportBackup', opts));
}

/**
 * §19.3: reveal the wallet's seed mnemonic. Returns plaintext;
 * caller is responsible for the reveal-screen guardrails.
 *
 * @param {{ walletId: string, password: string }} opts
 * @returns {Promise<{ mnemonic: string, format: 'bip39' | 'counterwallet-legacy', passphraseEnabled: boolean }>}
 */
export function revealMnemonicRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.revealMnemonic', opts));
}

/**
 * §19.6: dry-run restore from a candidate mnemonic.
 *
 * @param {{ walletId: string, mnemonic: string, format?: string, bip39Passphrase?: string, gapLimit?: number }} opts
 * @returns {Promise<{ overallMatch: boolean, perChain: Array<object> }>}
 */
export function dryRunRestoreRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.dryRunRestore', opts));
}

/**
 * Prepare the encrypted label FILE payload and resolve its funding address.
 * The caller sends this result through the shared confirmation lane.
 *
 * @param {{ walletId: string, password: string, chainId: string }} opts
 */
export function prepareLabelsRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.prepareLabels', opts));
}

/**
 * §19.5.2 / G037: manual on-chain label publish. Encrypts the wallet's
 * labels + contacts and broadcasts the ciphertext as a FILE action on
 * the chosen chain.
 *
 * Resolves to `{ txid, chainId, discoveryName, sizeBytes, fromAddress }`.
 *
 * @param {{ walletId: string, password: string, chainId: string, bip39Passphrase?: string, fee?: number, feePerKb?: number }} opts
 */
export function publishLabelsRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.publishLabels', opts));
}

/**
 * §19.5.2 auto-sync state. `due` is true when label / contact edits
 * have settled and one batched publish is waiting on the user; the
 * background raises it at most once per unlock window.
 */
export function labelSyncStatusRequest() {
    return /** @type {any} */ (sendMessage('wallet.labelSyncStatus', {}));
}

/** Dismiss the pending auto-sync prompt for this unlock window. */
export function labelSyncDismissRequest() {
    return /** @type {any} */ (sendMessage('wallet.labelSyncDismiss', {}));
}

/**
 * §19.5.2 restore, on-demand half: the Backup panel's "Check chain for
 * backed-up contacts" button. Fetches + decrypts this wallet's published
 * labels FILE on one chain and merges anything found into the vault.
 *
 * @param {{ walletId: string, password: string, chainId: string, bip39Passphrase?: string }} opts
 */
export function restoreLabelsRequest(opts) {
    return /** @type {any} */ (sendMessage('wallet.restoreLabels', opts));
}

/**
 * §17.4 / §30.1 / G024: user-initiated message signing.
 *
 * @param {{ walletId: string, addressId: string, password: string, message: string, bip39Passphrase?: string }} opts
 * @returns {Promise<{ signature: string }>}
 */
export function signMessageRequest(opts) {
    return /** @type {any} */ (sendMessage('auth.signMessage', opts));
}

/**
 * §17.5 / G025: verify a signature against an address. Pure SDK call.
 *
 * @param {{ chainId: string, address: string, message: string, signature: string }} opts
 * @returns {Promise<{ valid: boolean }>}
 */
export function verifyMessageRequest(opts) {
    return /** @type {any} */ (sendMessage('auth.verifyMessage', opts));
}

/**
 * Single-address balance read; feeds the §21.2 simulator preview on
 * Send.jsx review and SignApproval. Returns the SDK's raw
 * `{ native, tokens }` shape; callers convert via
 * `decoder.balancesFromSdk(...)` before feeding `simulateAction`.
 *
 * @param {string} chainId
 * @param {string} address
 * @returns {Promise<unknown>}
 */
export function getAddressBalances(chainId, address) {
    return /** @type {any} */ (sendMessage('balances.address', { chainId, address }));
}

/** Fetch spendable outputs for Send coin control. */
export function getAddressUtxos(chainId, address) {
    return /** @type {any} */ (sendMessage('utxos.address', { chainId, address }));
}

/**
 * §7/§8 SPV: verify a single token balance against a quorum-signed
 * checkpoint. Resolves to a normalized `{ status, amount, height, reason }`
 * verdict (never rejects for a failed proof).
 *
 * @param {{ chainId: string, address: string, tick: string, atHeight?: number | string }} req
 * @returns {Promise<{ status: string, amount: string | null, height: number | null, reason: string | null }>}
 */
export function verifyBalance(req) {
    return /** @type {any} */ (sendMessage('balances.verify', req));
}

/**
 * §7/§8 SPV: verify a single action's inclusion against a quorum-signed
 * checkpoint.
 *
 * @param {{ chainId: string, actionIndex: number | string }} req
 * @returns {Promise<{ status: string, height: number | null, reason: string | null }>}
 */
export function verifyAction(req) {
    return /** @type {any} */ (sendMessage('history.verify', req));
}

/**
 * §49.1 / G153: reachability probe across the supplied chains.
 *
 * @param {{ chainIds: string[], timeoutMs?: number }} opts
 */
export function checkReachabilityRequest(opts) {
    return /** @type {any} */ (sendMessage('reachability.check', opts));
}

// §35.1 + §43 connected-sites: list / disconnect. Approvals create
// the records in bridge/handlers.js.
export function listConnectedSites() {
    return /** @type {any} */ (sendMessage('sites.list'));
}

/** @param {{ id: string }} req */
export function deleteConnectedSite(req) {
    return /** @type {any} */ (sendMessage('sites.delete', req));
}

/**
 * §37.2 / Cluster D FOLLOWUP 1: restore a ConnectedSite from a
 * full record snapshot. Used by the Disconnect-site Undo toast.
 *
 * @param {{ site: object }} req
 */
export function restoreConnectedSite(req) {
    return /** @type {any} */ (sendMessage('sites.restore', req));
}

/** Cluster S FOLLOWUP 4: blocklist audit log surface. */
export function listBlocklistAuditLog() {
    return /** @type {Promise<Array<{ at: number, action: 'add' | 'remove', entry: string, evictedSiteIds?: string[] }>>} */ (
        sendMessage('sites.auditLog.list')
    );
}

export function clearBlocklistAuditLog() {
    return /** @type {Promise<{ cleared: number }>} */ (sendMessage('sites.auditLog.clear'));
}

/**
 * Cancel a held send before its hold window elapses.
 * @param {string} holdId
 * @returns {Promise<{ cancelled: boolean }>}
 */
export function sendHoldCancel(holdId) {
    return /** @type {any} */ (sendMessage('send.holdCancel', { holdId }));
}
