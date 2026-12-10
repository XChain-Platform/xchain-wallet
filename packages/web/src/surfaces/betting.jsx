// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The betting surface as the web and desktop shells see it: the prediction
// market routes, the view state they share (the market a page shows, the
// tab Prediction markets opens on), and the shell entry points (the wallet
// menu row and the palette's tab links). The surface list and the ruling
// behind it live in `registry.js`.
//
// This module exists to be REPLACED. A build whose profile hides `betting`
// (`apple-store`: the iOS app and the Mac App Store app) aliases it to
// `betting.hidden.jsx`, which imports nothing, so no betting screen enters
// those bundles. Both shells import it, which is why the shells hold no
// betting view name, state or handler of their own.
//
// Keep the export list identical to the twin; a unit test asserts the parity.

import { lazy, useCallback, useEffect, useState } from 'react';

const lazyRoute = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })));

const BetFeedsList = lazyRoute(() => import('@xchain-wallet/core/shared/routes/BetFeedsList.jsx'), 'BetFeedsList');
const BetFeedDetail = lazyRoute(() => import('@xchain-wallet/core/shared/routes/BetFeedDetail.jsx'), 'BetFeedDetail');
const CreateBetFeedForm = lazyRoute(() => import('@xchain-wallet/core/shared/routes/CreateBetFeedForm.jsx'), 'CreateBetFeedForm');
const OracleRecord = lazyRoute(() => import('@xchain-wallet/core/shared/routes/OracleRecord.jsx'), 'OracleRecord');

// My bets and My markets are Bet Markets tabs (BetFeedsList draws the oracle
// console itself); every link to them opens Bet Markets on that tab.
const BET_AREA_VIEWS = new Set(['bet-markets', 'bet-market-detail', 'bet-oracle-record', 'bet-create']);

/** Whether this build carries the betting surface. `false` in the twin. */
export const BETTING_SURFACE_ENABLED = true;

/**
 * The betting surface's shell state and entry points.
 *
 * Called once per shell render, unconditionally. The twin calls no hooks at
 * all, which is stable within a build because the twin is chosen at build
 * time, never at runtime.
 *
 * @param {{
 *   unlockedView: string,
 *   setUnlockedView: (view: string) => void,
 *   land: (view: string) => void,
 * }} shell
 */
export function useBettingSurface({ unlockedView, setUnlockedView, land }) {
    // Betting navigation. `duplicateFeedIndex` carries the cancel-and-recreate
    // path: markets are immutable, so a corrected market is a NEW market
    // pre-filled from the old one.
    const [betRef, setBetRef] = useState(
        /** @type {{ chainId: string, feedIndex?: string | number, duplicateFeedIndex?: string | number, oracleAddress?: string } | null} */ (null),
    );
    // Bet Markets' tab (All | My bets | My markets), held here so a market
    // opened from a tab comes back to it, and so a link (the palette, a
    // resolve prompt) can open Bet Markets on a given tab.
    const [betTab, setBetTab] = useState('all');
    // Unwinds to Bet Markets when the user came through it, so a market
    // created or settled from a detail page never leaves that page to Back into.
    const openBetTab = useCallback((tab) => { setBetTab(tab); land('bet-markets'); }, [land]);
    useEffect(() => {
        if (!BET_AREA_VIEWS.has(unlockedView)) setBetTab('all');
    }, [unlockedView]);

    return {
        /** Kept on the history entry so Back reopens the same market. */
        capture: () => ({ betRef }),
        restore: (ctx) => setBetRef(ctx?.betRef ?? null),
        /** Spread into the wallet menu and actions menu handlers. */
        menuHandlers: { onBetting: () => setUnlockedView('bet-markets') },
        /** Spread into the command palette context. */
        paletteHandlers: (navigate) => ({
            openBetTab: (tab) => { setBetTab(tab); navigate('bet-markets'); },
        }),
        /**
         * The betting view named by `view`, or null when it is not one.
         * @param {string} view
         * @param {{ activeWalletId: string | null, goBack: () => void }} ctx
         */
        renderRoute: (view, { activeWalletId, goBack }) => {
            // Bet Markets and a market opened on its own route share the wide
            // split. Narrow content keeps the list, then the standalone detail.
            const renderBetDetail = (ref, extra = {}) => (
                <BetFeedDetail
                    walletId={activeWalletId}
                    chainId={ref.chainId}
                    feedIndex={ref.feedIndex}
                    onOpenOracle={(chainId, address) => { setBetRef({ ...ref, chainId, oracleAddress: address }); setUnlockedView('bet-oracle-record'); }}
                    onDuplicate={(chainId, feedIndex) => { setBetRef({ chainId, duplicateFeedIndex: feedIndex }); setUnlockedView('bet-create'); }}
                    onBack={goBack}
                    {...extra}
                />
            );
            if (view === 'bet-markets' || view === 'bet-market-detail') {
                if ((view === 'bet-markets' && activeWalletId) || (view === 'bet-market-detail' && activeWalletId && betRef)) {
                    return (
                        <BetFeedsList
                            walletId={activeWalletId}
                            view={betTab}
                            onViewChange={setBetTab}
                            onOpenMarket={(chainId, feedIndex) => { setBetRef({ chainId, feedIndex }); setUnlockedView('bet-market-detail'); }}
                            onCreate={(chainId) => { setBetRef({ chainId }); setUnlockedView('bet-create'); }}
                            onBack={goBack}
                            selectedMarket={betRef}
                            onSelectMarket={setBetRef}
                            renderMarket={(ref) => renderBetDetail(ref, { embedded: true })}
                            renderMarketPage={view === 'bet-market-detail'
                                ? (ref, page) => renderBetDetail(ref, { measureRef: page.measureRef })
                                : undefined}
                        />
                    );
                }
            }
            // Who is running this market, and what their record is. Reached from a
            // market rather than the menu: it is a check you make about one oracle,
            // and it needs the address as its subject.
            if (view === 'bet-oracle-record' && activeWalletId && betRef?.oracleAddress) {
                return (
                    <OracleRecord
                        chainId={betRef.chainId}
                        address={betRef.oracleAddress}
                        walletId={activeWalletId}
                        /* Resolve sends the oracle to Bet Markets on My markets. */
                        onResolvePending={() => openBetTab('markets')}
                        onOpenMarket={(chainId, feedIndex) => { setBetRef({ chainId, feedIndex }); setUnlockedView('bet-market-detail'); }}
                        onBack={goBack}
                    />
                );
            }
            if (view === 'bet-create' && activeWalletId && betRef) {
                return (
                    <CreateBetFeedForm
                        walletId={activeWalletId}
                        chainId={betRef.chainId}
                        duplicateFeedIndex={betRef.duplicateFeedIndex}
                        onBack={goBack}
                        onCreated={() => openBetTab('markets')}
                    />
                );
            }
            return null;
        },
    };
}
