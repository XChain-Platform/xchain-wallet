// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The wait for the change of this wallet's last transaction while a site's
// action is open. It always comes before the approval: a wait that ends opens
// the review anew, so a tap made before it approves nothing.

import {
    useCallback, useEffect, useRef, useState,
} from 'react';
import { CHANGE_NOT_READY_CODE } from '../../flows/inputLiveness.js';
import {
    CHANGE_READY_TIMEOUT_MS, isChangeNotReadyError, waitForTrackerReady,
} from '../../flows/waitForTrackerReady.js';
import { getChangePendingRead } from './adapter.js';

/**
 * @param {string} id
 * @param {string} kind
 * @returns {{
 *   waiting: boolean,
 *   gaveUp: boolean,
 *   round: number,
 *   check: () => Promise<boolean> | null,
 * }}  `round` counts the waits that ended; `check` answers true when the
 *   approval may go on, and is null when there is nothing to check
 */
export function useChangeWait(id, kind) {
    const [state, setState] = useState({ waiting: false, gaveUp: false, round: 0 });
    const controllerRef = useRef(/** @type {AbortController | null} */ (null));
    const runRef = useRef(/** @type {Promise<boolean> | null} */ (null));

    const check = useCallback(() => {
        const read = kind === 'signAction' ? getChangePendingRead() : null;
        const signal = controllerRef.current?.signal;
        if (!read || !signal) return null;
        if (runRef.current) return runRef.current;
        let waited = false;
        const run = waitForTrackerReady(async () => {
            const answer = await read(id);
            if (answer?.changePending === true) throw Object.assign(new Error(), { code: CHANGE_NOT_READY_CODE });
        }, {
            signal,
            changeTimeoutMs: CHANGE_READY_TIMEOUT_MS,
            onRetry: () => {
                if (waited || signal.aborted) return;
                waited = true;
                setState((prev) => ({ ...prev, waiting: true, gaveUp: false }));
            },
        // A check that fails holds nothing back; the background still refuses a spent coin.
        }).then(() => false, isChangeNotReadyError).then((gaveUp) => {
            if (signal.aborted) return false;
            runRef.current = null;
            if (!waited) return true;
            setState((prev) => ({ waiting: false, gaveUp, round: prev.round + 1 }));
            return false;
        });
        runRef.current = run;
        return run;
    }, [id, kind]);

    useEffect(() => {
        const controller = new AbortController();
        controllerRef.current = controller;
        void check();
        return () => {
            controller.abort();
            runRef.current = null;
        };
    }, [check]);

    return { ...state, check };
}
