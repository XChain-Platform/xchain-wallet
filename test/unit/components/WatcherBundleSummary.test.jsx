// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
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
    it('shows both export phases with unsigned state and drill-in chevrons', () => {
        const { container } = render(<>
            <WatcherBundleSummary bundle={BUNDLE} mode="export" />
            <WatcherBundleFees bundle={BUNDLE} />
        </>);

        expect(screen.getByText('Phase 1: Commit')).toBeTruthy();
        expect(screen.getByText('Phase 2: Reveal')).toBeTruthy();
        expect(screen.getAllByText('Unsigned')).toHaveLength(2);
        expect(container.querySelectorAll('[data-watcher-phase-chevron]')).toHaveLength(2);
        expect(screen.getByText('Funds the carrier output. Goes out first.')).toBeTruthy();
        expect(screen.getByText('Spends the carrier and publishes the action.')).toBeTruthy();
        expect(screen.getByText('0.00001240 BTC')).toBeTruthy();
        expect(screen.getByText('0.00001860 BTC')).toBeTruthy();
        expect(screen.getByText('0.00003100 BTC')).toBeTruthy();
    });

    it('adds the known fiat value to the bundle total', () => {
        render(<WatcherBundleFees
            bundle={BUNDLE}
            formatNativeFee={(value) => value === '0.00003100' ? '~$2.95' : null}
        />);

        expect(screen.getByText('0.00003100 BTC ~$2.95')).toBeTruthy();
    });

    it('shows signed broadcast order and only the selected phase network fee', () => {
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
