// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { memoizeRetryablePromise } from '@xchain-wallet/core/shared/utils/memoizeRetryablePromise.js';

export function createCoreFlowCaller(loader = () => import('@xchain-wallet/core')
    .then((module) => module.flows)) {
    const loadFlows = memoizeRetryablePromise(loader);
    return async (name, args) => {
        const flows = await loadFlows();
        const flow = flows[name];
        if (typeof flow !== 'function') throw new TypeError(`Unknown core flow: ${name}`);
        return flow(...args);
    };
}

export const callCoreFlow = createCoreFlowCaller();
