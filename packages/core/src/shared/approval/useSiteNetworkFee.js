// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useState } from 'react';
import { getNetworkFeeRead } from './adapter.js';

const NONE = {
    status: 'none', feeSats: null, farAboveRate: false, paidBefore: null, refusal: null,
};

/**
 * The network fee of an open website request, the id of the same payment when it
 * already went out, and why it cannot be built, read once for the window.
 *
 * @param {string} id
 * @param {string} kind
 * @returns {{ status: 'none'|'loading'|'known'|'unknown', feeSats: string|null, farAboveRate: boolean, paidBefore: string|null, refusal: { name: string, message: string, code?: string }|null }}
 *   `none` where the shell cannot answer
 */
export function useSiteNetworkFee(id, kind) {
    const read = kind === 'signAction' || kind === 'signPsbt' ? getNetworkFeeRead() : null;
    const [fee, setFee] = useState(read ? { ...NONE, status: 'loading' } : NONE);
    useEffect(() => {
        if (!read) return undefined;
        let live = true;
        Promise.resolve().then(() => read(id)).catch(() => null).then((answer) => {
            if (!live) return;
            const feeSats = answer?.feeSats ?? null;
            setFee({
                status: feeSats === null ? 'unknown' : 'known',
                feeSats,
                farAboveRate: answer?.farAboveRate === true,
                paidBefore: answer?.paidBefore ?? null,
                refusal: answer?.refusal ?? null,
            });
        });
        return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id, kind]);
    return fee;
}
