// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// LanguageRegionSection: §35.1 Language & Region panel.
//
// Surfaces:
//   - Language picker derives its options from `availableLocales()`.
//     Registered locales surface automatically, while pseudo-RTL stays
//     gated on developer mode.
//
//     Changes persist to `settings.language` and call `i18n.setLocale(next)`
//     so the live UI flips immediately.
//   - Fiat currency picker for fiat-denominated balance / quote
//     surfaces. Persisted to `settings.fiatCurrency`.
//
// Both fields exist on the v1 Settings schema; no migration needed.

import { useRef, useState } from 'react';
import { Icon, InfoTip, Input, Select } from '@xchain-wallet/core/ui';
import { useSettings } from '../../hooks/useSettings.js';
import { useBackHandler } from '../../../ui/backStack.js';
import {
    ROW,
    ROW_COPY,
    ROW_VALUE,
    SettingsLoadError,
    STACK,
    Status,
} from './_settingsPrimitives.jsx';
import { availableLocales, setLocale as setI18nLocale } from '../../../i18n/index.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/settings.js';
import '../../../i18n/locales/en/screens/g02a.js';

// Friendly display names for known locales; we extend this map as
// translations land. Unknown registered locales fall back to their
// bcp47 code when the picker exposes them.
function languageLabels() {
    return /** @type {Record<string, string>} */ ({
        en: t('screen.LanguageRegionSection.english', {}, 'English'),
    });
}

export function buildLanguageOptions(developerMode) {
    const codes = availableLocales();
    return codes
        .filter((code) => developerMode || code !== 'pseudo-rtl')
        .map((code) => ({
            value: code,
            label: languageLabels()[code] || code,
        }));
}

// This list matches the quote currencies offered by the picker. Keeping it
// explicit prevents a valid-looking ISO code from being saved when the price
// source cannot return rates for it.
export const FIAT_CURRENCIES = /** @type {const} */ ([
    { code: 'USD', get name() { return t('screen.LanguageRegionSection.usDollar', {}, 'US Dollar'); } },
    { code: 'EUR', get name() { return t('screen.LanguageRegionSection.euro', {}, 'Euro'); } },
    { code: 'GBP', get name() { return t('screen.LanguageRegionSection.britishPound', {}, 'British Pound'); } },
    { code: 'JPY', get name() { return t('screen.LanguageRegionSection.japaneseYen', {}, 'Japanese Yen'); } },
    { code: 'CNY', get name() { return t('screen.LanguageRegionSection.chineseYuan', {}, 'Chinese Yuan'); } },
    { code: 'AUD', get name() { return t('screen.LanguageRegionSection.australianDollar', {}, 'Australian Dollar'); } },
    { code: 'CAD', get name() { return t('screen.LanguageRegionSection.canadianDollar', {}, 'Canadian Dollar'); } },
    { code: 'CHF', get name() { return t('screen.LanguageRegionSection.swissFranc', {}, 'Swiss Franc'); } },
    { code: 'INR', get name() { return t('screen.LanguageRegionSection.indianRupee', {}, 'Indian Rupee'); } },
    { code: 'BRL', get name() { return t('screen.LanguageRegionSection.brazilianReal', {}, 'Brazilian Real'); } },
    { code: 'MXN', get name() { return t('screen.LanguageRegionSection.mexicanPeso', {}, 'Mexican Peso'); } },
    { code: 'ZAR', get name() { return t('screen.LanguageRegionSection.southAfricanRand', {}, 'South African Rand'); } },
]);

function currencySymbol(code) {
    const parts = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: code,
        currencyDisplay: 'symbol',
    }).formatToParts(0);
    return parts.find((part) => part.type === 'currency')?.value || code;
}

function currencyLabel(currency) {
    return `${currency.name} (${currency.code}) · ${currencySymbol(currency.code)}`;
}

/** The Language row's current value, as the picker names it. */
export function languageSummary(settings) {
    const code = settings?.language || 'en';
    return languageLabels()[code] || code;
}

/** The Currency row's current value: the name and code ("US Dollar (USD)"). */
export function currencySummary(settings) {
    const code = settings?.fiatCurrency || 'USD';
    const known = FIAT_CURRENCIES.find((currency) => currency.code === code);
    return known ? `${known.name} (${known.code})` : code;
}

const CONTROLS = {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    width: 'min(100%, 280px)',
};
const CURRENCY_LIST = {
    position: 'absolute',
    zIndex: 2,
    top: 'calc(100% + var(--xc-space-1))',
    right: 0,
    width: '100%',
    maxHeight: 240,
    overflowY: 'auto',
    background: 'var(--xc-surface-raised)',
    border: '1px solid var(--xc-border)',
    borderRadius: 'var(--xc-radius-sm)',
    boxShadow: 'var(--xc-shadow-md)',
};
const CURRENCY_OPTION = {
    display: 'block',
    width: '100%',
    padding: 'var(--xc-space-2)',
    color: 'var(--xc-text)',
    background: 'transparent',
    border: 0,
    textAlign: 'left',
    font: 'inherit',
    cursor: 'pointer',
};

// `only` renders one control ('language' or 'currency') for its own Settings
// page; with no `only` both rows render.
export function LanguageRegionSection({ only = null } = {}) {
    const show = (part) => !only || only === part;
    const { settings, loading, error, unsupportedFiatCurrency, update } = useSettings();
    const [currencyPickerOpen, setCurrencyPickerOpen] = useState(false);
    const [currencyQuery, setCurrencyQuery] = useState('');
    const [currencyError, setCurrencyError] = useState(/** @type {string | null} */ (null));
    const [languageError, setLanguageError] = useState(/** @type {string | null} */ (null));
    // Counts picker choices so only the newest one may report a failed load:
    // an older choice that a newer pick supersedes is not an error.
    const languagePickRef = useRef(0);

    const pickerInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    const skipOpenOnFocusRef = useRef(false);

    // Closing from an option would unmount the focused button and drop focus
    // to the page, so focus returns to the search field without reopening.
    const closeCurrencyPicker = () => {
        const input = pickerInputRef.current;
        const active = document.activeElement;
        const focusInList = Boolean(input && active && active !== input && input.closest('[data-settings-fill]')?.contains(active));
        setCurrencyPickerOpen(false);
        if (focusInList) {
            skipOpenOnFocusRef.current = true;
            input.focus();
        }
    };

    const closeCurrencyPickerOnFocusLeave = (e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setCurrencyPickerOpen(false);
    };

    useBackHandler(currencyPickerOpen ? closeCurrencyPicker : undefined);

    if (loading) return <Status text={t('common.loading')} />;
    if (error) return <SettingsLoadError error={error} />;
    if (!settings) return <Status text={t('common.settingsUnavailable')} tone="error" />;

    const selectedCurrency = FIAT_CURRENCIES.find((currency) => currency.code === settings.fiatCurrency);
    const normalizedQuery = currencyQuery.trim().toLocaleLowerCase();
    const filteredCurrencies = FIAT_CURRENCIES.filter((currency) =>
        !normalizedQuery
        || currency.code.toLocaleLowerCase().includes(normalizedQuery)
        || currency.name.toLocaleLowerCase().includes(normalizedQuery));
    const LANGUAGES = buildLanguageOptions(settings.developerMode === true);

    const onLanguageChange = async (next) => {
        const pick = ++languagePickRef.current;
        setLanguageError(null);
        try {
            if (!availableLocales().includes(next)) return;
            // Registered locales apply synchronously. Lazy locale chunks
            // finish loading before persistence so a failed chunk cannot
            // become the next launch's saved language.
            const applied = await setI18nLocale(next);
            if (pick !== languagePickRef.current) return;
            if (applied !== next) {
                // The chunk fails to load (offline or a failed fetch): the
                // previous language stays live and a new pick retries it.
                setLanguageError(t('settings.languageRegion.languageUnavailable'));
                return;
            }
            await update({ language: next });
        } catch (_err) { /* never bubble */ }
    };
    const onCurrencySelect = async (next) => {
        setCurrencyError(null);
        closeCurrencyPicker();
        setCurrencyQuery('');
        try { await update({ fiatCurrency: next }); } catch (err) {
            // eslint-disable-next-line no-console
            console.error('fiatCurrency.update failed:', err);
            setCurrencyError(t('settings.appearancePages.currencySaveFailed', {}, "Couldn't save the currency. Try again."));
        }
    };

    return (
        <div style={STACK}>
            {show('language') ? (
            <div style={ROW}>
                <div style={ROW_COPY}>
                    <span style={ROW_VALUE}>
                        {t('settings.languageRegion.language')}{' '}
                        <InfoTip aria={t('settings.help.langRegion.languageLabel')} label={t('settings.help.langRegion.language')} />
                    </span>
                </div>
                <div data-settings-control="">
                    <Select
                        value={settings.language}
                        onChange={(e) => onLanguageChange(e.target.value)}
                        aria-label={t('settings.languageRegion.language')}
                        aria-invalid={languageError ? 'true' : undefined}
                        aria-describedby={languageError ? 'language-error' : undefined}
                    >
                        {LANGUAGES.map((l) => (
                            <Select.Option key={l.value} value={l.value} icon={<Icon.MessageIcon />}>{l.label}</Select.Option>
                        ))}
                    </Select>
                </div>
            </div>
            ) : null}
            {show('currency') ? (
            <div style={ROW}>
                <div style={ROW_COPY}>
                    <span style={ROW_VALUE}>
                        {t('settings.languageRegion.fiatCurrency')}{' '}
                        <InfoTip aria={t('settings.help.langRegion.fiatCurrencyLabel')} label={t('settings.help.langRegion.fiatCurrency')} />
                    </span>
                </div>
                {/* Tabbing out of the field or out of any option closes the list; otherwise it stays open over the rows the focus moved to. */}
                <div data-settings-fill="" style={CONTROLS} onBlur={closeCurrencyPickerOnFocusLeave}>
                    <Input
                        ref={pickerInputRef}
                        type="search"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-controls="fiat-currency-options"
                        aria-expanded={currencyPickerOpen}
                        aria-label={t('settings.languageRegion.fiatCurrency')}
                        aria-invalid={currencyError ? 'true' : undefined}
                        aria-describedby={currencyError ? 'fiat-currency-error' : undefined}
                        placeholder={t('settings.languageRegion.searchByCodeOrName')}
                        value={currencyPickerOpen
                            ? currencyQuery
                            : selectedCurrency ? currencyLabel(selectedCurrency) : ''}
                        onFocus={() => {
                            if (skipOpenOnFocusRef.current) {
                                skipOpenOnFocusRef.current = false;
                                return;
                            }
                            setCurrencyPickerOpen(true);
                            setCurrencyQuery('');
                        }}
                        onChange={(e) => {
                            setCurrencyPickerOpen(true);
                            setCurrencyQuery(e.target.value);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Escape') setCurrencyPickerOpen(false);
                            if (e.key === 'Enter' && filteredCurrencies.length === 1) {
                                e.preventDefault();
                                onCurrencySelect(filteredCurrencies[0].code);
                            }
                        }}
                    />
                    {currencyPickerOpen ? (
                        <div id="fiat-currency-options" role="listbox" aria-label={t('settings.languageRegion.supportedFiatCurrencies')} style={CURRENCY_LIST}>
                            {filteredCurrencies.map((currency) => (
                                <button
                                    key={currency.code}
                                    type="button"
                                    role="option"
                                    aria-selected={currency.code === selectedCurrency?.code}
                                    onClick={() => onCurrencySelect(currency.code)}
                                    title={currencyLabel(currency)}
                                    style={CURRENCY_OPTION}
                                >
                                    {currencyLabel(currency)}
                                </button>
                            ))}
                            {filteredCurrencies.length === 0 ? (
                                <Status text={t('settings.languageRegion.noSupportedCurrenciesMatch')} />
                            ) : null}
                        </div>
                    ) : null}
                </div>
            </div>
            ) : null}
            {languageError ?<Status id="language-error" text={languageError} tone="error" /> : null}
            {currencyError ? <Status id="fiat-currency-error" text={currencyError} tone="error" /> : null}
            {unsupportedFiatCurrency ? (
                <Status
                    text={t('settings.languageRegion.currencyNotSupported', { currency: unsupportedFiatCurrency })}
                    tone="warning"
                />
            ) : null}
        </div>
    );
}
