// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// What the Fees section of a file form shows: the fee of the whole upload at
// the real size of its file, and nothing before a file is picked. useUploadFunds
// judges the balance by the same fee.

import { useRef } from 'react';
import { customFeeRefusal } from '../../flows/feeEstimate.js';
import { estimateForSize, tiersForSize } from '../../flows/uploadNetworkFee.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/flows.js';
import '../../i18n/locales/en/uploadMethod.js';

/**
 * @param {object} args
 * @param {object | null} args.tiers                 from estimateNativeSendFeeTiers
 * @param {object | null} args.customEstimate
 * @param {{ mode: string }} args.feePick
 * @param {object | null} args.file                  the picked file, null while there is none
 * @param {any} args.upload                          from useUploadMethod
 * @param {number} [args.extraVbytes]                further transactions of the same flow
 * @returns {{ tiers: object | null, customEstimate: object | null, pendingFee: string | null, extraVbytes: number, priced: boolean }}
 *   priced: an amount shows, at a rate the chain takes
 */
export function useUploadNetworkFee({
    tiers, customEstimate, feePick, file, upload, extraVbytes = 0,
}) {
    const option = upload.multipart?.options?.[upload.method] ?? null;
    const inParts = option?.multipart === true;
    // The last size known for this file prices a rate that is being typed until
    // its own estimate lands. A quote in parts names a fee, so its size is that
    // fee at the rate it was quoted for.
    const measured = useRef({ key: '', file: null, vbytes: /** @type {number | null} */ (null), quoted: /** @type {{ perByte: number, fee: number } | null} */ (null) });
    const key = `${upload.method}|${inParts}`;
    if (measured.current.file !== file || measured.current.key !== key) measured.current = { key, file, vbytes: null, quoted: null };
    const latest = inParts
        ? (Number.isFinite(option.fee) && upload.multipart.quotedRate > 0 ? option.fee / upload.multipart.quotedRate : null)
        : upload.fees?.[upload.method]?.vbytes;
    if (Number.isFinite(latest)) {
        measured.current.vbytes = latest;
        measured.current.quoted = inParts ? { perByte: upload.multipart.quotedRate, fee: option.fee } : null;
    }
    const quoted = measured.current.quoted ? { ...measured.current.quoted, extraVbytes } : null;
    const vbytes = file && measured.current.vbytes !== null ? measured.current.vbytes + extraVbytes : null;

    const custom = feePick.mode === 'custom';
    const shownTiers = tiersForSize(tiers, vbytes, quoted);
    const shownCustom = custom ? estimateForSize(customEstimate, tiers?.unit, vbytes, quoted) : customEstimate;
    const shown = custom ? shownCustom : shownTiers?.[feePick.mode];
    return {
        tiers: shownTiers,
        customEstimate: shownCustom,
        pendingFee: vbytes !== null ? null : t(file ? 'flows.feesCard.calculating' : 'uploadMethod.feeAfterFile'),
        extraVbytes,
        priced: Number.isFinite(shown?.sats) && !customFeeRefusal({ feePick, tiers }),
    };
}
