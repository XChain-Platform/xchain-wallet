// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { memoizeRetryablePromise } from '@xchain-wallet/core/shared/utils/memoizeRetryablePromise.js';

// Destructure `flows` in the import's own callback so the bundler can tree-shake
// the rest of the core barrel. Read as a whole module, the barrel would carry
// every signer, Trezor's included, into the unminified extension bundle, which
// the no-bundled-@trezor gate refuses.
export function createCoreFlowCaller(loader = () => import('@xchain-wallet/core')
    .then(({ flows }) => flows)) {
    const loadFlows = memoizeRetryablePromise(loader);
    return async (name, args) => {
        const flows = await loadFlows();
        const flow = flows[name];
        if (typeof flow !== 'function') throw new TypeError(`Unknown core flow: ${name}`);
        return flow(...args);
    };
}

export const callCoreFlow = createCoreFlowCaller();
