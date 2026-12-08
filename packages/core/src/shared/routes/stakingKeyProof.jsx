// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The staking form's key-ownership step. An action that claims a new signing
// key (a new network stake, a contract stake, either delegation) must carry a
// KEY_PROOF: an Ed25519 signature by that key over the source, chain and
// action. The secret is typed into this form only, signs once on this device
// at the Review press and is cleared at once; only the signature joins the
// params, so no secret reaches messaging, storage or the network.

import '../../i18n/locales/en/screens/g13Staking.js';
import { useEffect, useState } from 'react';
import { Input } from '@xchain-wallet/core/ui';
import { t } from '../../i18n/index.js';
import { tickerForCoin } from '../../registry/coinTicker.js';
import {
    keyProofRequired,
    parseSigningKeySecret,
    signKeyProof,
} from '../../flows/signingKeyCheck.js';

/**
 * Which proof the current action needs, or null for an action that names no
 * new key (unstake, claim, revoke, and a top-up of a key this address owns).
 *
 * @param {{ isContract: boolean, isNetworkStake: boolean, currentAction: string, stakeMode: string }} form
 * @returns {{ action: string, version: string, pubkeyField: string, contract: boolean } | null}
 */
export function keyProofPlan({ isContract, isNetworkStake, currentAction, stakeMode }) {
    if (isContract) {
        if (currentAction === 'stake') return { action: 'STAKE', version: '3', pubkeyField: 'SIGNING_PUBKEY', contract: true };
        if (currentAction === 'delegate') return { action: 'DELEGATE', version: '1', pubkeyField: 'SIGNING_PUBKEY', contract: true };
        return null;
    }
    if (isNetworkStake) {
        return stakeMode === '1' ? { action: 'STAKE', version: '1', pubkeyField: 'SIGNING_PUBKEY', contract: false } : null;
    }
    if (currentAction === 'delegate') return { action: 'DELEGATE', version: '0', pubkeyField: 'NEW_SIGNING_PUBKEY', contract: false };
    return null;
}

const MESSAGES = {
    required: () => t('screen.StakingForm.enterSigningKeySecret', undefined, 'Enter the signing key secret. The network accepts a new signing key only with proof that you hold it.'),
    format: () => t('screen.StakingForm.signingKeySecretFormat', undefined, 'The signing key secret must be 64 hexadecimal characters or a SIGNING_PRIVKEY_SECRET line.'),
    mismatch: () => t('screen.StakingForm.signingKeySecretMismatch', undefined, "This secret doesn't belong to the signing public key above. Check both and try again."),
};

/**
 * Holds the secret field and the last proof it produced. `prove` runs at the
 * Review press: it signs when a secret is present, reuses the last proof when
 * nothing it binds has changed, and otherwise returns the refusal to show.
 */
export function useStakingKeyProof() {
    const [secret, setSecret] = useState('');
    const [proof, setProof] = useState(/** @type {{ binding: string, value: string } | null} */ (null));

    /**
     * @param {{ plan: ReturnType<typeof keyProofPlan>, chainId: string,
     *           descriptor: { networkKind?: string, coin?: string } | null,
     *           source: string, params: Record<string, string> }} input
     * @returns {{ params: Record<string, string> } | { error: string }}
     */
    function prove({ plan, chainId, descriptor, source, params }) {
        if (!plan) return { params };
        const pubkey = String(params[plan.pubkeyField] || '').trim().toLowerCase();
        const context = {
            networkKind: descriptor?.networkKind,
            coin: tickerForCoin(descriptor?.coin),
            source,
            action: plan.action,
            version: plan.version,
            ...(plan.contract ? { targetContractIndex: params.TARGET_CONTRACT_INDEX, tick: params.TICK } : {}),
        };
        const binding = JSON.stringify([chainId, pubkey, context]);
        if (secret.trim()) {
            const seed = parseSigningKeySecret(secret);
            setSecret('');
            if (!seed) return { error: MESSAGES.format() };
            let value;
            try {
                value = signKeyProof(seed, pubkey, context);
            } catch {
                setProof(null);
                return { error: MESSAGES.mismatch() };
            }
            setProof({ binding, value });
            return { params: { ...params, KEY_PROOF: value } };
        }
        if (proof && proof.binding === binding) return { params: { ...params, KEY_PROOF: proof.value } };
        if (keyProofRequired(chainId)) return { error: MESSAGES.required() };
        return { params };
    }

    // A changed key drops the proof that named the old one.
    const reset = () => { setProof(null); };

    return { secret, setSecret, ready: proof !== null, prove, reset };
}

/**
 * The masked secret field shown under the signing key while the action needs
 * a proof.
 *
 * @param {{ secret: string, onSecret: (value: string) => void, ready: boolean }} props
 */
export function KeyProofField({ secret, onSecret, ready }) {
    // An action that needs no proof hides the field; the secret goes with it.
    useEffect(() => () => onSecret(''), [onSecret]);
    return (
        <Input
            type="password"
            revealable
            label={t('screen.StakingForm.signingKeySecret', undefined, 'Signing key secret')}
            help={t('screen.StakingForm.signingKeySecretHelp', undefined, 'The 64-character hex private seed of this signing key, or its SIGNING_PRIVKEY_SECRET line. The wallet signs a one-time proof that you hold the key on this device and clears the field. The secret is never saved or sent.')}
            hint={ready && !secret
                ? t('screen.StakingForm.keyProofReady', undefined, 'Proof of key ownership signed. The secret was cleared.')
                : undefined}
            value={secret}
            onChange={(e) => onSecret(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
        />
    );
}
