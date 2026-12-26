// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Approvals interface: §43.4 request-approval flow.
//
// Bridge handlers consult `ConnectedSite.permissions` first; anything
// that isn't already permitted must route through the user's approval
// popup before proceeding. A stored grant (`canSignAction[KIND] === 'always'`,
// `canSignMessage === true`) only stops the popup offering to save it again:
// the review and the password prompt still run. The background doesn't
// open popups itself; shells inject an `Approvals` implementation that
// knows how to prompt the user (open chrome.action popup, window.open
// for desktop, etc.).
//
// The default `rejectAll` implementation refuses everything with
// `USER_APPROVAL_REQUIRED`. Callers who haven't wired the popup get
// a structured error they can bubble up to the dApp.
//
// The shell's real implementation should:
//   1. Open an approval popup pre-populated with origin + request
//   2. Await the user's decision
//   3. Return `{ approved: true, ... }` with any "save permission" flag
//   4. On reject, return `{ approved: false }`. The bridge surfaces
//      this to the dApp as `USER_REJECTED`.

/**
 * @typedef {Object} ConnectApprovalRequest
 * @property {string} origin
 * @property {string} appName
 * @property {string} [appIcon]         the page's raw declared string; never rendered
 * @property {string | null} [icon]     the site's icon as a validated PNG data URL (schemas/siteIcon.js), or null
 * @property {string[]} [requestedChains]
 * @property {Array<{ id: string, name: string }>} [accountOptions]  the wallet's accounts, primary first; never page input
 */

/**
 * @typedef {Object} ConnectApprovalResult
 * @property {boolean} approved
 * @property {string[]} [chains]
 * @property {string[]} [accounts]
 * @property {Record<string, 'always' | 'ask' | 'never'>} [canSignAction]
 * @property {boolean} [canSignMessage]
 */

/**
 * @typedef {Object} SignApprovalRequest
 * @property {string} origin
 * @property {'signAction' | 'signMessage' | 'signPsbt' | 'coSign' | 'signIn'} kind
 * @property {string} [chainId]
 * @property {string} [action]
 * @property {unknown} [payload]
 */

/**
 * @typedef {Object} SignApprovalResult
 * @property {boolean} approved
 * @property {boolean} [savePermanent]        for signAction: check "always allow"
 * @property {string} [address]               for signIn: user-chosen address, one of payload.addresses
 * @property {string} [chainId]               for signIn: the chosen address's chain
 * @property {string} [walletId]              for flows that need to pick a wallet
 * @property {string} [password]              popup captures password entry
 * @property {string} [approvedNativeFeeSats] exact protocol fee shown before approval
 */

/**
 * @typedef {Object} ParallelApprovalRequest
 * @property {string} origin
 * @property {'parallel'} kind
 * @property {{ chainId?: string, action?: string, payload?: unknown }[]} actions   the batch in input order; each payload is the protocol shape the single-action prompt renders (TICK / AMOUNT / DESTINATION), already converted from the page's params. A slot the wallet refused while resolving it is left out and answered in its own result.
 */

/**
 * @typedef {Object} Approvals
 * @property {(req: ConnectApprovalRequest) => Promise<ConnectApprovalResult>} connect
 * @property {(req: SignApprovalRequest) => Promise<SignApprovalResult>} signAction
 * @property {(req: SignApprovalRequest) => Promise<SignApprovalResult>} signMessage
 * @property {(req: SignApprovalRequest) => Promise<SignApprovalResult>} signPsbt
 * @property {(req: SignApprovalRequest) => Promise<SignApprovalResult>} coSign
 * @property {(req: SignApprovalRequest) => Promise<SignApprovalResult>} signIn
 * @property {(req: ParallelApprovalRequest) => Promise<SignApprovalResult>} [parallel]   optional §43.2 grouped modal for parallel(); one prompt captures the password for the whole batch. When absent the bridge falls back to a per-action signAction prompt.
 * @property {(matches: (origin: unknown) => boolean) => Promise<number>} [cancelOriginsMatching] rejects and closes pending prompts selected by the background
 */

/**
 * Default Approvals implementation: rejects everything with
 * `USER_APPROVAL_REQUIRED`. Shells without an approval popup wired
 * yet get a structured error at the bridge boundary that the dApp
 * can surface to its user.
 *
 * @type {Approvals}
 */
export const rejectAllApprovals = {
    async connect() { throw new ApprovalRequiredError('connect'); },
    async signAction() { throw new ApprovalRequiredError('signAction'); },
    async signMessage() { throw new ApprovalRequiredError('signMessage'); },
    async signPsbt() { throw new ApprovalRequiredError('signPsbt'); },
    async coSign() { throw new ApprovalRequiredError('coSign'); },
    async signIn() { throw new ApprovalRequiredError('signIn'); },
};

export class ApprovalRequiredError extends Error {
    /** @param {string} operation */
    constructor(operation) {
        super(`bridge: user approval required for "${operation}" (wire Approvals in the shell)`);
        this.name = 'ApprovalRequiredError';
        this.operation = operation;
        this.code = 'USER_APPROVAL_REQUIRED';
    }
}

export class UserRejectedError extends Error {
    constructor(operation) {
        super(`bridge: user rejected "${operation}"`);
        this.name = 'UserRejectedError';
        this.operation = operation;
        this.code = 'USER_REJECTED';
    }
}
