// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// English copy for the `actionsMenu.*` keys. Every module that renders one of
// these keys imports this file, so the copy arrives with that module's
// chunk and is registered before the module renders.

import { addEnglish } from '../../store.js';

const messages = {
    'actionsMenu.airdropDescription': 'Distribute a token to a pasted or uploaded list of addresses.',
    'actionsMenu.airdropLabel': 'Airdrop tokens',
    'actionsMenu.batchDescription': 'Bundle several actions on one chain into a single transaction. Not all-or-nothing: each action confirms or fails on its own. Issue one new token plus as many of its subtokens as you like, mint each token at most once, and add at most one contract deploy, up to 250 actions; no nested batches.',
    'actionsMenu.betMarketsDescription': 'Browse prediction markets, buy and track positions, or run a market of your own as its oracle.',
    'actionsMenu.bridgeMoveDescription': "Move a token to another chain. The credit on the far chain can't be undone or redirected.",
    'actionsMenu.bridgeSettingsDescription': 'Open a token you issued to the bridge, raise the confirmation depth it needs, or freeze both forever.',
    'actionsMenu.broadcastDescription': 'Publish text, oracle value, or feed reference on-chain.',
    'actionsMenu.coinpayDescription': 'Finish a matched order by paying the coin side.',
    'actionsMenu.coinpayLabel': 'Pay for a matched order',
    'actionsMenu.contactsDescription': 'Local address book: label counterparties, quick-compose to saved recipients.',
    'actionsMenu.cosignerAccountsDescription': 'Share a 2-of-2 address with an automated agent. This wallet co-signs each request that fits the policy you set. Bitcoin only at launch.',
    'actionsMenu.createOrderDescription': 'Place an order to trade at the price you set or better, token for token or token for coin (such as BTC), with an optional expiry and allow/block lists.',
    'actionsMenu.crossChainOrderDescription': "Place a limit order that gives a token on one chain and gets a token on another. It waits on the network's order book and fills automatically, possibly in parts.",
    'actionsMenu.crossChainSwapDescription': 'Open a swap that gives a token on one chain and gets a token on another. Both sides settle together (all-or-nothing) when a counterparty fills the offer.',
    'actionsMenu.descriptionDescription': "Change a token's on-chain description.",
    'actionsMenu.destroyDescription': 'Burn part of your balance. This is irreversible.',
    'actionsMenu.dispenserDescription': 'Open a vending machine that sells your token for coin or fiat.',
    'actionsMenu.dispenserExplorerDescription': 'Search for open dispensers by token or address.',
    'actionsMenu.dispensersListDescription': 'Manage dispensers you have opened: view and cancel.',
    'actionsMenu.dividendDescription': 'Pay a dividend to all holders of a token, split proportionally by how much they hold.',
    'actionsMenu.governancePollsDescription': 'Create and vote on token-weighted polls, and delegate your voting weight.',
    'actionsMenu.groupSharedControl': 'Communities and shared wallets',
    'actionsMenu.groupWalletTools': 'Wallet tools',
    'actionsMenu.groupWorkflows': 'Publishing and multi-chain',
    'actionsMenu.issueDescription': 'Choose a template for a new token, including full custom settings.',
    'actionsMenu.issueLabel': 'Issue token',
    'actionsMenu.linkDescription': 'Connect two existing actions on different chains so History shows them as linked.',
    'actionsMenu.linkLabel': 'Link cross-chain actions',
    'actionsMenu.lockAddressDescription': 'Safety freeze: block all actions from this address until a chosen block. One-way until it unlocks.',
    'actionsMenu.lockAddressLabel': 'Lock this address',
    'actionsMenu.lockDescription': 'Permanently lock one or more settings on a token you own (supply, minting, description, and more).',
    'actionsMenu.mintDescription': 'Mint additional supply of a token you own.',
    'actionsMenu.more': 'More actions',
    'actionsMenu.multisigCreateDescription': 'Set up a shared wallet that requires multiple people to approve each payment. Bitcoin only at launch.',
    'actionsMenu.multisigSignDescription': 'Collect approvals for a shared-wallet payment. Add your signature to complete or advance the signing round.',
    'actionsMenu.myDispensers': 'My dispensers',
    'actionsMenu.myOrdersDescription': 'View, edit, and cancel your open orders across every pair.',
    'actionsMenu.mySwapsDescription': 'View, edit, and cancel your open swaps across every pair.',
    'actionsMenu.oracleDescription': 'Publish what your token is worth in a currency so dispensers can sell at that rate.',
    'actionsMenu.pairSignerDescription': 'Add a Trezor or Ledger to this wallet.',
    'actionsMenu.pairSignerLabel': 'Pair hardware wallet',
    'actionsMenu.pairSignerLedgerOnly': 'Add a Ledger to this wallet. Trezor pairing is available in the XChain web and desktop wallets.',
    'actionsMenu.publishFileDescription': 'Store a file on the chain: public, or encrypted so only holders of your token can open it.',
    'actionsMenu.signMessageDescription': 'Sign an arbitrary message with one of your addresses to prove ownership.',
    'actionsMenu.signPsbtDescription': 'Paste an unsigned transaction and sign it with one of your keys.',
    'actionsMenu.swapDescription': 'All-or-nothing token-pair swap (both sides complete together or neither does): no native coin, no follow-up payment needed.',
    'actionsMenu.sweepDescription': 'Move every token balance and ownership from one address to a destination, optionally force-closing its open offers.',
    'actionsMenu.title': 'All Actions',
    'actionsMenu.transferDescription': 'Hand token ownership to another address.',
    'actionsMenu.unavailable': 'Unavailable: {reason}',
    'actionsMenu.verifySignatureDescription': "Verify a signature from any address, your own or someone else's.",
};

addEnglish(messages);

export default messages;
