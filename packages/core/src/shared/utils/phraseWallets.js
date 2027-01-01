// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Which wallet a recovery phrase came from.
//
// BIP39 words open one set of addresses in a standard wallet and another in
// FreeWallet and Dogewallet, and nothing in the words says which. The used
// addresses do: the wallet the person had is the one whose addresses were used.
// The wallet type the person chose is read first, and the other type only when
// that does not settle it, so most imports send no address of a wallet they do
// not open. When both reads leave it open, or any address had no answer, the
// person is asked, so nobody lands in an empty wallet without a word. Only
// addresses leave this module, never the phrase.

import { bip39MnemonicToSeed } from '../../crypto/mnemonic.js';
import { freeWalletMnemonicToSeedBytes } from '../../crypto/freewallet.js';
import { derive, hdKeyFromSeed, zeroDerivedKey } from '../../crypto/hd.js';
import { tickerForCoin } from '../../registry/coinTicker.js';
import { defaultRegistry } from '../../registry/index.js';
import { isFreeWalletFormat } from '../../schemas/constants.js';
import { deriveImportedKeyAddress } from './wifImportPreview.js';
import { withRequestTimeout } from './requestTimeout.js';
import { importPhraseFormats } from './importPhraseCheck.js';

const CHAIN_IDS = ['bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet'];
// A network's addresses fit one explorer batch of 20 for each way.
const STANDARD_INDEXES = { p2wpkh: 6, p2pkh: 6, 'p2sh-p2wpkh': 6 };
const FREEWALLET_INDEXES = { p2pkh: 10, p2wpkh: 10 };
const USAGE_TIMEOUT_MS = 12_000;
// FreeWallet and Dogewallet make 12-word phrases and also open longer ones made
// elsewhere, so a longer phrase is less likely theirs but never certainly not.
const FREEWALLET_MADE_WORDS = 12;

/**
 * @typedef {'bip39' | 'freewallet-bip39' | 'counterwallet-legacy'} PhraseFormat
 * @typedef {{ chainId: string, address: string }} PhraseAddress
 * @typedef {object} PhraseWallet
 * @property {PhraseFormat} format
 * @property {boolean | null} used       null when the check gave no answer
 * @property {string} ticker             the coin of `address`
 * @property {string} address            the first used address, else the wallet's first one
 */

/**
 * The first addresses the phrase opens in one format, the wallet's own first
 * address leading.
 *
 * @param {{ phrase: string, format: PhraseFormat, chainRegistry?: any }} opts
 * @returns {Promise<PhraseAddress[]>}
 */
export async function phraseAddresses({ phrase, format, chainRegistry = defaultRegistry() }) {
    const freeWallet = isFreeWalletFormat(format);
    const seed = freeWallet
        ? freeWalletMnemonicToSeedBytes(phrase, format)
        : await bip39MnemonicToSeed(phrase);
    const root = hdKeyFromSeed(seed);
    seed.fill(0);
    const addresses = [];
    try {
        for (const chainId of CHAIN_IDS) {
            const descriptor = chainRegistry.get(chainId);
            if (!descriptor) continue;
            const keys = new Map();
            for (const [type, count] of Object.entries(freeWallet ? FREEWALLET_INDEXES : STANDARD_INDEXES)) {
                if (!descriptor.addressTypes.includes(type)) continue;
                for (let index = 0; index < count; index += 1) {
                    const path = chainRegistry.derivationPathFor(chainId, type, 0, 0, index, { format });
                    if (!keys.has(path)) {
                        const key = derive(root, path);
                        keys.set(path, key.publicKeyHex);
                        zeroDerivedKey(key);
                    }
                    addresses.push({
                        chainId,
                        address: deriveImportedKeyAddress(descriptor, type, { publicKeyHex: keys.get(path) }),
                    });
                }
            }
        }
    } finally {
        root.wipePrivateData();
    }
    return addresses;
}

/**
 * What the used-address check says about each format, in the given order.
 * `unread` holds the networks that left an address unanswered; those in
 * `skipChains` are not asked and count as unread.
 */
async function readWallets({ phrase, formats, addressUsage, chainRegistry, skipChains = new Set() }) {
    const held = [];
    for (const format of formats) {
        // eslint-disable-next-line no-await-in-loop -- key work on one thread gains nothing from overlap
        held.push({ format, addresses: await phraseAddresses({ phrase, format, chainRegistry }) });
    }
    const all = held.flatMap(({ addresses }) => addresses);
    const items = all.filter(({ chainId }) => !skipChains.has(chainId));
    let answers = new Map();
    if (typeof addressUsage === 'function' && items.length > 0) {
        try {
            const rows = await withRequestTimeout(addressUsage({ items }), USAGE_TIMEOUT_MS);
            answers = new Map(rows.map(({ chainId, address, used }) => [`${chainId}|${address}`, used]));
        } catch {
            // No answer: every address below reads as unknown.
        }
    }
    const usedOf = ({ chainId, address }) => answers.get(`${chainId}|${address}`) ?? null;
    const unread = new Set(all.filter((entry) => usedOf(entry) === null).map(({ chainId }) => chainId));
    const wallets = held.map(({ format, addresses }) => {
        const hit = addresses.find((entry) => usedOf(entry) === true);
        const shown = hit ?? addresses[0];
        return {
            format,
            used: hit ? true : addresses.every((entry) => usedOf(entry) === false) ? false : null,
            ticker: tickerForCoin((chainRegistry ?? defaultRegistry()).get(shown.chainId).coin),
            address: shown.address,
        };
    });
    return { wallets, unread };
}

/**
 * The one format a valid phrase can be imported as with nothing to look up,
 * or null when `findPhraseWallet` has to tell its wallets apart.
 *
 * @param {object} opts   as for `findPhraseWallet`
 * @returns {PhraseFormat | null}
 */
export function settledPhraseFormat({ phrase, freeWalletType, hasPassphrase = false, addressUsage }) {
    if (hasPassphrase) return 'bip39';
    const formats = importPhraseFormats(phrase);
    if (formats.length === 1) return formats[0];
    return !freeWalletType && typeof addressUsage !== 'function' ? 'bip39' : null;
}

/**
 * The format to import a valid phrase as, or the wallets to ask about.
 *
 * @param {object} opts
 * @param {string} opts.phrase             normalized, valid in at least one format
 * @param {boolean} opts.freeWalletType    the Wallet type the person chose
 * @param {boolean} [opts.hasPassphrase]   an extra passphrase exists only in standard wallets
 * @param {(request: { items: PhraseAddress[] }) => Promise<any>} [opts.addressUsage]
 *   the shell's used-address check; a shell without one cannot settle anything
 * @param {any} [opts.chainRegistry]
 * @returns {Promise<{ format: PhraseFormat } | { wallets: PhraseWallet[] }>}
 */
export async function findPhraseWallet({ phrase, freeWalletType, hasPassphrase = false, addressUsage, chainRegistry }) {
    const settled = settledPhraseFormat({ phrase, freeWalletType, hasPassphrase, addressUsage });
    if (settled) return { format: settled };

    const formats = importPhraseFormats(phrase);
    const isChosen = (format) => isFreeWalletFormat(format) === freeWalletType;
    const chosen = await readWallets({
        phrase, formats: formats.filter(isChosen), addressUsage, chainRegistry,
    });
    const used = chosen.wallets.filter((wallet) => wallet.used === true);
    if (chosen.unread.size === 0 && used.length === 1) return { format: used[0].format };

    // A network that just gave no answer is not asked a second time.
    const others = await readWallets({
        phrase, formats: formats.filter((format) => !isChosen(format)), addressUsage, chainRegistry,
        skipChains: chosen.unread,
    });
    const wallets = [...chosen.wallets, ...others.wallets];
    // Only a full answer that found no use anywhere takes a longer phrase as standard.
    if (!freeWalletType && phrase.split(' ').length > FREEWALLET_MADE_WORDS
        && wallets.every((wallet) => wallet.used === false)) {
        return { format: 'bip39' };
    }
    return { wallets: wallets.sort((a, b) => Number(b.used === true) - Number(a.used === true)) };
}
