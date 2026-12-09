import '../../i18n/locales/en/screens/g16Boot.js';
import { t } from '../../i18n/index.js';
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useSyncExternalStore } from 'react';

const KNOWN_ROUTES = new Set([
    'home', 'send', 'send-picker', 'receive', 'scan',
    'wizard', 'actions', 'my-tokens', 'manage-token', 'token-detail',
    'market-activity', 'issue', 'mint', 'destroy', 'sweep', 'lock',
    'mint-settings', 'callback-settings', 'execute-callback', 'access-lists',
    'bridge-settings', 'bridge-move', 'pause-token', 'lock-address',
    'description', 'transfer', 'broadcast', 'oracle', 'dispenser',
    'dispensers-list', 'dispenser-detail', 'dispenser-explorer', 'dividend',
    'airdrop', 'advanced', 'migrate-bip39', 'pair-signer', 'pair-partner',
    'markets', 'markets-picker', 'market', 'create-order', 'my-orders', 'order-detail',
    'edit-order', 'cancel-order', 'my-swaps', 'swap-detail', 'edit-swap', 'cancel-swap', 'coinpay', 'obligations', 'swap', 'sell-name', 'messaging',
    'compose-message', 'contacts', 'lists', 'list-detail', 'list-create',
    'list-fork', 'list-share', 'list-transfer', 'list-rename', 'list-look',
    'contracts-list', 'contract-detail', 'contract-stake',
    'contract-deploy', 'contract-execute', 'contract-deposit',
    'contract-withdraw', 'controller-bind', 'controller-unbind', 'staking-dashboard',
    'stake-detail', 'stake-new', 'stake-form', 'staking-unstake',
    'staking-claim', 'staking-delegate', 'staking-revoke',
    'history', 'action-detail', 'link-form',
    'attach-content', 'gated-publish', 'publish-file', 'project-roster',
    'parallel-compose', 'batch-compose', 'cross-chain-swap',
    'cross-chain-order', 'multisig-create', 'multisig-share', // no cross-chain templates route
    'multisig-sign', 'cosigner-accounts', 'cosigner-provision',
    'cosigner-detail', 'addresses', 'address-preferences', 'view-private-key',
    'add-wallet', 'add-account', 'wallet-picker', 'account-picker',
    'account-details', 'wallet-details', 'wallet-rename', 'account-rename', 'sign-message',
    'verify-signature', 'sign-psbt', 'settings', 'connected-sites', 'alerts',
    'menu', 'bet-markets', 'bet-market-detail', 'bet-oracle-record',
    'bet-create', 'governance-polls',
    'governance-create-poll', 'governance-poll-detail',
    'governance-delegate', 'governance-delegations', 'governance-clear-delegation',
]);

// Routes whose page heading differs from the words of the route id read as
// that heading, so the window title names the page the user is looking at.
// Every other route reads as its id in sentence case, the way headings do.
function routeLabels() {
    return {
    alerts: t("alerts.notificationsTitle", {}, "Notifications"),
    // The picker's heading is "Asset" (G60); the window title follows it.
    'send-picker': t("home.wide.allocation.asset", {}, "Asset"),
    // Every label below is Title Case, matching its page heading.
    actions: t("screen.useDocumentTitle.actions", {}, "All Actions"),
    lock: t("screen.useDocumentTitle.lock", {}, "Lock Token"),
    description: t("screen.useDocumentTitle.updateDescription", {}, "Update Description"),
    transfer: t("screen.useDocumentTitle.transfer", {}, "Transfer Ownership"),
    'markets-picker': t("shell.markets.selectAsset", {}, "Choose Asset"), // matches the page title
    // The one List form, opened on an action: the title is that action's heading.
    'list-rename': t("screen.useDocumentTitle.listFork", {}, "Edit List"),
    'list-fork': t("screen.useDocumentTitle.listFork", {}, "Edit List"),
    'list-look': t("screen.useDocumentTitle.listLook", {}, "Edit Look"),
    'list-share': t("screen.useDocumentTitle.listShare", {}, "Share List"),
    'list-transfer': t("screen.useDocumentTitle.listTransfer", {}, "Transfer List"),
    'contract-deploy': t("screen.useDocumentTitle.contractDeploy", {}, "Publish Contract"),
    'stake-new': t("screen.useDocumentTitle.stakeNew", {}, "New Stake"),
    'link-form': t("screen.useDocumentTitle.linkForm", {}, "Link Actions"),
    'parallel-compose': t("screen.useDocumentTitle.parallelCompose", {}, "Action Queue"),
    'batch-compose': t("screen.actionDisplayLabel.BATCH", {}, "Batch"),
    'multisig-create': t("screen.useDocumentTitle.multisigCreate", {}, "Create Multisig"),
    'multisig-share': t("screen.useDocumentTitle.multisigShare", {}, "Share Wallet as Cosigner"),
    'pair-signer': t("screen.useDocumentTitle.pairSigner", {}, "Pair Hardware Wallet"),
    // The two-phone pairing, opened from Settings, Advanced.
    'pair-partner': t("screen.useDocumentTitle.pairPartner", {}, "Use Another Phone as a Signer"),
    'compose-message': t("screen.useDocumentTitle.composeMessage", {}, "New Message"),
    markets: t("screen.useDocumentTitle.markets", {}, "Decentralized Exchange"),
    market: t("screen.useDocumentTitle.market", {}, "Marketplace"),
    'market-activity': t("screen.useDocumentTitle.market", {}, "Marketplace"),
    'dispensers-list': t("screen.useDocumentTitle.dispensersList", {}, "Dispensers"),
    lists: t("screen.useDocumentTitle.lists", {}, "My Lists"),
    obligations: t("screen.useDocumentTitle.obligations", {}, "Payments Due"),
    'contracts-list': t("screen.useDocumentTitle.contractsList", {}, "Contracts"),
    'staking-dashboard': t("screen.useDocumentTitle.stakingDashboard", {}, "Staking"),
    'governance-polls': t("screen.useDocumentTitle.governancePolls", {}, "Governance Polls"),
    'governance-delegations': t("screen.useDocumentTitle.governanceDelegations", {}, "My Delegations"),
    'governance-clear-delegation': t("screen.useDocumentTitle.governanceClearDelegation", {}, "Clear Vote Delegation"),
    'bet-markets': t("components.leftNav.bettingMarkets", {}, "Prediction markets"),
    // The window title names the page header's title (U25).
    wizard: t("screen.useDocumentTitle.issue", {}, "Issue Token"),
    issue: t("screen.useDocumentTitle.issue", {}, "Issue Token"),
    sweep: t("screen.useDocumentTitle.sweep", {}, "Sweep Address"),
    oracle: t("screen.useDocumentTitle.oracle", {}, "My Oracle"),
    dispenser: t("screen.useDocumentTitle.dispenser", {}, "Create Dispenser"),
    dividend: t("screen.useDocumentTitle.dividend", {}, "Pay Dividend"),
    airdrop: t("screen.useDocumentTitle.airdrop", {}, "Airdrop Tokens"),
    'list-create': t("screen.useDocumentTitle.listCreate", {}, "Create List"),
    'controller-bind': t("screen.useDocumentTitle.controllerBind", {}, "Bind Controller"),
    'controller-unbind': t("screen.useDocumentTitle.controllerUnbind", {}, "Unbind Controller"),
    'bridge-move': t("screen.useDocumentTitle.bridgeMove", {}, "Move Across Networks"),
    advanced: t("screen.useDocumentTitle.advanced", {}, "Advanced Action"),
    swap: t("screen.useDocumentTitle.swap", {}, "Swap Tokens"),
    coinpay: t("screen.useDocumentTitle.coinpay", {}, "Pay for Matched Order"),
    'cross-chain-swap': t("screen.useDocumentTitle.crossChainSwap", {}, "Cross-Chain Swap"),
    'cross-chain-order': t("screen.useDocumentTitle.crossChainOrder", {}, "Cross-Chain Order"),
    'wallet-picker': t("screen.useDocumentTitle.walletPicker", {}, "My Wallets"),
    'account-picker': t("screen.useDocumentTitle.accountPicker", {}, "My Accounts"),
    'migrate-bip39': t("screen.useDocumentTitle.migrateBip39", {}, "Upgrade Wallet"),
    'sign-psbt': t("screen.useDocumentTitle.signPsbt", {}, "Sign Transaction"),
    'multisig-sign': t("screen.useDocumentTitle.multisigSign", {}, "Multisig Sessions"),
    'cosigner-accounts': t("screen.useDocumentTitle.cosignerAccounts", {}, "Agent Accounts"),
    'cosigner-provision': t("screen.useDocumentTitle.cosignerProvision", {}, "New Agent Account"),
    'cosigner-detail': t("screen.useDocumentTitle.cosignerDetail", {}, "Agent Account"),
    'swap-detail': t("screen.useDocumentTitle.swapDetail", {}, "Swap Details"),
    // The one asset page names its coin or token (below); until it does, "Token".
    'token-detail': t("screen.useDocumentTitle.manageToken", {}, "Token"),
    'manage-token': t("screen.useDocumentTitle.manageToken", {}, "Token"),
    };
}

function onboardingLabels() {
    return {
        welcome: t("screen.useDocumentTitle.welcome", {}, "Welcome"),
        create: t("screen.useDocumentTitle.create", {}, "Create Wallet"),
        import: t("importWallet.title", {}, "Import Wallet"),
        'import-freewallet': t("screen.useDocumentTitle.importFreewallet", {}, "Import FreeWallet"),
        'pair-partner': t("screen.useDocumentTitle.pairPartner", {}, "Use Another Phone as a Signer"),
    };
}

// Title case: short articles, conjunctions and prepositions stay lowercase
// after the first word.
const SMALL_WORDS = new Set(['a', 'an', 'the', 'and', 'or', 'to', 'of', 'for', 'in', 'on', 'at', 'by']);

function labelForRoute(route) {
    if (!KNOWN_ROUTES.has(route)) return null;
    const label = routeLabels()[route];
    if (label) return label;
    return route.split('-')
        .map((word, index) => (index > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
        .join(' ');
}

// A screen with sub-screens of its own (Settings) names the one it is showing
// here, so the window reads as the heading on screen. Only the view that owns
// the sub-screens uses it. The asset page uses it the same way to name the
// coin or token it shows.
const SECTIONED_VIEWS = new Set([
    'settings', 'token-detail', 'manage-token',
    // The one Staking form names the action its Action field shows.
    'stake-form', 'staking-unstake', 'staking-claim', 'staking-delegate', 'staking-revoke', 'contract-stake',
]);
const MAX_SECTION_LENGTH = 60;
let activeSection = null;
const sectionListeners = new Set();

function setActiveSection(label) {
    if (label === activeSection) return;
    activeSection = label;
    sectionListeners.forEach((listener) => listener());
}

function subscribeToSection(listener) {
    sectionListeners.add(listener);
    return () => { sectionListeners.delete(listener); };
}

const readActiveSection = () => activeSection;

/**
 * Names the sub-screen a view is showing for as long as it is mounted.
 *
 * @param {string | null | undefined} label  the heading the sub-screen shows
 */
export function useDocumentTitleSection(label) {
    useEffect(() => {
        if (typeof label !== 'string' || !label.trim()) return undefined;
        setActiveSection(label.trim().slice(0, MAX_SECTION_LENGTH));
        return () => setActiveSection(null);
    }, [label]);
}

export function documentTitleFor({ statusState, onboardingStep, unlockedView, section = null }) {
    const appTitle = t('components.leftNav.xchainWallet', {}, 'XChain Wallet');
    let label = null;
    if (statusState === 'locked') label = t('onboarding.demo.unlock', {}, 'Unlock');
    // An onboarding screen with steps of its own names the one it is showing.
    if (statusState === 'no-wallet') {
        label = typeof section === 'string' && section
            ? section
            : onboardingLabels()[onboardingStep] || t('screen.useDocumentTitle.welcome', {}, 'Welcome');
    }
    if (statusState === 'error') label = t('screen.useDocumentTitle.error', {}, 'Error');
    if (statusState === 'unlocked') {
        label = SECTIONED_VIEWS.has(unlockedView) && typeof section === 'string' && section
            ? section
            : labelForRoute(unlockedView);
    }
    return label
        ? t('screen.useDocumentTitle.titleWithLabel', { app: appTitle, label }, '{app} - {label}')
        : appTitle;
}

export function useDocumentTitle({ statusState, onboardingStep, unlockedView, enabled = true }) {
    const section = useSyncExternalStore(subscribeToSection, readActiveSection, readActiveSection);
    const title = enabled
        ? documentTitleFor({ statusState, onboardingStep, unlockedView, section })
        : null;
    // Ownership spans the whole time the hook is enabled: the host title is
    // read once before the first write and put back only when ownership ends,
    // so a route or sub-screen change never shows the host title in between.
    useEffect(() => {
        if (!enabled || typeof document === 'undefined') return undefined;
        const previousTitle = document.title;
        return () => { document.title = previousTitle; };
    }, [enabled]);
    useEffect(() => {
        if (title === null || typeof document === 'undefined') return;
        if (document.title !== title) document.title = title;
    }, [title]);
}
