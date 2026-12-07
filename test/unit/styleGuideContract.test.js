// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@babel/parser';
import { describe, expect, it } from 'vitest';

import { withEnglishCopy } from '../helpers/englishSource.js';

const root = process.cwd();
const read = (...parts) => withEnglishCopy(readFileSync(join(root, ...parts), 'utf8'));
const guide = read('STYLE_GUIDE.md');

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matchesVisibleEnglish(source, prefix, english, { contains = false } = {}) {
    const escaped = escapeRegExp(english);
    const copy = contains ? `[^"'\\r\\n]*${escaped}[^"'\\r\\n]*` : escaped;
    const literal = `["']${copy}["']`;
    if (new RegExp(`${prefix}${literal}`, 's').test(source)) return true;

    const tree = parse(source, { sourceType: 'module', plugins: ['jsx'] });
    let matched = false;
    const visit = (node) => {
        if (matched || !node || typeof node !== 'object') return;
        if (node.type === 'CallExpression'
            && node.callee.type === 'Identifier'
            && node.callee.name === 't'
            && node.arguments[2]?.type === 'StringLiteral'
            && (contains ? node.arguments[2].value.includes(english) : node.arguments[2].value === english)
        ) {
            let brace = node.start - 1;
            while (/\\s/.test(source[brace])) brace -= 1;
            if (source[brace] === '{' && new RegExp(`${prefix}$`, 's').test(source.slice(0, brace))) {
                matched = true;
                return;
            }
        }
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) value.forEach(visit);
            else if (value && typeof value === 'object') visit(value);
        }
    };
    visit(tree.program);
    return matched;
}

describe('STYLE_GUIDE component contracts', () => {
    it('lists every supported Button variant and size', () => {
        const source = read('packages/core/src/ui/Button.jsx');
        const css = read('packages/core/src/ui/Button.module.css');
        const section = read('packages/web/src/style-guide/sections/ButtonsSection.jsx');
        for (const variant of ['primary', 'secondary', 'ghost', 'danger', 'success']) {
            expect(source).toContain(`'${variant}'`);
            expect(css).toMatch(new RegExp(`\\.${variant}\\s*\\{`));
            expect(guide).toMatch(new RegExp(`\`${variant}\``));
        }
        expect(source).toContain("size = 'md'");
        for (const size of ['sm', 'md', 'lg']) {
            expect(source).toContain(`'${size}'`);
            if (size === 'sm') {
                expect(css).toMatch(/\.sm\s*\{[^}]*--xc-button-height:\s*calc\(var\(--xc-space-6\) \+ var\(--xc-space-1\)\)/s);
            } else {
                expect(css).toMatch(new RegExp(
                    `\\.${size}\\s*\\{[^}]*--xc-button-height:\\s*var\\(--xc-control-h-${size}\\)`,
                    's',
                ));
            }
            expect(guide).toContain(`\`--xc-control-h-${size}\``);
        }
        expect(guide).toContain('`sm` | `--xc-control-h-sm`, 28px (a `Button` stays 28px painted on touch; a field is 36px painted on touch)');
        expect(guide).toContain('`md` | `--xc-control-h-md`, 36px (44px on touch)');
        expect(guide).toContain('`lg` | `--xc-control-h-lg`, 44px (48px on touch)');
        // Every badge geometry token in tokens.css has a row in the guide.
        const tokens = read('packages/core/src/ui/tokens.css');
        const badgeTokens = [...new Set(tokens.match(/--xc-badge-(?!multisig)[a-z-]+(?=:)/g))];
        expect(badgeTokens.length).toBeGreaterThan(0);
        for (const token of badgeTokens) expect(guide).toContain(`| \`${token}\` |`);
        expect(section).toMatch(/import \{ Button, Icon, Input \}/);
        expect(section).toMatch(/\['sm', 'md', 'lg'\]\.map/);
        expect(section).toMatch(/<Input[\s\S]*?size=\{size\}[\s\S]*?<Button[\s\S]*?size=\{size\}/);
    });

    it('uses shared Button variants for shared call-to-action controls', () => {
        const amountField = read('packages/core/src/shared/components/AmountField.jsx');
        const alertsRoute = read('packages/core/src/shared/routes/AlertsRoute.jsx');
        const amountFieldCss = read('packages/core/src/shared/components/AmountField.module.css');

        // Max is an in-field icon: the shared FieldIconButton, not a Button.
        expect(matchesVisibleEnglish(amountField, '<FieldIconButton[\\s\\S]*?label=', 'Use max available amount')).toBe(true);
        expect(alertsRoute).toMatch(/<Button[\s\S]*?variant="rowAction"[\s\S]*?openAlert\(alert\)/);
        expect(amountField).not.toContain('className={styles.amountMaxInline}');
        expect(alertsRoute).not.toContain('className={styles.alertAction}');
        expect(amountFieldCss).not.toMatch(/\.amountMaxInline\s*\{/);
    });

    it('uses shared controls on the adopted advanced, list, signing, and staking routes', () => {
        const routeNames = [
            'AdvancedActionsForm.jsx',
            'MultisigSigningSession.jsx',
            'MyLists.jsx',
            'PsbtSignForm.jsx',
            'StakeNew.jsx',
            'StakingList.jsx',
        ];
        const routes = Object.fromEntries(routeNames.map((name) => [
            name,
            read('packages/core/src/shared/routes', name),
        ]));

        for (const [name, source] of Object.entries(routes)) {
            expect(source, name).not.toMatch(/<(?:input|select|textarea)\b/);
        }
        expect(matchesVisibleEnglish(routes['AdvancedActionsForm.jsx'], '<Select[\\s\\S]*label=', 'Action')).toBe(true);
        expect(matchesVisibleEnglish(routes['AdvancedActionsForm.jsx'], '<Textarea[\\s\\S]*aria-label=', 'list values', { contains: true })).toBe(true);
        expect(matchesVisibleEnglish(routes['MultisigSigningSession.jsx'], '<Textarea[\\s\\S]*aria-label=', 'Cosigner reply chunks')).toBe(true);
        expect(matchesVisibleEnglish(routes['MyLists.jsx'], '<ListFilterMenu[\\s\\S]*searchLabel=', 'Search lists')).toBe(true);
        expect(matchesVisibleEnglish(routes['MyLists.jsx'], '<Button[\\s\\S]*icon=\\{<Icon\\.PlusIcon \\/>\\}[\\s\\S]*aria-label=', 'Create list')).toBe(true);
        // The standard FromSection draws the read-only signing address field.
        expect(matchesVisibleEnglish(routes['PsbtSignForm.jsx'], '<FromSection[\\s\\S]*addressLabel=', 'Signing address')).toBe(true);
        expect(matchesVisibleEnglish(routes['PsbtSignForm.jsx'], '<Textarea[\\s\\S]*label=', 'Unsigned transaction', { contains: true })).toBe(true);
        expect(matchesVisibleEnglish(routes['StakingList.jsx'], '<ListFilterMenu[\\s\\S]*searchLabel=', 'Search staking positions')).toBe(true);
        expect(matchesVisibleEnglish(routes['StakingList.jsx'], '<Button[\\s\\S]*<Icon\\.PlusIcon[\\s\\S]*aria-label=', 'New Stake')).toBe(true);
    });

    it('accepts visible English as the third argument of a translation call', () => {
        const matches = (source) => matchesVisibleEnglish(source, '<Button[\\s\\S]*label=', 'Create list');
        expect(matches("<Button label={t('screen.MyLists.createList', {}, 'Create list')} />")).toBe(true);
        expect(matches("<Button label={t('screen.MyLists.createList', 'Create list', 'Other')} />")).toBe(false);
        expect(matches("<Button label={t('screen.MyLists.createList', {}, 'Other', 'Create list')} />")).toBe(false);
    });

    it('documents the shared Input size prop instead of inline big-field values', () => {
        const source = read('packages/core/src/ui/Input.jsx');
        const css = read('packages/core/src/ui/Input.module.css');
        const tokens = read('packages/core/src/ui/tokens.css');
        expect(source).toContain("size = 'md'");
        // Heights come from the shared control-size tokens, so the CSS names the
        // token per size and tokens.css owns the pixel values.
        expect(css).toMatch(/\.input:not\(textarea\)\s*\{[^}]*height:\s*var\(--xc-control-height\)/s);
        for (const [size, height] of [['sm', '28px'], ['md', '36px'], ['lg', '44px']]) {
            expect(css).toMatch(new RegExp(
                `\\.${size}\\s*\\{[^}]*--xc-control-height:\\s*var\\(--xc-control-h-${size}\\)`,
                's',
            ));
            expect(tokens).toContain(`--xc-control-h-${size}: ${height};`);
        }
        expect(guide).toContain('Its `size` prop is `sm` (28px, 36px painted on touch with a 44px target)');
        expect(guide).toContain('<Input label="Amount" />');
        expect(guide).not.toContain("fontSize: 'var(--xc-text-lg)'");
    });

    it('documents kit usage decisions with do and do-not examples', () => {
        for (const heading of [
            '### The page gutter and vertical rhythm',
            '### The form rule: narrow is bare, wide is one card',
            '### ListRow versus a card',
            '### Control sizes: sm, md and lg',
            '### Chip versus SegmentedControl versus Tabs',
            '### Checkbox versus Switch versus RadioGroup',
        ]) {
            expect(guide).toContain(heading);
        }

        expect(guide).toContain('**Do:** let `<Screen>` provide `--xc-page-gutter`');
        expect(guide).toContain('**Do not:** branch on `screenVariantFor(shell)`');
        expect(guide).toContain('**Do:** render each history transaction as a `<ListRow');
        expect(guide.match(/\| control \| use it when \| do \| do not \|/g)).toHaveLength(2);
        for (const example of [
            '`Grouped / Flat` for history grouping',
            '`Balances / NFTs / DeFi` above one connected tab panel',
            'use a checkbox for an acknowledgement submitted with the form',
            '`Hide small balances` and save the change on toggle',
            '`Slow / Normal / Fast` default fee priority',
        ]) {
            expect(guide).toContain(example);
        }
    });

    it('documents the FormPage breakpoint, full-width ListPage and EmptyState props', () => {
        const formCss = read('packages/core/src/ui/FormPage.module.css');
        const emptyState = read('packages/core/src/ui/EmptyState.jsx');
        expect(formCss).toContain('@media (min-width: 600px)');
        expect(guide).toContain('**Narrow, under 600px**');
        expect(guide).toContain('**Wide, 600px and up**');
        expect(guide).toContain('### The list rule: full width to the scrollbar');
        expect(guide).toContain('Do not wrap it in a card or add a centered maximum width');
        for (const prop of [
            'title', 'body', 'icon', 'actionLabel', 'onAction', 'actionIcon',
            'secondaryActionLabel', 'onSecondaryAction', 'secondaryActionIcon',
            'titleAs', 'role', 'className',
        ]) {
            expect(emptyState).toMatch(new RegExp(`\\b${prop}\\b`));
            expect(guide).toMatch(new RegExp(`\`${prop}\``));
        }
    });

    it('keeps documented token scales aligned with tokens.css', () => {
        const tokens = read('packages/core/src/ui/tokens.css');
        const names = [
            '--xc-space-1', '--xc-space-2', '--xc-space-3', '--xc-space-4', '--xc-space-5', '--xc-space-6', '--xc-space-8',
            '--xc-form-gap', '--xc-label-gap', '--xc-help-gap', '--xc-section-gap',
            '--xc-control-h-sm', '--xc-control-h-md', '--xc-control-h-lg',
            '--xc-text-xs', '--xc-text-sm', '--xc-text-md', '--xc-text-lg', '--xc-text-xl', '--xc-text-2xl',
            '--xc-icon-xs', '--xc-icon-sm', '--xc-icon-md', '--xc-icon-lg', '--xc-icon-xl',
            '--xc-radius-sm', '--xc-radius-md', '--xc-radius-lg', '--xc-radius-pill',
            '--xc-shadow-sm', '--xc-shadow-md',
            '--xc-z-base', '--xc-z-sticky', '--xc-z-dropdown', '--xc-z-overlay', '--xc-z-modal', '--xc-z-toast',
        ];
        for (const name of names) {
            const value = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)?.[1].trim();
            expect(value, name).toBeTruthy();
            const plainValue = `| \`${name}\` | ${value} |`;
            const codeValue = `| \`${name}\` | \`${value}\` |`;
            expect(
                guide.includes(plainValue) || guide.includes(codeValue),
                `${name} is documented with its token value`,
            ).toBe(true);
        }
    });

    it('documents semantic status tokens, shared icon sizing and the browser baseline', () => {
        const tokens = read('packages/core/src/ui/tokens.css');
        const icons = read('packages/core/src/ui/icons/index.jsx');
        for (const name of [
            '--xc-danger', '--xc-danger-fg', '--xc-danger-bg', '--xc-danger-text', '--xc-on-danger',
            '--xc-info', '--xc-info-bg', '--xc-info-text',
            '--xc-warning', '--xc-warning-bg', '--xc-warning-text',
            '--xc-success', '--xc-success-fill', '--xc-success-bg', '--xc-on-success',
        ]) {
            expect(tokens).toContain(`${name}:`);
            expect(guide).toContain(`\`${name}\``);
        }
        expect(tokens).toContain(':where(svg[data-xc-icon])');
        expect(icons).toContain("'data-xc-icon': ''");
        expect(guide).toContain('Shared icons are sized by the `svg[data-xc-icon]` rule in `tokens.css`');
        expect(guide).toContain('Never put `var()` in an SVG sizing attribute');
        expect(guide).toContain('Chrome 102 is the oldest supported Android WebView engine');
    });

    it('documents sentence case and canonical wallet terminology', () => {
        expect(guide).toContain('Use sentence case for page titles, headings, buttons, menu items, field labels and status messages.');
        expect(guide).toContain('say **recovery phrase**, not seed phrase or mnemonic');
        expect(guide).toContain('**network fee**, not transaction fee, miner fee or gas fee');
    });

    it('points composed fields at their implemented shared components', () => {
        expect(read('packages/core/src/shared/components/AmountField.jsx')).toContain('export function AmountField');
        expect(read('packages/core/src/ui/AddressCombobox.jsx')).toContain('export const AddressCombobox');
        expect(read('packages/core/src/shared/components/TokenField.jsx')).toContain('export function TokenField');
        expect(guide).toContain("@xchain-wallet/core/shared/components/AmountField.jsx");
        expect(guide).toContain('icon="contacts"');
        expect(guide).toContain("@xchain-wallet/core/shared/components/TokenField.jsx");
        expect(guide).not.toContain('same `.bigField` treatment');
    });
});
