// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import * as completeMessaging from '../../../packages/web/src/messaging.js';
import * as startupMessaging from '../../../packages/web/src/startupMessaging.js';

describe('startup messaging facade', () => {
    it('has exactly the complete facade names without inventing Promise methods', () => {
        const facade = startupMessaging.createMessagingFacade(startupMessaging);

        expect(Object.keys(facade).sort()).toEqual(Object.keys(completeMessaging).sort());
        expect(facade.then).toBeUndefined();
        expect(facade.reportAutoLock).toBeUndefined();
        expect(facade.notARealMessagingMethod).toBeUndefined();
        expect(typeof facade.getSettings).toBe('function');
    });
});
