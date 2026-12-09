// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A fresh Ed25519 validator signing key for staking specs. The indexer accepts
// a new signing key only with a KEY_PROOF signed by it, so a spec that stakes
// or delegates must hold the secret and type it into the form's proof step.

import { createPrivateKey, createPublicKey, randomBytes } from 'node:crypto';

// PKCS#8 DER header of a raw 32-byte Ed25519 seed.
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

/** @returns {{ seed: string, pubkey: string }} both lowercase hex */
export function newSigningKey() {
    const seed = randomBytes(32);
    const privateKey = createPrivateKey({
        key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
        format: 'der',
        type: 'pkcs8',
    });
    const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
    return { seed: seed.toString('hex'), pubkey: Buffer.from(spki.subarray(-32)).toString('hex') };
}
