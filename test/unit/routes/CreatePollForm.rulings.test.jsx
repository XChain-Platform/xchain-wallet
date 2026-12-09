// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(
    here,
    '../../../packages/core/src/shared/routes/CreatePollForm.jsx',
), 'utf8');

describe('CreatePollForm UI rulings', () => {
    it('gives From and every poll option form-specific help', () => {
        // From is the standard FromSection; its address help is addressHelp.
        expect(source).toMatch(/<FromSection[\s\S]*?addressHelp=\{t\('screen\.CreatePollForm\.addressHelp'/);
        expect(source).toMatch(/label=\{t\('screen\.CreatePollForm\.optionNumber',[\s\S]*?help=\{t\('screen\.CreatePollForm\.optionHelp'/);
        expect(source).toContain("label={t('screen.CreatePollForm.extraArguments', undefined, 'Extra arguments')} help=");
        expect(source).not.toContain('hint=\'A JSON list appended after the poll result');
        expect(source).not.toContain('A binding poll doesn&rsquo;t just record an opinion');
        expect(source).toMatch(/label=\{t\('screen\.CreatePollForm\.contractToCall'\)\}\s+help=\{t\('screen\.CreatePollForm\.contractHelp'/);
    });

    it('uses Optional pills and the SDK question limit without label suffixes', () => {
        expect(source).not.toContain('(optional)');
        // The Optional pill now sits on the closed section that holds these
        // fields, so the fields drop their own tags; Question is required.
        for (const [title, key, id] of [
            ['Rules to Pass', 'screen.CreatePollForm.rulesToPass', 'rules'],
            ['Deposit', 'execute.deposit', 'deposit'],
            ['Run a Contract When It Ends', 'screen.CreatePollForm.runContractWhenItEnds', 'contract'],
        ]) {
            expect(source).toMatch(new RegExp(`id="${id}"\\s+title=\\{t\\('${key.replaceAll('.', '\\.')}', \\{\\}, '${title}'\\)\\}\\s+icon=\\{[^}]+\\}\\s+optional`));
        }
        for (const key of [
            'governance.detail.quorum',
            'governance.detail.minVoters',
            'governance.detail.minBalance',
            'governance.detail.earlyDecide',
            'screen.CreatePollForm.creationDeposit',
            'screen.CreatePollForm.contractToCall',
            'screen.CreatePollForm.extraArguments',
            'screen.CreatePollForm.escrowToFundCall',
        ]) {
            expect(source).toMatch(new RegExp(`label=\\{t\\('${key.replaceAll('.', '\\.')}'`));
            expect(source).not.toMatch(new RegExp(`label=\\{t\\('${key.replaceAll('.', '\\.')}'[^>]*optional`));
        }
        expect(source).toMatch(/label=\{t\('screen\.CreatePollForm\.delayBeforeCallRuns', \{\}, 'Delay before the call runs'\)\}/);
        expect(source).not.toMatch(/label=\{t\('screen\.CreatePollForm\.delayBeforeCallRuns'[^>]*optional/);
        expect(source).not.toMatch(/label=\{t\('screen\.CreateBetFeedForm\.question'\)\}[^>]*optional/);
    });

    // The wallet caps Question at 250 and each option at 100, shown as a
    // count on the label line; the protocol bounds QUESTION only by the
    // message size limit and options not at all.
    it('caps Question at 250 and each option at 100, with their counts', () => {
        expect(source).toMatch(/label=\{t\('screen\.CreateBetFeedForm\.question'\)\}[\s\S]{0,200}maxLength=\{250\}/);
        expect(source).toMatch(/label=\{t\('screen\.CreatePollForm\.optionNumber'[\s\S]{0,320}maxLength=\{100\}/);
    });

    it('uses shared XCHAIN AmountFields whose Max subtracts the other spend', () => {
        expect(source).toMatch(/<AmountField label=\{t\('screen\.CreatePollForm\.creationDeposit'\)\}[\s\S]*?tick="XCHAIN"[\s\S]*?onMax=\{maxDeposit/);
        expect(source).toMatch(/<AmountField label=\{t\('screen\.CreatePollForm\.escrowToFundCall'[\s\S]*?tick="XCHAIN"[\s\S]*?onMax=\{maxGasEscrow/);
        expect(source).toContain('const maxDeposit = maxXchainAfter(gasEscrow);');
        expect(source).toContain('const maxGasEscrow = maxXchainAfter(deposit);');
        expect(source).toContain("return remaining !== null && compareDecimalStrings(remaining, '0') === -1 ? '0' : remaining;");
        expect(source).toContain('divisibility={xchainTokenInfo?.divisibility}');
    });

    it('pins the action names, icons, review navigation, and result action', () => {
        expect(source).toMatch(/<FormAction\s+icon=\{<Icon\.PlusIcon \/>\}[\s\S]*?\{t\('components\.confirmSummary\.verbCreatePoll'\)\}\s+<\/FormAction>/);
        // Add Option is the standard secondary button with its icon, never a custom grey
        // one, and Remove is red with the trash icon.
        expect(source).toContain('<Button type="button" variant="secondary" icon={<Icon.PlusIcon />} onClick={addOption}>{t(\'governance.action.addOption\')}</Button>');
        // Removal is the trash icon in the option's own trailing slot, never a Remove button.
        expect(source).not.toContain('>Remove</Button>');
        expect(source).toMatch(/fieldAction=\{\(\s*<FieldIconButton\s+icon=\{<Icon\.TrashIcon \/>\}\s+label=\{t\('screen\.CreatePollForm\.removeOptionNumber'/);
        // The binding-poll note is in the warning card, never a loose paragraph.
        expect(source).toContain('<WarningCard data-poll-binding-note="">');
        // A rule the poll still misses is one danger notice, never a critical line in the card.
        expect(source).toContain('<Notice tone="danger" role="note" data-poll-binding-errors="">');
        expect(source).not.toContain('WarningLine key={e} critical');
        expect(source).not.toContain("{singleEncode ? 'Create poll' : 'Preview'}");
        expect(source).not.toContain('>Back</Button>');
        expect(source).toContain('<Button variant="success" icon={<Icon.CheckIcon />} onClick={onCreated || onBack}>{t(\'common.done\')}</Button>');
    });
});
