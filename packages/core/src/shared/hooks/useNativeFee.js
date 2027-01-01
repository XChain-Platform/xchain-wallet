// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// useNativeFee (PC-51): the one place a form keeps its "pay the protocol
// fee in the native coin" setting. Every fee-bearing authoring form mounts
// the same NativeFeeToggle and must thread the SAME flag through up to
// three submit paths (legacy submit, compose preview, watcher
// encode-only); before this hook each form re-implemented the state and
// the `|| undefined` payload normalization, and a form that forgot one
// path silently dropped the fee mode on that lane. Centralizing here
// also gives any future quoteNativeFee preview / >1% re-quote rail a
// single adoption point instead of another ~15-form sweep.
//
// Two ways to pay exist: a native-coin output, or a debit of the payer's
// XCHAIN balance. Bitcoin has always had both, with XCHAIN as the default. On
// every other chain the coin output is the default, and the XCHAIN balance is
// offered only where the chain's own servers say they accept it
// (`xchainFeeAccepted` in the fee schedule). A server that does not send that
// field leaves today's rule: the coin output is the protocol fee there, so the
// flag is forced on and the toggle is a statement rather than a choice. An
// action composed without the output on such a chain indexes
// `invalid: insufficient fee (native coin output required)` after paying a
// real miner fee, which is why silence is never read as a yes.

import { useCallback, useState } from 'react';
import { isNativeFeeMandatory } from '../../registry/nativeFee.js';
import { useFeeSchedule } from './useFeeSchedule.js';

/**
 * @param {{ coin?: string } | string | null | undefined} [chainOrCoin]
 *   the chain the action will be submitted on: a descriptor, a chain id
 *   ('litecoin-regtest'), a coin id ('litecoin'), or a ticker ('LTC').
 * @param {{ messaging?: object, chainId?: string | null }} [server]
 *   where to read which ways to pay the chain accepts. Omitted by a surface
 *   that does not offer the choice, which then keeps the rule by coin.
 * @returns {{
 *   payFeeInNativeCoin: boolean,
 *   setPayFeeInNativeCoin: (next: boolean, forChainId?: string) => void,
 *   mandatory: boolean,
 *   flag: true | false | undefined,
 *   toggleProps: { checked: boolean, onChange: (next: boolean) => void, mandatory: boolean },
 * }}
 *   `flag` is what a payload carries: `true` pays in coin, `undefined` leaves
 *   the payload untouched (Bitcoin's XCHAIN default), and `false` states the
 *   user's XCHAIN choice on a chain whose default is coin. Thread it as it is;
 *   `flag || undefined` would drop that choice. `toggleProps` spreads onto the
 *   NativeFeeToggle (the form still passes its own `coinTicker`, which gates
 *   rendering per chain).
 */
export function useNativeFee(chainOrCoin, { messaging, chainId = null } = {}) {
    const [optIn, setOptIn] = useState(false);
    // The chains where the user switched the coin output off, so that a choice
    // made on one never follows them to another.
    const [xchainChosen, setXchainChosen] = useState(() => /** @type {string[]} */ ([]));
    const schedule = useFeeSchedule({ messaging, chainId });
    // Derived per render, not seeded into useState: the chain is usually
    // unknown on the first render (the descriptor resolves once the chain
    // picker settles) and the user can switch chains mid-form, while a state
    // initializer runs once and never again. Deriving keeps the flag tracking
    // the chain instead of whatever it was at mount.
    const coinByDefault = isNativeFeeMandatory(chainOrCoin);
    const answer = schedule?.xchainFeeAccepted;
    const accepted = typeof answer === 'boolean' ? answer : !coinByDefault;
    const mandatory = !accepted;
    const payFeeInNativeCoin = mandatory
        || (coinByDefault ? !xchainChosen.includes(chainId) : optIn);
    const choiceOffChain = coinByDefault && accepted;

    // A form restoring a draft names the draft's own chain, which is not on
    // screen yet. While mandatory the call is still accepted and still
    // ignored: the derived value wins, so no caller can switch the only
    // available fee mode back off.
    const setPayFeeInNativeCoin = useCallback((next, forChainId) => {
        const target = forChainId || chainId;
        if (target && isNativeFeeMandatory(target)) {
            setXchainChosen((prev) => {
                const others = prev.filter((id) => id !== target);
                return next ? others : [...others, target];
            });
        }
        if (forChainId || !choiceOffChain) setOptIn(next);
    }, [chainId, choiceOffChain]);
    const onChange = useCallback((next) => setPayFeeInNativeCoin(next), [setPayFeeInNativeCoin]);

    return {
        payFeeInNativeCoin,
        setPayFeeInNativeCoin,
        mandatory,
        flag: payFeeInNativeCoin ? true : (coinByDefault ? false : undefined),
        toggleProps: { checked: payFeeInNativeCoin, onChange, mandatory },
    };
}
