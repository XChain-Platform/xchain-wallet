// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The single source of the Actions menu.
//
// This list used to exist three times, once inside each shell's App.jsx
// (web, desktop, extension popup). Nothing kept the copies in step, so the
// labels held but eleven descriptions had drifted apart: the same button
// described a dividend as "split proportionally by how much they hold" in
// one shell and "pro rata" in another, and told desktop users about
// "WebHID + Trezor Connect" while web users got a plain sentence. The
// drift was invisible because no one reads three shells side by side.
//
// Two things follow from having one list, and both are deliberate:
//
//   1. THE COPY IS THE WEB SHELL'S. Where the three had drifted, the web
//      wording won: it is the plainest of the three and the one written
//      against the audience rule (say what the button does, not which
//      transport it uses). Jargon-bearing variants were dropped, not
//      merged.
//
//   2. AN ENTRY WITH NO HANDLER DOES NOT RENDER. Only the web shell used
//      to filter; desktop and the popup rendered every row and passed
//      `onSelect: undefined` for the capability-gated ones, so a wallet
//      with no Bitcoin address showed three multisig/agent-account
//      buttons that did nothing at all when tapped. ActionsMenu wires
//      `onClick={e.onSelect}`, so an undefined handler is not a disabled
//      button, it is a live button with no effect. Filtering here fixes
//      that for all three shells at once, and it is the right resolution
//      rather than greying the rows out: for a store build, a greyed-out
//      DEX raises exactly the question a working one would.
//
// A shell surfaces an entry by passing its handler and hides it by passing
// nothing. That is the whole contract: no shell-name branching, and no
// second place where the menu's contents are decided.

import { t } from '../i18n/index.js';
import '../i18n/locales/en/actionsMenu.js';
import '../i18n/locales/en/home.js';
import '../i18n/locales/en/issue.js';
import '../i18n/locales/en/market.js';
import '../i18n/locales/en/palette.js';
import '../i18n/locales/en/routes.js';
import '../i18n/locales/en/screens/g07.js';
import '../i18n/locales/en/screens/g09.js';
import '../i18n/locales/en/screens/g13.js';
import '../i18n/locales/en/screens/g14.js';
import '../i18n/locales/en/walletMenu.js';
import { BETTING_ACTION_ENTRIES, BETTING_ACTION_ENTRY_IDS } from './bettingSurface.js';

/**
 * @typedef {Object} ActionEntryDef
 * @property {string} id            Stable entry id, also the ActionsMenu key.
 * @property {string} handler       Name of the handler prop that arms it.
 * @property {string} labelKey      Translation key for the button label.
 * @property {string} descriptionKey Translation key for the explanation.
 */

/**
 * Canonical entries, in the order the menu renders them.
 *
 * @type {readonly ActionEntryDef[]}
 */
export const ACTION_ENTRY_DEFS = Object.freeze([
    {
        id: 'issue',
        handler: 'onIssue',
        labelKey: 'actionsMenu.issueLabel',
        descriptionKey: 'actionsMenu.issueDescription',
    },
    {
        id: 'mint',
        handler: 'onMint',
        labelKey: 'routes.manageToken.mint',
        descriptionKey: 'actionsMenu.mintDescription',
    },
    {
        id: 'destroy',
        handler: 'onDestroy',
        labelKey: 'routes.manageToken.destroy',
        descriptionKey: 'actionsMenu.destroyDescription',
    },
    {
        id: 'sweep',
        handler: 'onSweep',
        labelKey: 'palette.createSweep.title',
        descriptionKey: 'actionsMenu.sweepDescription',
    },
    {
        id: 'lock',
        handler: 'onLock',
        labelKey: 'screen.SleepForm.lock',
        descriptionKey: 'actionsMenu.lockDescription',
    },
    {
        id: 'description',
        handler: 'onUpdateDescription',
        labelKey: 'screen.TokenAdminForm.updateDescription',
        descriptionKey: 'actionsMenu.descriptionDescription',
    },
    {
        id: 'transfer',
        handler: 'onTransferOwnership',
        labelKey: 'issue.section.ownership',
        descriptionKey: 'actionsMenu.transferDescription',
    },
    {
        id: 'broadcast',
        handler: 'onBroadcast',
        labelKey: 'routes.manageToken.broadcast',
        descriptionKey: 'actionsMenu.broadcastDescription',
    },
    {
        id: 'oracle',
        handler: 'onPublishOraclePrice',
        labelKey: 'walletMenu.row.myOracle',
        descriptionKey: 'actionsMenu.oracleDescription',
    },
    {
        id: 'dispenser',
        handler: 'onCreateDispenser',
        labelKey: 'walletMenu.row.createDispenser',
        descriptionKey: 'actionsMenu.dispenserDescription',
    },
    {
        id: 'dispensers-list',
        handler: 'onMyDispensers',
        labelKey: 'actionsMenu.myDispensers',
        descriptionKey: 'actionsMenu.dispensersListDescription',
    },
    {
        id: 'dispenser-explorer',
        handler: 'onBrowseDispensers',
        labelKey: 'walletMenu.row.browseDispensers',
        descriptionKey: 'actionsMenu.dispenserExplorerDescription',
    },
    {
        id: 'dividend',
        handler: 'onPayDividend',
        labelKey: 'screen.DividendForm.payDividend',
        descriptionKey: 'actionsMenu.dividendDescription',
    },
    {
        id: 'airdrop',
        handler: 'onAirdrop',
        labelKey: 'actionsMenu.airdropLabel',
        descriptionKey: 'actionsMenu.airdropDescription',
    },
    {
        id: 'coinpay',
        handler: 'onPayCoinpay',
        labelKey: 'actionsMenu.coinpayLabel',
        descriptionKey: 'actionsMenu.coinpayDescription',
    },
    {
        id: 'swap',
        handler: 'onSwap',
        labelKey: 'walletMenu.row.swapTokens',
        descriptionKey: 'actionsMenu.swapDescription',
    },
    {
        id: 'create-order',
        handler: 'onCreateOrder',
        labelKey: 'walletMenu.row.createOrder',
        descriptionKey: 'actionsMenu.createOrderDescription',
    },
    {
        id: 'my-orders',
        handler: 'onMyOrders',
        labelKey: 'walletMenu.row.myOrders',
        descriptionKey: 'actionsMenu.myOrdersDescription',
    },
    {
        id: 'my-swaps',
        handler: 'onMySwaps',
        labelKey: 'walletMenu.row.mySwaps',
        descriptionKey: 'actionsMenu.mySwapsDescription',
    },
    {
        id: 'publish-file',
        handler: 'onPublishFile',
        labelKey: 'walletMenu.row.publishFile',
        descriptionKey: 'actionsMenu.publishFileDescription',
    },
    {
        id: 'link',
        handler: 'onLink',
        labelKey: 'actionsMenu.linkLabel',
        descriptionKey: 'actionsMenu.linkDescription',
    },
    {
        id: 'batch',
        handler: 'onBatch',
        labelKey: 'walletMenu.row.batch',
        descriptionKey: 'actionsMenu.batchDescription',
    },
    {
        id: 'cross-chain-swap',
        handler: 'onCrossChainSwap',
        labelKey: 'walletMenu.row.crossChainSwap',
        descriptionKey: 'actionsMenu.crossChainSwapDescription',
    },
    {
        id: 'cross-chain-order',
        handler: 'onCrossChainOrder',
        labelKey: 'walletMenu.row.crossChainOrder',
        descriptionKey: 'actionsMenu.crossChainOrderDescription',
    },
    // The two XBRIDGE surfaces (ISSUE v7 settings, and the move itself).
    // Defined once here, not per shell, so the description cannot drift between
    // copies; seated beside the other cross-chain rows, where users look.
    {
        id: 'bridge-move',
        handler: 'onBridgeMove',
        labelKey: 'walletMenu.row.moveAcrossChains',
        descriptionKey: 'actionsMenu.bridgeMoveDescription',
    },
    {
        id: 'bridge-settings',
        handler: 'onBridgeSettings',
        labelKey: 'palette.createBridgeSettings.title',
        descriptionKey: 'actionsMenu.bridgeSettingsDescription',
    },
    {
        id: 'multisig-create',
        handler: 'onMultisigCreate',
        labelKey: 'screen.MultisigCreate.labelCreateMultisig',
        descriptionKey: 'actionsMenu.multisigCreateDescription',
    },
    {
        id: 'multisig-sign',
        handler: 'onMultisigSign',
        labelKey: 'walletMenu.row.multisigSigning',
        descriptionKey: 'actionsMenu.multisigSignDescription',
    },
    {
        id: 'governance-polls',
        handler: 'onVoteGovernance',
        labelKey: 'walletMenu.group.governance',
        descriptionKey: 'actionsMenu.governancePollsDescription',
    },
    // The betting surface's row (bettingSurface.js); none when it is hidden.
    ...BETTING_ACTION_ENTRIES,
    {
        id: 'cosigner-accounts',
        handler: 'onCoSignerAccounts',
        labelKey: 'palette.navCoSignerAccounts.title',
        descriptionKey: 'actionsMenu.cosignerAccountsDescription',
    },
    {
        id: 'contacts',
        handler: 'onContacts',
        labelKey: 'walletMenu.row.contacts',
        descriptionKey: 'actionsMenu.contactsDescription',
    },
    {
        id: 'sign-message',
        handler: 'onSignMessage',
        labelKey: 'walletMenu.row.signMessage',
        descriptionKey: 'actionsMenu.signMessageDescription',
    },
    {
        id: 'verify-signature',
        handler: 'onVerifySignature',
        labelKey: 'walletMenu.row.verifySignature',
        descriptionKey: 'actionsMenu.verifySignatureDescription',
    },
    {
        id: 'sign-psbt',
        handler: 'onSignPsbt',
        labelKey: 'walletMenu.row.signTransaction',
        descriptionKey: 'actionsMenu.signPsbtDescription',
    },
    {
        id: 'lock-address',
        handler: 'onLockAddress',
        labelKey: 'actionsMenu.lockAddressLabel',
        descriptionKey: 'actionsMenu.lockAddressDescription',
    },
    {
        id: 'pair-signer',
        handler: 'onPairSigner',
        labelKey: 'actionsMenu.pairSignerLabel',
        descriptionKey: 'actionsMenu.pairSignerDescription',
    },
]);

/**
 * Stable sections for the full-page action catalogue. Each entry belongs to
 * exactly one section, and the array order is the visual and reading order.
 */
export const ACTION_GROUPS = Object.freeze([
    {
        id: 'tokens',
        labelKey: 'home.tabs.tokens',
        entryIds: Object.freeze([
            'issue', 'mint', 'destroy', 'sweep', 'lock', 'description',
            'transfer', 'broadcast', 'oracle', 'dispenser', 'dispensers-list',
            'dispenser-explorer', 'dividend', 'airdrop',
        ]),
    },
    {
        id: 'markets',
        labelKey: 'market.listRegion',
        entryIds: Object.freeze([
            'coinpay', 'swap', 'create-order', 'my-orders', 'my-swaps',
        ]),
    },
    {
        id: 'workflows',
        labelKey: 'actionsMenu.groupWorkflows',
        entryIds: Object.freeze([
            'publish-file', 'link', 'batch', 'cross-chain-swap',
            'cross-chain-order', 'bridge-move',
            'bridge-settings',
        ]),
    },
    {
        id: 'shared-control',
        labelKey: 'actionsMenu.groupSharedControl',
        entryIds: Object.freeze([
            'multisig-create', 'multisig-sign', 'governance-polls',
            ...BETTING_ACTION_ENTRY_IDS, 'cosigner-accounts',
        ]),
    },
    {
        id: 'wallet-tools',
        labelKey: 'actionsMenu.groupWalletTools',
        entryIds: Object.freeze([
            'contacts', 'sign-message', 'verify-signature', 'sign-psbt',
            'lock-address', 'pair-signer',
        ]),
    },
]);

// The one line whose wording is a capability statement rather than copy.
//
// Trezor is genuinely absent from the MV3 extension (no factory is
// imported and PairSignerForm gets pairTrezor={null}), so the popup must
// not offer it. This is keyed on the capability, not on the shell name:
// a fourth shell that cannot pair a Trezor gets the right sentence by
// saying so, without this module learning its name.
//
// Default FALSE, matching shellCapabilities.js: a shell opts IN to a
// power it has. A default of true would silently promise Trezor support
// to the next host that forgets to declare itself.
/**
 * Build the Actions menu entries for a shell.
 *
 * @param {Record<string, (() => void) | undefined>} handlers
 *   Handler per entry, keyed by the `handler` name in ACTION_ENTRY_DEFS.
 *   Omit one (or pass undefined) to hide that entry: that is how a
 *   compiled-out surface and a capability the wallet lacks both stay off
 *   the menu instead of rendering a button that does nothing.
 * @param {{ pairsTrezor?: boolean }} [capabilities]
 *   What this host can do, where a capability changes the copy.
 * @returns {{ id: string, label: string, description: string, group: string, groupLabel: string, onSelect: () => void }[]}
 */
export function buildActionEntries(handlers = {}, capabilities = {}) {
    const { pairsTrezor = false } = capabilities;
    const definitions = new Map(ACTION_ENTRY_DEFS.map((def) => [def.id, def]));
    return ACTION_GROUPS
        .flatMap((group) => group.entryIds.map((id) => ({
            def: definitions.get(id),
            group,
        })))
        .filter(({ def }) => def)
        .map(({ def, group }) => ({
            id: def.id,
            label: t(def.labelKey),
            description: def.id === 'pair-signer' && !pairsTrezor
                ? t(
                    'actionsMenu.pairSignerLedgerOnly',
                    undefined,
                    'Add a Ledger to this wallet. Trezor pairing is available in the XChain web and desktop wallets.',
                )
                : t(def.descriptionKey),
            group: group.id,
            groupLabel: t(group.labelKey),
            onSelect: handlers[def.handler],
        }))
        .filter((e) => typeof e.onSelect === 'function');
}
