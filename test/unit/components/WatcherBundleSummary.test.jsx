// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
    WatcherBundleFees,
    WatcherBundleSummary,
} from '../../../packages/core/src/shared/components/WatcherBundleSummary.jsx';

afterEach(() => cleanup());

const BUNDLE = Object.freeze({
    chainId: 'bitcoin-mainnet',
    commitFeeSats: 1240,
    revealFeeSats: 1860,
    carrierOutputSats: 5464,
});

describe('WatcherBundleSummary', () => {
    it('shows both export phases and the exact built fees', () => {
        render(<>
            <WatcherBundleSummary bundle={BUNDLE} mode="export" />
            <WatcherBundleFees bundle={BUNDLE} />
        </>);

        expect(screen.getByText('Phase 1: Commit')).toBeTruthy();
        expect(screen.getByText('Phase 2: Reveal')).toBeTruthy();
        expect(screen.queryByText('Unsigned')).toBeNull();
        expect(screen.getByText('Funds the carrier output. Goes out first.')).toBeTruthy();
        expect(screen.getByText('Spends the carrier and publishes the action.')).toBeTruthy();
        expect(screen.getByText('0.00001240 BTC')).toBeTruthy();
        expect(screen.getByText('0.00001860 BTC')).toBeTruthy();
        expect(screen.getByText('0.00003100 BTC')).toBeTruthy();
    });

    it('shows signed broadcast order, carrier output, and phase fee rows', () => {
        render(<WatcherBundleSummary bundle={BUNDLE} mode="broadcast" phase="commit" />);

        expect(screen.getByText('Status')).toBeTruthy();
        expect(screen.getByText('Signed')).toBeTruthy();
        expect(screen.getByText('Goes out')).toBeTruthy();
        expect(screen.getByText('First')).toBeTruthy();
        expect(screen.getByText('Carrier output')).toBeTruthy();
        expect(screen.getByText('0.00005464 BTC')).toBeTruthy();
        expect(screen.getByText('Network fee')).toBeTruthy();
        expect(screen.getAllByText('0.00001240 BTC')).toHaveLength(2);
        expect(screen.getByText('Commit fee')).toBeTruthy();
        expect(screen.getByText('Reveal fee')).toBeTruthy();
        expect(screen.getByText('Total')).toBeTruthy();
    });
});
