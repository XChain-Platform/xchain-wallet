// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { installWebApprovalAdapter } from './approvalAdapter.js';
import { memoizeRetryablePromise } from './retryablePromise.js';

export const loadHostBridge = memoizeRetryablePromise(() => import('./hostBridge.js'));

// Keep the transport in one module so the startup client and the complete
// route client share the same bridge promise and approval adapter.
export const sendMessage = async (type, request) => {
    const { sendMessage: sendToHost } = await loadHostBridge();
    return sendToHost(type, request);
};

installWebApprovalAdapter(sendMessage);
