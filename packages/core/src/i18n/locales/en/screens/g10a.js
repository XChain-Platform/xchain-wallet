// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { addEnglish } from '../../../store.js';

const messages = {
    "screen.MyLists.loadListsFailed": "Failed to load lists.",
    "screen.MyLists.createList": "Create list",
    "screen.MyLists.title": "My Lists",
    "screen.MyLists.unsupportedAddressBody": "Publishing a list requires an address on a supported network.",
    "screen.MyLists.showLists": "Show lists",
    "screen.MyLists.sharedWithMe": "Shared with me",
    "screen.MyLists.allLists": "All lists",
    "screen.MyLists.sharedLoadFailed": "Couldn't load the shared lists. Try again in a moment.",
    "screen.MyLists.ownedLoadFailed": "Couldn't load your lists for {networks}. Try again in a moment.",
    "screen.MyLists.offlineBody": "Your lists load when the connection returns.",
    "screen.MyLists.noListsTitle": "No lists yet",
    "screen.MyLists.noListsBody": "Create an address list for airdrops or a token list for project rosters and gates.",
    "screen.MyLists.valid": "Valid",
    "screen.MyLists.rejectedTitle": "Rejected: {reason}",
    "screen.MyLists.openList": "Open {list}",
    "screen.MyLists.forkedRemovedItems": "Forked from #{index} (removed items)",
    "screen.MyLists.forkedAddedItems": "Forked from #{index} (added items)",
    "screen.MyLists.createdList": "Created list",
    "screen.MyOrdersView.loadFailed": "Couldn't load your orders. Try again.",
    "screen.MyOrdersView.filterOrders": "Filter orders",
    "screen.MyOrdersView.searchOrders": "Search orders",
    "screen.MyOrdersView.expiringSoonest": "Expiring soonest",
    "screen.MyOrdersView.newOrder": "New order",
    "screen.MyOrdersView.loading": "Loading orders",
    "screen.MyOrdersView.emptyTitle": "No orders yet",
    "screen.MyOrdersView.emptyBody": "Orders you place on the DEX show up here across every pair.",
    "screen.MyOrdersView.noMatchesTitle": "No matching orders",
    "screen.MyOrdersView.noMatchesBody": "Change or clear the filter to see more.",
    "screen.MyOrdersView.orders": "Orders",
    "screen.MySwapsView.loadFailed": "Couldn't load your swaps. Try again.",
    "screen.MySwapsView.filterSwaps": "Filter swaps",
    "screen.MySwapsView.searchSwaps": "Search swaps",
    "screen.MySwapsView.title": "My Swaps",
    "screen.MySwapsView.newSwap": "New swap",
    "screen.MySwapsView.loading": "Loading swaps",
    "screen.MySwapsView.emptyTitle": "No swaps yet",
    "screen.MySwapsView.emptyBody": "Atomic token swaps you offer show up here across every pair.",
    "screen.MySwapsView.noMatchesTitle": "No matching swaps",
    "screen.MySwapsView.swaps": "Swaps",
    "screen.MySwapsView.swapLower": "swap",
    "screen.MySwapsView.networkHelp": "The network this swap lives on. Its change is sent and its fee paid on this network.",
    "screen.MySwapsView.fromHelp": "The address that placed this swap. Only it can edit or cancel the swap, and it pays the network fee.",
    "screen.MySwapsView.expirationHelp": "The date and time this swap offer stops matching. Leave it blank to keep the current expiration.",
    "screen.MySwapsView.allowHelp": "Only addresses on this list can match the swap. Pick a list you own; a field you leave alone keeps the current list.",
    "screen.MySwapsView.blockHelp": "Addresses on this list can't match the swap. Pick a list you own; a field you leave alone keeps the current list.",
    "screen.MySwapsView.cancelResult": "The swap offer will close and any escrow returns to you once the cancel confirms.",
    "screen.MySwapsView.editResult": "The swap update will take effect once it confirms.",
    "screen.MySwapsView.cancelResultWhat": "swap cancel",
    "screen.MySwapsView.editResultWhat": "swap edit",
    "screen.MySwapsView.expirationDateError": "Expiration must be a valid date and time.",
    "screen.MySwapsView.refreshFailed": "Couldn't refresh this swap. Try again.",
    "screen.MySwapsView.notOpenError": "This swap is no longer open. Refresh My swaps and try again.",
    "screen.MyTokens.addressListingUnavailable": "Address listing isn't available in this shell.",
    "screen.MyTokens.addressesLoadFailed": "Couldn't load addresses. Try again.",
    "screen.MyTokens.ownershipLookupUnavailable": "Token ownership lookup isn't available in this shell.",
    "screen.MyTokens.partialLoadFailed": "Some owned token lists couldn't be loaded. Results may be incomplete.",
    "screen.MyTokens.searchLabel": "Search your tokens by ticker or description",
    "screen.MyTokens.filterByType": "Filter tokens by type",
    "screen.MyTokens.allTokens": "All tokens",
    "screen.MyTokens.holding": "Holding",
    "screen.MyTokens.unlocked": "Unlocked",
    "screen.MyTokens.createToken": "Create Token",
    "screen.MyTokens.loading": "Loading owned tokens",
    "screen.MyTokens.emptyTitle": "No owned tokens yet",
    "screen.MyTokens.emptyBody": "Tokens owned by the active address appear here.",
    "screen.MyTokens.noResultsBody": "Reset the filters to see all tokens.",
    "screen.MyTokens.supplyLocked": "Supply locked",
    "screen.MyTokens.supplyUnlocked": "Supply unlocked",
    "screen.MyTokens.resizeLabel": "Resize the token list",
    "screen.MyTokens.resizeHint": "Drag, use Left and Right, or press Enter to reset.",
    "screen.MyTokens.tokenManagement": "Token management",
    "screen.MyTokens.tokenManagementForTicker": "{ticker} token management",
    "screen.MyTokens.openTokenDetails": "Open {tick} token details",
};

addEnglish(messages);

export default messages;
