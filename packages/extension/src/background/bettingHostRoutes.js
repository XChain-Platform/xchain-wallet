// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface's host routes: the BET writes (software and hardware),
// the host-side compose for the confirm page, and the market reads.
//
// createBackgroundHost registers them through registerBettingHostRoutes, so
// a renderer build whose profile hides the surface (`apple-store`, the iOS
// app) swaps this module for `bettingHostRoutes.hidden.js` and its host has
// no BET route to call (packages/web/src/surfaces/registry.js). The
// extension service worker and every other build use this module.

import { memoizeRetryablePromise } from '@xchain-wallet/core/shared/utils/memoizeRetryablePromise.js';
import { BETTING_HOST_ROUTES_ENABLED } from '@xchain-wallet/core/shared/bettingProtocol.js';

const loadBetActions = memoizeRetryablePromise(() => import('@xchain-wallet/core/flows/betActions.js'));

const editBetFeedListsAction = (...args) => loadBetActions()
    .then((module) => module.editBetFeedListsAction(...args));

/** The software-signed BET routes that spend coins (see withSpendClaim). */
export const BETTING_SPENDING_ACTION_NAMES = Object.freeze([
    'createMarket', 'placeBet', 'resolveMarket', 'cancelMarket', 'editBetFeedLists',
]);

/**
 * Register every BET route on `host`.
 *
 * @param {object} deps the host's own pieces the routes need
 */
export function registerBettingHostRoutes({
    host,
    flows,
    registerHwHandler,
    sessionSigner,
    enqueueOnBroadcastFailure,
    assertActiveSendNetwork,
    reviewActionAgain,
    normalizeSource,
    confirmChangeAndOwnAddresses,
    deviceHardenedEncoderOpts,
    withCallerSpendChoices,
    withoutHeldCoins,
    exportSdkRegistry = (sdkRegistry) => sdkRegistry,
    composeActionForConfirm,
    envelopeSignerOf,
}) {
    // The Mac App Store app's main process loads this module unbundled, so
    // the build swap cannot reach it; its host registers none of the routes.
    if (!BETTING_HOST_ROUTES_ENABLED) return;
    const {
        createMarketAction,
        placeBetAction,
        resolveMarketAction,
        cancelMarketAction,
        betFeedsForChain,
        betFeedDetail,
        betsForQuery,
        oracleStats,
        projectBetPayout,
        projectBetFeedCreateFee,
    } = flows;

    registerHwHandler('action.createMarket.hw', createMarketAction);
    registerHwHandler('action.placeBet.hw', placeBetAction);
    registerHwHandler('action.resolveMarket.hw', resolveMarketAction);
    registerHwHandler('action.cancelMarket.hw', cancelMarketAction);
    registerHwHandler('action.editBetFeedLists.hw', editBetFeedListsAction);

    // BET writes. One action name over four formats, so each gets its own route
    // rather than a single route taking a version from the caller: a resolve and
    // a place-bet differ on the wire only by AMOUNT, and the messaging boundary
    // is not a place to let that distinction be inferred.
    host.register('action.createMarket', async (req, { vault, chainRegistry, sdkRegistry, signerPool }) => {
        return createMarketAction({ ...req, signer: await sessionSigner(req, vault, signerPool), vault, chainRegistry, sdkRegistry, onBroadcastFailure: enqueueOnBroadcastFailure(req?.walletId) });
    });

    host.register('action.placeBet', async (req, { vault, chainRegistry, sdkRegistry, signerPool }) => {
        return placeBetAction({ ...req, signer: await sessionSigner(req, vault, signerPool), vault, chainRegistry, sdkRegistry, onBroadcastFailure: enqueueOnBroadcastFailure(req?.walletId) });
    });

    host.register('action.resolveMarket', async (req, { vault, chainRegistry, sdkRegistry, signerPool }) => {
        return resolveMarketAction({ ...req, signer: await sessionSigner(req, vault, signerPool), vault, chainRegistry, sdkRegistry, onBroadcastFailure: enqueueOnBroadcastFailure(req?.walletId) });
    });

    host.register('action.cancelMarket', async (req, { vault, chainRegistry, sdkRegistry, signerPool }) => {
        return cancelMarketAction({ ...req, signer: await sessionSigner(req, vault, signerPool), vault, chainRegistry, sdkRegistry, onBroadcastFailure: enqueueOnBroadcastFailure(req?.walletId) });
    });

    host.register('action.editBetFeedLists', async (req, { vault, chainRegistry, sdkRegistry, signerPool }) => {
        return editBetFeedListsAction({ ...req, signer: await sessionSigner(req, vault, signerPool), vault, chainRegistry, sdkRegistry, onBroadcastFailure: enqueueOnBroadcastFailure(req?.walletId) });
    });

    // Compose a BET through the SDK HOST-side, so the confirm page
    // decodes what the host actually composed rather than a client-side wire
    // mirror (the rule the vote route already follows).
    host.register('action.bet.composeForConfirm', async (req, { vault, chainRegistry, sdkRegistry, signerPool }) => {
        const chainId = req?.chainId;
        if (typeof chainId !== 'string' || !chainId) {
            throw new Error('action.bet.composeForConfirm: chainId is required');
        }
        await assertActiveSendNetwork({ chainId, vault, chainRegistry }, reviewActionAgain);
        const builder = req?.builder;
        // Allow-listed: `builder` crosses the messaging boundary, so it must
        // never be able to name an arbitrary SDK method.
        const BET_BUILDERS = ['createMarketParams', 'placeBetParams', 'resolveMarketParams', 'cancelMarketParams', 'editFeedListsParams'];
        if (!BET_BUILDERS.includes(builder)) {
            throw new Error(`action.bet.composeForConfirm: unknown builder "${builder}"`);
        }
        const sdk = sdkRegistry.get(chainId);
        if (builder !== 'editFeedListsParams' && typeof sdk?.betting?.[builder] !== 'function') {
            throw new Error(`action.bet.composeForConfirm: sdk.betting.${builder} is unavailable`);
        }
        const source = normalizeSource(req?.from, 'action.bet.composeForConfirm');
        // Throws on bad input BEFORE the confirm page opens.
        const params = builder === 'editFeedListsParams'
            ? await loadBetActions().then((module) => module.buildEditFeedListsParams(sdk, req?.params))
            : sdk.betting[builder](req?.params);

        const { change, ownAddresses } = await confirmChangeAndOwnAddresses({
            req, vault, chainRegistry, signerPool, chainId, sourceAddress: source.address,
        });

        let encoderOpts = await deviceHardenedEncoderOpts(vault, req, {
            pubkey: source.publicKey,
            change,
            ...(req?.fee !== undefined && { fee: req.fee }),
            ...(req?.feePerKb !== undefined && { feePerKb: req.feePerKb }),
            ...(req?.rbf !== undefined && { rbf: req.rbf }),
            // Native fee mode must reach compose so the fee output is inside
            // the PSBT covered by the confirm tamper check.
            ...(req?.payFeeInNativeCoin !== undefined && { payFeeInNativeCoin: req.payFeeInNativeCoin }),
        });
        encoderOpts = withCallerSpendChoices(req, encoderOpts, ownAddresses, 'action.bet.composeForConfirm');
        encoderOpts = await withoutHeldCoins(chainId, source.address, encoderOpts, sdkRegistry);
        const composed = await composeActionForConfirm({
            vault,
            chainRegistry,
            sdkRegistry,
            chainId,
            actionData: { action: 'BET', params },
            encoderOpts,
            source: source.address,
            ownAddresses,
            // Decides whether an oversized market may ride the Taproot envelope.
            signer: await envelopeSignerOf(vault, req),
        });
        // The built wire params ride back so the confirm page decodes its intent
        // from what the HOST composed, not from the editor state.
        return { ...composed, betParams: params };
    });

    host.register('action.bet.psbt', async (req, { chainRegistry, sdkRegistry }) => {
        return loadBetActions().then((module) => module.buildBetActionPsbt({
            ...req, chainRegistry, sdkRegistry: exportSdkRegistry(sdkRegistry),
        }));
    });

    // BET reads (no signing): market list / one market with pools + timeline /
    // placed bets / an oracle's track record.
    host.register('bet.feeds', async (req, { sdkRegistry }) => {
        return betFeedsForChain({ ...req, sdkRegistry });
    });

    host.register('bet.feed', async (req, { sdkRegistry }) => {
        return betFeedDetail({ ...req, sdkRegistry });
    });

    host.register('bet.bets', async (req, { sdkRegistry }) => {
        return betsForQuery({ ...req, sdkRegistry });
    });

    host.register('bet.oracle', async (req, { sdkRegistry }) => {
        return oracleStats({ ...req, sdkRegistry });
    });

    // Payout projection runs through the SDK's own settlement-order math, so the
    // number shown before signing cannot disagree with the number settled.
    host.register('bet.projectPayout', async (req, { sdkRegistry }) => {
        return projectBetPayout({ ...req, sdkRegistry });
    });

    // What opening a market costs in protocol fees. Same reason as above: the
    // charge is duration-priced with a half-up day count, so the quote has to come
    // from the SDK's arithmetic rather than the form's.
    host.register('bet.projectFeedCreateFee', async (req, { sdkRegistry }) => {
        return projectBetFeedCreateFee({ ...req, sdkRegistry });
    });
}
