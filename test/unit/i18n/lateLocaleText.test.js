// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, describe, expect, it } from 'vitest';

import { documentTitleFor } from '../../../packages/core/src/shared/hooks/useDocumentTitle.js';
import { ROUTE_REGISTRY } from '../../../packages/core/src/shared/routeRegistry.js';
import { registerLocale, setLocale } from '../../../packages/core/src/i18n/index.js';
import es from '../../../packages/core/src/i18n/locales/es/index.js';

registerLocale('es', es);

afterAll(async () => {
    await setLocale('en');
});

describe('text resolved after a late locale change', () => {
    it('returns translated document and route titles after their modules load', async () => {
        await setLocale('es');

        expect(documentTitleFor({ statusState: 'unlocked', unlockedView: 'dispenser' }))
            .toBe('XChain Wallet - Crear dispensador');
        expect(ROUTE_REGISTRY.advanced.title).toBe('Acción avanzada');
    });
});
