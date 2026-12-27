// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import enPreflight from '../../../packages/core/src/i18n/locales/en/preflightCopy.js';
import esPreflight from '../../../packages/core/src/i18n/locales/es/preflightCopy.js';
import ptPreflight from '../../../packages/core/src/i18n/locales/pt-BR/preflightCopy.js';
import ruPreflight from '../../../packages/core/src/i18n/locales/ru/preflightCopy.js';
import arPreflight from '../../../packages/core/src/i18n/locales/ar/preflightCopy.js';
import jaPreflight from '../../../packages/core/src/i18n/locales/ja/preflightCopy.js';
import koPreflight from '../../../packages/core/src/i18n/locales/ko/preflightCopy.js';
import zhPreflight from '../../../packages/core/src/i18n/locales/zh-CN/preflightCopy.js';
import {
    consensusRefusalDetail,
    consensusRefusalMessage,
    isHardPreflightFinding,
} from '../../../packages/core/src/shared/utils/preflightFindingKey.js';

function refusal(status) {
    return { severity: 'error', data: { status } };
}

describe('consensusRefusalMessage', () => {
    it('shows network-specific cross-chain notices in all eight locales', () => {
        const locales = [
            enPreflight, esPreflight, ptPreflight, ruPreflight,
            arPreflight, jaPreflight, koPreflight, zhPreflight,
        ];
        for (const locale of locales) {
            for (const key of [
                'preflightCopy.error.crossChainOffersNotOpen',
                'preflightCopy.error.crossChainOffersNotOpenNetwork',
            ]) {
                const message = locale[key];
                expect(message).not.toMatch(/GET_COIN|invalid:/);
                expect(message.length, message).toBeLessThan(60);
            }
        }
        expect(consensusRefusalMessage(refusal('invalid: GET_COIN (cross-chain not enabled)')))
            .toBe("Trades between two chains aren't open on mainnet yet.");
        expect(consensusRefusalMessage({
            ...refusal('invalid: GET_COIN (cross-chain not enabled)'),
            data: {
                status: 'invalid: GET_COIN (cross-chain not enabled)',
                chainId: 'bitcoin-testnet',
            },
        })).toBe("Trades between two chains aren't open on this network yet.");
        expect(consensusRefusalMessage({
            ...refusal('invalid: GET_COIN (cross-chain not enabled)'),
            data: {
                status: 'invalid: GET_COIN (cross-chain not enabled)',
                networkKind: 'testnet',
            },
        })).toBe("Trades between two chains aren't open on this network yet.");
    });

    it('keeps the new notice lines under the signer-copy limit in every locale', () => {
        const locales = [
            enPreflight, esPreflight, ptPreflight, ruPreflight,
            arPreflight, jaPreflight, koPreflight, zhPreflight,
        ];
        for (const locale of locales) {
            for (const key of [
                'preflightCopy.error.crossChainOffersNotOpen',
                'preflightCopy.error.crossChainOffersNotOpenNetwork',
                'preflightCopy.error.contractGasLimit',
            ]) {
                const message = locale[key].replace('{limit}', '250000');
                expect(message.length, message).toBeLessThan(60);
            }
        }
    });

    it('maps the current price-batch trailing-data refusal', () => {
        const raw = 'invalid: trailing data after batch signatures';
        const finding = refusal(raw);
        expect(consensusRefusalMessage(finding))
            .toBe('The price batch has extra data after its signatures.');
        expect(consensusRefusalMessage(finding).length).toBeLessThan(60);
        expect(consensusRefusalMessage(finding)).toMatch(/^[^.!?]+[.!?]$/);
        expect(consensusRefusalMessage(finding)).not.toContain('trailing data');
    });

    it('keeps an unknown refusal out of display copy and exposes it as details', () => {
        const raw = 'invalid: future internal consensus wording';
        const finding = refusal(raw);
        expect(consensusRefusalMessage(finding))
            .toBe('This action would be refused for a reason the wallet couldn\'t explain.');
        expect(consensusRefusalDetail(finding)).toBe('future internal consensus wording');
    });

    it('hides the encoder service\'s uninformative internal error', () => {
        const finding = refusal('invalid: Internal encoder error');
        expect(consensusRefusalMessage(finding))
            .toBe('This action would be refused for a reason the wallet couldn\'t explain.');
        expect(consensusRefusalDetail(finding)).toBe('Internal encoder error');
    });

    it('keeps addresses and access-list numbers in a specific refusal', () => {
        const reason = 'address tb1qexample isn\'t on allow-list #42';
        expect(consensusRefusalMessage(refusal(`invalid: ${reason}`)))
            .toBe('This action would be refused because address tb1qexample isn\'t on allow-list #42.');
    });

    it('describes every refusal as a pre-send result', () => {
        for (const status of ['invalid: insufficient balance', 'invalid: unknown refusal']) {
            const message = consensusRefusalMessage(refusal(status));
            expect(message).toMatch(/would be refused/);
            expect(message).not.toMatch(/network refused/i);
        }
    });
});

describe('isHardPreflightFinding', () => {
    const invalid = (extra) => ({ severity: 'error', ...extra });

    it('honours an explicit producer override policy either way', () => {
        expect(isHardPreflightFinding(invalid({ overridable: false }))).toBe(true);
        expect(isHardPreflightFinding(invalid({ overridable: true, data: { status: 'invalid: x' } })))
            .toBe(false);
    });

    // Sub-commands are recognised by commandIndex, never by an SDK code name,
    // so a renamed code on a per-command refusal stays acknowledgeable.
    it('keeps an unmarked per-command refusal soft whatever its code is named', () => {
        const f = invalid({ code: 'SOME_RENAMED_CODE', data: { commandIndex: 2, status: 'invalid: TICK (unknown)' } });
        expect(isHardPreflightFinding(f)).toBe(false);
    });

    it('counts batch position 0 as a sub-command', () => {
        expect(isHardPreflightFinding(invalid({ data: { commandIndex: 0, status: 'invalid: x' } }))).toBe(false);
    });

    // With no commandIndex the refusal is of the whole action, so it blocks.
    it('hard-blocks an unmarked whole-action consensus refusal', () => {
        expect(isHardPreflightFinding(invalid({ data: { status: 'invalid: x' } }))).toBe(true);
        expect(isHardPreflightFinding(invalid({
            code: 'DRYRUN_SUBCOMMAND_INVALID', data: { status: 'invalid: x' },
        }))).toBe(true);
    });

    it('never hard-blocks a non-error finding', () => {
        expect(isHardPreflightFinding({ severity: 'warning', overridable: false })).toBe(false);
    });
});
