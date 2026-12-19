// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { requireSdkDeep } from '../../helpers/sdkDeepPaths.js';

const { ACTIVATION_MIRRORS } = requireSdkDeep('preflightConstants');

describe('SDK touched-key cap mirror', () => {
    it('pins only the released testnet intervals', () => {
        expect(ACTIVATION_MIRRORS.TOUCHED_KEY_CAP.table).toMatchObject({
            mainnet: 'UNPINNED',
            'BTC:testnet': 166300,
            'LTC:testnet': 'UNPINNED',
            'DOGE:testnet': 68166900,
            regtest: 0,
        });
        expect(ACTIVATION_MIRRORS.TOUCHED_KEY_CAP_DEACTIVATION.table).toMatchObject({
            mainnet: 'UNPINNED',
            'BTC:testnet': 167500,
            'LTC:testnet': 'UNPINNED',
            'DOGE:testnet': 68199700,
            regtest: 1,
        });
    });
});
