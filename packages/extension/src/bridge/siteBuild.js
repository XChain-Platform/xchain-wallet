// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The transaction behind an open website request. The approval window asks for its
// network fee, so it is built then, and an approval signs the bytes whose fee the
// window showed. Nothing holds their coins meanwhile: the approval claims them, and
// one that no longer fits sends the window back to show a new build. So does a payment
// that already went out, until the window has said so. Approvals are checked one after
// another, each against what the one before it has settled.

import { composeActionForConfirm } from '@xchain-wallet/core/flows/composeActionForConfirm.js';
import { explorerFreshScope, isBareNativePayment } from '@xchain-wallet/core/flows/index.js';
import { prebuiltPsbtFromComposed } from '@xchain-wallet/core/flows/prebuiltPsbtFromComposed.js';
import { assertActionWasApproved } from '@xchain-wallet/core/flows/verifyBuiltAction.js';
import { isNativeFeeMandatory } from '../../../core/src/registry/nativeFee.js';

/** The longest a window or an approval waits for a build. */
export const SITE_BUILD_TIMEOUT_MS = 20_000;
/** How long the same payment counts as paid before. */
export const PAID_BEFORE_MS = 24 * 60 * 60 * 1000;
/** The states of a stored payment from its signature on, without failed and replaced ones. */
const PAID = new Set(['signed', 'queued', 'broadcasting', 'broadcast', 'indexed']);

/**
 * What an action string pays, so that two strings can be compared: letter case and
 * closing zeros do not count, nor does a message inside a batch, whose bytes differ
 * every time it is sealed.
 *
 * @param {string} actionString
 */
export function paymentOf(actionString) {
    return String(actionString).split(';').filter((part) => !/^MESSAGE\|/i.test(part)).join(';')
        .split(/([|;])/)
        .map((part) => (/^\d+\.\d+$/.test(part) ? part.replace(/\.?0+$/, '') : part))
        .join('').toUpperCase();
}

/** What `work` answers, or `late` when it takes too long. A failure is thrown. */
async function withinLimit(work, late) {
    let timer;
    const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(late), SITE_BUILD_TIMEOUT_MS); });
    try { return await Promise.race([work, limit]); } finally { clearTimeout(timer); }
}

/** What `work` answers, or null when it fails or takes too long. */
export function inTime(work) {
    return withinLimit(work.catch(() => null), null);
}

/** The refusal of a build that took too long, in the words the encoder client uses. */
function tooSlow() {
    return Object.assign(new Error('Encoder request timed out'), { name: 'SDKEncoderError', code: 'ENCODER_TIMEOUT' });
}

/**
 * @param {{ vault: any, chainRegistry: any, sdkRegistry: any,
 *   freeCoins: (chainId: string, address: string, encoderOpts: object, sdkRegistry: any) => Promise<object>,
 *   nameRefusal?: (err: unknown, chainId: string, address: string) => Promise<unknown> }} deps
 *   `nameRefusal` gives a refusal the wallet knows more about its own words
 */
export function createSiteBuilds({
    vault, chainRegistry, sdkRegistry, freeCoins, nameRefusal = async (err) => err,
}) {
    const open = new Map();
    // The check of the last approval; the next one starts when it has ended.
    let turn = Promise.resolve();

    async function build({ chainId, approvedActionString, read }) {
        const { actionData, source } = await read();
        const encoderOpts = await freeCoins(chainId, source.address, {
            pubkey: source.publicKey,
            change: source.address,
            // A plain coin payment carries no action, so it has no protocol fee.
            ...(isNativeFeeMandatory(chainId) && !isBareNativePayment(actionData, chainRegistry.get(chainId))
                ? { payFeeInNativeCoin: true } : {}),
        }, sdkRegistry);
        // Priced fresh, like the protocol fee the window shows beside it.
        const composed = await explorerFreshScope(sdkRegistry.get(chainId), () => composeActionForConfirm({
            vault, chainRegistry, sdkRegistry, chainId, actionData, encoderOpts, adsPayout: false, simulate: false,
            source: source.address, signer: source, ownAddresses: [source.address],
        }));
        // Free at once: an open window must not keep a coin from the wallet's other sends.
        try { await composed.releaseEncoderInputs?.(); } catch { /* the reservation lapses on its own */ }
        assertActionWasApproved({
            approvedActionString,
            actionData,
            actionString: composed.bareNativePayment ? null
                : sdkRegistry.get(chainId).actions.createAction(actionData).actionString,
        });
        return composed;
    }

    // The same payment from the same address: the newest stored one, or one that
    // another window approved and that is still being signed.
    async function paidBefore(key) {
        const { chainId, address, approvedActionString } = open.get(key)?.request ?? {};
        if (!approvedActionString) return null;
        const { coin, networkKind } = chainRegistry.get(chainId);
        const { actions } = sdkRegistry.get(chainId);
        const payment = paymentOf(approvedActionString);
        const isSame = ({ action, params }) => {
            try { return paymentOf(actions.createAction({ action, params }).actionString) === payment; } catch { return false; }
        };
        const age = (record) => Math.abs(Date.now() - Date.parse(record.broadcastAt ?? record.createdAt));
        const [newest] = (await vault.pendingTxs.list())
            .filter((record) => record.chain === coin && record.network === networkKind && record.fromAddress === address
                && PAID.has(record.status) && age(record) <= PAID_BEFORE_MS && isSame(record))
            .sort((a, b) => age(a) - age(b));
        if (newest) return newest.id;
        return [...open].find(([other, { request, approved }]) => other !== key && approved && request.chainId === chainId
            && request.address === address && paymentOf(request.approvedActionString) === payment)?.[0] ?? null;
    }

    // One approval's turn: claim the coins of the build its window showed. A turn that
    // takes too long signs nothing, also when its answer still comes.
    async function settle(key, entry, composed, shownPayment) {
        let ended = false;
        const isOver = () => ended || open.get(key) !== entry;
        const check = async () => {
            if (isOver()) return 'changed';
            const earlier = await paidBefore(key);
            if (isOver()) return 'changed';
            if (earlier && earlier !== shownPayment) return 'paidBefore';
            try { await entry.request.claim(sdkRegistry.get(entry.request.chainId), composed.psbt); } catch { return 'changed'; }
            if (isOver()) return 'changed';
            entry.approved = composed;
            return 'ready';
        };
        try { return await withinLimit(check(), 'changed'); } finally { ended = true; }
    }

    return {
        /** Name a request whose window may ask for its fee. */
        open(key, request) { open.set(key, { request, work: null, refusal: null }); },
        paidBefore,
        /** Build for the window, anew each time it asks; null when it cannot be built. */
        async show(key) {
            const entry = open.get(key);
            if (!entry) return null;
            const { request } = entry;
            const work = (entry.work ?? Promise.resolve()).catch(() => {}).then(() => build(request));
            entry.work = work;
            let refusal = null;
            const composed = await withinLimit(
                work.catch(async (err) => {
                    refusal = err;
                    refusal = await nameRefusal(err, request.chainId, request.address);
                    return null;
                }),
                null,
            ).catch(() => null);
            // A build the window could not show is never approved and holds up no other.
            if (!composed && entry.work === work) entry.work = null;
            entry.refusal = composed ? null : refusal ?? tooSlow();
            return composed;
        },
        /** Why the last build of this request could not be made, or null. */
        refusal(key) { return open.get(key)?.refusal ?? null; },
        /**
         * Settle on the build to sign and claim its coins: 'ready'. 'changed' when the fees
         * the window showed are not the ones this build pays, or when a coin is gone; a fee
         * that cannot be read has to be named as unknown, with null. 'paidBefore' when the
         * same payment went out and the window did not say so.
         *
         * @param {string} key
         * @param {{ networkFeeSats?: string | null, protocolFeeSats?: string, paidBefore?: string | null }} shown
         * @returns {Promise<'ready' | 'changed' | 'paidBefore'>}
         */
        async approve(key, { networkFeeSats, protocolFeeSats, paidBefore: shownPayment }) {
            const entry = open.get(key);
            const composed = entry?.work ? await inTime(entry.work) : null;
            const feeSats = composed?.networkFeeSats == null ? null : String(composed.networkFeeSats);
            if (!composed || feeSats !== networkFeeSats
                || BigInt(composed.protocolFeeSats ?? 0) !== BigInt(protocolFeeSats ?? 0)) return 'changed';
            const verdict = turn.then(() => settle(key, entry, composed, shownPayment));
            turn = verdict.then(() => {}, () => {});
            return verdict;
        },
        /** The build the approval settled on, or null. */
        approved(key) {
            const composed = open.get(key)?.approved;
            return composed ? prebuiltPsbtFromComposed(composed) : null;
        },
        /** End the request, once it is signed and sent or refused. */
        close(key) { open.delete(key); },
    };
}
