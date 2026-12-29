// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, act as domAct, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';
import sdkModule from 'xchain-sdk';
import { useFakeTimeouts, useFakeTimeoutsAndDate } from '../../helpers/fakeTimeouts.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { DeployContractForm } from '../../../packages/core/src/shared/routes/DeployContractForm.jsx';
import contractStyles from '../../../packages/core/src/shared/routes/ContractScreens.module.css';
import { SCREEN_REQUEST_TIMEOUT_MS } from '../../../packages/core/src/shared/utils/requestTimeout.js';
import { indexerWatermark } from '../../../packages/core/src/flows/balances.js';
import { contractValidate } from '../../../packages/core/src/flows/contractUtilities.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS } from '../../../packages/core/src/flows/protocolActivations.js';
import {
    advancedKey,
    getAdvancedEntry,
    resetAdvancedStore,
    updateAdvanced,
} from '../../../packages/core/src/shared/components/formStandard/advancedOptions.js';

const CHAIN = 'bitcoin-mainnet';
const CONTRACT_START = CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS[CHAIN];
const WATCHER_HINT = 'Another phone signs for this wallet: this prepares the transaction for it. Sign it there, then bring the signed transaction to a wallet that can broadcast it.';
const SOURCE = [
    'module.exports = {',
    '  run() {',
    '    return 0.5;',
    '  }',
    '};',
].join('\n');

const ADDRESS = Object.freeze({
    id: 'addr-hd-0',
    address: 'bc1qexampleexampleexampleexampleexampleex',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});

// `walletMode` among the overrides is the mode of wallet `w`, published the way
// the shell does from the wallet list; every other override is a messaging method.
/** The host's total for a two-part publish and its last transaction. */
const TOTAL = Object.freeze({
    supported: true, valid: null, xchainFee: '1.5', expectedNative: '0.00001500', minAcceptable: '0.00001425',
    maxAcceptable: '0.00001650', requiredFeeNative: '0.00001500', requiredFeeSats: 1500, requiredFeeSatsExact: '1500',
    limitFeeSatsExact: '1650', limitXchainFee: '1.65', multipartFee: true, transactionCount: 3,
});

function messagingWithValidation(result, { walletMode = 'full', ...overrides } = {}) {
    const fallback = () => Promise.resolve({});
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const target = {
        getAddressesByChain: () => Promise.resolve({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({}),
        getSettings: () => Promise.resolve({}),
        listWallets: () => Promise.resolve([{ id: 'w', name: 'W', walletMode }]),
        signerReady: () => Promise.resolve({ ready: false }),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        listContractTemplates: () => Promise.resolve({ templates: [], patterns: [] }),
        listPendingDeploys: () => Promise.resolve([]),
        planDeploy: () => Promise.resolve({ single: true, totalChunks: 0, codeHash: 'ab' }),
        getContractExportedMeta: () => Promise.resolve(null),
        validateContractCode: () => Promise.resolve(result),
        ...overrides,
    };
    return new Proxy(target, {
        get(object, property) {
            return property in object ? object[property] : fallback;
        },
    });
}

afterEach(() => { cleanup(); resetWalletModes(); resetAdvancedStore(); vi.useRealTimers(); });

async function drain(rounds = 16) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

// The form checks the source by itself once typing pauses for 500 ms; the
// tests that read a check's answer run on fake timers and step past it.
async function pauseTyping(ms = 500) {
    await domAct(async () => {
        await vi.advanceTimersByTimeAsync(ms);
        await drain();
    });
}

async function renderAndType(messaging, source = SOURCE, startTimers = useFakeTimeouts) {
    startTimers();
    let utils;
    await domAct(async () => {
        utils = render(
            <MessagingProvider shell="web" messaging={messaging}>
                <DeployContractForm walletId="w" onBack={() => {}} />
            </MessagingProvider>,
        );
        await drain();
    });
    await domAct(async () => {
        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: source } });
        await drain();
    });
    return utils;
}

async function renderAndValidate(result, overrides) {
    const utils = await renderAndType(messagingWithValidation(result, overrides));
    await pauseTyping();
    return utils;
}

function emptyCoinControlKey() {
    const key = advancedKey({
        formKey: 'Publish contract',
        chainId: CHAIN,
        address: ADDRESS.address,
    });
    updateAdvanced(key, {
        formKey: 'Publish contract',
        chainId: CHAIN,
        address: ADDRESS.address,
        shown: { rbf: true, coins: true, change: true, encoding: true },
        coinControl: true,
        available: [{ txid: 'aa', vout: 0, value: '10000' }],
        selectedKeys: [],
    });
    return key;
}

/** The one status line under Code source, its glyph (✓ or !) included. */
function statusText(utils) {
    return utils.getByTestId('deploy-code-status').textContent;
}

/** SOURCE is 51 UTF-8 bytes; the Proxy answers checkContractCodeSize with {}, so the form's own count shows.
 * Sizes read in KB, never bytes, and a size rounds up (the shared formatBytes). */
const SOURCE_SIZE = '0.1 KB';

describe('DeployContractForm validation diagnostics', () => {
    it.each([320, 360])('keeps the source box inside the %ipx form with no tool buttons under it', async (viewportWidth) => {
        const widthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: viewportWidth });
        let utils;

        try {
            await domAct(async () => {
                utils = render(
                    <MessagingProvider shell="web" messaging={messagingWithValidation({ valid: true })}>
                        <DeployContractForm walletId="w" onBack={() => {}} />
                    </MessagingProvider>,
                );
                await drain();
            });

            const source = utils.getByLabelText('Code source');
            expect(source).toHaveClass(contractStyles.codeSource);
            expect(source).toHaveAttribute('wrap', 'off');
            expect(utils.queryByRole('button', { name: 'Validate Code' })).toBeNull();
            expect(utils.queryByRole('button', { name: 'Estimate Size' })).toBeNull();
            expect(utils.queryByRole('button', { name: 'Suggest Gas' })).toBeNull();
            // Nothing to restore before a suggestion exists.
            expect(utils.getByRole('button', { name: 'Use Suggested Gas' })).toBeDisabled();
        } finally {
            if (widthDescriptor) Object.defineProperty(window, 'innerWidth', widthDescriptor);
        }
    });

    it('shows every structured warning with its location and rule, and jumps to its line', async () => {
        const utils = await renderAndValidate({
            valid: true,
            warnings: [
                {
                    rule: 'float-literal',
                    message: 'Decimal literal can produce a non-deterministic result.',
                    line: 3,
                    severity: 'warning',
                },
                {
                    code: 'state-null-guard',
                    message: 'Guard this state lookup before dereferencing it.',
                    line: 4,
                    column: 5,
                    severity: 'warning',
                },
            ],
        });

        expect(statusText(utils)).toBe(`✓Valid, ${SOURCE_SIZE} of 64 KB (2 warnings)`);
        expect(utils.getByText('Decimal literal can produce a non-deterministic result.')).toBeTruthy();
        expect(utils.getByText(/Line 3.*Rule float-literal/)).toBeTruthy();
        expect(utils.getByText('Guard this state lookup before dereferencing it.')).toBeTruthy();
        expect(utils.getByText(/Line 4.*Column 5.*Code state-null-guard/)).toBeTruthy();

        const textarea = utils.getByLabelText('Code source');
        fireEvent.click(utils.getByRole('button', { name: /Decimal literal/ }));
        expect(textarea.selectionStart).toBe(SOURCE.indexOf('    return 0.5;'));

        fireEvent.change(textarea, { target: { value: `${SOURCE}\n` } });
        expect(utils.queryByTestId('deploy-code-status')).toBeNull();
        expect(utils.queryByText(/Decimal literal/)).toBeNull();
    });

    it('shows nothing until typing pauses, then the Valid status with the size in the line and the header', async () => {
        const utils = await renderAndType(messagingWithValidation({ valid: true }, {
            checkContractCodeSize: () => Promise.resolve({ bytes: 2458, withinLimit: true, limit: 65536 }),
        }));
        // The header counts the source live, before any check has run.
        expect(utils.getByText(`${SOURCE_SIZE} / 64 KB`)).toBeInTheDocument();

        await pauseTyping(499);
        expect(utils.queryByTestId('deploy-code-status')).toBeNull();

        await pauseTyping(1);
        // 2,458 bytes is 2.40 KB; a size rounds up to the next tenth.
        expect(statusText(utils)).toBe('✓Valid, 2.5 KB of 64 KB');
        expect(utils.getByText('2.5 KB / 64 KB')).toBeInTheDocument();
    });

    it('shows nothing under an empty code box', async () => {
        const utils = await renderAndType(messagingWithValidation({ valid: true }), '');
        await pauseTyping();
        expect(utils.queryByTestId('deploy-code-status')).toBeNull();
        expect(utils.queryByText(/\/ 64 KB/)).toBeNull();
    });

    it('drops a check that was still waiting when the code changed', async () => {
        const validateContractCode = vi.fn(() => Promise.resolve({ valid: true }));
        const utils = await renderAndType(messagingWithValidation({ valid: true }, { validateContractCode }));
        await pauseTyping(300);
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: `${SOURCE}\n` } });
            await drain();
        });
        await pauseTyping(300);
        expect(validateContractCode).not.toHaveBeenCalled();
        await pauseTyping(200);
        expect(validateContractCode).toHaveBeenCalledTimes(1);
        expect(validateContractCode).toHaveBeenCalledWith({ chainId: CHAIN, code: `${SOURCE}\n` });
    });

    it('shows invalid code as its first error with the line, and the line link moves the cursor there', async () => {
        const utils = await renderAndValidate({
            valid: false,
            errors: [{ message: 'Unexpected token.', line: 3, column: 4 }],
        });

        expect(statusText(utils)).toBe('!Line 3: Unexpected token.');
        fireEvent.click(utils.getByRole('button', { name: 'Line 3: Unexpected token.' }));
        expect(utils.getByLabelText('Code source').selectionStart).toBe(SOURCE.indexOf('    return 0.5;'));
    });

    it('blocks Publish on invalid code and routes the refusal to the Contract section', async () => {
        const utils = await renderAndValidate({ valid: false, errors: [{ message: 'Unexpected token.', line: 3 }] });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '100000' } });
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
        expect(utils.getByText('Fix the code error shown under Code source before publishing.')).toBeInTheDocument();
    });

    it('shows a source over the size limit as too large and blocks Publish', async () => {
        const utils = await renderAndValidate({ valid: true }, {
            checkContractCodeSize: () => Promise.resolve({ bytes: 70000, withinLimit: false, limit: 65536 }),
        });
        expect(statusText(utils)).toBe('!Too large, 68.4 KB of 64 KB');

        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '100000' } });
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
        expect(utils.getByText('Contract source is 68.4 KB, over the 64 KB limit. Shorten it before publishing.'))
            .toBeInTheDocument();
    });

    it('shows every structured and string error returned in the errors array', async () => {
        const utils = await renderAndValidate({
            valid: false,
            errors: [
                {
                    ruleId: 'reserved-identifier',
                    message: 'The name __gas is reserved.',
                    line: 2,
                    column: 9,
                    severity: 'error',
                },
                'Unexpected token at line 5',
            ],
        });

        // One status line: the first error with its line, and how many more.
        expect(statusText(utils))
            .toBe('!Line 2: The name __gas is reserved. (1 more error)');
        expect(utils.queryByText(/Unexpected token at line 5/)).toBeNull();
    });

    it('uses singular wording for one legacy warning', async () => {
        const utils = await renderAndValidate({
            valid: true,
            warnings: ['Decimal number literal detected at line 3.'],
        });

        expect(statusText(utils)).toBe(`✓Valid, ${SOURCE_SIZE} of 64 KB (1 warning)`);
        expect(utils.queryByText(/warning\(s\)/)).toBeNull();
        expect(utils.getByText('Decimal number literal detected at line 3.')).toBeTruthy();
    });

    it('shows the legacy singular error with its location', async () => {
        const utils = await renderAndValidate({
            valid: false,
            error: 'unsupported syntax (ES2020 maximum): Unexpected token (3:9)',
        });

        expect(statusText(utils))
            .toBe('!Line 3: Contracts must use ES2020 JavaScript or older, and this source uses '
                + 'something newer. The parser stopped at: Unexpected token (3:9)');
    });

    it('rejects multiple constructor arguments when staking makes the wire field scalar', async () => {
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider shell="web" messaging={messagingWithValidation({ valid: true })}>
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });

        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '100000' } });
        fireEvent.change(utils.getByLabelText('Constructor params'), { target: { value: 'first|second' } });
        fireEvent.change(utils.getByLabelText('Cooldown blocks'), { target: { value: '10' } });
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));

        expect(await utils.findByRole('alert')).toHaveTextContent(
            'A stake-enabled contract accepts one constructor argument.',
        );
    });

    it('rejects exponent notation for the integer gas limit', async () => {
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider shell="web" messaging={messagingWithValidation({ valid: true })}>
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });

        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '1e5' } });
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));

        expect(await utils.findByRole('alert')).toHaveTextContent('Gas limit must be a positive whole number.');
    });

    it('draws every template name with the contract icon, never an icon picked from the word', async () => {
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider
                    shell="web"
                    messaging={messagingWithValidation({}, {
                        listContractTemplates: () => Promise.resolve({
                            templates: ['escrow', 'validation'],
                            patterns: [],
                        }),
                    })}
                >
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        // "validation" would pick the check icon from its label and read as
        // chosen; both templates carry the same contract icon instead.
        const chip = utils.getByRole('button', { name: 'validation' });
        const escrowIcon = utils.getByRole('button', { name: 'escrow' }).querySelector('svg');
        expect(chip.querySelector('svg')).not.toBeNull();
        expect(escrowIcon).not.toBeNull();
        expect(chip.querySelector('svg').innerHTML).toBe(escrowIcon.innerHTML);
    });

    it('shows the required source message before review', async () => {
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider shell="web" messaging={messagingWithValidation({ valid: true })}>
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });

        const submit = utils.getByRole('button', { name: 'Publish Contract' });
        expect(submit).toBeEnabled();
        fireEvent.click(submit);
        expect(await utils.findByRole('alert')).toHaveTextContent('Contract source is required.');
    });

    it('rejects a malformed slash destination before review', async () => {
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider shell="web" messaging={messagingWithValidation({ valid: true })}>
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '100000' } });
        fireEvent.change(utils.getByLabelText('Cooldown blocks'), { target: { value: '10' } });
        fireEvent.change(utils.getByLabelText('Slash destination'), {
            target: { value: 'not-an-address' },
        });
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));

        expect(await utils.findByRole('alert'))
            .toHaveTextContent('Slash destination must be BURN or a valid address for Bitcoin.');
    });

    it('review display matches the build for multi-value constructor parameters', async () => {
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider
                    shell="web"
                    messaging={messagingWithValidation({ valid: true }, {
                        walletMode: 'watcher',
                    })}
                >
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '100000' } });
        fireEvent.change(utils.getByLabelText('Constructor params'), {
            target: { value: 'first|second' },
        });
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));

        expect(await utils.findByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
        expect(utils.getByText(WATCHER_HINT)).toBeInTheDocument();
        const constructorRow = utils.getByText('Constructor').nextElementSibling;
        expect(constructorRow).toHaveTextContent('first, second');

        fireEvent.click(utils.getByRole('button', { name: 'Reject' }));
        expect(await utils.findByLabelText('Constructor params')).toHaveValue('first|second');
        expect(utils.getByLabelText('Gas limit')).toHaveValue('100000');
    });

    it('renders hostile constructor text plainly and preserves exact values in review', async () => {
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider
                    shell="web"
                    messaging={messagingWithValidation({ valid: true }, {
                        walletMode: 'watcher',
                    })}
                >
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '9007199254740993' } });
        fireEvent.change(utils.getByLabelText('Constructor params'), {
            target: { value: '<img src=x>⚡|9007199254740993' },
        });
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));

        expect(await utils.findByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
        const constructorRow = utils.getByText('Constructor').nextElementSibling;
        expect(constructorRow).toHaveTextContent('<img src=x>⚡, 9007199254740993');
        expect(constructorRow.querySelector('img')).toBeNull();
        expect(utils.getByText('Gas limit').nextElementSibling).toHaveTextContent('9007199254740993');
    });

});

describe('DeployContractForm at the start block, with the installed SDK', () => {
    const sdkRegistry = new SDKRegistry({
        chainRegistry: defaultRegistry(),
        sdkFactory: adaptXChainSDK(sdkModule.XChainSDK),
    });
    const REFUSED = 'module.exports = { run() { debugger; return 1; } };';
    const SENTENCE = "The network doesn't accept `debugger` in a contract. Remove it from the code.";
    // The form judges three blocks past the indexed tip.
    const publishAt = async (height, source = REFUSED, gas = '50000', getIndexerWatermark = () => Promise.resolve({ watermark: height - 3 })) => {
        const validateContractCode = vi.fn((req) => contractValidate({ ...req, sdkRegistry }));
        const utils = await renderAndType(messagingWithValidation({ valid: true }, {
            walletMode: 'watcher',
            getIndexerWatermark,
            validateContractCode,
        }), source);
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: gas } });
        await pauseTyping();
        const status = statusText(utils);
        const typed = validateContractCode.mock.calls.length;
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await vi.advanceTimersByTimeAsync(100);
            await drain();
        });
        return { utils, status, typed, validateContractCode };
    };

    it.each([CONTRACT_START, CONTRACT_START + 1])('says what is refused at block %i and does not open the review', async (height) => {
        const { utils, status, typed } = await publishAt(height);
        expect(status).toContain(SENTENCE);
        expect(status).not.toMatch(/Valid|meter/);
        expect(typed).toBe(1);
        expect(utils.getByText('Fix the code error shown under Code source before publishing.')).toBeInTheDocument();
        expect(utils.queryByRole('heading', { name: 'Confirm' })).toBeNull();
    });

    it('states a loading cost above the gas limit and keeps the source valid', async () => {
        const methods = Array.from({ length: 1000 }, (_, i) => `add${i}:function(a){return a+${i}}`).join(',');
        const { utils, status } = await publishAt(CONTRACT_START, `module.exports = {${methods}};`, '5000');
        expect(status).toContain('Valid');
        expect(status).toContain('(1 warning)');
        expect(utils.getByText(/^Loading this contract uses \d+ gas every time it runs, more than the gas limit of 5000 set here/)).toBeInTheDocument();
        expect(utils.queryByText('Fix the code error shown under Code source before publishing.')).toBeNull();
    });

    // The wallet's own height read, with a status that lists only what is given.
    const readHeight = (lastBlock) => indexerWatermark({
        chainId: CHAIN,
        sdkRegistry: { get: () => ({ explorer: { coin: 'BTC' }, getStatus: async () => ({ last_block: lastBlock }) }) },
    });
    const OTHER_COIN = { BTC: null, DOGE: CONTRACT_START + 1000000 };

    it('refuses nothing on the height of another coin, typing or at the review', async () => {
        const { utils, status, typed, validateContractCode } = await publishAt(null, REFUSED, '50000', () => readHeight(OTHER_COIN));
        expect(status).toContain('Valid');
        expect(typed).toBe(1);
        expect(validateContractCode).toHaveBeenCalledTimes(2);
        for (const [request] of validateContractCode.mock.calls) {
            expect(request).toMatchObject({ targetHeight: CONTRACT_START + 1000003, ownCoinHeight: false });
        }
        expect(utils.queryByText(SENTENCE)).toBeNull();
        expect(utils.queryByText('Fix the code error shown under Code source before publishing.')).toBeNull();
        expect(utils.getByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
    });

    it.each([
        ['its own height is gone at the review', [{ BTC: CONTRACT_START - 100 }, OTHER_COIN], true],
        ['its own height is back at the review', [OTHER_COIN, { BTC: CONTRACT_START }], false],
    ])('judges the review on the height read for it: %s', async (_name, reads, opens) => {
        const queue = [...reads];
        const { utils, status } = await publishAt(null, REFUSED, '50000', () => readHeight(queue.shift()));
        expect(status).toContain('Valid');
        expect(queue).toHaveLength(0);
        expect(utils.queryByRole('heading', { name: 'Confirm' }) !== null).toBe(opens);
        expect(utils.queryAllByText('Fix the code error shown under Code source before publishing.')).toHaveLength(opens ? 0 : 1);
    });

    it('stays valid one block before', async () => {
        const { utils, status } = await publishAt(CONTRACT_START - 1);
        expect(status).toContain('Valid, 0.1 KB of 64 KB');
        expect(utils.queryByText(SENTENCE)).toBeNull();
        expect(utils.queryByText('Fix the code error shown under Code source before publishing.')).toBeNull();
    });
});

describe('DeployContractForm automatic gas', () => {
    // The label must follow the gas value that is submitted: the trimmed
    // field, or the suggestion when the field is empty.
    function gasMessaging(result = { valid: true }, suggestContractGasLimit = vi.fn(
        () => Promise.resolve({ suggested: 21000, rationale: null }),
    )) {
        return { messaging: messagingWithValidation(result, { suggestContractGasLimit }), suggestContractGasLimit };
    }

    async function typeGas(utils, value) {
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value } });
            await drain();
        });
    }

    it('explains that the limit applies to deployment, not later method calls', async () => {
        const utils = await renderAndType(gasMessaging().messaging);

        expect(utils.getByText(
            "Maximum gas the deployment (constructor) may use. Method calls run up to the network's per-call ceiling.",
        )).toBeInTheDocument();
    });

    it('fills an empty gas field with the suggestion once the code is valid, and says applied', async () => {
        const utils = await renderAndType(gasMessaging().messaging);
        expect(utils.getByLabelText('Gas limit')).toHaveValue('');
        await pauseTyping();
        expect(utils.getByLabelText('Gas limit')).toHaveValue('21000');
        expect(utils.getByText(/Suggested gas limit:/)).toHaveTextContent('Suggested gas limit: 21000 (applied)');
    });

    it('asks for no suggestion while the code is invalid', async () => {
        const { messaging, suggestContractGasLimit } = gasMessaging({ valid: false, errors: ['Unexpected token at line 5'] });
        const utils = await renderAndType(messaging);
        await pauseTyping();
        expect(suggestContractGasLimit).not.toHaveBeenCalled();
        expect(utils.getByLabelText('Gas limit')).toHaveValue('');
    });

    it('never overwrites a gas limit the user typed, and says not applied', async () => {
        const utils = await renderAndType(gasMessaging().messaging);
        await typeGas(utils, '50000');
        await pauseTyping();
        expect(utils.getByLabelText('Gas limit')).toHaveValue('50000');
        const label = utils.getByText(/Suggested gas limit:/);
        expect(label).toHaveTextContent('Suggested gas limit: 21000 (not applied: your gas limit is used)');
        expect(label).not.toHaveTextContent('21000 (applied)');
    });

    it('revalidates a settled gas edit at the review lookahead height', async () => {
        const validateContractCode = vi.fn(() => Promise.resolve({ valid: true }));
        const getIndexerWatermark = vi.fn(() => Promise.resolve({ watermark: 99 }));
        const { messaging, suggestContractGasLimit } = gasMessaging(
            { valid: true },
            vi.fn(() => Promise.resolve({ suggested: 21000, rationale: null })),
        );
        messaging.validateContractCode = validateContractCode;
        messaging.getIndexerWatermark = getIndexerWatermark;
        const utils = await renderAndType(messaging);
        await pauseTyping();
        validateContractCode.mockClear();

        await typeGas(utils, '5');
        await typeGas(utils, '50');
        await typeGas(utils, '50000');
        await pauseTyping(499);
        expect(validateContractCode).not.toHaveBeenCalled();
        await pauseTyping(1);

        expect(validateContractCode).toHaveBeenCalledTimes(1);
        expect(validateContractCode).toHaveBeenCalledWith({
            chainId: CHAIN,
            code: SOURCE,
            gasLimit: '50000',
            targetHeight: 102,
        });
        expect(getIndexerWatermark).toHaveBeenCalledTimes(1);
        expect(suggestContractGasLimit).toHaveBeenCalledTimes(1);
    });

    it.each([0, 50])('refreshes the review height and replaces a pre-start gas suggestion after a %i ms reply', async (replyMs) => {
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: CONTRACT_START - 4 })
            .mockResolvedValueOnce({ watermark: CONTRACT_START - 3 });
        const suggestion = {
            suggested: 900000,
            rationale: 'source estimate',
        };
        const suggestContractGasLimit = vi.fn(() => (replyMs === 0
            ? Promise.resolve(suggestion)
            : new Promise((resolve) => { setTimeout(() => resolve(suggestion), replyMs); })));
        const validateContractCode = vi.fn(() => Promise.resolve({ valid: true }));
        const buildActionPsbtRequest = vi.fn(() => Promise.resolve({ psbtHex: 'aa' }));
        const messaging = messagingWithValidation({ valid: true }, {
            walletMode: 'watcher',
            getIndexerWatermark,
            suggestContractGasLimit,
            validateContractCode,
            buildActionPsbtRequest,
        });
        const utils = await renderAndType(messaging);
        await pauseTyping();
        await pauseTyping(replyMs);
        expect(utils.getByLabelText('Gas limit')).toHaveValue('900000');

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await vi.advanceTimersByTimeAsync(replyMs);
            await drain();
        });

        expect(getIndexerWatermark).toHaveBeenCalledTimes(2);
        expect(suggestContractGasLimit).toHaveBeenLastCalledWith({
            chainId: CHAIN,
            code: SOURCE,
            targetHeight: CONTRACT_START,
        });
        expect(validateContractCode).toHaveBeenLastCalledWith({
            chainId: CHAIN,
            code: SOURCE,
            gasLimit: '250000',
            targetHeight: CONTRACT_START,
        });
        expect(utils.getByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
        expect(utils.getByText('Gas limit').nextElementSibling).toHaveTextContent('250000');
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drain();
        });
        expect(buildActionPsbtRequest).toHaveBeenCalledWith(expect.objectContaining({
            actionData: expect.objectContaining({
                params: expect.objectContaining({ GAS_LIMIT: '250000' }),
            }),
        }));
    });

    it('shows the publish button busy during review checks and ignores a second tap', async () => {
        let finishReviewHeight;
        const reviewHeight = new Promise((resolve) => { finishReviewHeight = resolve; });
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockReturnValueOnce(reviewHeight);
        const messaging = messagingWithValidation({ valid: true }, {
            getIndexerWatermark,
            validateContractCode: vi.fn(() => Promise.resolve({ valid: true })),
            suggestContractGasLimit: vi.fn(() => Promise.resolve({ suggested: 21000 })),
        });
        const utils = await renderAndType(messaging);
        await pauseTyping();
        await typeGas(utils, '50000');
        await pauseTyping();
        const publish = utils.getByRole('button', { name: 'Publish Contract' });

        await domAct(async () => {
            fireEvent.click(publish);
            await drain();
        });
        expect(publish).toBeDisabled();
        expect(publish).toHaveAttribute('aria-busy', 'true');
        fireEvent.click(publish);
        expect(getIndexerWatermark).toHaveBeenCalledTimes(2);

        await domAct(async () => {
            finishReviewHeight({ watermark: 101 });
            await drain();
        });
        expect(getIndexerWatermark).toHaveBeenCalledTimes(2);
    });

    it('ends Review as unchecked when fresh validation never answers', async () => {
        const validateContractCode = vi.fn(() => Promise.resolve({ valid: true }));
        const messaging = messagingWithValidation({ valid: true }, {
            validateContractCode,
            getIndexerWatermark: () => Promise.resolve({ watermark: 100 }),
        });
        const utils = await renderAndType(messaging);
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '50000' } });
        fireEvent.change(utils.getByLabelText('Cooldown blocks'), { target: { value: '10' } });
        fireEvent.change(utils.getByLabelText('Slash destination'), { target: { value: 'not-an-address' } });
        await pauseTyping();
        validateContractCode.mockImplementation(() => new Promise(() => {}));
        const publish = utils.getByRole('button', { name: 'Publish Contract' });

        await domAct(async () => {
            fireEvent.click(publish);
            await drain();
        });
        expect(publish).toHaveAttribute('aria-busy', 'true');
        expect(validateContractCode).toHaveBeenCalledTimes(2);

        await domAct(async () => {
            await vi.advanceTimersByTimeAsync(SCREEN_REQUEST_TIMEOUT_MS + 1);
            await drain();
        });

        expect(publish).not.toHaveAttribute('aria-busy', 'true');
        expect(utils.getByRole('alert'))
            .toHaveTextContent('Slash destination must be BURN or a valid address for Bitcoin.');
    });

    it('stops Review on an invalid answer at a newly refreshed height', async () => {
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockResolvedValueOnce({ watermark: 101 });
        const validateContractCode = vi.fn(({ targetHeight }) => (
            targetHeight === 104
                ? new Promise((resolve) => {
                    setTimeout(() => resolve({ valid: false, errors: ['Invalid at review height'] }), 100);
                })
                : Promise.resolve({ valid: true })
        ));
        const messaging = messagingWithValidation({ valid: true }, {
            walletMode: 'watcher',
            getIndexerWatermark,
            validateContractCode,
        });
        const utils = await renderAndType(messaging);
        await typeGas(utils, '50000');
        await pauseTyping();

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await vi.advanceTimersByTimeAsync(100);
            await drain();
        });

        expect(validateContractCode).toHaveBeenLastCalledWith({
            chainId: CHAIN,
            code: SOURCE,
            gasLimit: '50000',
            targetHeight: 104,
        });
        expect(utils.queryByRole('heading', { name: 'Confirm' })).toBeNull();
        expect(utils.getByText('Fix the code error shown under Code source before publishing.'))
            .toBeInTheDocument();
    });

    it('shares one timeout across all checks started by Review', async () => {
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockImplementationOnce(() => new Promise((resolve) => {
                setTimeout(() => resolve({ watermark: 101 }), 5000);
            }));
        const suggestContractGasLimit = vi.fn()
            .mockResolvedValueOnce({ suggested: 21000 })
            .mockImplementationOnce(() => new Promise((resolve) => {
                setTimeout(() => resolve({ suggested: 22000 }), 5000);
            }));
        const validateContractCode = vi.fn((request) => (
            request.gasLimit === '22000'
                ? new Promise(() => {})
                : Promise.resolve({ valid: true })
        ));
        const messaging = messagingWithValidation({ valid: true }, {
            getIndexerWatermark,
            suggestContractGasLimit,
            validateContractCode,
        });
        const utils = await renderAndType(messaging, SOURCE, useFakeTimeoutsAndDate);
        fireEvent.change(utils.getByLabelText('Cooldown blocks'), { target: { value: '10' } });
        fireEvent.change(utils.getByLabelText('Slash destination'), { target: { value: 'not-an-address' } });
        await pauseTyping();
        const publish = utils.getByRole('button', { name: 'Publish Contract' });

        await domAct(async () => {
            fireEvent.click(publish);
            await vi.advanceTimersByTimeAsync(SCREEN_REQUEST_TIMEOUT_MS - 1);
            await drain();
        });
        expect(publish).toHaveAttribute('aria-busy', 'true');

        await domAct(async () => {
            await vi.advanceTimersByTimeAsync(2);
            await drain();
        });

        expect(validateContractCode).toHaveBeenCalledWith(expect.objectContaining({
            gasLimit: '22000',
            targetHeight: 104,
        }));
        expect(publish).not.toHaveAttribute('aria-busy', 'true');
        expect(utils.getByText('Slash destination must be BURN or a valid address for Bitcoin.'))
            .toBeInTheDocument();
    });

    it('does not turn a slow check made stale by a new block and typed gas into a code error', async () => {
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockResolvedValueOnce({ watermark: 101 });
        const validateContractCode = vi.fn(() => new Promise((resolve) => {
            setTimeout(() => resolve({ valid: true }), 900);
        }));
        const messaging = messagingWithValidation({ valid: true }, {
            walletMode: 'watcher',
            getIndexerWatermark,
            validateContractCode,
            suggestContractGasLimit: () => Promise.resolve({ suggested: 21000 }),
        });
        const utils = await renderAndType(messaging);
        await typeGas(utils, '50000');
        await pauseTyping(2000);

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await vi.advanceTimersByTimeAsync(900);
            await drain();
        });

        expect(utils.getByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
        expect(utils.queryByText(/Fix the code error/)).toBeNull();
        expect(utils.getByText('Gas limit').nextElementSibling).toHaveTextContent('50000');
    });

    it.each([
        ['Code source', SOURCE, `${SOURCE}\n// newer`],
        ['Constructor params', 'alice', 'mallory'],
        ['Cooldown blocks', '', '10'],
        ['Slash destination', '', 'BURN'],
        ['Gas limit', '50000', '60000'],
    ])('quietly abandons Review when %s changes during the height check', async (label, initial, newer) => {
        let finishHeight;
        const reviewHeight = new Promise((resolve) => { finishHeight = resolve; });
        const composeForConfirm = vi.fn(async () => ({ psbt: 'aa', actionString: 'DEPLOY|0' }));
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockReturnValueOnce(reviewHeight);
        const messaging = messagingWithValidation({ valid: true }, {
            getIndexerWatermark,
            composeForConfirm,
            suggestContractGasLimit: () => Promise.resolve({ suggested: 21000 }),
        });
        const utils = await renderAndType(messaging);
        if (label !== 'Code source' && label !== 'Gas limit' && initial !== '') {
            fireEvent.change(utils.getByLabelText(label), { target: { value: initial } });
        }
        await typeGas(utils, label === 'Gas limit' ? initial : '50000');
        await pauseTyping();

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
            fireEvent.change(utils.getByLabelText(label), { target: { value: newer } });
            finishHeight({ watermark: 101 });
            await drain();
        });

        expect(utils.getByLabelText(label)).toHaveValue(newer);
        expect(utils.queryByRole('heading', { name: 'Confirm' })).toBeNull();
        expect(utils.getByRole('button', { name: 'Publish Contract' })).toBeEnabled();
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('quietly abandons Review when the selected coins change during the height check', async () => {
        let finishHeight;
        const reviewHeight = new Promise((resolve) => { finishHeight = resolve; });
        const composeForConfirm = vi.fn(async () => ({ psbt: 'aa', actionString: 'DEPLOY|0' }));
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockReturnValueOnce(reviewHeight);
        const utils = await renderAndType(messagingWithValidation({ valid: true }, {
            getIndexerWatermark,
            composeForConfirm,
        }));
        await typeGas(utils, '50000');
        await pauseTyping();
        const key = advancedKey({
            formKey: 'Publish contract',
            chainId: CHAIN,
            address: ADDRESS.address,
        });
        const coins = [
            { txid: 'aa', vout: 0, value: '10000' },
            { txid: 'bb', vout: 1, value: '20000' },
        ];
        updateAdvanced(key, {
            formKey: 'Publish contract',
            chainId: CHAIN,
            address: ADDRESS.address,
            shown: { rbf: true, coins: true, change: true, encoding: true },
            coinControl: true,
            available: coins,
            selectedKeys: ['aa:0'],
        });

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
            updateAdvanced(key, { selectedKeys: ['bb:1'] });
            finishHeight({ watermark: 101 });
            await drain();
        });

        expect(getAdvancedEntry(key).selectedKeys).toEqual(['bb:1']);
        expect(utils.queryByRole('heading', { name: 'Confirm' })).toBeNull();
        expect(utils.getByRole('button', { name: 'Publish Contract' })).toBeEnabled();
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('treats coin control becoming empty during review checks as a changed form', async () => {
        let finishHeight;
        const reviewHeight = new Promise((resolve) => { finishHeight = resolve; });
        const composeForConfirm = vi.fn(async () => ({ psbt: 'aa', actionString: 'DEPLOY|0' }));
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockReturnValueOnce(reviewHeight);
        const utils = await renderAndType(messagingWithValidation({ valid: true }, {
            getIndexerWatermark,
            composeForConfirm,
        }));
        await typeGas(utils, '50000');
        await pauseTyping();
        const key = emptyCoinControlKey();
        updateAdvanced(key, { selectedKeys: ['aa:0'] });

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
            updateAdvanced(key, { selectedKeys: [] });
            finishHeight({ watermark: 101 });
            await drain();
        });

        expect(utils.queryByRole('heading', { name: 'Confirm' })).toBeNull();
        expect(utils.getByRole('button', { name: 'Publish Contract' })).toBeEnabled();
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it.each([false, true])('keeps the form usable with empty coin control after an earlier refusal: %s', async (refuseFirst) => {
        const messaging = messagingWithValidation({ valid: true }, {
            getIndexerWatermark: () => Promise.resolve({ watermark: 100 }),
        });
        const utils = await renderAndType(messaging);
        if (refuseFirst) {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            expect(utils.getByText(/Gas limit must be a positive whole number/)).toBeInTheDocument();
        }
        await typeGas(utils, '50000');
        await pauseTyping();
        emptyCoinControlKey();

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });

        expect(utils.getByRole('alert')).toHaveTextContent(
            'Choose at least one coin under Advanced, or turn coin control off.',
        );
        expect(utils.getByRole('button', { name: 'Publish Contract' })).toBeEnabled();
        fireEvent.change(utils.getByLabelText('Constructor params'), { target: { value: 'kept draft' } });
        expect(utils.getByLabelText('Code source')).toHaveValue(SOURCE);
        expect(utils.getByLabelText('Gas limit')).toHaveValue('50000');
        expect(utils.getByLabelText('Constructor params')).toHaveValue('kept draft');

        utils.unmount();
        let reopened;
        await domAct(async () => {
            reopened = render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        expect(reopened.getByRole('button', { name: 'Publish Contract' })).toBeEnabled();
    });

    it('abandons review checks when the wallet changes', async () => {
        let finishHeight;
        const reviewHeight = new Promise((resolve) => { finishHeight = resolve; });
        const composeForConfirm = vi.fn(async () => ({ psbt: 'aa', actionString: 'DEPLOY|0' }));
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockReturnValueOnce(reviewHeight);
        const messaging = messagingWithValidation({ valid: true }, {
            getIndexerWatermark,
            composeForConfirm,
        });
        const utils = await renderAndType(messaging);
        await typeGas(utils, '50000');
        await pauseTyping();

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
            utils.rerender(
                <MessagingProvider shell="web" messaging={messaging}>
                    <DeployContractForm walletId="w-next" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        await domAct(async () => {
            finishHeight({ watermark: 101 });
            await drain();
        });

        expect(utils.queryByRole('heading', { name: 'Confirm' })).toBeNull();
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('keeps an invalid source answer while the review height read times out', async () => {
        const validateContractCode = vi.fn()
            .mockImplementationOnce(() => new Promise((resolve) => {
                setTimeout(() => resolve({ valid: false, errors: ['bad source'] }), 100);
            }))
            .mockImplementation(() => new Promise(() => {}));
        const getIndexerWatermark = vi.fn()
            .mockResolvedValueOnce({ watermark: 100 })
            .mockImplementationOnce(() => new Promise(() => {}));
        const utils = await renderAndType(messagingWithValidation({ valid: true }, {
            validateContractCode,
            getIndexerWatermark,
        }), SOURCE, useFakeTimeoutsAndDate);
        await typeGas(utils, '50000');
        await pauseTyping();

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await vi.advanceTimersByTimeAsync(100);
            await drain();
        });
        expect(statusText(utils)).toContain('bad source');

        await domAct(async () => {
            await vi.advanceTimersByTimeAsync(SCREEN_REQUEST_TIMEOUT_MS + 1);
            await drain();
        });
        expect(statusText(utils)).toContain('bad source');
        expect(utils.queryByRole('heading', { name: 'Confirm' })).toBeNull();
        expect(utils.getByText('Fix the code error shown under Code source before publishing.'))
            .toBeInTheDocument();
    });

    it.each(['height', 'suggestion', 'validation'])('starts nothing after unmount during the review %s check', async (point) => {
        let finish;
        const pending = new Promise((resolve) => { finish = resolve; });
        let heightCalls = 0;
        let suggestionCalls = 0;
        let validationCalls = 0;
        const composeForConfirm = vi.fn(async () => ({ psbt: 'aa', actionString: 'DEPLOY|0' }));
        const messaging = messagingWithValidation({ valid: true }, {
            getIndexerWatermark: () => {
                heightCalls += 1;
                return point === 'height' && heightCalls === 2 ? pending : Promise.resolve({ watermark: 100 });
            },
            suggestContractGasLimit: () => {
                suggestionCalls += 1;
                return point === 'suggestion' && suggestionCalls === 2
                    ? pending : Promise.resolve({ suggested: 21000 });
            },
            validateContractCode: () => {
                validationCalls += 1;
                return point === 'validation' && validationCalls === 2
                    ? pending : Promise.resolve({ valid: true });
            },
            composeForConfirm,
        });
        const utils = await renderAndType(messaging);
        await pauseTyping();
        if (point !== 'suggestion') await typeGas(utils, '50000');

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        utils.unmount();
        await domAct(async () => {
            finish(point === 'suggestion' ? { suggested: 22000 }
                : point === 'validation' ? { valid: true } : { watermark: 101 });
            await drain();
        });
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('signs the reviewed multipart snapshot', async () => {
        const deployChunked = vi.fn(async () => ({ txid: 'ff' }));
        const utils = await renderAndType(messagingWithValidation({ valid: true }, {
            signerReady: () => Promise.resolve({ ready: true }),
            getIndexerWatermark: () => Promise.resolve({ watermark: 100 }),
            planDeploy: () => Promise.resolve({ single: false, totalChunks: 2, codeHash: 'ab' }),
            quoteProtocolFee: () => Promise.resolve({ ...TOTAL }),
            deployChunked,
        }));
        fireEvent.change(utils.getByLabelText('Constructor params'), { target: { value: 'alice' } });
        fireEvent.change(utils.getByLabelText('Cooldown blocks'), { target: { value: '10' } });
        fireEvent.change(utils.getByLabelText('Slash destination'), { target: { value: 'BURN' } });
        await typeGas(utils, '50000');
        await pauseTyping();

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        expect(utils.getByText('Constructor').nextElementSibling).toHaveTextContent('alice');
        expect(utils.getByText('Cooldown').nextElementSibling).toHaveTextContent('10 blocks');
        expect(utils.getByText('Slash to').nextElementSibling).toHaveTextContent('BURN');
        await pauseTyping();
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drain();
        });
        expect(deployChunked).toHaveBeenCalledWith(expect.objectContaining({
            walletId: 'w',
            chainId: CHAIN,
            code: SOURCE,
            gasLimit: '50000',
            constructorParams: 'alice',
            cooldownBlocks: '10',
            slashDestination: 'BURN',
        }));
    });

    it('uses the reviewed wallet and chain after both switch under multipart review', async () => {
        const nextChain = 'bitcoin-testnet';
        const nextAddress = { ...ADDRESS, id: 'addr-next', address: 'tb1qexampleexampleexampleexampleexampleex' };
        const deployChunked = vi.fn(async () => ({ txid: 'ff' }));
        const messaging = messagingWithValidation({ valid: true }, {
            signerReady: () => Promise.resolve({ ready: true }),
            getAddressesByChain: (id) => Promise.resolve(
                id === 'w' ? { [CHAIN]: [ADDRESS] } : { [nextChain]: [nextAddress] },
            ),
            getIndexerWatermark: () => Promise.resolve({ watermark: 100 }),
            planDeploy: () => Promise.resolve({ single: false, totalChunks: 2, codeHash: 'ab' }),
            quoteProtocolFee: ({ chainId }) => Promise.resolve(chainId === CHAIN ? { ...TOTAL } : { ...TOTAL, limitXchainFee: '9' }),
            deployChunked,
        });
        const utils = await renderAndType(messaging);
        await typeGas(utils, '50000');
        await pauseTyping();
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        expect(utils.getByRole('heading', { name: 'Confirm' })).toBeInTheDocument();

        await domAct(async () => {
            utils.rerender(
                <MessagingProvider shell="web" messaging={messaging}>
                    <DeployContractForm walletId="w-next" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        await pauseTyping();
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drain();
        });

        expect(deployChunked).toHaveBeenCalledWith(expect.objectContaining({
            walletId: 'w',
            chainId: CHAIN,
            approvedXchainFee: '1.65',
            from: expect.objectContaining({ address: ADDRESS.address }),
        }));
    });

    it('finishes the reviewed run after a pause when wallet and chain have switched', async () => {
        const nextChain = 'litecoin-mainnet';
        const nextAddress = { ...ADDRESS, id: 'addr-next', address: 'ltc1qexampleexampleexampleexampleexample' };
        const requests = [];
        const asked = [];
        const listed = [];
        const messaging = messagingWithValidation({ valid: true }, {
            signerReady: () => Promise.resolve({ ready: true }),
            getAddressesByChain: (id) => Promise.resolve(
                id === 'w' ? { [CHAIN]: [ADDRESS] } : { [nextChain]: [nextAddress] },
            ),
            getIndexerWatermark: () => Promise.resolve({ watermark: 100 }),
            planDeploy: () => Promise.resolve({ single: false, totalChunks: 2, codeHash: 'ab' }),
            quoteProtocolFee: ({ chainId, source, resumeId }) => {
                asked.push([chainId, source, resumeId]);
                return Promise.resolve({ ...TOTAL });
            },
            listPendingDeploys: ({ walletId }) => {
                listed.push(walletId);
                return Promise.resolve(walletId === 'w' && requests.length > 0 ? [{
                    id: requests[0][3], chainId: CHAIN, codeHash: 'ab', stage: 'chunking', totalChunks: 2,
                    chunks: [{ index: 0, txid: 't0', actionIndex: '900' }, { index: 1, txid: null, actionIndex: null }],
                }] : []);
            },
            deployChunked: (request) => {
                requests.push([request.walletId, request.chainId, request.resumeId, request.publishId]);
                return requests.length === 1
                    ? Promise.reject(Object.assign(new Error('stopped'), { name: 'DeployStoppedError', code: 'fee-not-checked' }))
                    : Promise.resolve({ txid: 'ff' });
            },
        });
        const utils = await renderAndType(messaging);
        await typeGas(utils, '50000');
        await pauseTyping();
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        await pauseTyping();
        await domAct(async () => {
            utils.rerender(
                <MessagingProvider shell="web" messaging={messaging}>
                    <DeployContractForm walletId="w-next" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        await pauseTyping();
        expect(utils.getByTestId('confirm-fee-protocol'))
            .toHaveTextContent('About 1.5 XCHAIN in all, never more than 1.65 XCHAIN');
        for (let attempt = 0; attempt < 2; attempt += 1) {
            await domAct(async () => {
                fireEvent.click(utils.getByTestId('confirm-approve'));
                await drain(40);
            });
            await pauseTyping();
        }

        const publishId = requests[0][3];
        expect(publishId).toBeTruthy();
        expect(requests).toEqual([['w', CHAIN, undefined, publishId], ['w', CHAIN, publishId, undefined]]);
        expect(asked.every(([chainId, source]) => chainId === CHAIN && source === ADDRESS.address)).toBe(true);
        expect(asked.at(-1)[2]).toBe(publishId);
        expect(listed).toContain('w');
    });

    it('builds another watch-only export after clearing its review snapshot', async () => {
        const buildActionPsbtRequest = vi.fn(async () => ({ psbtHex: '70736274ff' }));
        const messaging = messagingWithValidation({ valid: true }, {
            walletMode: 'watcher',
            getIndexerWatermark: () => Promise.resolve({ watermark: 100 }),
            suggestContractGasLimit: () => Promise.resolve({ suggested: 21000 }),
            buildActionPsbtRequest,
        });
        const utils = await renderAndType(messaging);
        await typeGas(utils, '50000');
        await pauseTyping();
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await vi.advanceTimersByTimeAsync(0);
            await drain();
        });
        expect(utils.getByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drain();
        });
        expect(utils.getByRole('button', { name: /Build another/i })).toBeInTheDocument();

        fireEvent.click(utils.getByRole('button', { name: /Build another/i }));

        expect(utils.getByRole('button', { name: 'Publish Contract' })).toBeEnabled();
        expect(utils.getByLabelText('Code source')).toHaveValue(SOURCE);
        expect(buildActionPsbtRequest).toHaveBeenCalledWith(expect.objectContaining({
            walletId: 'w',
            chainId: CHAIN,
        }));
    });

    it('refreshes its own filled value when the code changes', async () => {
        const suggest = vi.fn()
            .mockResolvedValueOnce({ suggested: 21000, rationale: null })
            .mockResolvedValueOnce({ suggested: 34000, rationale: null });
        const utils = await renderAndType(gasMessaging({ valid: true }, suggest).messaging);
        await pauseTyping();
        expect(utils.getByLabelText('Gas limit')).toHaveValue('21000');
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: `${SOURCE}\n` } });
            await drain();
        });
        await pauseTyping();
        expect(utils.getByLabelText('Gas limit')).toHaveValue('34000');
    });

    it('clears the previous source suggestion as soon as a template loads', async () => {
        const suggest = vi.fn()
            .mockResolvedValueOnce({ suggested: 21000, rationale: null })
            .mockResolvedValueOnce({ suggested: 34000, rationale: null });
        const messaging = messagingWithValidation({ valid: true }, {
            listContractTemplates: () => Promise.resolve({ templates: ['escrow'], patterns: [] }),
            scaffoldContract: () => Promise.resolve({ code: `${SOURCE}\n// template` }),
            suggestContractGasLimit: suggest,
        });
        const utils = await renderAndType(messaging);
        await pauseTyping();
        expect(utils.getByText(/Suggested gas limit:/)).toHaveTextContent('21000');

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'escrow' }));
            await drain();
        });
        expect(utils.queryByText(/Suggested gas limit:/)).toBeNull();
        expect(utils.getByLabelText('Code source')).toHaveValue(`${SOURCE}\n// template`);
    });

    it('puts the suggestion back over a typed value from the icon in the Gas limit field', async () => {
        const utils = await renderAndType(gasMessaging().messaging);
        await typeGas(utils, '50000');
        await pauseTyping();
        expect(utils.getByLabelText('Gas limit')).toHaveValue('50000');

        const restore = utils.getByRole('button', { name: 'Use Suggested Gas' });
        expect(restore).toBeEnabled();
        fireEvent.click(restore);
        expect(utils.getByLabelText('Gas limit')).toHaveValue('21000');
        expect(utils.getByText(/Suggested gas limit:/)).toHaveTextContent('Suggested gas limit: 21000 (applied)');
    });

    it('still says applied after the gas field is cleared, since submit falls back to the suggestion', async () => {
        const utils = await renderAndType(gasMessaging().messaging);
        await pauseTyping();
        const label = utils.getByText(/Suggested gas limit:/);
        await typeGas(utils, '');
        expect(label).toHaveTextContent('Suggested gas limit: 21000 (applied)');
    });

    it('blocks Publish with no gas and no suggestion, naming the field icon', async () => {
        const utils = await renderAndType(messagingWithValidation({ valid: true }));
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
        expect(utils.getByText('Gas limit must be a positive whole number. Tap "Use Suggested Gas" in the field for an estimate.'))
            .toBeInTheDocument();
    });
});
