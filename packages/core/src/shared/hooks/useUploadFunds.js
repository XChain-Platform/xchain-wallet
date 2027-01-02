// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// useUploadFunds: whether the From address can pay for the picked upload, for
// the three file forms. Everything it needs to know must be known first: the
// fee, the stored size and a complete balance. Until then it says nothing.

import { useEffect, useMemo, useRef, useState } from 'react';
import { displayRateToPerByte } from '../../flows/feeEstimate.js';
import { AES_GCM_ENVELOPE_BYTES } from '../../flows/fileSizeLimits.js';
import { pricedFileSize } from '../../flows/multipartFilePlan.js';
import { COMPRESSION_MAX_RATIO } from '../../flows/payloadCompression.js';
import {
    largestCoveredFile, multipartUploadNeed, singleUploadNeed,
} from '../../flows/uploadFunds.js';
import { UPLOAD_METHOD_TAPROOT } from '../../flows/uploadMethod.js';
import { utxoListOf } from '../../flows/txInclusionProbe.js';
import { tickerForDescriptor } from '../../registry/coinTicker.js';
import { UPLOAD_METADATA_SETTLE_MS, useSettled } from '../components/UploadMethodField.jsx';
import { leastWorthNaming, uploadShortage } from '../utils/uploadShortage.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';
import { useBalancesHidden } from './useBalancesHidden.js';
import { previewGate } from './useMultipartQuotePreview.js';
import { useStoredFileSize } from './useStoredFileSize.js';

/** How often a shown shortage re-reads the balance, so added coins clear it. */
export const UPLOAD_FUNDS_REFRESH_MS = 30_000;

/** The coins an address can spend, or null while any of it is unknown. */
export function spendableCoins(balances, ticker) {
    const native = balances?.native;
    if (!native || native.pendingUnknown === true) return null;
    if (Array.isArray(balances.unavailable) && balances.unavailable.includes('native')) return null;
    if (!ticker || String(native.tick || '').toUpperCase() !== ticker) return null;
    const quantity = String(native.quantity ?? '').trim();
    return /^\d+$/.test(quantity) ? Number(quantity) : null;
}

/** How many coins that balance is made of, or null when the list tells another sum. */
export function spendableCoinCount(coins, balance) {
    const usable = (utxoListOf(coins) ?? []).filter((coin) => coin?.setAside !== true);
    const sum = usable.reduce((total, coin) => total + Number(coin.value ?? coin.satoshis), 0);
    return usable.length > 0 && sum === balance ? usable.length : null;
}

// Reads one value for a key and forgets it the moment the key changes.
function useKeyedRead(key, read) {
    const [state, setState] = useState({ key: null, value: null });
    const [round, setRound] = useState(0);
    useEffect(() => {
        if (!key) return undefined;
        const abort = new AbortController();
        Promise.resolve().then(() => read()).catch(() => null).then((value) => {
            if (!abort.signal.aborted) setState({ key, value: value ?? null });
        });
        return () => abort.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, round]);
    return [state.key === key ? state.value : null, () => setRound((n) => n + 1)];
}

function needOf({ upload, perByte, picked, stored, gated, extraVbytes, metadata, context }) {
    const { descriptor, compiledBytesFor, fromAddress: source } = upload.request;
    const { method } = upload;
    const size = picked.bytes?.length ?? picked.size;
    // A file too large to compress here is stored in no less than this.
    const leastStored = stored ?? Math.ceil(size / COMPRESSION_MAX_RATIO);
    if (upload.multipart?.options?.[method]?.multipart) {
        const extra = gated ? AES_GCM_ENVELOPE_BYTES : 0;
        const priced = picked.bytes
            ? { bytes: leastStored, compression: leastStored >= size ? '' : '1' }
            : pricedFileSize({ size, stored, carrier: method === UPLOAD_METHOD_TAPROOT ? 'envelope' : 'standard' });
        return multipartUploadNeed({
            method,
            descriptor,
            source,
            perByte,
            pricedBytes: priced.bytes + extra,
            leastBytes: leastStored + extra,
            extraVbytes,
            // The manifest the form's quote prices.
            meta: { name: picked.name, type: picked.type, title: metadata.title, memo: metadata.memo },
            gate: previewGate(gated, { ticker: context?.gateTicker, minAmount: metadata.gateMinAmount }),
            compression: priced.compression,
        });
    }
    // One gated transaction encrypts the file as it is.
    const leastSize = gated ? size : leastStored;
    const compiled = (bytes) => compiledBytesFor(
        { ...picked, size: bytes, bytes: { length: bytes } }, { ...metadata, ...context },
    );
    return singleUploadNeed({
        method,
        descriptor,
        source,
        perByte,
        compiledBytes: compiled(size),
        leastCompiledBytes: compiled(leastSize),
        extraVbytes,
    });
}

/**
 * @param {object} args
 * @param {object} args.messaging
 * @param {string} args.chainId
 * @param {ReturnType<typeof import('../components/UploadMethodField.jsx').useUploadMethod>} args.upload
 * @param {ReturnType<typeof import('./useUploadNetworkFee.js').useUploadNetworkFee>} args.fee  the Network fee line
 * @param {boolean} [args.gated]
 * @param {boolean} [args.paused]   an upload is running and spending this balance
 * @param {unknown} [args.stopped]  the error a multi-part upload stopped with
 * @returns {{ ticker: string, need: number | null, least: number | null, balance: number | null, short: boolean, coinsInUpload: boolean, covers: number | null,
 *   known: boolean, subject: object, refused: boolean, refusals: number,
 *   refuse: (err: unknown) => boolean, takeFocus: () => boolean }}
 *   base units, and `covers` in bytes. `least` stands beside a `need` the address never holds at once. `refuse` takes a failed Publish: true when
 *   it was a shortage, which then shows here and nowhere else on the form.
 */
export function useUploadFunds({
    messaging, chainId, upload, fee, gated = false, paused = false, stopped = null,
}) {
    const { extraVbytes, priced } = fee;
    const { descriptor, fromAddress, feeEstimate, file, metadata, context, compiledBytesFor } = upload.request;
    const [hidden] = useBalancesHidden();
    const ticker = descriptor ? String(tickerForDescriptor(descriptor) || '').toUpperCase() : '';
    const address = fromAddress?.address || '';
    const size = file ? (file.bytes?.length ?? file.size ?? 0) : 0;
    // One number per picked file, so an edited name re-reads nothing.
    const source = file?.bytes ?? file?.file ?? null;
    const pick = useMemo(() => (source ? {} : null), [source]);
    const fileKey = pick && size > 0 ? pick : null;

    const live = Boolean(fileKey && chainId && address && !hidden && !paused);
    const addressKey = `${chainId}|${address}`;
    const readKey = useMemo(() => (live ? { addressKey } : null), [live, addressKey, fileKey]);
    const [funds, refresh] = useKeyedRead(readKey, async () => {
        if (typeof messaging?.getAddressBalances !== 'function') return null;
        const balances = await messaging.getAddressBalances(chainId, address);
        const free = spendableCoins(balances, ticker);
        return free === null ? null : { free, inUpload: Number(balances.native.heldForUpload ?? 0) };
    });
    const balance = funds?.free ?? null;
    // The form's own quote has read a file held by reference already.
    const quoted = upload.multipart?.stored;
    const read = useStoredFileSize(live && quoted === undefined ? file : null, fileKey);
    const stored = quoted === undefined ? read : quoted;

    // Typed text counts once typing pauses, like in the fee line; the rate and the name at once.
    const typed = JSON.stringify(metadata || {});
    const metadataKey = useSettled(typed, UPLOAD_METADATA_SETTLE_MS);
    const contextKey = JSON.stringify(context || {});
    const pending = upload.multipart?.options?.[upload.method]?.pending === true;
    const ready = live && priced && !pending && balance !== null && stored !== null;
    const inMultipart = upload.multipart?.options?.[upload.method]?.multipart === true;
    const perByte = feeEstimate?.unit
        ? displayRateToPerByte(feeEstimate.unit, Number(feeEstimate.rateValue))
        : null;

    const sums = useMemo(() => {
        if (!ready || !(perByte > 0)) return null;
        try {
            return needOf({
                upload, perByte, picked: file, stored: stored.bytes, gated, extraVbytes, metadata: JSON.parse(metadataKey), context,
            });
        } catch {
            return null;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, perByte, file, stored?.bytes, metadataKey, contextKey, upload.method, inMultipart, gated, extraVbytes, descriptor, address]);
    const short = Boolean(sums) && balance < sums.minimum;
    // The coins an unfinished upload set aside would cover it.
    const coinsInUpload = short && funds.inUpload > 0 && balance + funds.inUpload >= sums.minimum;

    // A refusal belongs to the upload it was given for and to the balance it was read with.
    const subject = useMemo(() => ({}), [fileKey, addressKey]);
    const asked = useMemo(
        () => ({}),
        [subject, feeEstimate?.unit, feeEstimate?.rateValue, upload.method, file?.name, typed, contextKey],
    );
    const [refusal, setRefusal] = useState(/** @type {any} */ (null));
    const refused = refusal?.asked === asked;
    const latest = useRef(/** @type {any} */ (null));
    latest.current = { asked, funds: { need: sums?.need ?? null, least: sums?.minimum ?? null, balance } };
    const focusDue = useRef(false);
    const [refusals, setRefusals] = useState(0);
    const refuse = (err) => {
        const shortage = uploadShortage(err, latest.current.funds);
        setRefusal(shortage ? { ...shortage, asked: latest.current.asked, read: null } : null);
        if (!shortage) return false;
        focusDue.current = true;
        setRefusals((n) => n + 1);
        return true;
    };
    const takeFocus = () => {
        const due = focusDue.current;
        focusDue.current = false;
        return due;
    };
    useEffect(() => { if (stopped) refuse(stopped); }, [stopped]);
    useEffect(() => {
        if (!refusal || balance === null) return;
        if (refusal.read === null) setRefusal({ ...refusal, read: balance });
        else if (refusal.read !== balance) setRefusal(null);
    }, [refusal, balance]);

    useEffect(
        () => (short || refused ? startVisibleInterval(refresh, UPLOAD_FUNDS_REFRESH_MS) : undefined),
        [short, refused],
    );

    // The coin list is read only to answer how large a file would fit.
    const coinsKey = useMemo(() => (short && balance > 0 ? {} : null), [short, balance]);
    const [coinCount] = useKeyedRead(coinsKey, async () => (
        typeof messaging?.getAddressUtxos === 'function'
            ? spendableCoinCount(await messaging.getAddressUtxos(chainId, address), balance)
            : null
    ));
    const covers = useMemo(() => {
        if (!short || !coinCount) return null;
        return largestCoveredFile({
            balance,
            below: size,
            needFor: (bytes) => singleUploadNeed({
                method: upload.method,
                descriptor,
                source: fromAddress,
                perByte,
                compiledBytes: compiledBytesFor(
                    { ...file, size: bytes, bytes: { length: bytes } }, { ...JSON.parse(metadataKey), ...context },
                ),
                inputs: coinCount,
                extraVbytes,
            })?.need ?? null,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [short, coinCount, sums]);

    return {
        ticker,
        need: refused ? refusal.need : sums?.need ?? null,
        least: refused ? refusal.least ?? null : leastWorthNaming({ need: sums?.need, least: sums?.minimum }),
        balance: refused ? refusal.balance : balance,
        short: short || refused,
        coinsInUpload: coinsInUpload && !refused,
        covers,
        known: refused || sums !== null,
        subject,
        refused,
        refusals,
        refuse,
        takeFocus,
    };
}
