// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { Psbt, script } from 'bitcoinjs-lib';
import formats from 'xchain-sdk/src/protocol/formats.js';
import { parse } from 'xchain-sdk/src/decoder/parse.js';
import { envelopeLeafFromPsbtInput } from 'xchain-sdk/src/cosigner/envelope.js';

const REST_ACTIONS = new Set(['LIST', 'DEPLOY', 'EXECUTE']);

/**
 * Decode the wallet-supported rest-field action from a Taproot reveal.
 *
 * @param {string} revealPsbt
 * @returns {{ ok: boolean, actionString?: string, action?: string, version?: number, params?: object, reason?: string }}
 */
export function decodeEnvelopeRestAction(revealPsbt) {
    let psbt;
    try {
        psbt = /^[0-9a-fA-F]+$/.test(revealPsbt)
            ? Psbt.fromHex(revealPsbt)
            : Psbt.fromBase64(revealPsbt);
    } catch {
        return failure('PSBT_PARSE_FAILED');
    }

    const leaf = envelopeLeafFromPsbtInput(psbt.data?.inputs?.[0]);
    if (!leaf) return failure('NO_ENVELOPE');

    let pushes;
    try { pushes = script.decompile(leaf.payload); } catch { return failure('INNER_DECOMPILE_FAILED'); }
    if (!pushes || !(pushes[0] instanceof Uint8Array)) return failure('INNER_DECOMPILE_FAILED');

    let actionString;
    try { actionString = new TextDecoder('utf-8', { fatal: true }).decode(pushes[0]); } catch {
        return failure('NOT_UTF8');
    }

    const decoded = parse(actionString, { validate: false, strictWire: true, carrier: 'TAPROOT' });
    if (!decoded?.ok) return failure(decoded?.code || 'UNDECODABLE');
    if (!REST_ACTIONS.has(decoded.action)) return failure('UNSUPPORTED_ACTION');

    const format = formats[decoded.action]?.[decoded.version];
    const fields = typeof format === 'string' ? format.split('|') : [];
    if (!fields.at(-1)?.startsWith('...')) return failure('NOT_REST_FIELD_FORMAT');

    return { ...decoded, actionString };
}

function failure(reason) {
    return { ok: false, reason };
}
