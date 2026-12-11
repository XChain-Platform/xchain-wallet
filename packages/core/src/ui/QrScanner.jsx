// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useContext, useEffect, useRef, useState } from 'react';
import { CAMERA_SCAN_ENABLED } from '../shared/cameraScan.js';
import { Button } from './Button.jsx';
import { FormNotice } from './FormNotice.jsx';
import { FormNotices } from './formNoticeSlot.js';
import { StatusMessage } from './StatusMessage.jsx';
import { getNativeQrScanner } from './nativeQrScanner.js';
import { beginCameraRequest, CAMERA_START_TIMEOUT_MS, waitForCamera } from './cameraWait.js';
import styles from './QrScanner.module.css';
import { t } from '../i18n/index.js';
import '../i18n/locales/en/ui.js';

export const MAX_SCANNED_QR_CHARS = 8 * 1024;

const MALFORMED_QR_TEXT = 'That QR code could not be read. Try another code, or paste it instead.';
const OVERSIZED_QR_TEXT = 'That QR code is too large to read safely. Try another code, or paste it instead.';
const CAMERA_FAILURE_KEY = 'xchain.qr-camera-failure';

function terminalCameraFailure(e) {
    const name = e?.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
        return 'denied';
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') {
        return 'unavailable';
    }
    return null;
}

function rememberedCameraFailure() {
    try {
        const failure = globalThis.sessionStorage?.getItem(CAMERA_FAILURE_KEY);
        if (failure === 'denied') return { name: 'NotAllowedError' };
        if (failure === 'unavailable') return { name: 'NotFoundError' };
    } catch {
        // Storage can be unavailable in privacy-restricted or opaque contexts.
    }
    return null;
}

/**
 * Whether an ended camera track means camera access was taken away. A
 * permission still granted (or back to asking) means the device went away
 * instead. Without a permission reading the loss counts as withdrawn.
 *
 * @returns {Promise<boolean>}
 */
async function cameraAccessWithdrawn() {
    try {
        const query = globalThis.navigator?.permissions?.query;
        if (typeof query !== 'function') return true;
        const status = await query.call(globalThis.navigator.permissions, { name: 'camera' });
        return status?.state !== 'granted' && status?.state !== 'prompt';
    } catch {
        return true;
    }
}

function rememberCameraFailure(e) {
    const failure = terminalCameraFailure(e);
    if (!failure) return false;
    try {
        globalThis.sessionStorage?.setItem(CAMERA_FAILURE_KEY, failure);
    } catch {
        // The current scanner still shows the failure when storage is unavailable.
    }
    return true;
}

/**
 * Validate camera input before a format-specific parser receives it.
 *
 * @param {unknown} text
 * @returns {string | null}
 */
export function scannedQrPayloadError(text) {
    if (typeof text !== 'string' || text.length === 0) return MALFORMED_QR_TEXT;
    if (text.length > MAX_SCANNED_QR_CHARS) return OVERSIZED_QR_TEXT;
    if (text.trim().length === 0) return MALFORMED_QR_TEXT;
    return null;
}

/**
 * Deliver one bounded payload and turn parser failures into user-facing copy.
 *
 * @param {unknown} text
 * @param {(value: string) => void} onFrame
 * @param {(error: string | null) => void} setError
 */
function deliverFrame(text, onFrame, setError) {
    const inputError = scannedQrPayloadError(text);
    if (inputError) {
        setError(inputError);
        return;
    }
    try {
        onFrame(text);
        setError(null);
    } catch {
        setError(MALFORMED_QR_TEXT);
    }
}

/**
 * Camera-based QR scanner. Wraps the browser's native
 * `BarcodeDetector` API against a live `<video>` + `MediaStream`,
 * available in Chromium-based browsers (Chrome, Edge, modern Opera,
 * Chromium-based Electron) since ~2020. The iPhone app's WebView has
 * no BarcodeDetector, so there the shell's native scanner (registered
 * through ./nativeQrScanner.js) takes over behind a "Scan with camera"
 * button. Everywhere else it falls back to a clear "Camera scanning not
 * supported on this browser" message so callers can prompt the user to
 * use the paste-chunk path.
 *
 * The component emits each bounded, non-empty scanned string through
 * `onFrame`; it deliberately does NOT de-duplicate across scans; callers that
 * feed a chunked transport (XCW `addChunkToCollector`) already
 * no-op on duplicate chunks, and the scanner has no opinion about
 * what payload shape is being transported. Invalid input and parser failures
 * stay on the scanner as plain error text so camera delivery cannot crash the
 * surrounding screen.
 *
 * Lifecycle (BarcodeDetector path):
 *   - in the Android app, explain the camera use and wait for a tap.
 *   - then, on mount (or `autoStart=true`): getUserMedia → attach
 *     to video → start `requestAnimationFrame` loop that runs
 *     `detector.detect(video)` on each frame.
 *   - a denied or absent camera stays remembered for the browsing session,
 *     so returning to a scanner shows the paste guidance without prompting.
 *   - in the Android app, a camera still not started after 10 s in front
 *     shows the could-not-start text; that is not remembered, so the next
 *     scanner asks again.
 *   - an ended camera track stops the loop and becomes the same plain error.
 *   - on unmount: stop every track + cancel the RAF loop.
 *
 * Lifecycle (native path): nothing opens until the button is pressed,
 * whatever `autoStart` says; the native view covers the whole screen,
 * so it opens on a deliberate tap. Every accepted code the camera reads goes
 * to `onFrame`, and unmounting dismisses the native view.
 *
 * @param {object} props
 * @param {(text: string) => void} props.onFrame
 * @param {boolean} [props.autoStart]    default true
 * @param {number} [props.width]         video display width; default 320
 * @param {string} [props.alt]           aria-label for the scanner surface
 * @param {'unsupported' | 'denied'} [props.previewState] deterministic non-camera state for documentation and visual tests
 */
// Android's WebView draws a large grey play button on a <video> with no
// poster until its first frame, which reads as a broken media player while
// the camera starts or the permission prompt is up. A transparent pixel
// leaves the dark box instead.
const BLANK_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * Plain words for a getUserMedia failure. The raw messages ("Permission
 * denied", "Could not start video source") say nothing about what to do.
 *
 * @param {any} e
 * @returns {string}
 */
export function cameraErrorText(e) {
    // The native scanner (iPhone app) rejects with a reason rather than a
    // DOMException name; its words point at Settings, where iOS keeps the
    // camera switch.
    const native = NATIVE_START_TEXT[e?.reason];
    if (native) return native;
    const name = e?.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
        return 'Camera access is turned off for XChain Wallet. To scan, allow the camera in your device settings, or paste the code instead.';
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') {
        return 'No camera was found on this device. Paste the code instead.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
        return 'The camera is busy or could not start. Close other apps using it and try again, or paste the code instead.';
    }
    return 'The camera could not start. Paste the code instead.';
}

/**
 * A scanner's error message, dismissible. It joins the form's notices at the
 * top of the page unless `inPlace` keeps it where the scanner is, so a screen
 * that shows the scanner under a tab row has the message right under the tabs.
 *
 * @param {{ inPlace?: boolean, onDismiss: () => void, children: string }} props
 */
function ScanNotice({ inPlace = false, onDismiss, children }) {
    if (inPlace) {
        return (
            <StatusMessage variant="error" className={styles.inPlaceNotice} onDismiss={onDismiss}>
                {children}
            </StatusMessage>
        );
    }
    return <FormNotice variant="error" onDismiss={onDismiss}>{children}</FormNotice>;
}

/** Plain words for each reason the native scanner can refuse to start. */
const NATIVE_START_TEXT = Object.freeze({
    denied: 'Camera access is turned off for XChain Wallet. Allow it in Settings, or paste the code instead.',
    unavailable: 'There is no camera on this device. Paste the code instead.',
    busy: 'The camera is already open for another scan. Close it and try again, or paste the code instead.',
    error: 'The camera could not start. Paste the code instead.',
});

/**
 * Plain words for a native scanner that closed by itself, or null when the
 * user closed it (Cancel needs no explanation).
 *
 * @param {string} reason
 * @returns {string | null}
 */
export function nativeScanClosedText(reason) {
    if (reason === 'cancelled') return null;
    if (reason === 'interrupted') {
        return 'Scanning stopped when the app was interrupted. Scan again, or paste the code instead.';
    }
    return 'The camera stopped unexpectedly. Scan again, or paste the code instead.';
}

/** True inside the Capacitor iOS or Android app rather than a browser. */
function isNativeApp() {
    try {
        return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() === true;
    } catch {
        return false;
    }
}

/** True when the browser exposes a callable camera API. */
function hasBrowserCamera() {
    try {
        return typeof navigator !== 'undefined'
            && typeof navigator.mediaDevices?.getUserMedia === 'function';
    } catch {
        return false;
    }
}

/**
 * The native-scanner surface: a "Scan with camera" button that opens the
 * shell's full-screen camera view, and plain words when it cannot.
 *
 * `onFrame` is read through a ref, so a caller that passes a new callback
 * on every render (most do) never reopens the camera view.
 *
 * @param {{ scanner: import('./nativeQrScanner.js').NativeQrScanner, onFrame: (text: string) => void, alt: string }} props
 */
function NativeCameraScan({ scanner, onFrame, alt }) {
    const onFrameRef = useRef(onFrame);
    onFrameRef.current = onFrame;
    const stopRef = useRef(/** @type {(() => void) | null} */ (null));
    const mountedRef = useRef(false);
    const [phase, setPhase] = useState(/** @type {'idle' | 'starting' | 'open'} */ ('idle'));
    const [error, setError] = useState(/** @type {string | null} */ (null));

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            const stop = stopRef.current;
            stopRef.current = null;
            if (stop) stop();
        };
    }, []);

    async function open() {
        if (phase !== 'idle') return;
        setError(null);
        setPhase('starting');
        let closedEarly = false;
        let stop;
        try {
            stop = await scanner.start(
                (text) => {
                    if (mountedRef.current) {
                        deliverFrame(text, onFrameRef.current, setError);
                    }
                },
                (reason) => {
                    closedEarly = true;
                    stopRef.current = null;
                    if (!mountedRef.current) return;
                    setPhase('idle');
                    setError(nativeScanClosedText(reason));
                },
            );
        } catch (e) {
            // 'stopped' means the view was told to close before it finished
            // opening; nothing went wrong, so nothing is said.
            if (mountedRef.current) {
                setPhase('idle');
                setError(e?.reason === 'stopped' ? null : cameraErrorText(e));
            }
            return;
        }
        // Unmounted while the view was opening (the caller finished, or the
        // user navigated away): close it now rather than leave a camera
        // covering a screen that no longer exists.
        if (!mountedRef.current) {
            stop();
            return;
        }
        if (closedEarly) return;
        stopRef.current = stop;
        setPhase('open');
    }

    return (
        <div
            role="region"
            aria-label={alt}
            data-testid="qr-scanner-native"
            style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 'var(--xc-space-2)',
            }}
        >
            <Button
                variant="secondary"
                onClick={open}
                loading={phase === 'starting'}
                disabled={phase !== 'idle'}
            >
                {t('ui.qrScanner.scanWithCamera')}
            </Button>
            {error ? (
                <ScanNotice onDismiss={() => setError(null)}>{error}</ScanNotice>
            ) : (
                <p style={{ margin: 0, fontSize: 'var(--xc-text-xs)', color: 'var(--xc-text-muted)' }}>
                    {phase === 'open'
                        ? t('ui.qrScanner.scanningPointTheCameraAt')
                        : t('ui.qrScanner.opensTheCameraToRead')}
                </p>
            )}
        </div>
    );
}

function CameraQrScanner({
    onFrame: onFrameHandler,
    autoStart = true,
    width = 320,
    alt = t('ui.qrScanner.qrScanner'),
    previewState,
    noticeInPlace = false,
    onNoticeChange,
}) {
    const videoRef = useRef(/** @type {HTMLVideoElement | null} */ (null));
    const onFrameRef = useRef(onFrameHandler);
    onFrameRef.current = onFrameHandler;
    const onFrame = useRef((value) => onFrameRef.current(value)).current;
    const rememberedFailureRef = useRef(previewState ? null : rememberedCameraFailure());
    const terminalFailureRef = useRef(Boolean(rememberedFailureRef.current));
    const [running, setRunning] = useState(false);
    const [error, setError] = useState(
        /** @type {string | null} */ (
            rememberedFailureRef.current ? cameraErrorText(rememberedFailureRef.current) : null
        ),
    );
    // A dismissed message stays hidden until the scanner reports a different
    // one; the idle "starting" line does not replace it.
    const [dismissedError, setDismissedError] = useState(/** @type {string | null} */ (null));
    const noticeShown = Boolean(error) && error !== dismissedError;
    // A message that joins the form's notices (FormNotice inside a FormPage)
    // leaves this region with nothing to show: the camera is hidden too. The
    // empty region then takes no place in the form stack, so the stack's gap
    // is not paid twice under the form's notice.
    const noticeLifted = Boolean(useContext(FormNotices)) && !noticeInPlace;
    const regionEmpty = Boolean(error) && !(noticeShown && !noticeLifted);
    const onNoticeChangeRef = useRef(onNoticeChange);
    onNoticeChangeRef.current = onNoticeChange;
    // True while the scanner has a message instead of a camera picture, shown
    // or dismissed, so a host can drop the frame it draws around the camera.
    const hasError = Boolean(error);
    useEffect(() => {
        onNoticeChangeRef.current?.(hasError);
    }, [hasError]);
    const [cameraRationaleAccepted, setCameraRationaleAccepted] = useState(
        () => Boolean(previewState) || terminalFailureRef.current || !isNativeApp(),
    );
    const hasBarcodeDetector = previewState === 'denied'
        || (previewState !== 'unsupported'
            && typeof window !== 'undefined'
            && typeof window.BarcodeDetector === 'function');
    const hasGetUserMedia = previewState === 'unsupported'
        || hasBrowserCamera();
    const isSecureContext = Boolean(previewState) || (typeof window !== 'undefined'
        && (window.isSecureContext === true
            || ['localhost', '127.0.0.1', '[::1]'].includes(window.location?.hostname)));
    const supported = previewState !== 'unsupported'
        && hasBarcodeDetector
        && (previewState === 'denied' || hasGetUserMedia)
        && isSecureContext;

    useEffect(() => {
        if (!supported || !autoStart || !cameraRationaleAccepted || terminalFailureRef.current) {
            return undefined;
        }
        if (previewState === 'denied') {
            setError(cameraErrorText({ name: 'NotAllowedError' }));
            return undefined;
        }
        let cancelled = false;
        /** @type {MediaStream | null} */
        let stream = null;
        /** @type {number | null} */
        let rafId = null;
        /** @type {any} */
        let detector = null;
        let endCameraRequest = () => {};

        function stopBrowserCamera() {
            if (rafId !== null) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
            }
            if (stream) {
                stream.getTracks().forEach((track) => {
                    track.removeEventListener?.('ended', handleTrackEnded);
                    track.stop();
                });
                stream = null;
            }
            const video = videoRef.current;
            if (video) video.srcObject = null;
            setRunning(false);
        }

        function showCameraFailure(e) {
            // Remember a denial even when the scanner has gone, so the next
            // scanner shows the denied message instead of asking a WebView
            // that may leave the request unanswered.
            const terminal = rememberCameraFailure(e);
            if (cancelled) return;
            terminalFailureRef.current = terminal;
            stopBrowserCamera();
            setError(cameraErrorText(e));
        }

        // A track also ends when the camera is unplugged, suspended by the
        // system or taken by another app. Only a withdrawn permission is
        // remembered as denied; any other loss lets the next scanner try again.
        function handleTrackEnded() {
            if (cancelled) return;
            stopBrowserCamera();
            cameraAccessWithdrawn().then((withdrawn) => {
                if (withdrawn) showCameraFailure({ name: 'NotAllowedError' });
                else if (!cancelled) setError(nativeScanClosedText('error'));
            });
        }

        async function start() {
            try {
                // Native types: populated via the BarcodeDetector
                // constructor. Empty formats array means "detect any
                // format the UA supports"; Chromium supports `qr_code`
                // universally which is what we care about.
                detector = new window.BarcodeDetector({ formats: ['qr_code'] });
            } catch (e) {
                if (!cancelled) setError(cameraErrorText(e));
                return;
            }

            try {
                let cameraPermission = null;
                const queryPermission = navigator.permissions?.query;
                if (typeof queryPermission === 'function') {
                    try {
                        cameraPermission = await queryPermission.call(
                            navigator.permissions,
                            { name: 'camera' },
                        );
                    } catch {
                        // Some WebViews expose Permissions.query but do not accept
                        // the camera descriptor. getUserMedia remains the source
                        // of truth in that case.
                    }
                }
                if (cameraPermission?.state === 'denied') {
                    if (!cancelled) setError(cameraErrorText({ name: 'NotAllowedError' }));
                    return;
                }
                endCameraRequest = beginCameraRequest();
                const request = navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'environment' },
                });
                // The Android WebView can leave a later request unanswered
                // after a denial, so the app bounds the wait; a browser's
                // permission bubble does not pause the page, so it waits.
                stream = await (isNativeApp()
                    ? waitForCamera(request, CAMERA_START_TIMEOUT_MS)
                    : request);
            } catch (e) {
                showCameraFailure(e);
                return;
            } finally {
                endCameraRequest();
            }
            if (cancelled) {
                stream.getTracks().forEach((track) => track.stop());
                stream = null;
                return;
            }

            const video = videoRef.current;
            if (!video) {
                stream.getTracks().forEach((t) => t.stop());
                return;
            }
            video.srcObject = stream;
            stream.getTracks().forEach((track) => {
                track.addEventListener?.('ended', handleTrackEnded, { once: true });
            });
            try {
                await video.play();
            } catch (e) {
                showCameraFailure(e);
                return;
            }
            if (cancelled) return;
            setRunning(true);

            const tick = async () => {
                if (cancelled || !video || !detector) return;
                try {
                    const results = await detector.detect(video);
                    for (const r of results || []) {
                        if (!cancelled && r) {
                            const inputError = scannedQrPayloadError(r.rawValue);
                            if (inputError) {
                                setError(inputError);
                            } else {
                                try {
                                    onFrameRef.current(r.rawValue);
                                    setError(null);
                                } catch {
                                    setError(MALFORMED_QR_TEXT);
                                }
                            }
                        }
                    }
                } catch {
                    // Intermittent detector errors are non-fatal; try
                    // again next frame. The video may not be ready.
                }
                if (!cancelled) {
                    rafId = window.requestAnimationFrame(tick);
                }
            };
            rafId = window.requestAnimationFrame(tick);
        }

        start();

        return () => {
            cancelled = true;
            endCameraRequest();
            stopBrowserCamera();
        };
    }, [supported, autoStart, previewState, cameraRationaleAccepted]);

    // The iPhone app: no BarcodeDetector in its WebView, but a native
    // scanner registered by the shell. Android's WebView has BarcodeDetector
    // and never reaches this branch.
    const nativeScanner = previewState || hasBarcodeDetector ? null : getNativeQrScanner();
    if (nativeScanner) {
        return <NativeCameraScan scanner={nativeScanner} onFrame={onFrame} alt={alt} />;
    }

    if (!supported) {
        let reason;
        if (!isSecureContext) {
            const origin = typeof window !== 'undefined' ? window.location?.origin : '';
            reason = (
                <>
                    {t('ui.qrScanner.cameraScanningRequiresA')} <strong>{t('ui.qrScanner.secureContext')}</strong>{' '}
                    {t('ui.qrScanner.httpsOr')} <code>{t('ui.qrScanner.localhost')}</code>{t('ui.qrScanner.thisPageIsLoadedFrom')}{' '}
                    <code>{origin}</code> {t('ui.qrScanner.whichBrowsersTreatAsInsecure')}
                    <code>{t('ui.qrScanner.getusermedia')}</code> {t('ui.qrScanner.and')} <code>{t('ui.qrScanner.barcodedetector')}</code> {t('ui.qrScanner.areBlockedEitherOpenThe')} <code>{t('ui.qrScanner.https')}</code> {t('ui.qrScanner.or')}
                    <code>{t('ui.qrScanner.httpLocalhost')}</code>{t('ui.qrScanner.orAddThisOriginTo')}
                    {' '}<code>{t('ui.qrScanner.chromeFlagsUnsafelyTreatInsecure')}</code>.
                </>
            );
        } else if (!hasBarcodeDetector) {
            // Inside the app there is no other browser to switch to. This is a
            // shell build with no native scanner (an iPhone build from before
            // it, or an Android WebView without BarcodeDetector), so the
            // advice is to paste.
            reason = isNativeApp() ? (
                <>
                    {t('ui.qrScanner.scanningWithTheCameraIs')}
                </>
            ) : (
                <>
                    {t('ui.qrScanner.thisBrowserCannotScanQr')}
                </>
            );
        } else {
            reason = (
                <>
                    {t('ui.qrScanner.cameraAccessIsNotAvailable')}
                </>
            );
        }
        return (
            <StatusMessage variant="warning" role="status" testId="qr-scanner-unsupported">{reason}</StatusMessage>
        );
    }

    if (!cameraRationaleAccepted) {
        return (
            <div
                role="region"
                aria-label={alt}
                data-testid="qr-scanner-camera-rationale"
                className={styles.rationale}
            >
                <p>
                    {t('ui.qrScanner.xchainWalletUsesTheCamera')}
                </p>
                <Button
                    variant="secondary"
                    onClick={() => setCameraRationaleAccepted(true)}
                >
                    {t('ui.qrScanner.continueToCamera')}
                </Button>
            </div>
        );
    }

    return (
        <div
            role="region"
            aria-label={alt}
            data-testid="qr-scanner"
            style={{
                display: regionEmpty ? 'none' : 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 'var(--xc-space-2)',
            }}
        >
            {/* A camera surface appears only after playback starts. Permission
                prompts and failed starts keep the actionable text visible
                without leaving an empty dark rectangle on any shell. */}
            <video
                ref={videoRef}
                width={width}
                height={Math.round((width * 3) / 4)}
                playsInline
                muted
                poster={BLANK_POSTER}
                style={{
                    display: running && !error ? 'block' : 'none',
                    maxWidth: '100%',
                    height: 'auto',
                    aspectRatio: '4 / 3',
                    background: '#0F172A',
                    borderRadius: 'var(--xc-radius-sm)',
                }}
            />
            {error ? (
                noticeShown ? (
                    <ScanNotice inPlace={noticeInPlace} onDismiss={() => setDismissedError(error)}>{error}</ScanNotice>
                ) : null
            ) : (
                <p style={{ margin: 0, fontSize: 'var(--xc-text-xs)', color: 'var(--xc-text-muted)' }}>
                    {running ?t('ui.qrScanner.scanningPointTheCameraAt') : t('ui.qrScanner.startingCamera')}
                </p>
            )}
        </div>
    );
}

/**
 * The camera scanner, or nothing in a build without camera scanning (the Mac
 * App Store app, see shared/cameraScan.js). Every scan screen already hides
 * its own scan button there; this keeps a stray mount from opening a camera.
 */
export function QrScanner(props) {
    return CAMERA_SCAN_ENABLED ? <CameraQrScanner {...props} /> : null;
}
