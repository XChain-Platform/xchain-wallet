// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// What the Issue Token form says when a subtoken's own name holds a dot. The
// Subtoken template is already chosen there, so the text says what to enter
// instead of naming the template. Each text shows in the notice at the top and
// under the name field, and nothing is composed or corrected.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { TokenWizard } from '../../../packages/core/src/shared/routes/TokenWizard.jsx';
import { setLocale } from '../../../packages/core/src/i18n/index.js';
import { ownedTokensFor, pickParentToken } from '../../helpers/issueParentPicker.js';

const CHAIN = 'bitcoin-regtest';
const WALLET = 'w-subtoken-name';
const ADDR = {
    id: 'addr-1',
    address: 'bcrt1qexampleexampleexampleexampleexample0',
    publicKey: '02ab',
    derivationPath: "m/84'/1'/0'/0/0",
    source: 'hd',
};
const LONG_PARENT = 'P'.repeat(120);
const PARENTS = ['HASHWALL', 'HASHWALL.ART', 'OTHER', 'CALLBACK', 'Mixed', '{child}', LONG_PARENT];

const FULL = 'Enter only "WHITEPAPER". "HASHWALL." is added for you.';
const DOT = 'Enter only the subtoken\'s own name, without a dot. "HASHWALL." is added in front of it.';
const NO_PARENT = "Pick the parent token, then enter only the subtoken's own name, without a dot.";
const NORMAL = 'Ticker cannot contain a dot. A dotted name is a subtoken: create one with the Subtoken template.';

let messaging;

function mount(parent) {
    messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [ADDR] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: ADDR }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full', activeNetwork: 'regtest' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        listContacts: vi.fn().mockResolvedValue([]),
        getOwnedTokens: ownedTokensFor(vi.fn, ADDR.address, PARENTS),
        getTokenInfo: vi.fn(({ tick }) => Promise.resolve(
            PARENTS.includes(tick) ? { creator: ADDR.address } : {},
        )),
        composeForConfirm: vi.fn().mockResolvedValue({
            psbt: 'aa00', encoding: 'psbt', actionString: 'ACT', version: 0,
        }),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] }),
    };
    render(React.createElement(
        MessagingProvider,
        { shell: 'web', messaging },
        React.createElement(TokenWizard, {
            walletId: WALLET,
            onBack() {},
            ...(parent ? { initialChainId: CHAIN, initialParentTick: parent } : {}),
        }),
    ));
}

const nameField = () => document.getElementById('issue-ticker');
const noticeLines = () => [...document.querySelectorAll('[data-form-errors] [data-error-for="issue-ticker"]')]
    .map((line) => line.textContent);
const fieldError = () => document.getElementById('issue-ticker-error')?.textContent;

async function chooseTemplate(current, next) {
    fireEvent.click(await screen.findByRole('button', { name: current }));
    fireEvent.click(screen.getByRole('option', { name: next }));
}

async function enter(name) {
    await waitFor(() => expect(nameField()).toBeTruthy());
    fireEvent.change(nameField(), { target: { value: name } });
    await waitFor(() => expect(screen.getByLabelText('From address').value).toBe(ADDR.address));
    fireEvent.click(document.querySelector('form button[type="submit"]'));
}

/** The one text is in both places, the typed name is untouched, and nothing was composed. */
async function expectBoth(text, typed) {
    await waitFor(() => expect(noticeLines()).toEqual([text]));
    expect(fieldError()).toBe(text);
    expect(nameField().getAttribute('aria-invalid')).toBe('true');
    expect(nameField().value).toBe(typed);
    expect(messaging.composeForConfirm).not.toHaveBeenCalled();
}

afterEach(() => {
    setLocale('en');
    cleanup();
    localStorage.clear();
});

describe('a dot in a subtoken name', () => {
    it.each([
        ['the full name', 'HASHWALL', 'HASHWALL.WHITEPAPER', FULL],
        ['the full name in small letters', 'HASHWALL', 'hashwall.WHITEPAPER', FULL],
        ['the full name between spaces', 'HASHWALL', '  HASHWALL.WHITEPAPER ', FULL],
        ['a parent with small letters', 'Mixed', 'MIXED.Kid', 'Enter only "Kid". "Mixed." is added for you.'],
        ['the full name under a subtoken', 'HASHWALL.ART', 'HASHWALL.ART.ONE', 'Enter only "ONE". "HASHWALL.ART." is added for you.'],
        ['another name with a dot', 'HASHWALL', 'OTHER.WHITEPAPER', DOT],
        ['a name that only starts like the parent', 'HASHWALL', 'HASHWALLS.WHITEPAPER', DOT],
        ['a second dot after the parent', 'HASHWALL', 'HASHWALL.A.B', DOT],
        ['the parent and nothing after it', 'HASHWALL', 'HASHWALL.', DOT],
        ['the parent and a name that is refused too', 'HASHWALL', 'HASHWALL.TWO WORDS', DOT],
    ])('says what to enter for %s', async (_label, parent, typed, text) => {
        mount(parent);
        await enter(typed);
        await expectBoth(text, typed);
    });

    it('asks for the parent first when none is chosen', async () => {
        mount();
        await chooseTemplate(/^Select template/, /^Subtoken/);
        await enter('HASHWALL.WHITEPAPER');
        await expectBoth(NO_PARENT, 'HASHWALL.WHITEPAPER');
    });

    it('stays at the name field when a name holds a word of another field', async () => {
        mount('CALLBACK');
        await enter('CALLBACK.DESCRIPTION');
        await expectBoth('Enter only "DESCRIPTION". "CALLBACK." is added for you.', 'CALLBACK.DESCRIPTION');
    });

    it('shows signs in a name as they are', async () => {
        mount('{child}');
        await enter('{child}.<b>#{parent}');
        await expectBoth('Enter only "<b>#{parent}". "{child}." is added for you.', '{child}.<b>#{parent}');
    });

    it('shows a very long name in full', async () => {
        const typed = `${LONG_PARENT}.${'C'.repeat(129)}`;
        mount(LONG_PARENT);
        await enter(typed);
        await expectBoth(`Enter only "${'C'.repeat(129)}". "${LONG_PARENT}." is added for you.`, typed);
    });

    it('drops a text about the old parent when another one is picked', async () => {
        mount('HASHWALL');
        await enter('HASHWALL.WHITEPAPER');
        await expectBoth(FULL, 'HASHWALL.WHITEPAPER');
        await pickParentToken('OTHER');
        await waitFor(() => expect(noticeLines()).toEqual([]));
        expect(fieldError()).toBeUndefined();
        fireEvent.click(document.querySelector('form button[type="submit"]'));
        await expectBoth(
            'Enter only the subtoken\'s own name, without a dot. "OTHER." is added in front of it.',
            'HASHWALL.WHITEPAPER',
        );
    });

    it('keeps the other name rules as they were', async () => {
        mount('HASHWALL');
        await enter('^1.A');
        await expectBoth('Ticker cannot contain ^. That form is reserved for token IDs.', '^1.A');
    });

    it('still composes the name alone under its parent', async () => {
        mount('HASHWALL');
        await enter('WHITEPAPER');
        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalled(), { timeout: 3000 });
        expect(messaging.composeForConfirm.mock.calls[0][0].actionData.params.TICK).toBe('HASHWALL.WHITEPAPER');
    });

    it('leaves the text of a normal token alone, and drops it when Subtoken is chosen', async () => {
        mount();
        await enter('HASHWALL.WHITEPAPER');
        await expectBoth(NORMAL, 'HASHWALL.WHITEPAPER');
        await chooseTemplate(/^Select template/, /^Subtoken/);
        await waitFor(() => expect(noticeLines()).toEqual([]));
        expect(fieldError()).toBeUndefined();
    });
});

describe('a dot in a subtoken name, in the other languages', () => {
    it.each([
        ['ar', 'أدخل "\u2066WHITEPAPER\u2069" فقط. تُضاف "\u2066HASHWALL.\u2069" تلقائيًا.'],
        ['es', 'Introduce solo «WHITEPAPER». «HASHWALL.» se añade automáticamente.'],
        ['ja', '「WHITEPAPER」だけを入力してください。「HASHWALL.」は自動的に追加されます。'],
        ['ko', '"WHITEPAPER"만 입력하세요. "HASHWALL."은(는) 자동으로 추가됩니다.'],
        ['pt-BR', 'Digite apenas "WHITEPAPER". "HASHWALL." é adicionado automaticamente.'],
        ['ru', 'Введите только «WHITEPAPER». «HASHWALL.» добавляется автоматически.'],
        ['zh-CN', '只需输入“WHITEPAPER”。“HASHWALL.”会自动添加。'],
    ])('shows the text in both places in %s', async (locale, text) => {
        await act(async () => { await setLocale(locale); });
        mount('HASHWALL');
        await waitFor(() => expect(nameField()).toBeTruthy());
        fireEvent.change(nameField(), { target: { value: 'HASHWALL.WHITEPAPER' } });
        await waitFor(() => expect(messaging.getOwnedTokens).toHaveBeenCalled());
        fireEvent.click(document.querySelector('form button[type="submit"]'));
        await expectBoth(text, 'HASHWALL.WHITEPAPER');
    });
});
