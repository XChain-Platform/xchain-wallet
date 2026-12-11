// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// §24.3 / Cluster Y FOLLOWUP 1: dedicated scan-and-classify route.
//
// Mounts <QrScanner> as a top-level view. Each scanned frame runs
// through `detectQrContent` (the existing §32.2 classifier, same one
// used by Send's address paste and PsbtSignForm's PSBT input). On the
// first recognized payload the scanner stops and the parent shell
// receives a callback for the matching route.
//
// The route does NOT auto-import secret material (WIF / mnemonic).
// Those classifications surface a clear "use the Import flow" message
// rather than navigating somewhere that could write a secret to the
// vault from a casual scan. Address / BIP21 / xchain-uri / PSBT-hex
// drive the four supported routes.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CAMERA_SCAN_ENABLED } from '../cameraScan.js';
import {
    Button,
    FieldNote,
    FormPage,
    Icon,
    PageHeader,
    QrScanner,
    Screen,
    StatusMessage,
    Textarea,
} from '@xchain-wallet/core/ui';
import { detectQrContent } from '../../uri/detectQrContent.js';
import { resolvePaymentChain } from '../../uri/paymentChain.js';
import { parseXchainUri, hardenUriIntentText, safeChainIdParam } from '../../uri/xchainUri.js';
import { neutralizeControlText } from '../utils/textHardening.js';
import { isValidAddressAnyNetwork } from '../utils/addressValidation.js';
import { tickerReferenceError } from '../utils/tickerGrammar.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/scan.js';
import '../../i18n/locales/en/screens/g11.js';
import { defaultRegistry } from '../../registry/index.js';

const DEFAULT_CHAIN_REGISTRY = defaultRegistry();
const PASTE_HELP = t('screen.scanRoute.pasteHelp', undefined, 'Paste an xchain: or bitcoin: payment link, an address, or a transaction code. The wallet will identify it and open the matching next step.');

/**
 * @typedef {(
 *   | { kind: 'send', address?: string, amount?: string, tick?: string, chainId?: string, memo?: string, requestMessage?: string, feePriority?: 'low' | 'normal' | 'fast' }
 *   | { kind: 'receive' }
 *   | { kind: 'psbt', psbtHex: string }
 * )} ScanRouteOutcome
 */

/**
 * @param {object} props
 * @param {(outcome: ScanRouteOutcome) => void} props.onClassified
 * @param {() => void} [props.onBack]
 * @param {import('../../registry/index.js').ChainRegistry} [props.chainRegistry]
 * @param {boolean} [props.embedded]
 * @param {boolean} [props.nested] the scanner opens inside another screen (a
 *   contact form), so its Back stays even under a nav-linked route
 * @param {string} [props.titleId]
 */
function ScanRouteBody({ onClassified, onBack, chainRegistry, embedded = false, nested = false, titleId }) {
    const generatedHeadingId = useId();
    const headingId = titleId || generatedHeadingId;
    const [paste, setPaste] = useState('');
    const [status, setStatus] = useState(/** @type {string | null} */ (null));
    const [stopped, setStopped] = useState(false);
    const [pasteError, setPasteError] = useState(/** @type {string | null} */ (null));
    const pasteRef = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
    const claimedRef = useRef(false);

    const classify = useCallback((raw) => {
        if (claimedRef.current) return;
        const text = typeof raw === 'string' ? raw.trim() : '';
        if (!text) return;
        const registry = chainRegistry || DEFAULT_CHAIN_REGISTRY;
        const detected = detectQrContent(text, { chainRegistry: registry });

        // xchain: URIs use the richer parser so we get the send/receive
        // intent split + chainId/tick breakdown that detectQrContent
        // surfaces only as a generic 'xchain-uri' wrapper.
        if (detected.type === 'xchain-uri') {
            // A scanned QR is the widest-open untrusted-input
            // surface this parser has (no clipboard, no click-through - just
            // whatever a camera points at), so the fields below run through
            // the same hardening the deep-link boot paths apply before they
            // ever become an editable form value. `address` stays raw; see
            // `hardenUriIntentText`'s own comment for why.
            const intent = hardenUriIntentText(parseXchainUri(text, { chainRegistry: registry }));
            if (intent.chainId && !registry.get(intent.chainId)) {
                setStatus(t('scan.error.paymentRequest'));
                return;
            }
            if (intent.kind === 'send') {
                // The same token-name grammar the deep-link route applies.
                if (intent.tick && tickerReferenceError(intent.tick, { allowRef: true })) {
                    setStatus(t('scan.error.paymentRequest'));
                    return;
                }
                let resolvedChainId = intent.chainId;
                if (intent.address) {
                    const resolved = resolvePaymentChain({
                        address: intent.address,
                        chainId: intent.chainId,
                        chainRegistry: registry,
                    });
                    if (!resolved.valid) {
                        setStatus(t('scan.error.paymentRequest'));
                        return;
                    }
                    resolvedChainId = resolved.chainId;
                }
                claimedRef.current = true;
                setStopped(true);
                onClassified({
                    kind: 'send',
                    address: intent.address,
                    amount: intent.amount,
                    tick: intent.tick,
                    chainId: resolvedChainId,
                    memo: intent.memo,
                    // The request's own message, shown above the form as an opened
                    // link shows it.
                    requestMessage: intent.message ?? intent.label,
                    feePriority: intent.feePriority,
                });
                return;
            }
            if (intent.kind === 'receive') {
                claimedRef.current = true;
                setStopped(true);
                onClassified({ kind: 'receive' });
                return;
            }
            setStatus(t('scan.error.unknownXchainIntent'));
            return;
        }

        if (detected.type === 'bip21') {
            const chainParam = detected.parts.params?.chain;
            const chainId = safeChainIdParam(chainParam);
            if (detected.parts.required.length > 0
                || (chainParam !== undefined && chainId === undefined)) {
                setStatus(t('scan.error.paymentRequest'));
                return;
            }
            const requestedTick = detected.parts.params?.tick;
            if (typeof requestedTick === 'string' && requestedTick.length > 0
                && tickerReferenceError(neutralizeControlText(requestedTick).toUpperCase(), { allowRef: true })) {
                setStatus(t('scan.error.paymentRequest'));
                return;
            }
            const resolved = resolvePaymentChain({
                address: detected.address,
                chainId,
                scheme: detected.scheme,
                chainRegistry: registry,
            });
            if (!resolved.valid) {
                setStatus(t('scan.error.paymentRequest'));
                return;
            }
            claimedRef.current = true;
            setStopped(true);
            const tickParam = detected.parts.params?.tick;
            const memoParam = detected.parts.message ?? detected.parts.label;
            // BIP21 parses separately from parseXchainUri (bip21.js, not
            // xchainUri.js), but a scanned `bitcoin:`/`xchain:<addr>` link is
            // the same untrusted-QR surface, so tick/memo get the same
            // neutralization; `address` stays raw for the same reason
            // `hardenUriIntentText` leaves it alone. `chain` needs more than
            // neutralizing because it picks a chain rather than being shown:
            // it takes the same registry-id gate the xchain: road applies to
            // this very param, which this road was missing.
            onClassified({
                kind: 'send',
                address: detected.address,
                amount: detected.parts.amount,
                memo: typeof memoParam === 'string' ? neutralizeControlText(memoParam) : memoParam,
                tick: typeof tickParam === 'string' && tickParam.length > 0
                    ? neutralizeControlText(tickParam).toUpperCase()
                    : undefined,
                chainId: resolved.chainId,
            });
            return;
        }

        if (detected.type === 'address') {
            if (!isValidAddressAnyNetwork(detected.address)) {
                setStatus(t('scan.error.unknown'));
                return;
            }
            const resolved = resolvePaymentChain({
                address: detected.address,
                chainRegistry: registry,
            });
            claimedRef.current = true;
            setStopped(true);
            onClassified({
                kind: 'send',
                address: detected.address,
                chainId: resolved.chainId,
            });
            return;
        }

        if (detected.type === 'psbt-hex') {
            claimedRef.current = true;
            setStopped(true);
            onClassified({ kind: 'psbt', psbtHex: detected.psbtHex });
            return;
        }

        if (detected.type === 'transaction-hex') {
            setStatus(t('scan.error.transactionHex'));
            return;
        }

        if (detected.type === 'backup-pointer') {
            setStatus(t('scan.error.backupPointer'));
            return;
        }

        if (detected.type === 'pairing-code') {
            setStatus(t('scan.error.pairingCode'));
            return;
        }

        if (detected.type === 'wif' || detected.type === 'mnemonic-bip39'
            || detected.type === 'mnemonic-counterwallet') {
            // Secret material from a casual scan: do not auto-import.
            // Surface a clear message and let the user pick the deliberate
            // Import lane themselves.
            setStatus(
                detected.type === 'wif'
                    ? t('scan.error.wif')
                    : t('scan.error.mnemonic'),
            );
            return;
        }

        if (detected.type === 'xcw-chunk') {
            // The XCW transport carries PSBTs and long pairing codes. This
            // route recognizes one frame but leaves assembly to the scanner
            // on the destination screen that knows what the payload means.
            setStatus(t('scan.error.xcwChunk', { n: detected.n, total: detected.total }));
            return;
        }

        setStatus(t('scan.error.unknown'));
    }, [chainRegistry, onClassified]);

    const handleFrame = useCallback((text) => { classify(text); }, [classify]);

    // The action stays enabled (G22): pressed with nothing pasted, the field
    // itself turns red with its message and takes the cursor.
    const handlePaste = useCallback(() => {
        const text = paste.trim();
        if (!text) {
            setPasteError(t('scan.error.pasteEmpty'));
            pasteRef.current?.focus();
            return;
        }
        classify(text);
    }, [classify, paste]);

    const header = useMemo(() => (
        <PageHeader
            nested={nested || embedded}
            onBack={onBack}
            backLabel={t('common.back')}
            title={t('scan.title')}
            titleId={headingId}
        />
    ), [headingId, onBack, nested, embedded]);

    return (
        <Screen
            variant="small"
            header={header}
            bodyAs={embedded ? 'section' : 'main'}
            bodyLabelledBy={headingId}
        >
            <FormPage
                label={t('scan.title')}
                data-testid="scan-route"
                onSubmit={(event) => {
                    event.preventDefault();
                    handlePaste();
                }}
                actions={(
                    <Button
                        type="submit"
                        variant="success"
                        icon={<Icon.CheckIcon />}
                        disabled={stopped}
                    >
                        {t('scan.classifyPaste')}
                    </Button>
                )}
                status={status ? <StatusMessage variant="error">{status}</StatusMessage> : undefined}
            >
                {!stopped ? (
                    <QrScanner onFrame={handleFrame} alt={t('scan.scannerAlt')} />
                ) : (
                    <FieldNote variant="success">{t('scan.routing')}</FieldNote>
                )}
                <Textarea
                    ref={pasteRef}
                    label={t('scan.pasteLabel')}
                    help={PASTE_HELP}
                    value={paste}
                    error={pasteError || undefined}
                    onChange={(e) => {
                        setPaste(e.target.value);
                        if (pasteError && e.target.value.trim()) setPasteError(null);
                    }}
                    placeholder={t('scan.pastePlaceholder')}
                    rows={4}
                    spellCheck={false}
                    autoComplete="off"
                    autoCorrect="off"
                />
            </FormPage>
        </Screen>
    );
}

/**
 * Where a build without camera scanning (the Mac App Store app, see
 * shared/cameraScan.js) sends a scan view that still arrives from a restored
 * session or a link: straight back, to Home or the screen it came from.
 */
function ScanRouteRedirect({ onBack }) {
    useEffect(() => { onBack?.(); }, [onBack]);
    return null;
}

/** @param {Parameters<typeof ScanRouteBody>[0]} props */
export function ScanRoute(props) {
    return CAMERA_SCAN_ENABLED ? <ScanRouteBody {...props} /> : <ScanRouteRedirect onBack={props.onBack} />;
}
