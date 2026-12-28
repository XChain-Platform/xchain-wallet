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
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/actionDetail.js';
import { bridgeOutNotOpenMessage, isBridgeOutRefusal } from '../utils/preflightFindingKey.js';
import { neutralizeControlText } from '../utils/textHardening.js';

const MAX_REASON_LENGTH = 300;
// The one refusal written after the code ran: its start-up method stopped.
const CONSTRUCTOR_REFUSED = /^invalid:\s*constructor\b/;

/** A mined transfer to another chain that the network refused as no longer open. */
function isRefusedBridgeOut(entry) {
    const raw = entry?.raw || {};
    return String(entry?.action || '').toUpperCase() === 'XBRIDGE' && isBridgeOutRefusal(raw.status ?? raw.STATUS);
}

/**
 * How a mined contract call or publish ended, when it did not go through.
 * `failed`: the contract's code ran and stopped. `not-run`: the network
 * refused the action, so no code ran. A transfer to another chain that is no
 * longer open is `not-run` too.
 *
 * @param {any} entry  a History entry
 * @returns {'failed' | 'not-run' | null}
 */
export function contractActionOutcome(entry) {
    const action = String(entry?.action || '').toUpperCase();
    if (!(Number(entry?.blockIndex) > 0)) return null;
    if (isRefusedBridgeOut(entry)) return 'not-run';
    if (action !== 'EXECUTE' && action !== 'DEPLOY') return null;
    const raw = entry.raw || {};
    const status = String(raw.status ?? raw.STATUS ?? '').trim().toLowerCase();
    if (['failed', 'out_of_resource', 'reverted'].includes(status) || CONSTRUCTOR_REFUSED.test(status)) return 'failed';
    return /^invalid(?::|$)/.test(status) || raw.valid === 0 || raw.valid === false ? 'not-run' : null;
}

/**
 * The sentence for a contract action that did not go through, with its reason
 * when the wallet has one. The History row carries no contract reason, so it is
 * read once, only for an action that failed. '' while that read is under way.
 *
 * @param {{ entry: any, messaging: any, enabled?: boolean }} args
 * @returns {string}
 */
export function useContractOutcome({ entry, messaging, enabled = true }) {
    const outcome = contractActionOutcome(entry);
    const raw = entry?.raw || {};
    // An 'invalid' status is its own reason: 'invalid: insufficient funds'.
    const status = String(raw.status ?? raw.STATUS ?? '');
    const known = raw.error_message || (outcome === 'not-run' || /^\s*invalid:/i.test(status)
        ? status.replace(/^\s*invalid:?\s*/i, '')
        : '');
    const chainId = entry?.chainId;
    const actionIndex = String(entry?.actionIndex ?? '');
    const canRead = Boolean(outcome && !known && enabled && chainId && actionIndex
        && typeof messaging?.getActionByIndex === 'function');
    const readKey = canRead ? `${chainId}:${actionIndex}` : '';
    const [read, setRead] = useState({ key: '', reason: '' });

    useEffect(() => {
        if (!readKey) return undefined;
        let active = true;
        const settle = (reason) => { if (active) setRead({ key: readKey, reason }); };
        messaging.getActionByIndex({ chainId, actionIndex })
            .then((answer) => {
                const row = [answer?.data ?? answer].flat()[0];
                settle(row?.action?.error_message || row?.error_message || '');
            })
            .catch(() => settle(''));
        return () => { active = false; };
    }, [readKey, messaging, chainId, actionIndex]);

    if (!outcome || (readKey && read.key !== readKey)) return '';
    if (isRefusedBridgeOut(entry)) return bridgeOutNotOpenMessage({ data: { chainId } });
    const reason = neutralizeControlText(known || (readKey ? read.reason : ''), { maxLength: MAX_REASON_LENGTH });
    if (outcome === 'failed') {
        return reason ? t('actionDetail.contract.failedReason', { reason }) : t('actionDetail.contract.failedNoReason');
    }
    return reason ? t('actionDetail.contract.notRunReason', { reason }) : t('actionDetail.contract.notRunNoReason');
}
