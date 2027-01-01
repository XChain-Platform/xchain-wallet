// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { IconSelect } from '../../../packages/core/src/ui/IconSelect.jsx';

const OPTIONS = [
    { value: 'private', label: 'Encrypted', sub: 'Private', icon: <span>lock</span> },
    { value: 'public', label: 'Plain text', sub: 'Public', icon: <span>globe</span> },
];

const iconSelectCss = readFileSync('packages/core/src/ui/IconSelect.module.css', 'utf8');

describe('<IconSelect>', () => {
    it('keeps menu options on the field font family and size', () => {
        expect(iconSelectCss).toMatch(
            /\.item\s*\{[^}]*font-family:\s*inherit;[^}]*font-size:\s*var\(--xc-control-font-size\);/s,
        );
    });

    it('lets a long chosen label wrap only where the caller asks for it', () => {
        const { rerender } = render(<IconSelect label="Encryption" value="private" options={OPTIONS} onChange={() => {}} wrapSelectedLabel />);
        const trigger = screen.getByRole('button', { name: 'Encryption: Encrypted' });
        expect(trigger.className).toMatch(/triggerWrapLabel/);
        rerender(<IconSelect label="Encryption" value="private" options={OPTIONS} onChange={() => {}} />);
        expect(trigger.className).not.toMatch(/triggerWrapLabel/);
        expect(iconSelectCss).toMatch(/\.triggerWrapLabel\s*\{[^}]*height:\s*auto;/s);
        expect(iconSelectCss).toMatch(/\.triggerWrapLabel \.labelText\s*\{[^}]*white-space:\s*normal;/s);
    });

    it('opens a named listbox and marks the selected option', () => {
        render(<IconSelect label="Encryption" value="private" options={OPTIONS} onChange={() => {}} />);
        const trigger = screen.getByRole('button', { name: 'Encryption: Encrypted' });
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(trigger);
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('listbox')).toBeInTheDocument();
        expect(screen.getByRole('option', { name: /Encrypted/ })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByRole('option', { name: /Plain text/ })).toHaveAttribute('aria-selected', 'false');
    });

    it('selects an option and closes the popup', () => {
        const onChange = vi.fn();
        render(<IconSelect label="Encryption" value="private" options={OPTIONS} onChange={onChange} />);
        fireEvent.click(screen.getByRole('button', { name: 'Encryption: Encrypted' }));
        fireEvent.click(screen.getByRole('option', { name: /Plain text/ }));
        expect(onChange).toHaveBeenCalledWith('public');
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('closes on Escape and an outside pointer action', () => {
        render(<IconSelect label="Encryption" value="private" options={OPTIONS} onChange={() => {}} />);
        const trigger = screen.getByRole('button', { name: 'Encryption: Encrypted' });
        fireEvent.click(trigger);
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
        fireEvent.click(trigger);
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('does not open while disabled', () => {
        render(<IconSelect label="Encryption" value="private" options={OPTIONS} onChange={() => {}} disabled />);
        const trigger = screen.getByRole('button', { name: 'Encryption: Encrypted' });
        expect(trigger).toBeDisabled();
        fireEvent.click(trigger);
        expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });

    it('uses the placeholder in the accessible name for an empty value', () => {
        render(<IconSelect label="Encryption" value="" options={[]} placeholder="Choose mode" onChange={() => {}} />);
        expect(screen.getByRole('button', { name: 'Encryption: Choose mode' })).toBeInTheDocument();
    });

    it('renders contextual help from the label row', () => {
        render(
            <IconSelect
                label="Encryption"
                help="Choose who can read this message."
                value="private"
                options={OPTIONS}
                onChange={() => {}}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: 'About Encryption' }));
        expect(screen.getByRole('tooltip')).toHaveTextContent('Choose who can read this message.');
    });

    it('renders no help affordance when help is absent', () => {
        render(<IconSelect label="Encryption" value="private" options={OPTIONS} onChange={() => {}} />);

        expect(screen.queryByRole('button', { name: 'About Encryption' })).not.toBeInTheDocument();
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
});
