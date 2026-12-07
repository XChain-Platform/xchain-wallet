// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Checkbox, FormPage, Icon, PageHeader, Screen, StatusMessage, useFormErrors } from '@xchain-wallet/core/ui';
import * as branding from '@xchain-wallet/core/branding/branding.js';
import { BootHeader } from '../components/BootHeader.jsx';
import { LICENSE_NAME, LICENSE_FILE, LICENSE_VERSION } from '../../buildInfo.js';
// Direct module imports, not the core barrel: this screen is first paint on a
// device with no wallet, and the barrel would pull every flow into startup.
import { generateBip39Mnemonic } from '../../crypto/mnemonic.js';
import { demoCaptureMnemonic } from '../../flows/demoCapture.js';
import { DEMO_WALLET_PASSWORD, getDemoWalletId, markDemoWallet } from '../../flows/demoMode.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useNativeExitRoot } from '../hooks/useNativeExitRoot.js';
import { demoOwnsVaultPassword, exitDemoWallet } from '../utils/demoGraduation.js';
import { isWalletExistsError } from '../utils/walletExistsError.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { titleCase } from '../utils/titleCase.js';
import { getHardwareFactories, workingHardwareVendors } from '../../signers/hardwareReconnect.js';
import { OnboardingCarousel } from './OnboardingCarousel.jsx';
import styles from './Onboarding.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/pinned12.js';
import { lastInputWasKeyboard } from '../../ui/inputModality.js';

const LICENSE_STORAGE_KEY = 'xc:licenseAcceptedAt';
const LICENSE_VERSION_KEY = 'xc:licenseAcceptedVersion';
// §25.2 / Cluster J FOLLOWUP 3: once the first-time explainer carousel is
// finished or skipped we record the timestamp so a returning user never
// sees it again. Unlike the license key this is a soft, one-shot UX aid,
// not a legal gate: it is never version-bumped.
const EXPLAINER_SEEN_KEY = 'xc:onboardingExplainerSeenAt';

// The hardware wallet mark on the Connect Hardware Wallet button: a device
// with a screen and its cable, drawn on the kit's icon grid.
function HardwareWalletGlyph() {
    return (
        <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            data-icon="hardware-wallet"
        >
            <rect x="6" y="2" width="12" height="16" rx="3" />
            <rect x="9" y="5.5" width="6" height="5" rx="1" />
            <path d="M12 18v4" />
        </svg>
    );
}

// First-time explainer frames (§25.2). Deliberately short: four plain-
// language screens covering the mental model a crypto newcomer needs
// before the create/import fork. Copy avoids jargon ("gas", "network")
// per the wallet's single product voice (§21.7).
const EXPLAINER_FRAMES = [
    {
        id: 'self-custody',
        icon: <Icon.LockIcon />,
        title: t('onboarding.OnboardingYourWallet', undefined, 'Your Wallet'),
        body: t('onboarding.OnboardingYourWalletBody', undefined, "XChain Platform gives you a self-custodial wallet. Your assets stay on their blockchains, and your keys authorize each transaction. XChain Platform can't access or freeze your funds."),
    },
    {
        id: 'recovery-phrase',
        icon: <Icon.KeyIcon />,
        title: t('locked.forgot.phrase.label', undefined, 'Recovery Phrase'),
        body: t('onboarding.OnboardingRecoveryPhraseBody', undefined, 'Creating a wallet gives you a recovery phrase. Store it offline and never share it. You can use it to restore your wallet on a new device.'),
    },
    {
        id: 'transactions',
        icon: <Icon.SendIcon />,
        title: t('onboarding.OnboardingReviewFirst', undefined, 'Review First'),
        body: t('onboarding.OnboardingReviewFirstBody', undefined, "A confirmed blockchain transaction can't be reversed. Check the network, address, and amount before you approve a send."),
    },
    {
        id: 'multi-chain',
        icon: <Icon.TokenIcon />,
        title: t('onboarding.OnboardingSupportedNetworks', undefined, 'Supported Networks'),
        body: t('onboarding.OnboardingSupportedNetworksBody', undefined, 'Use the XChain Platform on Bitcoin, Litecoin, and Dogecoin, the networks supported today. Each network has its own addresses here, kept separate so you always know where you are acting.'),
    },
];

function readExplainerSeen() {
    try {
        return globalThis.localStorage?.getItem(EXPLAINER_SEEN_KEY) || null;
    } catch {
        return null;
    }
}

function markExplainerSeen() {
    try {
        globalThis.localStorage?.setItem(EXPLAINER_SEEN_KEY, new Date().toISOString());
    } catch { /* best-effort: the explainer just shows again next launch */ }
}

const LICENSE_SUMMARY = [
    {
        text: t(
            'screen.pinned12.licenseAgreement',
            { licenseName: LICENSE_NAME },
            'By using XChain Platform you agree to the {licenseName}.',
        ),
    },
    {
        text: t(
            'screen.pinned12.licenseAsIs',
            undefined,
            "XChain Platform is provided as-is, without warranties. Keep access to your recovery phrase, any extra passphrase, and hardware wallet. Confirm transaction details because confirmed blockchain transactions can't be reversed.",
        ),
        critical: true,
    },
    {
        text: t(
            'screen.pinned12.licenseLocalRecovery',
            undefined,
            "XChain Platform keeps your recovery phrase on this device and doesn't upload it to a server. Store an offline copy in a safe place. XChain Platform and support can't retrieve it for you.",
        ),
        critical: true,
    },
    {
        text: t(
            'screen.pinned12.licenseTax',
            undefined,
            "XChain Platform doesn't withhold or report taxes. You are responsible for your keys, transactions, and any tax or legal obligations.",
        ),
    },
    {
        text: t(
            'screen.pinned12.licenseVerifyDownloads',
            undefined,
            'Verify downloads from official XChain Platform sources and check the release signatures.',
        ),
    },
    {
        text: t(
            'screen.pinned12.licenseLocalLaws',
            undefined,
            "Software and tokens shown in XChain Platform may be subject to local laws on financial instruments, securities, money transmission, anti-money-laundering, or sanctions. Don't use the software where doing so is unlawful or to facilitate unlawful activity.",
        ),
    },
    {
        text: t(
            'screen.pinned12.licenseThirdParty',
            undefined,
            'Some XChain Platform features connect to third-party software, including hardware wallets and the dApp bridge. Those tools have their own security and reliability risks.',
        ),
    },
    {
        text: t(
            'screen.pinned12.licenseFull',
            { licenseFile: LICENSE_FILE },
            'The full license is in {licenseFile} in the source repository. Continue only if you agree.',
        ),
    },
];

function readAcceptedAt() {
    try {
        return globalThis.localStorage?.getItem(LICENSE_STORAGE_KEY) || null;
    } catch {
        return null;
    }
}

function readAcceptedVersion() {
    try {
        return globalThis.localStorage?.getItem(LICENSE_VERSION_KEY) || null;
    } catch {
        return null;
    }
}

function markAccepted() {
    try {
        globalThis.localStorage?.setItem(LICENSE_STORAGE_KEY, new Date().toISOString());
        globalThis.localStorage?.setItem(LICENSE_VERSION_KEY, LICENSE_VERSION);
    } catch { /* best-effort */ }
}

/**
 * Welcome screen: entry point for users with no wallet yet.
 * Dispatches to `CreateWallet` or `ImportWallet`. Legacy wallet formats are
 * selected inside Import Wallet rather than taking a separate welcome entry.
 *
 * §25.2 / G058: also exposes a "Try in demo mode" button that creates a
 * throwaway BIP39 wallet with a random password (cached in session) and
 * routes the user straight into the unlocked Home view via `onDemoEntered`.
 *
 * @param {object} props
 * @param {() => void} [props.onCreate]
 * @param {() => void} [props.onImport]
 * @param {() => void} [props.onConnectHardware] opens the Connect Hardware Wallet flow; the button shows only while this shell has a vendor factory that can reach a device
 * @param {Record<string, Function | null | undefined>} [props.hardwareFactories] the shell's pair factories by vendor (null where a vendor cannot work); defaults to the ones the reconnect layer holds
 * @param {() => void} [props.onDemoEntered]          fires after the demo wallet persists; caller refreshes App state into the unlocked tree
 * @param {() => void} [props.onWalletFound]          re-reads App state when this tab finds a wallet another tab created, which opens the lock screen; without it the page reloads
 * @param {() => void} [props.onBack]                 rendered as a Cancel button when present (used by the unlocked-state "Add Wallet" entry point)
 * @param {(visible: boolean) => void} [props.onLicenseGateVisibleChange] lets an unlocked shell withhold its persistent chrome only while a new licence version is awaiting acceptance
 * @param {'fresh' | 'add'} [props.mode]              'fresh' = no wallet on the device; 'add' = adds to an already-open vault. Defaults to 'fresh'.
 */
export function Onboarding({ onCreate, onImport, onConnectHardware, hardwareFactories, onDemoEntered, onWalletFound, onBack, onLicenseGateVisibleChange, mode = 'fresh' }) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);
    const isFull = variant === 'full';
    const hardwareReady = workingHardwareVendors(hardwareFactories || getHardwareFactories()).length > 0;
    // Welcome on a fresh install is the bottom of the app, so Android Back
    // leaves it the way Home does. The add-wallet lane has its own Back.
    useNativeExitRoot(!onBack, true);
    const [demoBusy, setDemoBusy] = useState(false);
    const [demoError, setDemoError] = useState(/** @type {string | null} */ (null));
    // A Welcome tab left open while another tab created a wallet: the demo
    // cannot start over it, and the way forward is that wallet's lock screen.
    const [walletFound, setWalletFound] = useState(false);
    // leg 2: adding to a vault the demo created would put a real
    // wallet behind the demo's throwaway password. Graduate out first.
    const [graduated, setGraduated] = useState(false);
    const [gradBusy, setGradBusy] = useState(/** @type {string | null} */ (null));
    const [gradError, setGradError] = useState(/** @type {string | null} */ (null));
    // §25.1 / G061: license-acceptance gate. Persisted to localStorage so
    // a returning user (e.g. after wiping a demo wallet) doesn't have to
    // re-accept. Cluster J FOLLOWUP 4: a `LICENSE_VERSION` constant tracks
    // the binding terms; if the stored version doesn't match the current
    // version, the gate fires regardless of `onBack` so re-acceptance
    // can't be bypassed via the unlocked-vault Add-Wallet shortcut.
    const [licenseAcceptedAt, setLicenseAcceptedAt] = useState(() => readAcceptedAt());
    const [licenseAcceptedVersion, setLicenseAcceptedVersion] = useState(() => readAcceptedVersion());
    // Two ways to have seen every term: the user scrolled to the end (kept
    // for good), or the whole text fits in the panel right now (live: it
    // turns back off if fonts load or the panel shrinks and text overflows).
    const [scrolledByUser, setScrolledToEnd] = useState(false);
    const [termsFit, setTermsFit] = useState(false);
    const scrolledToEnd = scrolledByUser || termsFit;
    const [licenseAck, setLicenseAck] = useState(false);
    const licenseErrors = useFormErrors();
    const licenseAckId = 'onboarding-license-ack';
    // §25.2 / FOLLOWUP 3: the first-time explainer carousel shows once,
    // only on the fresh-install path (never the unlocked-vault Add-Wallet
    // lane, where `onBack` is supplied and the user is plainly a returner).
    const [explainerSeenAt, setExplainerSeenAt] = useState(() => readExplainerSeen());
    const licenseScrollRef = useRef(/** @type {HTMLDivElement | null} */ (null));
    const licenseTitleRef = useRef(/** @type {HTMLHeadingElement | null} */ (null));
    const licenseSatisfied = !!licenseAcceptedAt && licenseAcceptedVersion === LICENSE_VERSION;
    const licenseDisabledReason = !scrolledToEnd
        ? t('onboarding.OnboardingReviewTermsError', undefined, 'Review all license terms to continue.')
        : !licenseAck
            ? t('onboarding.OnboardingAcceptTermsError', undefined, 'Check "I have read and agree to these terms" to continue.')
            : null;

    useEffect(() => {
        if (scrolledToEnd) licenseErrors.clear(licenseAckId);
    }, [scrolledToEnd, licenseErrors.clear]);

    // A version bump can show the gate inside the unlocked Add Wallet route.
    // Tell that shell to withhold all persistent chrome while this page is up.
    useLayoutEffect(() => {
        onLicenseGateVisibleChange?.(!licenseSatisfied);
        return () => onLicenseGateVisibleChange?.(false);
    }, [licenseSatisfied, onLicenseGateVisibleChange]);

    // The title moved from PageHeader into the headerless licence form. Keep
    // PageHeader's focus contract: announce the new screen to assistive
    // technology, but draw a focus box only for keyboard navigation.
    useEffect(() => {
        if (licenseSatisfied) return;
        const active = document.activeElement;
        if (active && active !== document.body) return;
        const heading = licenseTitleRef.current;
        if (!heading) return;
        if (lastInputWasKeyboard()) delete heading.dataset.quietFocus;
        else heading.dataset.quietFocus = '';
        heading.focus({ preventScroll: true });
    }, [licenseSatisfied]);

    useEffect(() => {
        const el = licenseScrollRef.current;
        if (!el || licenseSatisfied) return undefined;

        // Recheck after layout changes as well as on first paint. Font loading,
        // window resizing, and shell chrome can turn an overflowing panel into
        // one whose full contents are already visible without firing `scroll`.
        // Only a styled, scrollable panel can prove the terms fit: before the
        // stylesheet applies the panel is unconstrained, so every line
        // "fits" and the gate would unlock without the terms being shown.
        const checkVisible = () => {
            const overflowY = globalThis.getComputedStyle?.(el)?.overflowY;
            const scrollable = overflowY === 'auto' || overflowY === 'scroll';
            setTermsFit(scrollable && el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 4);
        };
        checkVisible();

        // Web fonts can arrive after first paint and make the text taller
        // without resizing the panel, so recheck when they finish loading.
        let cancelled = false;
        globalThis.document?.fonts?.ready?.then?.(() => {
            if (!cancelled) checkVisible();
        });

        if (typeof ResizeObserver === 'function') {
            const observer = new ResizeObserver(checkVisible);
            observer.observe(el);
            // The text block's own height changes (font swap, wrapping)
            // without the panel resizing, so watch the content too.
            for (const child of el.children) observer.observe(child);
            return () => {
                cancelled = true;
                observer.disconnect();
            };
        }

        globalThis.addEventListener?.('resize', checkVisible);
        return () => {
            cancelled = true;
            globalThis.removeEventListener?.('resize', checkVisible);
        };
    }, [licenseSatisfied]);

    function handleLicenseScroll(event) {
        const el = event.currentTarget;
        if (!el) return;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 8) {
            setScrolledToEnd(true);
        }
    }

    function handleAcceptLicense() {
        if (!licenseErrors.validate({ [licenseAckId]: licenseDisabledReason })) return;
        markAccepted();
        setLicenseAcceptedAt(new Date().toISOString());
        setLicenseAcceptedVersion(LICENSE_VERSION);
    }

    // Fired whether the user finishes ("Get started") or skips the
    // explainer; either way it is dismissed for good on this device.
    function handleExplainerDone() {
        markExplainerSeen();
        setExplainerSeenAt(new Date().toISOString());
    }

    async function handleEnterDemo() {
        if (demoBusy) return;
        if (typeof messaging?.importMnemonic !== 'function') {
            setDemoError(t('onboarding.OnboardingDemoUnavailableError', undefined, "Demo mode isn't available in this shell."));
            return;
        }
        setDemoBusy(true);
        setDemoError(null);
        setWalletFound(false);
        try {
            // The fixed demo password, shown on the lock screen, so a demo
            // whose marker is lost can still be opened or recognised and
            // erased (flows/demoMode.js). Mnemonic generated locally per the
            // standard CreateWallet path.
            const password = DEMO_WALLET_PASSWORD;
            // Fresh per demo session, except under the store-listing
            // capture harness, which needs the address in the public
            // screenshots to be the same address on every capture
            // (flows/demoCapture.js explains why, and why the phrase it
            // returns is the published BIP39 test vector rather than
            // anything that could be mistaken for a real seed). Capture
            // mode is off unless that harness armed it, so a user still
            // gets a randomly generated throwaway wallet.
            const mnemonic = demoCaptureMnemonic()
                || generateBip39Mnemonic(128);
            // Cluster J FOLLOWUP 7: demo wallets register chains on
            // mainnet, testnet, AND regtest so the user can flip the
            // activeNetwork setting and see populated views on each.
            // No real fetches happen: Home / History both short-circuit
            // through synthesizeDemoBalances / synthesizeDemoHistory
            // when isDemoWallet returns true. If a future fetch path
            // forgets the demo guard it could leak the demo wallet's
            // addresses to real endpoints; keep the guards.
            // The demo lands on MAINNET (xchain-wallet#78): App Review is
            // sent to demo mode first, so the first address a reviewer
            // sees on Receive must be a mainnet one, not a regtest
            // `bcrt1`. The regtest and testnet chains stay registered so
            // a Developer Mode switch still finds addresses there.
            // Mainnet chains lead the list as well, because a shell that
            // drops `activeNetwork` infers the network from the first
            // chain id.
            const r = await messaging.importMnemonic({
                password,
                mnemonic,
                name: 'Demo Wallet', // i18n-ignore: persisted identifier used by demo-mode detection
                origin: 'demo',
                activeChainIds: [
                    'bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet',
                    'bitcoin-testnet', 'litecoin-testnet', 'dogecoin-testnet',
                    'bitcoin-regtest', 'litecoin-regtest', 'dogecoin-regtest',
                ],
                activeNetwork: 'mainnet',
            });
            let walletId = r?.wallet?.id || r?.walletId || r?.id;
            if (!walletId && typeof messaging.listWallets === 'function') {
                try {
                    const list = await messaging.listWallets();
                    const arr = Array.isArray(list) ? list : list?.wallets;
                    if (Array.isArray(arr) && arr.length > 0) {
                        walletId = arr[arr.length - 1]?.id || null;
                    }
                } catch { /* best-effort */ }
            }
            // Persist the password so a reload can silently re-unlock this
            // throwaway demo wallet instead of stopping on the password screen.
            if (walletId) markDemoWallet(walletId, { password });
            // Seed a few demo contacts (random names, 1-3 chains each) into the
            // address book so the Contacts screen, Send picker, and message
            // inbox show realistic contact data. Best-effort: a failure here
            // must not block entering the demo. The demo-exit wipe clears the
            // whole vault, so these don't outlive the throwaway wallet.
            if (typeof messaging.saveContact === 'function') {
                try {
                    // The demo fixtures are large and only this path needs
                    // them, so they load here rather than with the screen.
                    const { synthesizeDemoContacts } = await import('../../flows/demoFixtures.js');
                    for (const input of synthesizeDemoContacts()) {
                        await messaging.saveContact({ input });
                    }
                } catch { /* non-fatal: the demo works without seeded contacts */ }
            }
            if (typeof onDemoEntered === 'function') onDemoEntered();
        } catch (err) {
            if (isWalletExistsError(err)) {
                setWalletFound(true);
                setDemoError(t('onboarding.demo.walletExists'));
            } else {
                setDemoError(userFacingMessage(err, t('onboarding.OnboardingStartDemoError', undefined, "Couldn't start demo mode.")));
            }
        } finally {
            setDemoBusy(false);
        }
    }

    // leg 2. The vault has ONE password: `meta.kdfParams` is
    // written when the vault is created and the master key that opens
    // every record inside it comes from that password alone. In the demo
    // funnel the vault was created by the demo, so a wallet added here
    // would carry the user's chosen password on its own encryptedSeed
    // while the container around it still answered only to the demo's
    // throwaway one - and that one is deleted the moment the demo exits
    // or its 24h auto-wipe fires. The user's password is then refused
    // with a bare "Incorrect password" and only the recovery phrase can
    // get the funds back. So we do not grow a demo vault: clear the demo
    // first, then let the chosen lane create a vault keyed to the user's
    // own password. Nothing real is lost; demo balances are synthetic.
    //
    // The id is latched at mount: the teardown clears the demo flag as
    // its first act, so re-reading it every render would pull the screen
    // (and any error on it) out from under the user mid-flow. The gate
    // lifts only when `graduated` says so.
    const [demoWalletId] = useState(() => getDemoWalletId());
    const mustGraduate = !graduated && demoOwnsVaultPassword({ mode, demoWalletId });

    async function handleGraduate(intent, next) {
        if (gradBusy) return;
        setGradBusy(intent);
        setGradError(null);
        try {
            const { reloaded, remaining } = await exitDemoWallet({
                messaging,
                walletId: demoWalletId,
                intent,
            });
            if (reloaded) return;
            if (remaining === 'unknown') {
                // We could not read the vault, so we neither wiped it nor
                // know what is in it. Say so instead of waving the user
                // into a lane that may repeat the trap.
                setGradError(
                    t('onboarding.OnboardingConfirmDemoClearedError', undefined, "Couldn't confirm the demo wallet was cleared. Reload and try again."),
                );
                return;
            }
            // A real wallet is already in this vault (a device the older
            // build put in that state). Wiping would destroy it, and
            // blocking here would dead-end the user, so let the lane they
            // picked continue.
            setGraduated(true);
            if (typeof next === 'function') next();
        } catch (err) {
            setGradError(userFacingMessage(err, t('onboarding.OnboardingClearDemoError', undefined, "Couldn't clear the demo wallet.")));
        } finally {
            setGradBusy(null);
        }
    }

    const header = onBack ? (
        <PageHeader
            onBack={onBack}
            backLabel={t('onboarding.backToWallets')}
            title={titleCase(t('walletPicker.add'))}
        />
    ) : null;
    // Other first-run pages have no shell around them, so each gets the logo
    // header and a page header. The licence gate above is the headerless exception.
    const firstRunFrame = (title) => (onBack ? null : <BootHeader title={title} />);

    // First-launch + version-bump gate. The Add-Wallet shortcut (when
    // `onBack` is supplied) skips the gate ONLY when the user has
    // accepted the *current* LICENSE_VERSION; a version bump forces
    // re-acceptance through every entry path.
    if (!licenseSatisfied) {
        return (
            <Screen variant={variant} header={null}>
                <FormPage
                    label={t('onboarding.licenseAgreement')}
                    fill
                    fullWidth
                    className={styles.licenseForm}
                    errors={licenseErrors}
                    headingAs="h1"
                    title={t('onboarding.licenseAgreement')}
                    titleRef={licenseTitleRef}
                    visual={(
                        <img
                            src={branding.logoUrl()}
                            alt={branding.PRODUCT_NAME}
                            className={`${isFull ? styles.logoFull : styles.logoPopup} ${styles.licenseLogo}`}
                        />
                    )}
                >
                    <div className={styles.licenseGate}>
                        <div
                            ref={licenseScrollRef}
                            className={styles.licenseScroll}
                            onScroll={handleLicenseScroll}
                            tabIndex={0}
                            aria-label={t('onboarding.licenseTerms')}
                        >
                            {LICENSE_SUMMARY.map((p, i) => (
                                <p
                                    key={i}
                                    className={p.critical ? styles.licenseParagraphCritical : styles.licenseParagraph}
                                >
                                    {p.text}
                                </p>
                            ))}
                        </div>
                        <div className={styles.licenseControls}>
                            <Checkbox
                                id={licenseAckId}
                                className={styles.licenseAck}
                                label={scrolledToEnd
                                    ? t('onboarding.iHaveReadAndAgree')
                                    : t('onboarding.scrollToTheEndTo')}
                                help={t('onboarding.licenseAckHelp')}
                                checked={licenseAck}
                                disabled={!scrolledToEnd}
                                error={licenseErrors.errorFor(licenseAckId)}
                                onChange={(e) => {
                                    setLicenseAck(e.target.checked);
                                    licenseErrors.clear(licenseAckId);
                                }}
                            />
                            <div className={styles.licenseActions}>
                                {licenseDisabledReason ? (
                                    <span id="license-accept-disabled-reason" className="sr-only">
                                        {licenseDisabledReason}
                                    </span>
                                ) : null}
                                <Button
                                    variant="success"
                                    onClick={handleAcceptLicense}
                                    aria-describedby={licenseDisabledReason
                                        ? 'license-accept-disabled-reason'
                                        : undefined}
                                    icon={<Icon.CheckIcon />}
                                >
                                    {t('onboarding.acceptAndContinue')}
                                </Button>
                            </div>
                        </div>
                    </div>
                </FormPage>
            </Screen>
        );
    }

    if (mustGraduate) {
        return (
            <Screen variant={variant} header={header ?? firstRunFrame(t('onboarding.leaveTheDemo'))}>
                <FormPage
                    label={t('onboarding.leaveTheDemo')}
                    title={t('onboarding.leaveTheDemoFirst')}
                    headingAs="h2"
                    visual={(
                        <img
                            src={branding.logoUrl()}
                            alt={branding.PRODUCT_NAME}
                            className={isFull ? styles.logoFull : styles.logoPopup}
                        />
                    )}
                    status={gradError ? (
                        <StatusMessage variant="error" className={styles.demoError}>{gradError}</StatusMessage>
                    ) : null}
                    actions={(
                        <>
                            <Button
                                variant="success"
                                block
                                onClick={() => handleGraduate('create', onCreate)}
                                loading={gradBusy === 'create'}
                                disabled={!!gradBusy || !onCreate}
                                icon={<Icon.PlusIcon />}
                            >
                                {t('onboarding.clearDemoCreateNewWallet')}
                            </Button>
                            <Button
                                variant="primary"
                                block
                                onClick={() => handleGraduate('import', onImport)}
                                loading={gradBusy === 'import'}
                                disabled={!!gradBusy || !onImport}
                                icon={<Icon.KeyIcon />}
                            >
                                {t('onboarding.clearDemoImportWallet')}
                            </Button>
                            {onBack ? (
                                <Button
                                    variant="ghost"
                                    block
                                    icon={<Icon.BackIcon />}
                                    onClick={onBack}
                                    disabled={!!gradBusy}
                                >
                                    {t('onboarding.keepExploringTheDemo')}
                                </Button>
                            ) : null}
                        </>
                    )}
                    stackedActions
                >
                    <div className={styles.demoGraduateNotice}>
                        <p>
                            {t('onboarding.theDemoUsesATemporary')}
                        </p>
                        <p>
                            {t('onboarding.clearTheDemoBeforeYou')}
                        </p>
                        <p>
                            {t('onboarding.demoBalancesAndActivityAre')}
                        </p>
                    </div>
                </FormPage>
            </Screen>
        );
    }

    // §25.2 / FOLLOWUP 3: first-time explainer carousel. Only on the
    // fresh-install path (no `onBack`), only until it has been seen once.
    // A returning user reaching Onboarding via the unlocked-vault
    // Add-Wallet shortcut has clearly used the wallet before and skips it.
    const showExplainer = !onBack && !explainerSeenAt;
    if (showExplainer) {
        return (
            <Screen variant={variant} header={null} bodyClassName={styles.wideCentre}>
                <FormPage
                    as="div"
                    label={t('onboarding.carousel.steps')}
                    className={styles.carouselForm}
                >
                    <OnboardingCarousel
                        frames={EXPLAINER_FRAMES}
                        variant={variant}
                        onDone={handleExplainerDone}
                    />
                </FormPage>
            </Screen>
        );
    }

    return (
        // The first-run page has no app header and no page header: the logo,
        // tagline and buttons are one group centred in the page. The hidden
        // product title preserves the page heading for assistive technology.
        <Screen
            variant={variant}
            header={header}
            bodyClassName={header ? undefined : styles.wideCentre}
        >
            <FormPage
                label={t('onboarding.walletSetup')}
                className={header ? undefined : styles.welcomeForm}
                visual={header ? undefined : (
                    <div className={styles.welcomeHeader} data-onboarding-welcome-header="">
                        <img
                            src={branding.logoUrl()}
                            alt=""
                            className={styles.welcomeLogo}
                            data-onboarding-welcome-logo=""
                        />
                        <h1 className="sr-only">{branding.PRODUCT_NAME}</h1>
                        <p className={styles.welcomeTagline}>{t('onboarding.welcomeTagline')}</p>
                    </div>
                )}
                status={demoError ? (
                    <StatusMessage
                        variant="error"
                        className={styles.demoError}
                        recovery={walletFound ? {
                            label: t('onboarding.demo.unlock'),
                            onAction: onWalletFound ?? (() => globalThis.location?.reload()),
                        } : undefined}
                    >
                        {demoError}
                    </StatusMessage>
                ) : null}
                actions={(
                    <>
                        <Button
                            variant="success"
                            block
                            onClick={onCreate}
                            disabled={!onCreate}
                            icon={<Icon.PlusIcon />}
                        >
                            {t('onboarding.createNewWallet')}
                        </Button>
                        <Button
                            variant="primary"
                            block
                            onClick={onImport}
                            disabled={!onImport}
                            icon={<Icon.KeyIcon />}
                        >
                            {t('importWallet.title')}
                        </Button>
                        {/*
                          The third equal choice. The two-phone pairing that
                          used to sit here lives in Settings, Advanced.
                        */}
                        {hardwareReady && onConnectHardware ? (
                            <Button
                                variant="primary"
                                className={styles.hardwareButton}
                                block
                                onClick={onConnectHardware}
                                icon={<HardwareWalletGlyph />}
                            >
                                {t('onboarding.connectHardwareWallet')}
                            </Button>
                        ) : null}
                        {onDemoEntered ? (
                            <Button
                                variant="danger"
                                block
                                onClick={handleEnterDemo}
                                loading={demoBusy}
                                disabled={demoBusy}
                                icon={<Icon.PlayIcon />}
                            >
                                {demoBusy ? t('onboarding.settingUpDemo') : t('onboarding.tryInDemoMode')}
                            </Button>
                        ) : null}
                    </>
                )}
                choiceActions
                stackedActions
            />
        </Screen>
    );
}
