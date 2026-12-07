// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'react';

export function checkIgnoredErrors() {
    const [, setError] = useState('');

    // i18n-ignore: test-pinned error
    setError('Ignored setter');

    const first = new Error('Ignored on its own line'); // i18n-ignore
    new Error('Still found below');

    // i18n-ignore: separated marker

    new Error('Gap breaks the marker');

    // i18n-ignore: test-pinned error
    throw new Error('Ignored statement');
}
