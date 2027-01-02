// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PsbtSignForm (§30.4 / G088, closes paired G042).
//
// User-initiated PSBT paste-in. Mirrors SignMessageForm's structure but
// the input is an opaque PSBT (hex / base64) instead of a string.
// Workflow:
//
//   1. User pastes PSBT, picks chain + signing address.
//   2. Form normalizes the input to hex (base64 prefix `cHNid` is auto-
//      converted) and round-trips through `messaging.parsePsbtRequest`
//      so we can show inputs / outputs / fee before any auth happens.
//   3. Software path: type wallet password, `messaging.signPsbtUserInitiated`
//      is called; background decomposes the PSBT, matches inputs by
//      address, builds `signingPaths`, and runs `signPsbtFlow`.
//      HW path: when the chosen address is sourced from a paired
//      Trezor/Ledger (Cluster E FOLLOWUP 1), the password input is
//      replaced with `<HwSignBlock>` and the form calls
//      `messaging.signPsbtUserInitiatedHw`; background routes the
//      sign call through the renderer-hosted signer transport.
//   4. Result page exposes the signed PSBT hex with a Copy button plus
//      an in-wallet Broadcast button (Cluster W FOLLOWUP 1), enough
//      to round-trip into Sparrow / Specter / Coldcard or finalize on
//      this wallet directly.
//
// Out of scope for the V1 paste-in (tracked in FOLLOWUPS.md):
//   - Multi-signer aware preview when the PSBT carries inputs the
//     wallet doesn't own. Current preview shows them but the sign
//     attempt only covers wallet-owned inputs.
//
// QR scan (Cluster E FOLLOWUP 4): the "Scan PSBT" button mounts the
// existing camera <QrScanner> and routes each detected frame through
// the format detector. XCW chunks accrue against an XCW collector
// until the SHA-256-verified payload is reassembled; BBQr / hex /
// base64 frames pass straight through to the paste pipeline.

import { isDeviceAddressSource } from '../../schemas/constants.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    FieldIconButton,
    FieldNote,
    Screen,
    Button,
    Input,
    Textarea,
    ChainBadge,
    AddressText,
    CopyButton,
    StatusMessage,
    NoticeList,
    QrScanner,
    PageHeader,
    ListPage,
    Icon,
    Tabs,
    useFormErrors,
} from '@xchain-wallet/core/ui';
import { registry as registryLib } from '@xchain-wallet/core';
import { isXChainDataOutput } from '../../flows/psbtCarrierOutput.js';
import { FEE_FAR_ABOVE_RATE, isFeeFarAboveRate } from '../../flows/psbtFeeRate.js';
// The Wallet Form Standard frame.
import { FormAction, FormFrame, FormSection, FromSection, useFormSections } from '../components/formStandard/index.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/actionDetail.js';
import '../../i18n/locales/en/addressPreferences.js';
import '../../i18n/locales/en/batch.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/confirmStandard.js';
import '../../i18n/locales/en/hardwareConnect.js';
import '../../i18n/locales/en/screens/pinned05b.js';
import '../../i18n/locales/en/publishFile.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/screens/g13.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useDropZone } from '../hooks/useDropZone.js';
import { FileField } from '../components/FileField.jsx';
import { useSignerInfo } from '../hooks/useSignerInfo.js';
import { useSettings } from '../hooks/useSettings.js';
import { useActiveWalletId, useWalletMode } from '../hooks/useWalletMode.js';
import { useConfirmAction, isConfirmOpenPhase } from '../hooks/useConfirmAction.js';
import { withAutoLockHold } from '../hooks/autoLockGuard.js';
import {
    exactNetworkFeeSats,
    exactSats,
    sumExactSats,
} from '../../flows/psbtNetworkFee.js';
import {
    formatNativeBaseUnits,
    tickerForDescriptor,
} from '../../registry/coinTicker.js';
import { formatWithThousands } from '../utils/amountFormat.js';
import { isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { isHwSignBack } from '../../signers/hardwareSession.js';
import { PsbtConfirmScreen } from '../components/PsbtConfirmScreen.jsx';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { HwSignBlock } from '../components/HwSignBlock.jsx';
import { PanicPasswordGate, SigningReadyNote } from '../safety/PanicFreezeNotice.jsx';
import artifactStyles from './PsbtSignForm.module.css';
import { decodeBbqrPsbt, parseBbqrFrame } from '../../uri/bbqrPsbt.js';
import { decodeUrPsbt, UrPsbtDecoder } from '../../uri/urPsbt.js';
import { detectQrFrameFormat, describeUnsupportedFormat } from '../../uri/qrPsbtFormat.js';
import {
    createXcwCollector,
    addChunkToCollector,
    XCW_PREFIX,
} from '../../uri/psbtQr.js';
import styles from './IssueTokenForm.module.css';
import {
    hasAnyAddress,
    preferredSourceId,
    signingAddressesByChain,
    noSigningAddressMessage,
} from '../addressSelection.js';
import { pickDefaultChainId } from '../chainSelection.js';
import { psbtActionSummary } from '../utils/actionDisplayLabel.js';
import { readFailureMessage } from '../utils/readFailureMessage.js';
import { formatBytes } from '../utils/formatBytes.js';
import { detectBrowserFamilyForWebHidHint } from '../utils/webhidSupport.js';
import { SIGNED_NOT_BROADCAST_UNSAVED_WARNING } from '../utils/submitFailureMessage.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/g04.js';
import '../../i18n/locales/en/screens/g11.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/screens/pinned05.js';
import {
    decodeSignedWatcherBundle,
    decodeWatcherBundle,
    encodeWatcherBundle,
    isSignedWatcherBundleInput,
    isWatcherBundleInput,
    matchSignedWatcherLeg,
    validateSignedWatcherBundle,
} from '../../flows/watcherPsbtBundle.js';
import { WatcherBundleSummary } from '../components/WatcherBundleSummary.jsx';
import { useFeeFiat } from '../hooks/useFeeFiat.js';
import { readFeeSchedule } from '../utils/feeScheduleCache.js';
import { readPsbtFeeLane } from '../utils/psbtFeeLane.js';

// Show fixed copy for every parse failure: the parse handler throws only
// precondition text and decoder exceptions, never wording written for a user.
const PARSE_FAILED_MESSAGE = t('screen.psbtSignForm.parseFailed', undefined, "This doesn't look like a transaction this wallet can read. Check that you pasted the whole thing and picked the right network.");

// Say what the user cannot do here, not which shell API is missing.
const SIGN_UNAVAILABLE_MESSAGE = t('screen.psbtSignForm.signUnavailable', undefined, "This version of the wallet can't sign transactions on this screen.");

// Word a failed broadcast without the handler's prefix or the node's reject code.
// A missing txid can follow a node that accepted the bytes, so never say nothing went out.
function broadcastFailureMessage(err) {
    const raw = err && typeof err === 'object' ? String(/** @type {any} */ (err).message || '') : String(err || '');
    if (/did not return a txid/i.test(raw)) {
        return t('screen.psbtSignForm.broadcastUnconfirmed', undefined, "The wallet couldn't confirm this transaction reached the network. Check your transaction history before broadcasting it again.");
    }
    return readFailureMessage(err, t('screen.psbtSignForm.broadcastAction', undefined, 'broadcast this transaction'));
}

function arrayBufferToHex(buf) {
    const view = new Uint8Array(buf);
    let hex = '';
    for (let i = 0; i < view.length; i += 1) {
        hex += view[i].toString(16).padStart(2, '0');
    }
    return hex;
}

const chainRegistry = registryLib.defaultRegistry();

const HEX_RE = /^[0-9a-fA-F]+$/;
const PSBT_MAGIC_HEX = '70736274ff';
const PSBT_FILE_MAX_BYTES = 2 * 1024 * 1024;

/**
 * The file dialog's filter: .psbt files first, any file one choice away.
 * Chromium and Firefox dialogs keep an "All files" choice beside an accept
 * filter. Safari's dialog greys out every other file, and the Android app's
 * chooser cannot map ".psbt" to a MIME type and throws, so there the dialog
 * lists every file.
 *
 * @returns {string}
 */
export function psbtDialogAccept() {
    if (typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() === true) return '';
    if (detectBrowserFamilyForWebHidHint() === 'safari') return '';
    return '.psbt';
}
// Base64-encoded PSBT magic bytes (`psbt` + 0xff) start with `cHNid`.
const BASE64_PSBT_PREFIX = 'cHNid';

function hasPsbtMagic(hex) {
    return typeof hex === 'string' && hex.toLowerCase().startsWith(PSBT_MAGIC_HEX);
}

function readCompactSize(bytes, cursor) {
    if (cursor.offset >= bytes.length) throw new Error('Missing compact size.'); // i18n-ignore: caught by finalizedPsbtInputCount; never displayed
    const prefix = bytes[cursor.offset];
    cursor.offset += 1;
    if (prefix < 0xfd) return prefix;
    const byteCount = prefix === 0xfd ? 2 : prefix === 0xfe ? 4 : 8;
    if (cursor.offset + byteCount > bytes.length) throw new Error('Truncated compact size.'); // i18n-ignore: caught by finalizedPsbtInputCount; never displayed
    let value = 0n;
    for (let i = 0; i < byteCount; i += 1) {
        value |= BigInt(bytes[cursor.offset + i]) << BigInt(i * 8);
    }
    cursor.offset += byteCount;
    if (value > BigInt(bytes.length)) throw new Error('Compact size exceeds PSBT length.'); // i18n-ignore: caught by finalizedPsbtInputCount; never displayed
    return Number(value);
}

function readPsbtMap(bytes, cursor, onKey) {
    while (cursor.offset < bytes.length) {
        const keyLength = readCompactSize(bytes, cursor);
        if (keyLength === 0) return;
        if (cursor.offset + keyLength > bytes.length) throw new Error('Truncated PSBT key.'); // i18n-ignore: caught by finalizedPsbtInputCount; never displayed
        const keyType = bytes[cursor.offset];
        cursor.offset += keyLength;
        const valueLength = readCompactSize(bytes, cursor);
        if (cursor.offset + valueLength > bytes.length) throw new Error('Truncated PSBT value.'); // i18n-ignore: caught by finalizedPsbtInputCount; never displayed
        cursor.offset += valueLength;
        onKey(keyType);
    }
    throw new Error('Unterminated PSBT map.'); // i18n-ignore: caught by finalizedPsbtInputCount; never displayed
}

// Final script fields mean an input is complete and must not enter a signer.
// The SDK preview omits PSBT key-value metadata, so read only the map keys here.
function finalizedPsbtInputCount(psbtHex, inputCount) {
    if (!hasPsbtMagic(psbtHex) || !Number.isInteger(inputCount) || inputCount < 1) return 0;
    try {
        const bytes = Uint8Array.from(psbtHex.match(/../g).map((pair) => Number.parseInt(pair, 16)));
        const cursor = { offset: 5 };
        readPsbtMap(bytes, cursor, () => {});
        let finalized = 0;
        for (let i = 0; i < inputCount; i += 1) {
            let inputFinalized = false;
            readPsbtMap(bytes, cursor, (keyType) => {
                if (keyType === 0x07 || keyType === 0x08) inputFinalized = true;
            });
            if (inputFinalized) finalized += 1;
        }
        return finalized;
    } catch {
        return 0;
    }
}

/**
 * Convert a pasted blob to a normalized hex PSBT. Returns `null` if the
 * input doesn't look like a hex / base64 / BBQr PSBT.
 *
 * Recognized input forms:
 *   • hex: 0-9a-f, even-length
 *   • base64: starts with the standard PSBT magic ("cHNidP")
 *   • BBQr (H / B / Z): single or multi-frame, line-separated
 *                    (§20.4 / G043). All three encodings decode now.
 *   • UR (crypto-psbt): single or multi-part fountain frames,
 *                    line-separated (§20.4 Cluster U FU 2). Returns
 *                    null when the captured frames are insufficient to
 *                    reassemble (e.g. a partial multi-part paste), so
 *                    the caller's hint logic can explain why.
 *
 * @param {string} raw
 * @returns {string | null}
 */
export function normalizePsbtInput(raw) {
    if (typeof raw !== 'string') return null;
    const trimmedRaw = raw.trim();
    if (trimmedRaw.length === 0) return null;

    // BBQr / UR: multi-frame inputs may arrive as one big paste with line
    // breaks between frames. Split on whitespace, detect each line, and
    // route to the matching decoder when every non-empty line is the same
    // known animated-QR format.
    const frames = trimmedRaw.split(/\s+/).filter((s) => s.length > 0);
    if (frames.length > 0 && frames.every((f) => detectQrFrameFormat(f) === 'bbqr')) {
        try {
            const hex = decodeBbqrPsbt(frames).psbtHex;
            return hasPsbtMagic(hex) ? hex : null;
        } catch {
            return null;
        }
    }
    if (frames.length > 0 && frames.every((f) => detectQrFrameFormat(f) === 'ur')) {
        try {
            const hex = decodeUrPsbt(frames).psbtHex;
            return hasPsbtMagic(hex) ? hex : null;
        } catch {
            return null;
        }
    }

    const trimmed = trimmedRaw.replace(/\s+/g, '');
    if (HEX_RE.test(trimmed) && trimmed.length % 2 === 0 && hasPsbtMagic(trimmed)) {
        return trimmed.toLowerCase();
    }
    if (trimmed.startsWith(BASE64_PSBT_PREFIX)) {
        try {
            const bin = atob(trimmed);
            let hex = '';
            for (let i = 0; i < bin.length; i += 1) {
                hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
            }
            return hasPsbtMagic(hex) ? hex : null;
        } catch (_err) {
            return null;
        }
    }
    return null;
}

/**
 * Explain why a non-empty pasted value cannot be imported as a PSBT.
 *
 * @param {string} raw
 * @returns {string | null}
 */
export function psbtInputError(raw) {
    if (typeof raw !== 'string' || raw.trim().length === 0 || normalizePsbtInput(raw)) return null;
    const frames = raw.trim().split(/\s+/).filter(Boolean);
    const firstFormat = detectQrFrameFormat(frames[0]);
    if (firstFormat === 'bbqr') {
        return t('screen.psbtSignForm.bbqrIncomplete', undefined, 'This BBQr transaction is incomplete or malformed. Scan every frame again.');
    }
    if (firstFormat === 'ur') {
        return t('screen.psbtSignForm.urIncomplete', undefined, 'This UR transaction is incomplete or malformed. Keep scanning, or paste every frame.');
    }
    const compact = raw.replace(/\s+/g, '');
    if (HEX_RE.test(compact)) {
        if (compact.length % 2 !== 0) {
            return t('screen.psbtSignForm.completeBytePairs', undefined, 'Transaction code must contain complete byte pairs.');
        }
        return t('screen.psbtSignForm.notPsbt', { magic: PSBT_MAGIC_HEX }, "This code isn't a PSBT. A PSBT starts with {magic}.");
    }
    if (compact.startsWith(BASE64_PSBT_PREFIX)) {
        return t('screen.psbtSignForm.base64Incomplete', undefined, 'Transaction base64 is incomplete or malformed.');
    }
    return t('screen.psbtSignForm.pasteOrImport', undefined, 'Paste a PSBT transaction code, or import a .psbt file.');
}

/**
 * Refuse parser output whose values cannot support an exact signing review.
 *
 * @param {unknown} decomposed
 * @returns {string | null}
 */
export function psbtReviewError(decomposed) {
    if (!decomposed || typeof decomposed !== 'object'
        || !Array.isArray(decomposed.inputs) || !Array.isArray(decomposed.outputs)) {
        return t('screen.psbtSignForm.reviewUnreadable', undefined, "The wallet couldn't read this transaction's inputs and outputs.");
    }
    if (decomposed.inputs.length === 0) return t('screen.psbtSignForm.noInputs', undefined, 'This transaction has no inputs.');
    if (decomposed.outputs.length === 0) return t('screen.psbtSignForm.noOutputs', undefined, 'This transaction has no outputs.');

    for (let i = 0; i < decomposed.inputs.length; i += 1) {
        const input = decomposed.inputs[i];
        const amount = exactSats(input?.value);
        if (amount === null) return t('screen.psbtSignForm.inputInvalidAmount', { index: i + 1 }, 'Input {index} has an invalid amount.');
        if (amount === 0n) return t('screen.psbtSignForm.inputZeroAmount', { index: i + 1 }, 'Input {index} amount must be greater than zero.');
        if (input?.address !== null && input?.address !== undefined
            && (typeof input.address !== 'string' || !input.address.trim())) {
            return t('screen.psbtSignForm.inputInvalidAddress', { index: i + 1 }, 'Input {index} has an invalid address.');
        }
    }
    for (let i = 0; i < decomposed.outputs.length; i += 1) {
        const output = decomposed.outputs[i];
        const amount = exactSats(output?.value);
        if (amount === null) return t('screen.psbtSignForm.outputInvalidAmount', { index: i + 1 }, 'Output {index} has an invalid amount.');
        if (output?.address !== null && output?.address !== undefined
            && (typeof output.address !== 'string' || !output.address.trim())) {
            return t('screen.psbtSignForm.outputInvalidAddress', { index: i + 1 }, 'Output {index} has an invalid address.');
        }
        if (amount === 0n && output?.address) {
            return t('screen.psbtSignForm.outputZeroAmount', { index: i + 1 }, 'Output {index} amount must be greater than zero.');
        }
    }

    const totalIn = sumExactSats(decomposed.inputs.map((input) => input.value));
    const totalOut = sumExactSats(decomposed.outputs.map((output) => output.value));
    if (totalIn !== null && totalOut !== null && totalOut > totalIn) {
        return t('screen.psbtSignForm.overspend', undefined, 'This transaction spends more than its inputs contain.');
    }
    if (exactNetworkFeeSats(decomposed) === null) {
        return t('screen.psbtSignForm.feeUnverified', undefined, "The wallet couldn't verify this transaction's network fee.");
    }
    return null;
}

/**
 * Name the first input this address would sign whose PSBT asks for a signature
 * type other than SIGHASH_ALL (a taproot key-path input takes the default type).
 * Those types leave outputs or other inputs open to change after the signature
 * exists; the signer refuses them with a developer message after the password is
 * typed, so the review refuses them first in plain words.
 *
 * @param {{ inputs?: Array<{ address?: string | null, sighashType?: number | null, scriptType?: string }> } | null} decomposed
 * @param {string | undefined} signingAddress
 * @returns {string | null}
 */
export function psbtSighashError(decomposed, signingAddress) {
    if (!decomposed || !Array.isArray(decomposed.inputs) || !signingAddress) return null;
    for (let i = 0; i < decomposed.inputs.length; i += 1) {
        const input = decomposed.inputs[i];
        if (input?.address !== signingAddress) continue;
        const type = input.sighashType;
        if (type === null || type === undefined) continue;
        const allowed = input.scriptType === 'p2tr' ? 0 : 1;
        if (type !== allowed) {
            return t('screen.psbtSignForm.unsafeSighash', { index: i + 1 }, "Input {index} asks for a signature that leaves part of the transaction open to change after you sign. This wallet doesn't give that signature.");
        }
    }
    return null;
}

/**
 * Warn about a network fee that is unusually large for what the transaction
 * sends, on the same terms the Send form uses: a fee above 10% of the amount
 * sent. The amount sent is what leaves the wallet (outputs to addresses the
 * wallet does not own); a self transfer with no such output is measured against
 * its total output. A PSBT arrives already built, so the review is the only
 * place the signer sees that a fee takes most of the inputs. The warning never
 * changes the transaction; an unverifiable fee is left to psbtReviewError.
 *
 * @param {{ inputs?: Array<{ value?: number|string|null }>, outputs?: Array<{ value?: number|string|null, address?: string|null }> } | null} decomposed
 * @param {Set<string>} ownAddresses
 * @returns {string[]}
 */
export function psbtFeeShareWarnings(decomposed, ownAddresses) {
    const feeValue = exactNetworkFeeSats(decomposed);
    if (feeValue === null) return [];
    const fee = BigInt(feeValue);
    if (fee === 0n) return [];
    const totalIn = sumExactSats(decomposed.inputs.map((input) => input?.value));
    const totalOut = sumExactSats(decomposed.outputs.map((output) => output?.value));
    if (totalIn === null || totalOut === null || totalIn === 0n) return [];
    const own = ownAddresses instanceof Set ? ownAddresses : new Set();
    const external = sumExactSats(decomposed.outputs
        .filter((output) => output?.address && !own.has(output.address))
        .map((output) => output.value));
    const sent = external !== null && external > 0n ? external : totalOut;
    if (fee * 10n <= sent) return [];
    const lines = [t('screen.psbtSignForm.feeOverSend', undefined, 'The network fee is more than 10% of the amount this transaction sends.')];
    lines.push(t('screen.psbtSignForm.feeShare', { percent: String((fee * 100n) / totalIn) }, 'The network fee is {percent}% of the coins this transaction spends.'));
    if (fee > totalOut) lines.push(t('screen.psbtSignForm.feeOverOutput', undefined, 'The network fee is more than the total this transaction sends.'));
    return lines;
}

function nativeAmountLabel(value, descriptor) {
    const amount = exactSats(value);
    if (amount === null || !descriptor) return null;
    const display = formatNativeBaseUnits(amount, descriptor);
    const ticker = tickerForDescriptor(descriptor);
    return display === null || !ticker ? null : `${formatWithThousands(display) || display} ${ticker}`;
}

/**
 * Decode either a binary .psbt file or a UTF-8 file containing hex/base64.
 *
 * @param {ArrayBuffer} content
 * @returns {string | null} normalized PSBT hex
 */
export function normalizePsbtFile(content) {
    if (Object.prototype.toString.call(content) !== '[object ArrayBuffer]') return null;
    const bytes = new Uint8Array(content);
    const binaryHex = arrayBufferToHex(content);
    if (hasPsbtMagic(binaryHex)) return binaryHex;
    let offset = 0;
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) offset = 3;
    let text = '';
    for (let i = offset; i < bytes.length; i += 1) {
        if (bytes[i] > 0x7f) return null;
        text += String.fromCharCode(bytes[i]);
    }
    return isWatcherBundleInput(text) ? text.trim() : normalizePsbtInput(text);
}

/**
 * One copyable hex artifact on the signing-result screen, under its own
 * label. Rendered per artifact rather than once, because the software and
 * hardware lanes return DIFFERENT artifacts and a single block had to name
 * one of them wrongly.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {string} props.copyLabel
 * @param {string} props.value
 * @param {string} props.testId
 */
function ArtifactBlock({ label, copyLabel, value, testId }) {
    return (
        <div className={artifactStyles.artifact}>
            <span className={artifactStyles.artifactLabel}>{label}</span>
            <pre
                data-testid={testId}
                className={artifactStyles.artifactBox}
                dir="ltr"
            >
                <span className={artifactStyles.artifactCopy}>
                    <CopyButton value={value} label={copyLabel} iconOnly />
                </span>
                <span>{value}</span>
            </pre>
        </div>
    );
}

function PsbtCodeTextarea({ watcherBundle, inputRef, help, ...props }) {
    if (watcherBundle) {
        return (
            <Textarea
                ref={inputRef}
                label={t('screen.psbtSignForm.signedBundleCode', undefined, 'Signed bundle code')}
                aria-label={t('screen.psbtSignForm.signedBundleCode', undefined, 'Signed bundle code')}
                help={help}
                {...props}
            />
        );
    }
    return (
        <Textarea
            ref={inputRef}
            label={t('components.watcherResultPanel.unsignedTransactionHex2')}
            aria-label={t('components.watcherResultPanel.unsignedTransactionHex2')}
            help={help}
            {...props}
        />
    );
}

/**
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 * @param {string} [props.initialPsbt]: a transaction the shell already has, e.g. one just scanned off a QR. Seeds the paste box so the user does not have to fetch it again through the channel the scan replaced.
 */
export function PsbtSignForm({ walletId: requestedWalletId, onBack, initialPsbt, initialWatcherResult, onTitleChange }) {
    const { messaging, shell } = useMessaging();
    const activeWalletId = useActiveWalletId();
    const walletId = requestedWalletId || activeWalletId;
    const signerReady = useSignerReady(walletId);
    const { isWatcherMode } = useWalletMode();
    const variant = screenVariantFor(shell);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    // getActiveAddresses()[chainId], loaded in the same batch as the
    // address list so the default resolves once, not fallback-then-swap.
    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, any> | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const [chainId, setChainId] = useState(/** @type {string | null} */ (null));
    const [addressId, setAddressId] = useState(/** @type {string | null} */ (null));
    const [signingAddressPickerOpen, setSigningAddressPickerOpen] = useState(false);
    // Section open state, held above the picker page, the confirm
    // page and the result states. The Transaction section is the main one.
    const formSections = useFormSections({ from: false, transaction: true });
    // Seeded from `initialPsbt` at mount. The user still reviews the
    // decoded action and types their password, so a scanned transaction is a
    // proposal in the box, never a signature - which is why prefilling it is
    // consistent with this route refusing to auto-import secret material.
    const [pasted, setPasted] = useState(typeof initialPsbt === 'string' ? initialPsbt : '');
    const [password, setPassword] = useState('');

    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(/** @type {string | null} */ (null));
    const formErrors = useFormErrors();
    // G22: Sign Transaction stays enabled while the code is empty; pressing
    // it then marks the code field red, reopens its section and focuses it.
    const [codeMissingAttempt, setCodeMissingAttempt] = useState(0);
    const codeFieldRef = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
    const [parseError, setParseError] = useState(/** @type {string | null} */ (null));
    const [parsing, setParsing] = useState(false);
    // The XChain action decoded from the pasted PSBT (best-effort;
    // `null` + a reason is a state the confirm page renders loudly, and it is
    // what the fail-closed refusal rule keys on).
    const [parsedAction, setParsedAction] = useState(/** @type {any | null} */ (null));
    const [parsedActionReason, setParsedActionReason] = useState(/** @type {string | null} */ (null));
    const [decomposed, setDecomposed] = useState(
        /** @type {import('../../signers/types').DecomposedPsbt | null} */ (null),
    );
    const [signedPsbtHex, setSignedPsbtHex] = useState(
        /** @type {string | null} */ (null),
    );
    // §20 / G040 FOLLOWUP 1: capture the broadcastable txHex + txid from
    // the sign result so the result page can offer in-wallet broadcast.
    const [signedTxHex, setSignedTxHex] = useState(/** @type {string} */ (''));
    const [signedTxid, setSignedTxid] = useState(/** @type {string} */ (''));
    const [broadcastState, setBroadcastState] = useState(
        /** @type {'idle' | 'broadcasting' | 'broadcast' | 'queued' | 'error'} */ ('idle'),
    );
    const [broadcastTxid, setBroadcastTxid] = useState(/** @type {string} */ (''));
    const [broadcastError, setBroadcastError] = useState(/** @type {string | null} */ (null));
    // True when the host queued the signed bytes but storage refused the save
    // (`persisted: false`), so the queue copy will not survive a restart.
    const [broadcastUnsaved, setBroadcastUnsaved] = useState(false);
    const [signedWatcherBundle, setSignedWatcherBundle] = useState(/** @type {any | null} */ (null));
    const [bundlePhase, setBundlePhase] = useState('commit');
    const [importedWatcherLegs, setImportedWatcherLegs] = useState({});

    const expectedWatcherBundle = useMemo(() => {
        if (!initialWatcherResult?.bundle) return null;
        try { return decodeWatcherBundle(encodeWatcherBundle(initialWatcherResult.bundle)); } catch { return null; }
    }, [initialWatcherResult?.bundle]);
    const pastedWatcherBundle = useMemo(() => {
        if (!isWatcherBundleInput(pasted)) return null;
        try { return decodeWatcherBundle(pasted); } catch { return null; }
    }, [pasted]);
    const watcherBundle = expectedWatcherBundle || pastedWatcherBundle;
    const isWatcherImport = isWatcherMode && Boolean(expectedWatcherBundle);
    const psbtHex = useMemo(
        () => isWatcherImport ? null : watcherBundle?.commitPsbtHex || normalizePsbtInput(pasted),
        [isWatcherImport, pasted, watcherBundle],
    );

    // Keep decoder failures out of the UI and explain the detected input
    // shape in terms the user can act on.
    const inputError = useMemo(() => {
        if (!pasted || psbtHex || isWatcherImport) return null;
        const firstToken = pasted.trim().split(/\s+/)[0];
        return describeUnsupportedFormat(detectQrFrameFormat(firstToken))
            || psbtInputError(pasted);
    }, [isWatcherImport, pasted, psbtHex]);

    // §20.4 / Cluster E FOLLOWUP 4: camera QR scan. Four input shapes:
    //   • XCW: each frame accrues into an XCW collector; the wallet
    //     emits the SHA-256-verified PSBT bytes once the chunk count
    //     matches the announced total.
    //   • BBQr: distinct indexes accrue until the announced total arrives.
    //   • Hex / base64: a single frame routes through normalizePsbtInput.
    //   • UR (crypto-psbt): each frame feeds a fountain decoder; the
    //     wallet emits the PSBT once enough frames reduce to the full
    //     message (Cluster U FOLLOWUP 2).
    const [scannerOpen, setScannerOpen] = useState(false);
    const [, setXcwCollector] = useState(() => createXcwCollector());
    const bbqrFramesRef = useRef(/** @type {Map<number, string>} */ (new Map()));
    const bbqrStreamRef = useRef('');
    const [scanProgress, setScanProgress] = useState(
        /** @type {null | { format: 'XCW' | 'BBQr', received: number, total: number } | { format: 'UR', percent: number }} */ (null),
    );
    // UR multi-part fountain frames accrue into a stateful decoder; it emits
    // the PSBT once enough frames have been mixed/reduced to recover the whole
    // message (Cluster U FU 2). A fresh decoder is minted on each completion
    // and on scanner re-open.
    const [urDecoder, setUrDecoder] = useState(() => new UrPsbtDecoder());
    const handleScannerFrame = useCallback((text) => {
        if (typeof text !== 'string' || text.length === 0) return;
        if (text.startsWith(XCW_PREFIX)) {
            // Use functional update to avoid stale closure on rapid
            // RAF emissions.
            setXcwCollector((prev) => {
                const next = addChunkToCollector({ ...prev }, text);
                if (next.error) {
                    setError(t('screen.psbtSignForm.xcwReadFailed', undefined, "Couldn't read that transaction QR. Start the scan again."));
                    return next;
                }
                if (next.total !== null) {
                    setScanProgress({
                        format: 'XCW',
                        received: next.receivedCount,
                        total: next.total,
                    });
                }
                if (next.complete && next.psbt) {
                    const bundleText = new TextDecoder().decode(next.psbt);
                    if (isSignedWatcherBundleInput(bundleText)) {
                        setPasted(bundleText.trim());
                        setScannerOpen(false);
                        setScanProgress(null);
                        if (error) setError(null);
                        return createXcwCollector();
                    }
                    if (isWatcherBundleInput(bundleText)) {
                        try {
                            decodeWatcherBundle(bundleText);
                            setPasted(bundleText.trim());
                            setScannerOpen(false);
                            setScanProgress(null);
                            if (error) setError(null);
                            return createXcwCollector();
                        } catch {
                            setError(t('screen.psbtSignForm.bundleReadFailed', undefined, "That code doesn't contain a complete watcher bundle."));
                            return createXcwCollector();
                        }
                    }
                    let hex = '';
                    for (let i = 0; i < next.psbt.length; i += 1) {
                        hex += next.psbt[i].toString(16).padStart(2, '0');
                    }
                    const decoded = normalizePsbtInput(hex);
                    if (!decoded) {
                        setError(t('screen.psbtSignForm.xcwNotPsbt', undefined, "That XCW code doesn't contain a PSBT."));
                        return createXcwCollector();
                    }
                    setPasted(decoded);
                    setScannerOpen(false);
                    setScanProgress(null);
                    if (error) setError(null);
                    return createXcwCollector();
                }
                return next;
            });
            return;
        }
        const fmt = detectQrFrameFormat(text);
        if (fmt === 'ur') {
            // UR animated QR: feed each frame into the fountain decoder.
            // Malformed frames are ignored so an unrelated UR (e.g. an
            // address QR) doesn't abort the capture. When the decoder has
            // recovered the whole PSBT, hand it to the paste pipeline.
            let done = false;
            try {
                urDecoder.receive(text);
                done = urDecoder.complete;
            } catch {
                setError(t('screen.psbtSignForm.urReadFailed', undefined, "Couldn't read that UR transaction QR. Keep scanning every frame."));
                return;
            }
            if (done) {
                const decoded = normalizePsbtInput(urDecoder.psbtHex);
                if (!decoded) {
                    setError(t('screen.psbtSignForm.urNotPsbt', undefined, "That UR code doesn't contain a PSBT."));
                    return;
                }
                setPasted(decoded);
                setScannerOpen(false);
                setScanProgress(null);
                if (error) setError(null);
                setUrDecoder(new UrPsbtDecoder());
            } else {
                setScanProgress({ format: 'UR', percent: Math.round(urDecoder.progress * 100) });
            }
            return;
        }
        if (fmt === 'bbqr') {
            let parsed;
            try {
                parsed = parseBbqrFrame(text);
            } catch {
                setError(t('screen.psbtSignForm.bbqrReadFailed', undefined, "Couldn't read that BBQr transaction frame. Scan it again."));
                return;
            }
            const stream = `${parsed.encoding}:${parsed.fileType}:${parsed.total}`;
            if (bbqrStreamRef.current !== stream) {
                bbqrStreamRef.current = stream;
                bbqrFramesRef.current = new Map();
            }
            const trimmedFrame = text.trim();
            const priorFrame = bbqrFramesRef.current.get(parsed.index);
            if (priorFrame && priorFrame !== trimmedFrame) {
                setError(t('screen.psbtSignForm.bbqrMixed', undefined, "These BBQr frames don't belong to one transaction. Start the scan again."));
                bbqrFramesRef.current = new Map();
                setScanProgress(null);
                return;
            }
            bbqrFramesRef.current.set(parsed.index, trimmedFrame);
            const received = bbqrFramesRef.current.size;
            setScanProgress({ format: 'BBQr', received, total: parsed.total });
            if (received === parsed.total) {
                try {
                    const frames = [...bbqrFramesRef.current.entries()]
                        .sort(([a], [b]) => a - b)
                        .map(([, frame]) => frame);
                    const decoded = normalizePsbtInput(frames.join('\n'));
                    if (!decoded) throw new Error('not a PSBT'); // i18n-ignore: caught below and replaced with translated copy
                    setPasted(decoded);
                    setScannerOpen(false);
                    setScanProgress(null);
                    if (error) setError(null);
                } catch {
                    setError(t('screen.psbtSignForm.bbqrAssemblyFailed', undefined, "Couldn't assemble that BBQr transaction. Scan every frame again."));
                }
            }
            return;
        }
        const decoded = normalizePsbtInput(text);
        if (decoded) {
            setPasted(decoded);
            setScannerOpen(false);
            setScanProgress(null);
            if (error) setError(null);
            return;
        }
        const compact = text.replace(/\s+/g, '');
        if (compact.toLowerCase().startsWith(PSBT_MAGIC_HEX)
            || compact.startsWith(BASE64_PSBT_PREFIX)) {
            setError(psbtInputError(text));
        }
        // Unrelated QR content remains silent so the scanner can keep running.
    }, [error, urDecoder]);

    // Reset XCW collector whenever the scanner re-opens so a partial
    // earlier set doesn't pollute a fresh capture.
    useEffect(() => {
        if (scannerOpen) {
            setXcwCollector(createXcwCollector());
            setUrDecoder(new UrPsbtDecoder());
            bbqrFramesRef.current = new Map();
            bbqrStreamRef.current = '';
            setScanProgress(null);
        }
    }, [scannerOpen]);

    // .psbt file drop / picker: binary blobs are read as ArrayBuffer and
    // converted to hex before being routed through the same paste pipeline.
    // The drop zone takes any file (a PSBT may be saved as .txt, .bin or with
    // no extension); normalizePsbtFile reads the content and refuses anything
    // that is not a PSBT. Only the file dialog's default filter is .psbt.
    // The field names the file only while the code box still holds what the
    // file loaded, so an edit, a scan or a Clear drops the stale name.
    const [psbtFile, setPsbtFile] = useState(/** @type {{ name: string, hex: string } | null} */ (null));
    const psbtFileName = psbtFile && psbtFile.hex === pasted ? psbtFile.name : '';
    const setPsbtFileName = (name, hex = '') => setPsbtFile(name ? { name, hex } : null);
    const drop = useDropZone({
        maxBytes: PSBT_FILE_MAX_BYTES,
        readAs: 'arrayBuffer',
        onError: (message) => {
            setError(message.startsWith('File is too large')
                ? t('screen.psbtSignForm.fileTooLarge', undefined, 'This transaction file is too large. Choose a .psbt file smaller than 2 MB.')
                : t('screen.psbtSignForm.fileReadFailed', undefined, "Couldn't read that transaction file. Choose a .psbt file saved as a binary file or as text code."));
        },
        disabled: busy,
        onFile: ({ file, content }) => {
            if (isWatcherImport) {
                const text = new TextDecoder().decode(content).replace(/^\uFEFF/, '').trim();
                const imported = isSignedWatcherBundleInput(text) || isWatcherBundleInput(text)
                    ? text
                    : normalizePsbtFile(content);
                if (!imported) {
                    setError(t('screen.psbtSignForm.invalidSignedBundleFile', undefined, "This file doesn't contain a signed watcher bundle or signed PSBT."));
                    return;
                }
                setPsbtFileName(file?.name || t('screen.psbtSignForm.signedBundle', undefined, 'Signed Bundle'), imported);
                setPasted(imported);
                if (error) setError(null);
                return;
            }
            const hex = normalizePsbtFile(content);
            if (!hex) {
                setError(t('screen.psbtSignForm.invalidFile', undefined, "This file doesn't contain a valid PSBT, either as a binary file or as text code."));
                return;
            }
            setPsbtFileName(file?.name || t('screen.psbtSignForm.transactionFile', undefined, 'Transaction file'), hex); // Shown in the file field
            setPasted(hex);
            if (error) setError(null);
        },
    });

    // The active map and the settings read are best-effort: a host without
    // `getActiveAddresses` / `getSettings`, or one whose call fails, still
    // yields a usable form (newest-HD source, first-chain default). This
    // reads its own settings snapshot rather than the `useSettings()` one
    // used below for developerMode, so the chain default resolves in the
    // same batch as the address list instead of racing that hook's own load.
    //
    // The chain here only tells the parser which network's rules to apply
    // to the pasted PSBT (`parsePsbtRequest({ chainId, psbtHex })`) - a PSBT
    // does not self-identify its chain, so this is a genuine default the
    // user can retarget, not a value derived from the PSBT itself.
    useEffect(() => {
        if (isWatcherImport) {
            setAddressesByChain({ [expectedWatcherBundle.chainId]: [] });
            setActiveByChain({});
            setChainId(expectedWatcherBundle.chainId);
            setAddressId(null);
            setLoadError(null);
            return undefined;
        }
        let cancelled = false;
        Promise.all([
            messaging.getAddressesByChain(walletId),
            typeof messaging.getActiveAddresses === 'function'
                ? Promise.resolve(messaging.getActiveAddresses(walletId)).catch(() => ({}))
                : Promise.resolve({}),
            typeof messaging.getSettings === 'function'
                ? Promise.resolve(messaging.getSettings()).catch(() => null)
                : Promise.resolve(null),
        ])
            .then(([byChain, active, chainSettings]) => {
                if (cancelled) return;
                const signingByChain = signingAddressesByChain(byChain);
                setAddressesByChain(signingByChain);
                setActiveByChain(active || {});
                if (Object.keys(signingByChain).length === 0) {
                    setLoadError(hasAnyAddress(byChain)
                        ? noSigningAddressMessage(byChain)
                        : t('screen.SignMessageForm.noAddressesOnAnyNetworkYetUseReceiveToGenerateOneBefore', undefined, 'No addresses on any network yet. Use Receive to generate one before signing.'));
                    return;
                }
                // `byChain` is in address-creation order, so opening on its
                // first key opened PSBT sign on the wallet's OLDEST chain
                // forever. Open on the last-used chain instead, ahead of the
                // first-key fallback, exactly as Send does.
                setChainId((prev) => pickDefaultChainId(signingByChain, {
                    explicitChainId: prev,
                    settings: chainSettings,
                }));
            })
            .catch((err) => {
                if (!cancelled) setLoadError(readFailureMessage(err, t('screen.DelegateVoteForm.loadYourAddresses', undefined, 'load your addresses')));
            });
        return () => { cancelled = true; };
    }, [expectedWatcherBundle, isWatcherImport, walletId, messaging]);

    // Default to the same address Send and every action form start on:
    // the chain's active address, else the newest HD external, else the
    // first remaining record. A dispenser-delegated address is never the
    // default; the user can still pick it.
    useEffect(() => {
        if (!chainId || !addressesByChain || !activeByChain) return;
        const addrs = addressesByChain[chainId] || [];
        if (addrs.length === 0) {
            setAddressId(null);
            return;
        }
        const own = addrs.filter((a) => a.role !== 'dispenser');
        setAddressId((currentId) => (
            addrs.some((address) => address.id === currentId)
                ? currentId
                : (preferredSourceId(own, activeByChain[chainId]) || own[0]?.id || addrs[0].id)
        ));
    }, [chainId, addressesByChain, activeByChain]);

    // Re-parse whenever the user pastes a fresh blob OR switches chains
    // The same PSBT under a different chain's SDK can produce different
    // address attribution (e.g. testnet vs mainnet).
    useEffect(() => {
        if (isWatcherImport) return undefined;
        if (!psbtHex || !chainId) {
            setDecomposed(null);
            setParseError(null);
            return undefined;
        }
        if (typeof messaging.parsePsbtRequest !== 'function') {
            setParseError(t('screen.psbtSignForm.parseUnavailable', undefined, "This version of the wallet can't read pasted transactions."));
            return undefined;
        }
        let cancelled = false;
        // A review always belongs to the bytes that get signed: drop the
        // previous transaction's review while the new paste or network parses.
        setDecomposed(null);
        setParsedAction(null);
        setParsedActionReason(null);
        setParsing(true);
        setParseError(null);
        messaging.parsePsbtRequest({ chainId, psbtHex })
            .then((res) => {
                if (cancelled) return;
                const reviewError = psbtReviewError(res?.decomposed);
                if (reviewError) {
                    setDecomposed(null);
                    setParsedAction(null);
                    setParsedActionReason(null);
                    setParseError(reviewError);
                    return;
                }
                setDecomposed(res.decomposed);
                // The action carried inside, when it decodes.
                // Additive on the host side, so an older shell simply reports
                // no action and the confirm page renders its loud
                // "could not read the action" state.
                setParsedAction(res?.action || null);
                setParsedActionReason(res?.actionDecodeReason || null);
            })
            .catch((err) => {
                if (cancelled) return;
                setDecomposed(null);
                setParsedAction(null);
                setParsedActionReason(null);
                setParseError(PARSE_FAILED_MESSAGE);
            })
            .finally(() => { if (!cancelled) setParsing(false); });
        return () => { cancelled = true; };
    }, [isWatcherImport, psbtHex, chainId, messaging]);

    const chainIds = useMemo(() => {
        if (!addressesByChain) return [];
        return Object.keys(addressesByChain)
            .filter((id) => (addressesByChain[id] || []).length > 0);
    }, [addressesByChain]);

    const addressOptions = useMemo(() => {
        if (!chainId || !addressesByChain) return [];
        return addressesByChain[chainId] || [];
    }, [chainId, addressesByChain]);

    const selectedAddress = useMemo(
        () => addressOptions.find((a) => a.id === addressId) || null,
        [addressOptions, addressId],
    );

    const changeNetwork = (nextChainId) => {
        setChainId(nextChainId);
        if (error) setError(null);
    };

    const ownAddressSet = useMemo(
        () => new Set(addressOptions.map((a) => a.address)),
        [addressOptions],
    );

    // §30.4 / Cluster E FOLLOWUP 1: HW source detection. When the chosen
    // signing address is paired to a Trezor / Ledger, the password input
    // is suppressed in favor of <HwSignBlock> and the submit branches to
    // the messaging.signPsbtUserInitiatedHw shim.
    const isHwSource = isDeviceAddressSource(selectedAddress?.source);
    const hwSignerInfo = useSignerInfo({
        walletId,
        signerId: isHwSource ? selectedAddress?.signerId : null,
    });
    const [hwStatus, setHwStatus] = useState(/** @type {string} */ ('idle'));
    const onHwStatusChange = useCallback(({ status }) => {
        setHwStatus(status);
    }, []);
    // Reset HW status whenever the chosen address changes. The previous
    // signer's poll loop tears down inside HwSignBlock, but this keeps
    // the parent's submit-gate from briefly inheriting the old status.
    useEffect(() => {
        if (!isHwSource) setHwStatus('idle'); // i18n-ignore: internal state identifier
    }, [addressId, isHwSource]);

    // How many of the parsed PSBT's inputs match the chosen signer? The
    // sign attempt will cover exactly these; the rest stay unsigned for
    // a downstream cosigner.
    const ownedInputCount = useMemo(() => {
        if (!decomposed || !selectedAddress) return 0;
        let n = 0;
        for (const inp of decomposed.inputs) {
            if (inp.address === selectedAddress.address) n += 1;
        }
        return n;
    }, [decomposed, selectedAddress]);

    const walletOwnedInputCount = useMemo(() => {
        if (!decomposed) return 0;
        return decomposed.inputs.filter((input) => ownAddressSet.has(input.address)).length;
    }, [decomposed, ownAddressSet]);

    const finalizedInputCount = useMemo(
        () => finalizedPsbtInputCount(psbtHex, decomposed?.inputs?.length || 0),
        [psbtHex, decomposed],
    );

    const importEligibilityError = useMemo(() => {
        if (!decomposed) return null;
        if (finalizedInputCount > 0) {
            return finalizedInputCount === decomposed.inputs.length
                ? t('screen.psbtSignForm.alreadyFinalized', undefined, "This transaction is already finalized and can't be signed again.")
                : t('screen.psbtSignForm.partlyFinalized', undefined, "This transaction contains finalized inputs and can't be signed on this screen.");
        }
        const sighashError = psbtSighashError(decomposed, selectedAddress?.address);
        if (sighashError) return sighashError;
        if (walletOwnedInputCount === 0) {
            return t('screen.psbtSignForm.noSignableInputs', undefined, 'This transaction has no inputs this wallet can sign. Check the selected network or import a different transaction.');
        }
        return null;
    }, [decomposed, finalizedInputCount, walletOwnedInputCount, selectedAddress]);

    const totalIn = useMemo(() => {
        if (!decomposed) return null;
        return sumExactSats(decomposed.inputs.map((input) => input.value));
    }, [decomposed]);
    const totalOut = useMemo(() => {
        if (!decomposed) return null;
        return sumExactSats(decomposed.outputs.map((output) => output.value));
    }, [decomposed]);
    const fee = exactNetworkFeeSats(decomposed);
    // A transaction this screen refuses to sign shows its one refusal, not a fee warning beside it.
    const feeShareWarnings = useMemo(
        () => (decomposed && !importEligibilityError ? psbtFeeShareWarnings(decomposed, ownAddressSet) : []),
        [decomposed, ownAddressSet, importEligibilityError],
    );
    const [feeFarAbove, setFeeFarAbove] = useState(false);
    useEffect(() => {
        let live = true;
        setFeeFarAbove(false);
        if (psbtHex && decomposed && !importEligibilityError) {
            isFeeFarAboveRate({ psbts: [psbtHex], messaging, chainId, chainRegistry })
                .then((answer) => { if (live) setFeeFarAbove(answer); }, () => {});
        }
        return () => { live = false; };
    }, [psbtHex, decomposed, importEligibilityError, messaging, chainId]);
    const feeWarnings = feeFarAbove
        ? [t('confirmStandard.warning.feeFarAboveRate', { times: FEE_FAR_ABOVE_RATE }), ...feeShareWarnings] : feeShareWarnings;
    const chainDescriptor = chainRegistry.get(chainId);
    const preflightSource = useMemo(() => {
        const address = decomposed?.inputs?.[0]?.address;
        return typeof address === 'string' && address.trim() ? address : null;
    }, [decomposed]);

    // §5.6 slice 3: software signing goes through the shared confirm
    // page in its PSBT variant (§5.5). Hardware keeps the legacy inline flow -
    // <HwSignBlock> is its own signing gate and device-dependent.
    //
    // Nothing is composed here: the PSBT already exists, so `compose` just
    // hands the parsed bytes to the state machine. That reuses the whole
    // contract (sync Approve disable, exits locked once a signature exists,
    // credential re-prompt, terminal states) without a second implementation.
    const { settings } = useSettings();
    const bundleDescriptor = chainRegistry.get(watcherBundle?.chainId || chainId);
    const { formatNativeFee: formatBundleFeeFiat } = useFeeFiat({
        chainId: watcherBundle?.chainId || chainId,
        chainCoin: bundleDescriptor?.coin,
        nativeTicker: tickerForDescriptor(bundleDescriptor),
        settings,
        active: Boolean(watcherBundle),
    });
    const developerMode = Boolean(settings?.developerMode);
    const confirmAction = useConfirmAction();
    const useConfirmPage = !isHwSource;
    const passwordValueRef = useRef('');
    passwordValueRef.current = password;

    // How the pasted transaction pays its protocol fee, in the fields a composed
    // action carries, so the check and the fee row read it the same way.
    async function pastedFeeLane() {
        if (!parsedAction?.actionString || !preflightSource
            || typeof messaging.requoteNativeFee !== 'function') return {};
        const { feeMode, xchainFee } = await readPsbtFeeLane({
            chainId,
            actionString: parsedAction.actionString,
            outputs: decomposed?.outputs,
            source: preflightSource,
            requoteNativeFee: (req) => messaging.requoteNativeFee(req),
            getFeeSchedule: (id) => (typeof messaging.getFeeSchedule === 'function'
                ? readFeeSchedule((req) => messaging.getFeeSchedule(req), id)
                : Promise.resolve(null)),
        });
        if (feeMode === 'native') return { payFeeInNativeCoin: true };
        if (feeMode !== 'xchain') return {};
        return {
            xchainFeeChosen: true,
            xchainFee: xchainFee?.amount ?? null,
            protocolFeeKnownFree: xchainFee?.free === true,
        };
    }

    async function openConfirmScreen() {
        try {
            const result = await confirmAction.confirm({
                chainId,
                source: preflightSource,
                compose: async () => ({
                    psbt: psbtHex,
                    actionString: parsedAction?.actionString || null,
                    action: parsedAction?.action || null,
                    version: parsedAction?.version ?? null,
                    encoding: 'psbt',
                    ...await pastedFeeLane(),
                }),
                // Report-only (§5.5), and only when there is an action string to
                // check at all: a plain payment PSBT has nothing to pre-flight.
                ...(parsedAction?.actionString && preflightSource
                    ? { preflight: (o) => messaging.preflight({ chainId, ...o }) }
                    : {}),
                // A pasted PSBT has no known age, so Approve always probes its
                // inputs; spent ones stop the sign with the shared notice.
                checkInputs: (hex) => messaging.checkInputLiveness({ chainId, psbtHex: hex }),
                alwaysCheckInputs: true,
                onApprove: () => watcherBundle
                    ? messaging.signWatcherBundleRequest({
                        walletId,
                        addressId,
                        password: passwordValueRef.current,
                        bundle: pasted,
                    })
                    : messaging.signPsbtUserInitiated({
                        walletId,
                        addressId,
                        password: passwordValueRef.current,
                        psbtHex,
                    }),
            });
            const primary = watcherBundle ? result?.commit : result;
            setSignedWatcherBundle(watcherBundle ? result : null);
            setBundlePhase('commit');
            setSignedPsbtHex(primary?.signedPsbtHex || '');
            setSignedTxHex(typeof primary?.txHex === 'string' ? primary.txHex : '');
            setSignedTxid(typeof primary?.txid === 'string' ? primary.txid : '');
            setBroadcastState('idle'); // i18n-ignore: internal state identifier
            setBroadcastTxid('');
            setBroadcastError(null);
            setPassword('');
        } catch (err) {
            if (isUserRejection(err)) return;
            // A second Sign press lands while the first press's review is still
            // composing; that review owns the screen, so the repeat press says nothing.
            if (err?.name === 'ConfirmActionBusyError') return;
            setError(
                err?.name === 'InvalidPasswordError'
                    ? t('composeMessage.incorrectPassword', undefined, 'Incorrect password.')
                    : readFailureMessage(err, t('screen.psbtSignForm.signAction', undefined, 'sign this transaction')),
            );
        }
    }

    function showImportedWatcherBundle(signed) {
        const primary = signed.commit;
        setSignedWatcherBundle(signed);
        setBundlePhase('commit');
        setSignedPsbtHex(primary.signedPsbtHex || '');
        setSignedTxHex(primary.txHex);
        setSignedTxid(primary.txid);
        setBroadcastState('idle'); // i18n-ignore: internal state identifier
        setBroadcastTxid('');
        setBroadcastError(null);
        setError(null);
    }

    function importSignedWatcherInput() {
        if (!pasted.trim()) {
            setCodeMissingAttempt((count) => count + 1);
            setError(t('screen.psbtSignForm.signedBundleRequired', undefined, 'Paste a signed bundle or choose a signed PSBT file.'));
            return;
        }
        if (isWatcherBundleInput(pasted)) {
            setError(t('screen.psbtSignForm.watchOnly', undefined, "This watch-only wallet can't sign transactions. Move the unsigned transaction to your offline signer to sign it."));
            return;
        }
        try {
            if (isSignedWatcherBundleInput(pasted)) {
                showImportedWatcherBundle(decodeSignedWatcherBundle(pasted, expectedWatcherBundle));
                return;
            }
            const signedPsbtHex = normalizePsbtInput(pasted);
            if (!signedPsbtHex) {
                setError(t('screen.psbtSignForm.signedBundleInvalid', undefined, "This code isn't a complete signed watcher bundle."));
                return;
            }
            const matched = matchSignedWatcherLeg({ bundle: expectedWatcherBundle, signedPsbtHex });
            const next = { ...importedWatcherLegs, [matched.phase]: matched.artifact };
            if (!next.commit || !next.reveal) {
                setImportedWatcherLegs(next);
                setPasted('');
                setPsbtFileName('');
                setError(null);
                return;
            }
            showImportedWatcherBundle(validateSignedWatcherBundle({
                bundle: expectedWatcherBundle,
                signed: next,
            }));
        } catch (err) {
            const message = String(err?.message || '');
            setError(/does not match|different|transaction id/i.test(message)
                ? t('screen.psbtSignForm.signedBundleMismatch', undefined, "This signed bundle doesn't match the exported bundle.")
                : t('screen.psbtSignForm.signedBundleInvalid', undefined, "This code isn't a complete signed watcher bundle."));
        }
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (busy) return;
        setError(null);
        if (isWatcherImport) {
            importSignedWatcherInput();
            return;
        }
        const codeProblem = !pasted.trim()
            ? t('screen.psbtSignForm.codeRequired', undefined, 'Paste the transaction code or choose a .psbt file.')
            : inputError || (!psbtHex ? t('screen.psbtSignForm.codeInvalid', undefined, 'Paste a valid transaction code.') : null)
                || (parsing ? t('screen.psbtSignForm.parsePending', undefined, 'Wait for the transaction code to finish parsing.') : null)
                || (!decomposed ? (parseError || t('screen.psbtSignForm.parseNetworkFailed', undefined, "Transaction couldn't be parsed for this network.")) : null)
                || importEligibilityError;
        const problems = {
            'form:network': !chainId ? t('screen.SignMessageForm.pickANetwork', undefined, 'Pick a network.') : null,
            'psbt-sign-address': !addressId
                ? t('screen.psbtSignForm.addressRequired', undefined, 'Pick a signing address.')
                : (!codeProblem && ownedInputCount === 0
                    ? t('screen.psbtSignForm.addressSignsNone', undefined, "The chosen address signs none of this transaction's inputs. Pick a different address or transaction.")
                    : null),
            'psbt-sign-paste': codeProblem,
            'form:device': isHwSource && hwStatus !== 'available'
                ? t('screen.psbtSignForm.hardwareNotReady', undefined, "Hardware wallet isn't ready yet. Connect and unlock your device.")
                : null,
            'psbt-sign-password': !useConfirmPage && !isHwSource && !signerReady && password.length === 0
                ? t('locked.enterYourPassword', undefined, 'Enter your wallet password.')
                : null,
        };
        if (!formErrors.validate(problems)) {
            if (!pasted.trim()) setCodeMissingAttempt((n) => n + 1);
            return;
        }
        if (useConfirmPage) {
            if (watcherBundle && typeof messaging.signWatcherBundleRequest !== 'function') {
                setError(SIGN_UNAVAILABLE_MESSAGE);
                return;
            }
            if (!watcherBundle && typeof messaging.signPsbtUserInitiated !== 'function') {
                setError(SIGN_UNAVAILABLE_MESSAGE);
                return;
            }
            // The password is collected ON the confirm page, so the credential
            // guard below must not gate getting there.
            openConfirmScreen();
            return;
        }
        if (isHwSource) {
            if (watcherBundle) {
                setError(t('screen.psbtSignForm.bundleSoftwareOnly', undefined, 'This two-transaction bundle needs a software signer.'));
                return;
            }
            if (typeof messaging.signPsbtUserInitiatedHw !== 'function') {
                setError(SIGN_UNAVAILABLE_MESSAGE);
                return;
            }
        } else {
            if (typeof messaging.signPsbtUserInitiated !== 'function') {
                setError(SIGN_UNAVAILABLE_MESSAGE);
                return;
            }
        }
        setBusy(true);
        try {
            // A hardware device can wait on the user past the idle deadline.
            const result = await withAutoLockHold(() => (isHwSource
                ? messaging.signPsbtUserInitiatedHw({
                    walletId,
                    addressId,
                    psbtHex,
                })
                : messaging.signPsbtUserInitiated({
                    walletId,
                    addressId,
                    password,
                    psbtHex,
                })));
            setSignedPsbtHex(result?.signedPsbtHex || '');
            setSignedTxHex(typeof result?.txHex === 'string' ? result.txHex : '');
            setSignedTxid(typeof result?.txid === 'string' ? result.txid : '');
            setBroadcastState('idle'); // i18n-ignore: internal state identifier
            setBroadcastTxid('');
            setBroadcastError(null);
            if (!isHwSource) setPassword('');
        } catch (err) {
            // Back on the hardware sign page returns here with nothing signed.
            if (isHwSignBack(err)) return;
            setError(
                err?.name === 'InvalidPasswordError'
                    ? t('composeMessage.incorrectPassword', undefined, 'Incorrect password.')
                    : readFailureMessage(err, t('screen.psbtSignForm.signAction', undefined, 'sign this transaction')),
            );
        } finally {
            setBusy(false);
        }
    }

    const screenTitle = signedWatcherBundle
        ? t('screen.psbtSignForm.broadcastBundle', undefined, 'Broadcast Bundle')
        : watcherBundle
            ? t('screen.WatcherExport.importSignedBundle', undefined, 'Import Signed Bundle')
            : t('screen.psbtSignForm.title', undefined, 'Sign Transaction');
    useEffect(() => {
        if (initialWatcherResult) onTitleChange?.(screenTitle);
    }, [initialWatcherResult, onTitleChange, screenTitle]);
    const header = initialWatcherResult
        ? null
        : <PageHeader onBack={onBack} backDisabled={busy} title={screenTitle} />;

    if (isWatcherMode && !isWatcherImport) {
        return (
            <Screen variant={variant} header={header}>
                <ListPage>
                    <StatusMessage variant="status">
                        {t('screen.psbtSignForm.watchOnly', undefined, "This watch-only wallet can't sign transactions. Move the unsigned transaction to your offline signer to sign it.")}
                    </StatusMessage>
                </ListPage>
            </Screen>
        );
    }

    if (loadError) {
        return (
            <Screen variant={variant} header={header}>
                <ListPage>
                    <StatusMessage variant="error">{loadError}</StatusMessage>
                </ListPage>
            </Screen>
        );
    }

    if (signingAddressPickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('screen.psbtSignForm.signingAddressTitle', undefined, 'Signing Address')}
                walletId={walletId}
                chainId={chainId}
                onChainChange={changeNetwork}
                unavailableReason={(address, addressChainId) => (
                    (addressesByChain?.[addressChainId] || []).some((record) => record.id === address.id)
                        ? null
                        : t('screen.psbtSignForm.addressUnavailable', undefined, "This address can't sign on this network.")
                )}
                onPick={(address) => {
                    setAddressId(address.id);
                    if (error) setError(null);
                    setSigningAddressPickerOpen(false);
                }}
                onBack={() => setSigningAddressPickerOpen(false)}
            />
        );
    }

    if (signedPsbtHex !== null) {
        const shownSigned = signedWatcherBundle?.[bundlePhase] || {
            signedPsbtHex,
            txHex: signedTxHex,
            txid: signedTxid,
        };
        const body = (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--xc-space-3)' }}>
                {signedWatcherBundle ? (
                    <FromSection
                        title={t('send.fields.from', undefined, 'From')}
                        chainId={watcherBundle?.chainId || chainId}
                        chainIds={[watcherBundle?.chainId || chainId]}
                        chainRegistry={chainRegistry}
                        lockNetwork
                        networkHelp={t('screen.WatcherExport.networkHelp')}
                        address={initialWatcherResult?.fromAddress || selectedAddress?.address || null}
                        addressHelp={t('screen.WatcherExport.fromHelp')}
                    />
                ) : (
                    <div>
                    <div style={{ color: 'var(--xc-text-muted)', fontSize: 'var(--xc-text-sm)', marginBottom: 4 }}>
                        {t('screen.psbtSignForm.signedBy', undefined, 'Signed by')}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {/* ChainBadge takes a descriptor, not an id: passing an
                            id crashed this screen on every successful signing. */}
                        {chainRegistry.get(chainId)
                            ? <ChainBadge descriptor={chainRegistry.get(chainId)} size="sm" showName={false} />
                            : null}
                        <AddressText address={selectedAddress?.address || ''} />
                    </div>
                    </div>
                )}
                {signedWatcherBundle ? (
                    <FormSection
                        id="transactions"
                        title={t('batch.transactionsLabel', undefined, 'Transactions')}
                        icon={Icon.BroadcastIcon}
                        defaultOpen
                    >
                        <Tabs
                            value={bundlePhase}
                            onChange={setBundlePhase}
                            items={[
                                { id: 'commit', label: t('screen.WatcherExport.commitPhase', undefined, 'Commit'), icon: <Icon.LockIcon /> },
                                { id: 'reveal', label: t('screen.WatcherExport.revealPhase', undefined, 'Reveal'), icon: <Icon.UnlockIcon /> },
                            ]}
                        />
                        {watcherBundle ? (
                            <WatcherBundleSummary
                                bundle={watcherBundle}
                                mode="broadcast"
                                phase={bundlePhase}
                                formatNativeFee={formatBundleFeeFiat}
                            />
                        ) : null}
                    </FormSection>
                ) : null}
                {/* Two DIFFERENT artifacts, each rendered only when it exists.
                    The software lane returns a signed PSBT and an empty txHex
                    until it finalizes; the hardware lane returns the reverse,
                    `signedPsbtHex: ''` plus a fully serialized transaction,
                    because the device hands back a tx rather than a PSBT
                    (LedgerSigner.signPsbt / TrezorSigner.signPsbt). Keying one
                    block on signedPsbtHex alone rendered an empty <pre> and a
                    copy button that copied nothing for every hardware signing,
                    under a label naming the artifact that was not there. */}
                {!isWatcherImport && shownSigned.signedPsbtHex ? (
                    <><ArtifactBlock label={t('screen.psbtSignForm.signedPsbtCode', undefined, 'Signed PSBT (code)')}
                        copyLabel={t('screen.psbtSignForm.copySignedPsbt', undefined, 'Copy signed PSBT')}
                        value={shownSigned.signedPsbtHex}
                        testId="signed-psbt-hex"
                    /></>
                ) : null}
                {!isWatcherImport && shownSigned.txHex ? (
                    <><ArtifactBlock label={t('screen.psbtSignForm.signedTransactionCode', undefined, 'Signed transaction (code)')}
                        copyLabel={t('screen.psbtSignForm.copySignedTransaction', undefined, 'Copy signed transaction')}
                        value={shownSigned.txHex}
                        testId="signed-tx-hex"
                    /></>
                ) : null}
                {broadcastState === 'broadcast' ? (
                    <div
                        role="status"
                        aria-live="polite"
                        style={{
                            background: 'var(--xc-card-bg)',
                            border: 'var(--xc-card-border)',
                            borderRadius: 'var(--xc-card-radius)',
                            padding: 'var(--xc-card-pad)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                        }}
                    >
                        <span style={{ color: 'var(--xc-text)', fontWeight: 500 }}>
                            {t('screen.psbtSignForm.broadcastPending', undefined, 'Broadcast (pending)')}
                        </span>
                        <span style={{ color: 'var(--xc-text-muted)', fontSize: 'var(--xc-text-sm)' }}>
                            {t('send.txid', undefined, 'Transaction ID')}
                        </span>
                        <code style={{
                            fontFamily: 'var(--xc-font-mono)',
                            fontSize: 'var(--xc-text-xs)',
                            wordBreak: 'break-all',
                        }}>{broadcastTxid}</code>
                        <CopyButton value={broadcastTxid} label={t('common.copyTransactionId', undefined, 'Copy Transaction ID')} />
                    </div>
                ) : broadcastState === 'queued' && broadcastUnsaved ? (
                    // Never promise the banner holds bytes the queue failed to save;
                    // the signed hex above stays on screen to copy.
                    <StatusMessage variant="error">{SIGNED_NOT_BROADCAST_UNSAVED_WARNING}</StatusMessage>
                ) : broadcastState === 'queued' ? (
                    <StatusMessage variant="warning">
                        {t('screen.psbtSignForm.queued', undefined, "The network couldn't take the transaction yet. Its signed bytes are saved in the queued-transactions banner, where you can retry without signing again.")}
                    </StatusMessage>
                ) : broadcastState === 'error' ? (
                    <StatusMessage variant="error">{broadcastError}</StatusMessage>
                ) : isWatcherImport ? null : signedPsbtHex ? (
                    <p style={{ color: 'var(--xc-text-muted)', fontSize: 'var(--xc-text-sm)' }}>
                        {t('screen.psbtSignForm.broadcastOrHandOff', undefined, 'Broadcast directly from this wallet, or hand the signed transaction off to a different broadcaster (or the next cosigner).')}
                    </p>
                ) : (
                    // A device hands back a FULLY signed transaction, not a
                    // partial PSBT, so there is no cosigner left to pass it to.
                    // Promising one told hardware users to do something the
                    // result of this screen cannot support.
                    <p style={{ color: 'var(--xc-text-muted)', fontSize: 'var(--xc-text-sm)' }}>
                        {t('screen.psbtSignForm.fullySigned', undefined, 'This transaction is fully signed. Broadcast it directly from this wallet, or hand the signed transaction code to any other broadcaster.')}
                    </p>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--xc-space-2)' }}>
                    {broadcastState !== 'broadcast' && broadcastState !== 'queued' ? (
                        <Button
                            variant="success"
                            block
                            icon={<Icon.BroadcastIcon />}
                            disabled={!signedTxHex || broadcastState === 'broadcasting'}
                            loading={broadcastState === 'broadcasting'}
                            onClick={async () => {
                                if (!signedTxHex || !chainId) return;
                                if (signedWatcherBundle && typeof messaging.broadcastWatcherBundleRequest !== 'function') {
                                    setBroadcastError(t('screen.psbtSignForm.broadcastUnavailable', undefined, "This version of the wallet can't broadcast from here. Copy the signed transaction and broadcast it with another tool."));
                                    setBroadcastState('error'); // i18n-ignore: internal state identifier
                                    return;
                                }
                                if (!signedWatcherBundle && typeof messaging.broadcastSignedTxRequest !== 'function') {
                                    setBroadcastError(t('screen.psbtSignForm.broadcastUnavailable', undefined, "This version of the wallet can't broadcast from here. Copy the signed transaction and broadcast it with another tool."));
                                    setBroadcastState('error'); // i18n-ignore: internal state identifier
                                    return;
                                }
                                setBroadcastState('broadcasting'); // i18n-ignore: internal state identifier
                                setBroadcastError(null);
                                setBroadcastUnsaved(false);
                                try {
                                    const res = await withAutoLockHold(() => signedWatcherBundle
                                        ? messaging.broadcastWatcherBundleRequest({
                                            walletId,
                                            bundle: encodeWatcherBundle(watcherBundle),
                                            signed: {
                                                commit: {
                                                    txHex: signedWatcherBundle.commit.txHex,
                                                    txid: signedWatcherBundle.commit.txid,
                                                },
                                                reveal: {
                                                    txHex: signedWatcherBundle.reveal.txHex,
                                                    txid: signedWatcherBundle.reveal.txid,
                                                },
                                            },
                                        })
                                        : messaging.broadcastSignedTxRequest({
                                            walletId,
                                            chainId,
                                            txHex: signedTxHex,
                                            txid: signedTxid || undefined,
                                            fromAddress: selectedAddress?.address || undefined,
                                            psbtHex: psbtHex || undefined,
                                            decodedAction: parsedAction
                                                ? { ...parsedAction, summary: parsedAction.summary || psbtActionSummary(parsedAction) }
                                                : undefined,
                                        }));
                                    if (res?.queued === true) {
                                        setBroadcastUnsaved(res?.persisted === false);
                                        setBroadcastState('queued'); // i18n-ignore: internal state identifier
                                    } else {
                                        setBroadcastTxid(res?.txid || signedTxid);
                                        setBroadcastState('broadcast'); // i18n-ignore: internal state identifier
                                    }
                                } catch (err) {
                                    setBroadcastError(broadcastFailureMessage(err));
                                    setBroadcastState('error'); // i18n-ignore: internal state identifier
                                }
                            }}
                        >
                            {broadcastState === 'broadcasting'
                                ? t('screen.psbtSignForm.broadcasting', undefined, 'Broadcasting…')
                                : signedWatcherBundle
                                    ? t('screen.psbtSignForm.broadcastInOrder', undefined, 'Broadcast in Order')
                                    : t('actionDetail.step.broadcast', undefined, 'Broadcast')}
                        </Button>
                    ) : null}
                    {!signedWatcherBundle ? <Button
                        variant={broadcastState === 'broadcast' || broadcastState === 'queued'
                            ? 'success'
                            : 'ghost'}
                        block
                        onClick={() => {
                            setSignedPsbtHex(null);
                            setSignedTxHex('');
                            setSignedTxid('');
                            setSignedWatcherBundle(null);
                            setBroadcastState('idle'); // i18n-ignore: internal state identifier
                            setBroadcastTxid('');
                            setBroadcastError(null);
                            setPasted('');
                            setDecomposed(null);
                            setParseError(null);
                        }}
                    >
                        {t('screen.psbtSignForm.signAnother', undefined, 'Sign Another Transaction')}
                    </Button> : null}
                </div>
            </div>
        );
        return (
            <Screen variant={variant} header={header}>
                <ListPage>{body}</ListPage>
            </Screen>
        );
    }

    const previewBlock = decomposed ? (
        <div style={{
            background: 'var(--xc-card-bg)',
            border: 'var(--xc-card-border)',
            borderRadius: 'var(--xc-card-radius)',
            padding: 'var(--xc-card-pad)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            fontSize: 'var(--xc-text-sm)',
        }}>
            <div>
                <strong>{t('screen.psbtSignForm.inputs', undefined, 'Inputs:')}</strong> {decomposed.inputs.length}
                {' · '}
                <strong>{t('screen.psbtSignForm.outputs', undefined, 'Outputs:')}</strong> {decomposed.outputs.length}
            </div>
            <div>
                <strong>{t('screen.psbtSignForm.totalIn', undefined, 'Total in:')}</strong>{' '}
                {totalIn != null ? nativeAmountLabel(totalIn, chainDescriptor) : t('screen.psbtSignForm.unavailable', undefined, 'unavailable')}
                {' · '}
                <strong>{t('screen.psbtSignForm.totalOut', undefined, 'Total out:')}</strong>{' '}
                {totalOut != null ? nativeAmountLabel(totalOut, chainDescriptor) : t('screen.psbtSignForm.unavailable', undefined, 'unavailable')}
                {' · '}
                <strong>{t('screen.psbtSignForm.networkFee', undefined, 'Network fee:')}</strong>{' '}
                {fee != null ? nativeAmountLabel(fee, chainDescriptor) : t('screen.psbtSignForm.unavailable', undefined, 'unavailable')}
            </div>
            {feeWarnings.length > 0 ? (
                <StatusMessage variant="warning" role="alert" testId="psbt-fee-share-warning">
                    <NoticeList items={feeWarnings.map((line) => ({ key: line, content: line }))} />
                </StatusMessage>
            ) : null}
            <div>
                <strong>{t('screen.psbtSignForm.signableInputs', undefined, 'Inputs this address signs:')}</strong> {ownedInputCount} {t('components.logConsole.of', undefined, 'of')} {decomposed.inputs.length}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
                <strong>{t('screen.psbtSignForm.spends', undefined, 'What this transaction spends:')}</strong>
                {decomposed.inputs.map((input, i) => {
                    const amount = nativeAmountLabel(input.value, chainDescriptor);
                    const isUnknown = !input.address || amount === null;
                    return (
                        <div
                            key={`${input.prevTxHash || 'unknown'}-${input.prevTxIndex ?? i}`}
                            data-testid="psbt-sign-input"
                            style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}
                        >
                            <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                                {isUnknown
                                    ? t('screen.psbtSignForm.unknownInput', undefined, 'Unknown input')
                                    : t('screen.psbtSignForm.input', undefined, 'Input')}
                            </span>
                            {input.address ? (
                                <AddressText address={input.address} truncate={false} />
                            ) : (
                                <span style={{ color: 'var(--xc-text-muted)' }}>
                                    {t('screen.psbtSignForm.unknownSource', undefined, '(unknown source script)')}
                                </span>
                            )}
                            <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                                {amount !== null ? amount : t('screen.psbtSignForm.amountUnknown', undefined, 'amount unknown')}
                            </span>
                        </div>
                    );
                })}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
                <strong>{t('screen.psbtSignForm.destinations', undefined, 'Where the coins go:')}</strong>
                {decomposed.outputs.map((o, i) => {
                    const own = !!o.address && ownAddressSet.has(o.address);
                    const xchainData = isXChainDataOutput(o, parsedAction);
                    const amount = nativeAmountLabel(o.value, chainDescriptor);
                    return (
                        <div
                            key={`${o.address || 'data'}-${i}`}
                            data-testid="psbt-sign-output"
                            style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}
                        >
                            <span
                                style={{
                                    color: own ? 'var(--xc-text-muted)' : 'var(--xc-text)',
                                    fontWeight: own ? 'normal' : 600,
                                    whiteSpace: 'nowrap',
                                }}
                            >
                                {xchainData
                                    ? 'XChain data output'
                                    : own
                                    ? t('screen.psbtSignForm.change', undefined, 'Change (back to you)')
                                    : t('screen.ComposeMessage.recipient', undefined, 'Recipient')}
                            </span>
                            {o.address ? (
                                <AddressText address={o.address} truncate={false} />
                            ) : (
                                <span style={{ color: 'var(--xc-text-muted)' }}>
                                    {t('screen.psbtSignForm.dataOutput', undefined, '(data / non-address output)')}
                                </span>
                            )}
                            <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                                {amount !== null ? amount : t('screen.psbtSignForm.amountUnknown', undefined, 'amount unknown')}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    ) : null;

    if (isWatcherMode && !isWatcherImport) {
        return (
            <Screen variant={variant} header={header}>
                <ListPage>
                    <StatusMessage variant="status">
                        {t('screen.psbtSignForm.watcherMode', undefined, 'Watcher mode creates unsigned transactions but never signs them or asks for a signing password. Switch to Signer mode to sign an imported transaction.')}
                    </StatusMessage>
                </ListPage>
            </Screen>
        );
    }

    const visibleError = error || inputError || parseError || importEligibilityError;

    // The closed Transaction summary: the file name, else the
    // decoded size, else whether a code is in the box.
    const transactionSummary = psbtFileName
        || (decomposed ? t('screen.psbtSignForm.transactionSummary', {
            inputs: decomposed.inputs.length,
            outputs: decomposed.outputs.length,
        }, '{inputs} in, {outputs} out') : null)
        || (pasted.trim()
            ? t('screen.psbtSignForm.codeEntered', undefined, 'Code entered')
            : t('addressPreferences.notSet', undefined, 'Not set'));

    // The Wallet Form Standard. "Signing with" (closed) holds the Network and
    // signing address; Transaction (open) holds the code, file field, scanner,
    // preview and credentials. A PSBT carries its own fee, so no fee row.
    const formBody = (
        <FormFrame
            label={watcherBundle
                ? t('screen.WatcherExport.importSignedBundle', undefined, 'Import Signed Bundle')
                : t('components.psbtConfirmScreen.signTransaction', undefined, 'Sign transaction')}
            onSubmit={handleSubmit}
            errors={formErrors}
            lead={isWatcherImport ? (
                <StatusMessage
                    variant="info"
                    title={t('screen.psbtSignForm.formatFromCode', undefined, 'Format is read from the code')}
                >
                    {t('screen.psbtSignForm.bundleAndPsbts', undefined, 'Bundles and single PSBTs both work. Commit and reveal are checked together.')}
                </StatusMessage>
            ) : null}
            from={isWatcherImport ? (
                <FromSection
                    {...formSections.bind('from')}
                    title={t('send.fields.from', undefined, 'From')}
                    chainId={expectedWatcherBundle.chainId}
                    chainIds={[expectedWatcherBundle.chainId]}
                    chainRegistry={chainRegistry}
                    lockNetwork
                    networkHelp={t('screen.WatcherExport.networkHelp')}
                    address={initialWatcherResult?.fromAddress || null}
                    addressLabel={t('send.fromSection.addressLabel', undefined, 'From address')}
                    addressHelp={t('screen.WatcherExport.fromHelp')}
                />
            ) : (
                <FromSection
                    {...formSections.bind('from')}
                    title={t('components.confirmActionModal.signingWith', undefined, 'Signing with')}
                    chainId={chainId}
                    chainIds={chainIds}
                    chainRegistry={chainRegistry}
                    onNetworkChange={changeNetwork}
                    networkHelp={t('screen.psbtSignForm.networkHelp', undefined, 'The network whose rules are used to read the unsigned transaction. The signing address must belong to this network.')}
                    address={selectedAddress?.address || null}
                    addressId="psbt-sign-address"
                    formErrorKey="psbt-sign-address"
                    addressLabel={t('components.confirmActionModal.signingAddress', undefined, 'Signing address')}
                    addressHelp={t('screen.psbtSignForm.addressHelp', undefined, 'Choose the wallet address whose keys will sign this transaction. It must hold the inputs being signed because only the keys controlling an input can authorize spending it.')}
                    onOpenPicker={() => setSigningAddressPickerOpen(true)}
                    pickerLabel={t('screen.psbtSignForm.chooseAddress', undefined, 'Choose signing address')}
                    // Only once the list has loaded and this network has none,
                    // so a slow read never opens the section for good.
                    missing={addressesByChain && chainId && addressOptions.length === 0 ? (
                        <StatusMessage variant="error">{t('screen.psbtSignForm.noNetworkAddress', undefined, 'No address on this network can sign this transaction.')}</StatusMessage>
                    ) : null}
                />
            )}
            action={(
                <FormAction
                    icon={watcherBundle ? <Icon.UploadIcon /> : <Icon.SignIcon />}
                    loading={busy}
                >
                    {watcherBundle
                        ? t('screen.WatcherExport.importSignedBundle', undefined, 'Import Signed Bundle')
                        : t('screen.psbtSignForm.title', undefined, 'Sign Transaction')}
                </FormAction>
            )}
        >
            <FormSection
                id="transaction"
                title={watcherBundle
                    ? t('screen.psbtSignForm.signedBundle', undefined, 'Signed Bundle')
                    : t('publishFile.done.transaction', undefined, 'Transaction')}
                icon={Icon.DocumentIcon}
                {...formSections.bind('transaction')}
                // A code or file error reopens the section on its next change.
                revealKey={visibleError || codeMissingAttempt || 0}
                summary={transactionSummary}
            >
            <div style={{ marginBottom: 'var(--xc-space-2)' }}>
                <div
                    {...drop.rootProps}
                    style={{
                        position: 'relative',
                        // The drop target shows its state with an outline so the wrapper
                        // draws no border of its own and never reads as a card.
                        outline: drop.isDragOver ? '2px dashed var(--xc-accent-primary)' : 'none',
                        outlineOffset: 2,
                        borderRadius: 'var(--xc-radius-sm)',
                        transition: 'outline-color 120ms ease',
                    }}
                >
                    <PsbtCodeTextarea
                        watcherBundle={Boolean(watcherBundle)}
                        inputRef={codeFieldRef}
                        id="psbt-sign-paste"
                        help={isWatcherImport
                            ? t('screen.psbtSignForm.signedBundleHelp', undefined, 'Paste the signed bundle, or import the signed commit and reveal PSBTs one at a time.')
                            : t('screen.psbtSignForm.codeHelp', undefined, 'A PSBT is a partially signed Bitcoin transaction. Paste PSBT hex starting with 70736274ff, base64 starting with cHNid, scan the code, or drop a .psbt file.')}
                        value={pasted}
                        error={codeMissingAttempt > 0 && !pasted.trim()
                            ? t('screen.psbtSignForm.codeRequired', undefined, 'Paste the transaction code or choose a .psbt file.')
                            : undefined}
                        onChange={(e) => { setPasted(e.target.value); if (error) setError(null); }}
                        placeholder={isWatcherImport
                            ? t('screen.psbtSignForm.signedBundlePlaceholder', undefined, 'Paste the signed bundle, or scan the signer QR codes')
                            : t('screen.psbtSignForm.codePlaceholder', undefined, 'Paste the transaction code (it starts with 70736274ff or cHNid), or drop a .psbt file')}
                        rows={6}
                        fieldAction={(
                            <FieldIconButton
                                icon={<Icon.QrCodeIcon />}
                                label={scannerOpen
                                    ? t('screen.psbtSignForm.closeScanner', undefined, 'Close scanner')
                                    : t('screen.psbtSignForm.scanTransaction', undefined, 'Scan transaction')}
                                aria-pressed={scannerOpen}
                                onClick={() => { setScannerOpen((open) => !open); if (error) setError(null); }}
                                disabled={busy}
                            />
                        )}
                        // The shared field draws the box and keeps the text
                        // clear of the scan icon; only the code font is local.
                        className={artifactStyles.codeInput}
                    />
                </div>
                {visibleError ? (
                    <FieldNote
                        variant="error"
                        testId="psbt-sign-paste-error"
                        action={pasted && !psbtHex && !error ? (
                            <Button type="button" variant="link" size="sm" onClick={() => { setPasted(''); setError(null); }}>
                                {t('common.clear', undefined, 'Clear')}
                            </Button>
                        ) : null}
                    >
                        {visibleError}
                    </FieldNote>
                ) : null}
                {isWatcherImport && (importedWatcherLegs.commit || importedWatcherLegs.reveal) ? (
                    <FieldNote variant="info" role="status">
                        {importedWatcherLegs.commit
                            ? t('screen.psbtSignForm.commitReady', undefined, 'Signed commit loaded. Add the signed reveal PSBT.')
                            : t('screen.psbtSignForm.revealReady', undefined, 'Signed reveal loaded. Add the signed commit PSBT.')}
                    </FieldNote>
                ) : null}
                {/* The standard choose-file field. It owns the drop hook's
                    picker input, whose dialog opens on .psbt files (every file
                    where the dialog has no All files choice) while the hook
                    itself takes any file. */}
                <div style={{ marginTop: 'var(--xc-space-2)' }}>
                    <FileField
                        // G25: the file field's label names its size limit.
                        label={watcherBundle
                            ? t('screen.psbtSignForm.signedBundleFile', { size: formatBytes(PSBT_FILE_MAX_BYTES, { limit: true }) }, 'Signed bundle file (up to {size})')
                            : t('screen.psbtSignForm.fileLabel', { size: formatBytes(PSBT_FILE_MAX_BYTES, { limit: true }) }, 'Transaction file (up to {size})')}
                        optional
                        help={t('routes.psbtSign.fileHelp')}
                        fileName={psbtFileName}
                        placeholder={isWatcherImport
                            ? t('screen.psbtSignForm.signedFilePlaceholder', undefined, 'Choose a .psbt or .xcb file')
                            : t('screen.psbtSignForm.filePlaceholder', undefined, 'Choose a .psbt file')}
                        accept={isWatcherImport ? '.psbt,.xcb,.xcw' : psbtDialogAccept()}
                        drop={drop}
                        onClear={() => { setPsbtFileName(''); setPasted(''); setError(null); }}
                        inputLabel={t('screen.psbtSignForm.uploadFile', undefined, 'Upload transaction file')}
                        chooseLabel={t('screen.psbtSignForm.chooseFile', undefined, 'Choose a transaction file')}
                        clearLabel={t('screen.psbtSignForm.removeFile', undefined, 'Remove transaction file')}
                        disabled={busy}
                    />
                </div>
                {scannerOpen ? (
                    <div style={{ marginTop: 'var(--xc-space-2)' }}>
                        <QrScanner onFrame={handleScannerFrame} alt={t('screen.psbtSignForm.scannerAlt', undefined, 'Transaction QR scanner')} />
                        {scanProgress ? (
                            <FieldNote variant="info" role="status">
                                {scanProgress.format === 'UR'
                                    ? t('screen.psbtSignForm.urProgress', { percent: scanProgress.percent }, 'UR decoding progress: {percent}%')
                                    : t('screen.psbtSignForm.frameProgress', {
                                        format: scanProgress.format,
                                        received: scanProgress.received,
                                        total: scanProgress.total,
                                    }, '{format} frames received: {received} of {total}')}
                            </FieldNote>
                        ) : null}
                    </div>
                ) : null}
                {parsing ? (
                    <div style={{ color: 'var(--xc-text-muted)', fontSize: 'var(--xc-text-sm)', marginTop: 4 }}>
                        {t('screen.psbtSignForm.parsing', undefined, 'Parsing transaction…')}
                    </div>
                ) : null}
            </div>
            {!isWatcherImport && previewBlock ? (
                <div style={{ marginBottom: 'var(--xc-space-2)' }}>
                    {previewBlock}
                </div>
            ) : null}
            {!isWatcherImport && isHwSource && selectedAddress ? (
                <div style={{ marginBottom: 'var(--xc-space-2)' }}>
                    <HwSignBlock
                        signerKind={selectedAddress.source}
                        signerName={selectedAddress.signerLabel
                            || (selectedAddress.source === 'trezor'
                                ? t('hardwareConnect.vendor.trezor', undefined, 'Trezor')
                                : t('hardwareConnect.vendor.ledger', undefined, 'Ledger'))}
                        path={selectedAddress.derivationPath || ''}
                        address={selectedAddress.address}
                        chainId={chainId}
                        getStatus={(opts) => messaging.getSignerStatus({
                            signerId: selectedAddress.signerId,
                            chainId: opts?.chainId ?? chainId,
                        })}
                        onStatusChange={onHwStatusChange}
                        signerInfo={hwSignerInfo}
                    />
                </div>
            ) : !isWatcherImport && signerReady ? (
                // State a self-armed freeze without exposing a duress-armed freeze.
                <SigningReadyNote />
            ) : !isWatcherImport ? (
                <PanicPasswordGate>
                    <Input
                        id="psbt-sign-password"
                        type="password"
                        label={t('send.gated.passwordLabel', undefined, 'Wallet password')}
                        help={t('routes.psbtSign.passwordHelp')}
                        value={password}
                        onChange={(e) => { setPassword(e.target.value); if (error) setError(null); }}
                        autoComplete="current-password"
                    />
                </PanicPasswordGate>
            ) : null}
            </FormSection>
            {watcherBundle ? (
                <FormSection
                    id="advanced"
                    title={t('send.advanced', undefined, 'Advanced')}
                    icon={Icon.GearIcon}
                    optional
                    summary={t('send.advanced.summaryDefault', undefined, 'Default')}
                >
                    <p className={styles.hint}>{t('screen.psbtSignForm.bundleAdvancedHelp', undefined, 'The bundle format selects the matching import checks automatically.')}</p>
                </FormSection>
            ) : null}
        </FormFrame>
    );

    // §5.5 confirm page (PSBT variant), rendered in place of the form.
    // The pasted blob and every picker stay intact behind it, so Reject drops
    // the user back exactly where they were.
    if (isConfirmOpenPhase(confirmAction.phase)) {
        return (
            <PsbtConfirmScreen
                confirmAction={confirmAction}
                screenVariant={variant}
                decomposed={decomposed}
                ownAddresses={ownAddressSet}
                signingAddress={selectedAddress?.address}
                decodedAction={parsedAction
                    ? { ...parsedAction, summary: parsedAction.summary || psbtActionSummary(parsedAction) }
                    : null}
                decodeError={parsedActionReason}
                preflightUnavailableText={parsedAction?.actionString && !preflightSource
                    ? t(
                        'screen.psbtSignForm.preflightSourceUnavailable',
                        undefined,
                        "Pre-flight isn't available: the first input's address couldn't be read for this network.",
                    )
                    : null}
                // The refusal keys on the REASON, not merely on "no action":
                // an ordinary payment (NO_OP_RETURN) must sign normally.
                spendsOwnInputs={ownedInputCount > 0}
                developerMode={developerMode}
                chainLabel={chainRegistry.get(chainId)?.displayName || chainId}
                chainDescriptor={chainDescriptor}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                hintClassName={styles.hint}
            />
        );
    }

    return (
        <Screen variant={variant} header={header}>
            {formBody}
        </Screen>
    );
}
