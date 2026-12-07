import '../../i18n/locales/en/screens/g16.js';
import { t } from '../../i18n/index.js';
// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// One catalog of the fiat currencies the wallet names anywhere: the Settings
// display currencies and the currencies the protocol prices in. Each entry is
// the ISO code, its full name and a one-line description, so the Fiat currency
// field, its picker page and Settings all read the same words.

import { SUPPORTED_DISPLAY_CURRENCIES } from './displayCurrency.js';

/** @typedef {{ code: string, name: string, description: string }} FiatCurrency */

function catalogEntry(code, getName, getDescription) {
    return Object.freeze({
        code,
        get name() { return getName(); },
        get description() { return getDescription(); },
    });
}

/** @type {Readonly<Record<string, FiatCurrency>>} */
const CATALOG = Object.freeze({
    USD: catalogEntry('USD', () => t('screen.fiatCurrencies.usdName', {}, 'US Dollar'), () => t('screen.fiatCurrencies.officialCurrencyOfTheUnitedStates', {}, 'Official currency of the United States')),
    EUR: catalogEntry('EUR', () => t('screen.fiatCurrencies.eurName', {}, 'Euro'), () => t('screen.fiatCurrencies.sharedCurrencyOfTheEuroArea', {}, 'Shared currency of the euro area')),
    GBP: catalogEntry('GBP', () => t('screen.fiatCurrencies.gbpName', {}, 'British Pound'), () => t('screen.fiatCurrencies.officialCurrencyOfTheUnitedKingdom', {}, 'Official currency of the United Kingdom')),
    JPY: catalogEntry('JPY', () => t('screen.fiatCurrencies.jpyName', {}, 'Japanese Yen'), () => t('screen.fiatCurrencies.officialCurrencyOfJapan', {}, 'Official currency of Japan')),
    CNY: catalogEntry('CNY', () => t('screen.fiatCurrencies.cnyName', {}, 'Chinese Yuan'), () => t('screen.fiatCurrencies.officialCurrencyOfMainlandChina', {}, 'Official currency of mainland China')),
    AUD: catalogEntry('AUD', () => t('screen.fiatCurrencies.audName', {}, 'Australian Dollar'), () => t('screen.fiatCurrencies.officialCurrencyOfAustralia', {}, 'Official currency of Australia')),
    CAD: catalogEntry('CAD', () => t('screen.fiatCurrencies.cadName', {}, 'Canadian Dollar'), () => t('screen.fiatCurrencies.officialCurrencyOfCanada', {}, 'Official currency of Canada')),
    CHF: catalogEntry('CHF', () => t('screen.fiatCurrencies.chfName', {}, 'Swiss Franc'), () => t('screen.fiatCurrencies.officialCurrencyOfSwitzerland', {}, 'Official currency of Switzerland')),
    INR: catalogEntry('INR', () => t('screen.fiatCurrencies.inrName', {}, 'Indian Rupee'), () => t('screen.fiatCurrencies.officialCurrencyOfIndia', {}, 'Official currency of India')),
    BRL: catalogEntry('BRL', () => t('screen.fiatCurrencies.brlName', {}, 'Brazilian Real'), () => t('screen.fiatCurrencies.officialCurrencyOfBrazil', {}, 'Official currency of Brazil')),
    MXN: catalogEntry('MXN', () => t('screen.fiatCurrencies.mxnName', {}, 'Mexican Peso'), () => t('screen.fiatCurrencies.officialCurrencyOfMexico', {}, 'Official currency of Mexico')),
    ZAR: catalogEntry('ZAR', () => t('screen.fiatCurrencies.zarName', {}, 'South African Rand'), () => t('screen.fiatCurrencies.officialCurrencyOfSouthAfrica', {}, 'Official currency of South Africa')),
    KRW: catalogEntry('KRW', () => t('screen.fiatCurrencies.krwName', {}, 'South Korean Won'), () => t('screen.fiatCurrencies.officialCurrencyOfSouthKorea', {}, 'Official currency of South Korea')),
});

// The 12 fiats the protocol prices in (xchain-indexer config FIATS, mirrored
// in the SDK's VALID_FIAT_CODES), in the order the forms have always offered
// them. A PRICE or DISPENSER naming anything else is refused on chain.
export const PROTOCOL_FIAT_CODES = Object.freeze([
    'USD', 'CAD', 'AUD', 'MXN', 'GBP', 'JPY', 'CNY', 'CHF', 'BRL', 'INR', 'EUR', 'KRW',
]);

/** The catalog entry for a code, or null when the wallet does not know it. */
export function fiatCurrency(code) {
    const key = String(code || '').trim().toUpperCase();
    return CATALOG[key] || null;
}

/**
 * The catalog entries for `codes`, in that order; unknown codes still list,
 * named by their code, so a caller's set is never silently narrowed.
 *
 * @param {readonly string[]} [codes] defaults to the Settings display currencies
 * @returns {FiatCurrency[]}
 */
export function fiatCurrencies(codes = SUPPORTED_DISPLAY_CURRENCIES) {
    return codes.map((code) => fiatCurrency(code) || { code, name: code, description: '' });
}

/** The currency's narrow symbol ("$", "€", "¥"), or the code when Intl has none. */
export function fiatCurrencySymbol(code) {
    try {
        const parts = new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: code,
            currencyDisplay: 'narrowSymbol',
        }).formatToParts(0);
        return parts.find((part) => part.type === 'currency')?.value || code;
    } catch {
        return code;
    }
}

/** True when the currency matches a search by code, name or description. */
export function fiatCurrencyMatches(currency, query) {
    const q = String(query || '').trim().toLocaleLowerCase();
    if (!q) return true;
    return [currency.code, currency.name, currency.description]
        .some((text) => String(text || '').toLocaleLowerCase().includes(q));
}
