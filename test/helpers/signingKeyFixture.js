// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// A validator signing key whose secret the tests hold, so a staking form test
// can name a new key and pass the form's key-ownership step.

import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';

export const KEY_SEED = '01'.repeat(32);
export const KEY_PUB = bytesToHex(ed25519.getPublicKey(hexToBytes(KEY_SEED)));
