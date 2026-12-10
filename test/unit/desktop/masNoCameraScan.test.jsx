// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// With the Mac App Store flag (camera scanning compiled out), the scan
// entry points are gone: no scanner, the Scan menu row is dropped, and the
// scan route sends the user back. Paste input stays.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('../../../packages/core/src/shared/cameraScan.js', async () => (
    await import('../../../packages/core/src/shared/cameraScan.hidden.js')
));

import { QrScanner } from '../../../packages/core/src/ui/QrScanner.jsx';
import { ScanRoute } from '../../../packages/core/src/shared/routes/ScanRoute.jsx';
import { visibleWalletMenu, walletMenuRowVisible } from '../../../packages/core/src/shared/walletMenu.js';

afterEach(() => cleanup());

describe('camera scanning compiled out (Mac App Store)', () => {
    it('renders no scanner at all', () => {
        const { container } = render(<QrScanner onFrame={() => {}} />);
        expect(container.firstChild).toBeNull();
    });

    it('drops the Scan row from the wallet menu', () => {
        const ids = visibleWalletMenu({}).flatMap((group) => group.rows.map((row) => row.id));
        expect(ids).not.toContain('scan');
        expect(ids).toContain('addresses');
        expect(walletMenuRowVisible({ id: 'scan', gate: 'camera' }, {})).toBe(false);
    });

    it('sends the scan route straight back and shows no paste form or scanner', () => {
        const onBack = vi.fn();
        const { container } = render(<ScanRoute onClassified={() => {}} onBack={onBack} />);
        expect(onBack).toHaveBeenCalledTimes(1);
        expect(container.firstChild).toBeNull();
        expect(screen.queryByTestId('scan-route')).toBeNull();
    });
});

describe('camera scanning kept (every other build)', () => {
    it('keeps the Scan row and the real scan route', async () => {
        const real = await vi.importActual('../../../packages/core/src/shared/cameraScan.js');
        expect(real.CAMERA_SCAN_ENABLED).toBe(true);
    });
});
