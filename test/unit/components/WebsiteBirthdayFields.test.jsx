// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { selectOption } from '../../helpers/selectOption.js';
import { WebsiteBirthdayFields } from '../../../packages/core/src/shared/components/contactProfile/WebsiteBirthdayFields.jsx';
import {
    profileFromForm,
    validateProfileForm,
} from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';

function Fields({ initial, onState }) {
    const [state, setState] = useState(initial);
    const change = (next) => {
        setState(next);
        onState?.(next);
    };
    return <WebsiteBirthdayFields state={state} onChange={change} />;
}

describe('WebsiteBirthdayFields', () => {
    it('updates and removes a website', () => {
        let state;
        render(<Fields initial={{ website: { key: 'website-0', value: '' }, birthday: null }} onState={(next) => { state = next; }} />);

        fireEvent.change(screen.getByRole('textbox', { name: 'Website' }), {
            target: { value: 'https://example.test' },
        });
        expect(state.website.value).toBe('https://example.test');
        fireEvent.click(screen.getByRole('button', { name: 'Remove website' }));
        expect(state.website).toBeNull();
    });

    it('keeps a yearless birthday and refuses February 30', () => {
        let state;
        render(<Fields initial={{ website: null, birthday: { key: 'birthday-0', day: '', month: '', year: '' } }} onState={(next) => { state = next; }} />);

        selectOption(screen.getByRole('combobox', { name: 'Day' }), '12');
        selectOption(screen.getByRole('combobox', { name: 'Month' }), '4');
        expect(profileFromForm(state).birthday).toBe('--04-12');
        expect(validateProfileForm(state)).toEqual({});

        selectOption(screen.getByRole('combobox', { name: 'Day' }), '30');
        selectOption(screen.getByRole('combobox', { name: 'Month' }), '2');

        expect(state.birthday).toMatchObject({ day: '30', month: '2', year: '' });
        expect(validateProfileForm(state)).toEqual({
            'profile-birthday': 'Pick a day and month that exist.',
        });
        expect(screen.getByRole('textbox', { name: /Year/ })).toHaveAttribute('inputmode', 'numeric');
    });

    it('uses localized month names and removes the birthday', () => {
        const initial = { website: null, birthday: { key: 'birthday-0', day: '12', month: '3', year: '' } };
        let state;
        render(<WebsiteBirthdayFields state={initial} locale="de" onChange={(next) => { state = next; }} />);

        expect(screen.getByRole('combobox', { name: 'Month' })).toHaveTextContent('März');
        fireEvent.click(screen.getByRole('button', { name: 'Remove birthday' }));
        expect(state.birthday).toBeNull();
    });
});
