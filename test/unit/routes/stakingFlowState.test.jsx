// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { typeCustomRate } from '../../helpers/customNetworkFee.js';
import { KEY_PUB, KEY_SEED } from '../../helpers/signingKeyFixture.js';
import { StakeDetail } from '../../../packages/core/src/shared/routes/StakeDetail.jsx';
import { StakeNew } from '../../../packages/core/src/shared/routes/StakeNew.jsx';
// The staking routes render the one Staking form on their target and action.
import {
    NetworkDelegationRoute as DelegationActionForm,
    NetworkPositionRoute as StakingActionForm,
    NetworkStakeRoute as StakeForm,
} from '../../helpers/stakingFormRoutes.jsx';
import { StakingList } from '../../../packages/core/src/shared/routes/StakingList.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import listRowStyles from '../../../packages/core/src/ui/ListRow.module.css';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = 'bc1qexampleexampleexampleexampleexampleex';
const PUBKEY = KEY_PUB;
const WATCHER_HINT = 'Another phone signs for this wallet: this prepares the transaction for it. Sign it there, then bring the signed transaction to a wallet that can broadcast it.';
const VALID_ADDRESS = 'bc1qdevmockabcdef';
const ADDRESS_ROW = {
    id: 'addr-1',
    address: ADDRESS,
    publicKey: '02ab',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
};
const ADDRESSES = { [CHAIN]: [ADDRESS_ROW] };

function mediaBlock(text, query) {
    const start = text.indexOf(`@media ${query}`);
    if (start < 0) return '';
    const open = text.indexOf('{', start);
    let depth = 0;
    for (let index = open; index < text.length; index += 1) {
        if (text[index] === '{') depth += 1;
        if (text[index] === '}') depth -= 1;
        if (depth === 0) return text.slice(open + 1, index);
    }
    return '';
}

function ruleBody(text, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&');
    const match = new RegExp(`(^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`).exec(text);
    return match?.[2] || '';
}

function readCss(path) {
    return readFileSync(resolve(process.cwd(), path), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '');
}

function messaging(overrides = {}) {
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue(ADDRESSES),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        getStakesForAddress: vi.fn().mockResolvedValue([]),
        getDelegationsForAddress: vi.fn().mockResolvedValue([]),
        getRewardsForAddress: vi.fn().mockResolvedValue([]),
        getRewardClaimsForAddress: vi.fn().mockResolvedValue([]),
        getContractStakesForAddress: vi.fn().mockResolvedValue([]),
        getContractUnstakesForAddress: vi.fn().mockResolvedValue([]),
        getSlashEventsForAddress: vi.fn().mockResolvedValue([]),
        getContractByActionIndex: vi.fn().mockResolvedValue(null),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 100 }),
        getWalletBalances: vi.fn().mockResolvedValue({}),
        composeForConfirm: vi.fn(() => new Promise(() => {})),
        ...overrides,
    };
    return new Proxy(base, {
        get(target, prop) {
            if (prop in target) return target[prop];
            return vi.fn().mockResolvedValue(null);
        },
    });
}

// A wallet's mode is published by the shell from the wallet list, not read
// from settings; the harness publishes the mode the settings mock names.
function withMessaging(child, methods = messaging()) {
    Promise.resolve(methods.getSettings?.()).then((settings) => {
        publishWalletModes({
            wallets: [{ id: 'w', walletMode: settings?.walletMode || 'full' }],
            activeWalletId: 'w',
        });
    });
    return render(
        <MessagingProvider shell="web" messaging={methods}>
            {child}
        </MessagingProvider>,
    );
}

afterEach(() => {
    cleanup();
    resetWalletModes();
});

describe('staking chooser and list read states', () => {
    it('does not repeat a staking row network kind beside its chain overlay', async () => {
        const chainId = 'bitcoin-regtest';
        withMessaging(
            <StakingList walletId="w" onOpenStake={() => {}} onNewStake={() => {}} onBack={() => {}} />,
            messaging({
                getAddressesByChain: vi.fn().mockResolvedValue({ [chainId]: [ADDRESS_ROW] }),
                getStakesForAddress: vi.fn().mockResolvedValue([{
                    action_index: 1,
                    amount: '10',
                    status: 'valid',
                    _ownerAddress: ADDRESS,
                }]),
            }),
        );

        await screen.findByRole('listitem');
        expect(document.body).not.toHaveTextContent(/regtest|testnet|Not mainnet/i);
        // The chain filter stays (operator ruling) inside the title-bar filter panel; it names chains, never network kinds.
        fireEvent.click(screen.getByRole('button', { name: 'Filter staking' }));
        expect(screen.getByRole('button', { name: /^Filter by network/ })).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent(/regtest|testnet|Not mainnet/i);
    });

    it('surfaces an address read failure instead of presenting an empty chooser', async () => {
        withMessaging(
            <StakeNew walletId="w" onPickValidator={() => {}} onPickContract={() => {}} onBack={() => {}} />,
            messaging({ getAddressesByChain: vi.fn().mockRejectedValue(new Error('Address service unavailable')) }),
        );

        expect(await screen.findByRole('alert')).toHaveTextContent('Address service unavailable');
        expect(screen.queryByText(/generate an address first/i)).toBeNull();
    });

    it('does not call a complete read failure an empty staking wallet', async () => {
        withMessaging(
            <StakingList walletId="w" onOpenStake={() => {}} onNewStake={() => {}} onBack={() => {}} />,
            messaging({
                getStakesForAddress: vi.fn().mockRejectedValue(new Error('explorer unavailable')),
                getDelegationsForAddress: vi.fn().mockRejectedValue(new Error('explorer unavailable')),
                getRewardsForAddress: vi.fn().mockRejectedValue(new Error('explorer unavailable')),
            }),
        );

        expect(await screen.findByText(/Couldn't load some staking data/)).toBeInTheDocument();
        expect(screen.queryByText(/Nothing staked yet/)).toBeNull();
    });

    it('turns indexer internals into plain staking-list copy', async () => {
        const internal = new Error('getStakesForAddress: request failed with status code 500 at https://indexer.invalid/api/stakes');
        withMessaging(
            <StakingList walletId="w" onOpenStake={() => {}} onNewStake={() => {}} onBack={() => {}} />,
            messaging({
                getStakesForAddress: vi.fn().mockRejectedValue(internal),
                getDelegationsForAddress: vi.fn().mockRejectedValue(internal),
                getRewardsForAddress: vi.fn().mockRejectedValue(internal),
            }),
        );

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent("Couldn't load validator stakes. Something went wrong. Try again.");
        expect(alert).not.toHaveTextContent('indexer.invalid');
        expect(alert).not.toHaveTextContent('getStakesForAddress');
    });

    it('does not show an unverified claimable total when the claim ledger fails', async () => {
        const internal = new Error('getRewardClaimsForAddress: request failed at https://indexer.invalid/api/claims');
        withMessaging(
            <StakingList walletId="w" onOpenStake={() => {}} onNewStake={() => {}} onBack={() => {}} />,
            messaging({
                getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '10' }]),
                getRewardClaimsForAddress: vi.fn().mockRejectedValue(internal),
            }),
        );

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent("Couldn't load claimed staking rewards. Something went wrong. Try again.");
        expect(screen.queryByText(/ready to claim/)).toBeNull();
        expect(alert).not.toHaveTextContent('indexer.invalid');
    });
});

describe('stake detail state', () => {
    it('shows a missing contract position as nothing staked, with its action rows locked', async () => {
        withMessaging(
            <StakeDetail
                walletId="w"
                kind="contract"
                chainId={CHAIN}
                address={ADDRESS}
                contractActionIndex="12"
                onUnstake={() => {}}
                onBack={() => {}}
            />,
        );

        expect(await screen.findByLabelText('0 staked')).toBeInTheDocument();
        const unstake = screen.getByRole('button', { name: /^Unstake\b/ });
        expect(unstake).toHaveAttribute('aria-disabled', 'true');
        expect(unstake).toHaveAccessibleDescription('Nothing is staked.');
        expect(screen.getByRole('button', { name: /^Delegate\b/ })).toHaveAccessibleDescription('Not available in this wallet yet.');
        fireEvent.click(screen.getByRole('tab', { name: 'Positions' }));
        expect(screen.getByText('Staking positions for this contract appear here.')).toBeInTheDocument();
    });

    it('resets the selected tab when the route changes staking kind', async () => {
        const methods = messaging();
        const props = { walletId: 'w', chainId: CHAIN, address: ADDRESS, onBack() {} };
        const view = withMessaging(<StakeDetail {...props} kind="validator" />, methods);
        await screen.findByRole('tab', { name: 'Details' });
        fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
        expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');

        view.rerender(
            <MessagingProvider shell="web" messaging={methods}>
                <StakeDetail {...props} kind="contract" contractActionIndex="12" />
            </MessagingProvider>,
        );

        // Every position opens on Actions again.
        expect(await screen.findByRole('tab', { name: 'Positions' })).toHaveAttribute('aria-selected', 'false');
        expect(screen.getByRole('tab', { name: 'Actions' })).toHaveAttribute('aria-selected', 'true');
    });
});

describe('stake amount and review state', () => {
    it('validates empty, zero, and over-precision amounts before composing', async () => {
        const methods = messaging();
        withMessaging(
            <StakeForm walletId="w" chainId={CHAIN} onBack={() => {}} />,
            methods,
        );

        const submit = await screen.findByRole('button', { name: 'Stake' });
        expect(submit).toBeEnabled();

        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '-1' } });
        expect(await screen.findByText(/Enter a valid decimal amount/)).toBeInTheDocument();

        fireEvent.click(submit);
        expect(await screen.findByText('Enter an amount to stake.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '0' } });
        fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: PUBKEY } });
        fireEvent.click(submit);
        expect(await screen.findByText('Amount must be greater than zero.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1.123456789' } });
        fireEvent.click(submit);
        expect(await screen.findByText('Amount can have at most 8 decimal places.')).toBeInTheDocument();
        expect(methods.composeForConfirm).not.toHaveBeenCalled();
    });

    it('validates an empty signing key before composing', async () => {
        const methods = messaging();
        withMessaging(
            <StakeForm walletId="w" chainId={CHAIN} onBack={() => {}} />,
            methods,
        );

        fireEvent.change(await screen.findByLabelText(/^Amount/), { target: { value: '1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Stake' }));
        expect(await screen.findByText('Enter the signing public key.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: 'not-hex' } });
        fireEvent.click(screen.getByRole('button', { name: 'Stake' }));
        expect(await screen.findByText(/exactly 64 hexadecimal characters/)).toBeInTheDocument();
        expect(methods.composeForConfirm).not.toHaveBeenCalled();
    });

    it('blocks review when an invalid custom fee would be omitted from the STAKE build', async () => {
        const methods = messaging();
        withMessaging(
            <StakeForm walletId="w" chainId={CHAIN} onBack={() => {}} />,
            methods,
        );
        fireEvent.change(await screen.findByLabelText(/^Amount/), { target: { value: '1' } });
        fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: PUBKEY } });
        // The fee selector sits in the Network fee section, closed on load.
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        await typeCustomRate('');
        fireEvent.click(screen.getByRole('button', { name: 'Stake' }));

        expect(await screen.findAllByText('Enter a custom network fee.')).toHaveLength(1);
        expect(methods.composeForConfirm).not.toHaveBeenCalled();
    });

    it('rejects more than the known XCHAIN balance and clears the error on edit', async () => {
        withMessaging(
            <StakeForm walletId="w" chainId={CHAIN} onBack={() => {}} />,
            messaging({
                getWalletBalances: vi.fn().mockResolvedValue({
                    [CHAIN]: [{
                        address: ADDRESS,
                        balances: {
                            native: { tick: 'BTC', quantity: '100000000', divisibility: 8 },
                            tokens: [{ tick: 'XCHAIN', quantity: '500000000', divisibility: 8 }],
                        },
                    }],
                }),
            }),
        );

        await screen.findByText('5 XCHAIN available', {}, { timeout: 2000 });
        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '6' } });
        fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: PUBKEY } });
        fireEvent.click(screen.getByRole('button', { name: 'Stake' }));
        expect(await screen.findByText('Amount exceeds the 5 XCHAIN available.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '4' } });
        expect(screen.queryByText(/Amount exceeds/)).toBeNull();
    });

    it('returns from watcher review to the populated stake form', async () => {
        const onBack = vi.fn();
        withMessaging(
            <StakeForm walletId="w" chainId={CHAIN} onBack={onBack} />,
            messaging({ getSettings: vi.fn().mockResolvedValue({ walletMode: 'watcher' }) }),
        );
        fireEvent.change(await screen.findByLabelText(/^Amount/), { target: { value: '1.23000000' } });
        fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: PUBKEY } });
        fireEvent.change(screen.getByLabelText('Signing key secret'), { target: { value: KEY_SEED } });
        fireEvent.click(screen.getByRole('button', { name: /^Review stake$/i }));
        expect(await screen.findByText(/Stake 1.23000000 XCHAIN for signing public key/)).toBeInTheDocument();
        expect(screen.getByText('After 6 BTC blocks')).toBeInTheDocument();
        expect(screen.getByText('Network fee')).toBeInTheDocument();
        expect(screen.getByText(WATCHER_HINT)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(onBack).not.toHaveBeenCalled();
        expect(screen.getByLabelText(/^Amount/)).toHaveValue('1.23000000');
        expect(screen.getByLabelText('Signing public key')).toHaveValue(PUBKEY);
    });
});

describe('staking action load and review state', () => {
    it('validates an empty and zero amount before composing', async () => {
        const methods = messaging({
            getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '10' }]),
        });
        withMessaging(
            <StakingActionForm mode="claim-rewards" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            methods,
        );
        await screen.findByText('10 XCHAIN available');
        const amount = screen.getByLabelText(/^Amount/);
        const submit = screen.getByRole('button', { name: /^Claim Rewards$/ });

        fireEvent.change(amount, { target: { value: '' } });
        fireEvent.click(submit);
        expect(await screen.findByText('Enter an amount.')).toBeInTheDocument();

        fireEvent.change(amount, { target: { value: '0' } });
        fireEvent.click(submit);
        expect(await screen.findByText('Amount must be greater than zero.')).toBeInTheDocument();
        expect(methods.composeForConfirm).not.toHaveBeenCalled();
    });

    it('surfaces a failed available-balance read instead of loading forever', async () => {
        withMessaging(
            <StakingActionForm mode="claim-rewards" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            messaging({ getRewardsForAddress: vi.fn().mockRejectedValue(new Error('explorer unavailable')) }),
        );

        expect(await screen.findByRole('alert')).toHaveTextContent(/available staking balance/i);
        expect(screen.getByText('Unavailable')).toBeInTheDocument();
        expect(screen.queryByText('Loading…')).toBeNull();
        expect(screen.getByRole('button', { name: /^Claim Rewards$/ })).toBeDisabled();
    });

    it('does not treat a failed claim-ledger read as no prior claims', async () => {
        const internal = new Error('getRewardClaimsForAddress: request failed at https://indexer.invalid/api/claims');
        withMessaging(
            <StakingActionForm mode="claim-rewards" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            messaging({
                getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '10' }]),
                getRewardClaimsForAddress: vi.fn().mockRejectedValue(internal),
            }),
        );

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent("Couldn't load the available staking balance. Something went wrong. Try again.");
        expect(screen.getByText('Unavailable')).toBeInTheDocument();
        expect(alert).not.toHaveTextContent('indexer.invalid');
        expect(screen.getByRole('button', { name: /^Claim Rewards$/ })).toBeDisabled();
    });

    it('blocks review when an invalid custom fee would be omitted from the COLLECT build', async () => {
        const methods = messaging({
            getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '10' }]),
        });
        withMessaging(
            <StakingActionForm mode="claim-rewards" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            methods,
        );
        await screen.findByText('10 XCHAIN available');
        // The fee selector sits in the Network fee section, closed on load.
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        await typeCustomRate('');
        fireEvent.click(screen.getByRole('button', { name: /^Claim Rewards$/ }));

        expect(await screen.findAllByText('Enter a custom network fee.')).toHaveLength(1);
        expect(methods.composeForConfirm).not.toHaveBeenCalled();
    });

    it('returns from watcher review to the populated action form', async () => {
        const onBack = vi.fn();
        withMessaging(
            <StakingActionForm mode="claim-rewards" walletId="w" chainId={CHAIN} onBack={onBack} />,
            messaging({
                getSettings: vi.fn().mockResolvedValue({ walletMode: 'watcher' }),
                getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '10' }]),
            }),
        );
        await screen.findByText('10 XCHAIN available');
        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '4.50000000' } });
        // U57: the claim explanation lives in the Amount help tip, not a loose paragraph.
        const claimTip = Array.from(document.querySelectorAll('[role="tooltip"]'))
            .find((tip) => /Claimed rewards land in your balance/.test(tip.textContent));
        expect(claimTip).toBeTruthy();
        expect(Array.from(document.querySelectorAll('form p')).some((p) => /Claimed rewards land/.test(p.textContent))).toBe(false);
        // U63: the named action carries an icon.
        expect(screen.getByRole('button', { name: /^Review claim rewards$/i }).querySelector('svg')).not.toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /^Review claim rewards$/i }));
        expect(await screen.findByText(/Claim 4.50000000 XCHAIN/)).toBeInTheDocument();
        expect(screen.getByText('Network fee')).toBeInTheDocument();
        expect(screen.getByText(WATCHER_HINT)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(onBack).not.toHaveBeenCalled();
        expect(screen.getByLabelText(/^Amount/)).toHaveValue('4.50000000');
    });

    it('clears an amount validation error when the amount changes', async () => {
        withMessaging(
            <StakingActionForm mode="claim-rewards" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            messaging({ getRewardsForAddress: vi.fn().mockResolvedValue([{ amount: '10' }]) }),
        );
        await screen.findByText('10 XCHAIN available');
        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '11' } });
        fireEvent.click(screen.getByRole('button', { name: /^Claim Rewards$/ }));
        expect(await screen.findByText('Amount exceeds the 10 XCHAIN available.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '5' } });
        await waitFor(() => expect(screen.queryByText(/Amount exceeds/)).toBeNull());
    });
});

describe('delegation validation and review state', () => {
    function delegationMessaging(overrides = {}) {
        return messaging({
            getAddressesByChain: vi.fn().mockResolvedValue({
                [CHAIN]: [{ ...ADDRESS_ROW, address: VALID_ADDRESS }],
            }),
            ...overrides,
        });
    }

    it('validates an empty signing key before composing', async () => {
        const methods = delegationMessaging();
        withMessaging(
            <DelegationActionForm mode="delegate" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            methods,
        );

        const submit = await screen.findByRole('button', { name: 'Delegate Signing Key' });
        expect(submit).toBeEnabled();
        fireEvent.click(submit);
        expect(await screen.findByText('Enter the new signing public key.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('New signing pubkey'), { target: { value: 'not-hex' } });
        fireEvent.click(submit);
        expect(await screen.findByText(/exactly 64 hex characters/)).toBeInTheDocument();
        expect(methods.composeForConfirm).not.toHaveBeenCalled();
    });

    it('surfaces a plain indexer error when the revoke key cannot be prefilled', async () => {
        const internal = new Error('getDelegationsForAddress: request failed at https://indexer.invalid/api/delegations');
        withMessaging(
            <DelegationActionForm mode="revoke" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            delegationMessaging({
                getDelegationsForAddress: vi.fn().mockRejectedValue(internal),
            }),
        );

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent("Couldn't load the current delegation. Something went wrong. Try again.");
        expect(alert).toHaveTextContent('Enter the signing public key manually.');
        expect(alert).not.toHaveTextContent('indexer.invalid');
    });

    it('blocks custom fee rates that would be omitted or exceed the supported range', async () => {
        const methods = delegationMessaging();
        withMessaging(
            <DelegationActionForm mode="delegate" walletId="w" chainId={CHAIN} onBack={() => {}} />,
            methods,
        );
        fireEvent.change(await screen.findByLabelText('New signing pubkey'), { target: { value: PUBKEY } });
        // The fee selector sits in the Network fee section, closed on load.
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
        await typeCustomRate('');
        fireEvent.click(screen.getByRole('button', { name: 'Delegate Signing Key' }));

        expect(await screen.findAllByText('Enter a custom network fee.')).toHaveLength(1);

        for (const [rate, message] of [
            ['0', 'Custom fee rate must be greater than zero.'],
            ['-1', 'Enter a valid non-negative network fee amount.'],
        ]) {
            await typeCustomRate(rate);
            fireEvent.click(screen.getByRole('button', { name: 'Delegate Signing Key' }));
            expect(await screen.findAllByText(message)).toHaveLength(1);
        }
        // The one editor takes a fee, so a rate with more than 8 decimals cannot
        // be typed; FeeSelector.test covers that message.

        await typeCustomRate('1001');
        fireEvent.click(screen.getByRole('button', { name: 'Delegate Signing Key' }));
        expect(await screen.findAllByText('Enter a rate no higher than 1,000 sat/vB.')).toHaveLength(1);
        expect(methods.composeForConfirm).not.toHaveBeenCalled();
    });

    it('returns from review with the exact signing key preserved', async () => {
        const onBack = vi.fn();
        withMessaging(
            <DelegationActionForm mode="delegate" walletId="w" chainId={CHAIN} onBack={onBack} />,
            delegationMessaging({
                getSettings: vi.fn().mockResolvedValue({ walletMode: 'watcher' }),
            }),
        );
        const key = KEY_PUB.toUpperCase();
        fireEvent.change(await screen.findByLabelText('New signing pubkey'), { target: { value: key } });
        fireEvent.change(screen.getByLabelText('Signing key secret'), { target: { value: KEY_SEED } });
        fireEvent.click(screen.getByRole('button', { name: /^Review delegate signing key$/i }));

        expect(await screen.findByText(key.toLowerCase())).toBeInTheDocument();
        expect(screen.getByText('Network fee')).toBeInTheDocument();
        expect(screen.getByText(WATCHER_HINT)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(onBack).not.toHaveBeenCalled();
        expect(screen.getByLabelText('New signing pubkey')).toHaveValue(key);
    });
});

describe.each([320, 360])('staking layout at %ipx', (width) => {
    it('stacks dense rows and keeps stake and unstake review actions reachable', async () => {
        const widthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });

        try {
            withMessaging(
                <StakingList walletId="w" onOpenStake={() => {}} onNewStake={() => {}} onBack={() => {}} />,
                messaging({
                    getContractStakesForAddress: vi.fn().mockResolvedValue([{
                        target_contract_index: '12',
                        tick: 'LONGTOKEN',
                        signing_pubkey: PUBKEY,
                        amount: '123456789.12345678',
                        status: 'valid',
                        activation_block: 1,
                    }]),
                    getContractUnstakesForAddress: vi.fn().mockResolvedValue([{
                        target_contract_index: '12',
                        tick: 'LONGTOKEN',
                        signing_pubkey: PUBKEY,
                        amount: '1',
                        status: 'valid',
                        cooldown_end_block: 130,
                    }]),
                }),
            );

            const duration = await screen.findByText(/Releasing: 30 blocks to go/);
            expect(duration.className).toMatch(/duration/);
            // The period rides in line two's one-line text, beside the amount and the pill.
            expect(duration.parentElement?.className).toMatch(/statusLineText/);
            // The amount leads the row's second line and is not repeated
            // beside the period (U18).
            expect(screen.getAllByText('123,456,789.12345678 LONGTOKEN')).toHaveLength(1);
            expect(screen.getAllByText('123,456,789.12345678 LONGTOKEN')
                .some((node) => /amount/.test(node.className))).toBe(false);

            cleanup();
            withMessaging(
                <StakeDetail
                    walletId="w"
                    kind="validator"
                    chainId={CHAIN}
                    address={ADDRESS}
                    onBack={() => {}}
                />,
                messaging({
                    getStakesForAddress: vi.fn().mockResolvedValue([{
                        amount: '10',
                        status: 'valid',
                        signing_pubkey: PUBKEY,
                    }]),
                    getRewardsForAddress: vi.fn().mockResolvedValue([{
                        amount: '987654321.12345678',
                        status: 'accrued reward with a long readable description',
                        block_index: 98,
                    }]),
                }),
            );

            fireEvent.click(await screen.findByRole('tab', { name: 'Rewards' }));
            const rewardList = screen.getByRole('list', { name: 'Reward events' });
            const rewardItem = within(rewardList).getByRole('listitem');
            const rewardRow = rewardItem.querySelector(`.${listRowStyles.row}`);
            expect(rewardRow).toBeInTheDocument();
            expect(rewardItem).toHaveTextContent('Earned');
            expect(rewardItem).toHaveTextContent('+987,654,321.12345678 XCHAIN');
            // Line 2 is the block's projected date, or the block when no tip is known.
            expect(rewardItem.textContent).toMatch(/~\w{3} \d{1,2}, \d{4}|Block 98/);
            expect(within(rewardItem).queryByRole('button')).toBeNull();
            expect(within(rewardItem).queryByRole('link')).toBeNull();

            cleanup();
            withMessaging(
                <StakeForm walletId="w" chainId={CHAIN} onBack={() => {}} />,
                messaging({ getSettings: vi.fn().mockResolvedValue({ walletMode: 'watcher' }) }),
            );
            fireEvent.change(await screen.findByLabelText(/^Amount/), { target: { value: '1' } });
            fireEvent.change(screen.getByLabelText('Signing public key'), { target: { value: PUBKEY } });
            fireEvent.change(screen.getByLabelText('Signing key secret'), { target: { value: KEY_SEED } });
            fireEvent.click(screen.getByRole('button', { name: /^Review stake$/i }));
            expect(await screen.findByRole('form', { name: /^Review stake$/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Create Unsigned Transaction$/ })).toBeEnabled();

            cleanup();
            withMessaging(
                <StakingActionForm mode="unstake" walletId="w" chainId={CHAIN} onBack={() => {}} />,
                messaging({
                    getSettings: vi.fn().mockResolvedValue({ walletMode: 'watcher' }),
                    getStakesForAddress: vi.fn().mockResolvedValue([{
                        amount: '10',
                        status: 'valid',
                        signing_pubkey: PUBKEY,
                    }]),
                }),
            );
            await screen.findByText('10 XCHAIN available');
            fireEvent.click(screen.getByRole('button', { name: /^Review unstake$/i }));
            expect(await screen.findByRole('form', { name: /^Review unstake$/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Create Unsigned Transaction$/ })).toBeEnabled();

            const listNarrow = mediaBlock(readCss(
                'packages/core/src/shared/routes/StakingList.module.css',
            ), 'not all and (min-width: 400px)');
            expect(ruleBody(listNarrow, '.row')).toMatch(
                /grid-template-columns:\s*var\(--xc-control-h-md\)\s+minmax\(0, 1fr\)/,
            );
            // The amount, period, reward chip and pill share line two of the body, so there is no
            // trailing block to place on a phone.
            expect(ruleBody(listNarrow, '.body')).toMatch(/grid-column:\s*2/);
            expect(listNarrow).not.toMatch(/\.trailing\b/);

            const amountNarrow = mediaBlock(readCss(
                'packages/core/src/shared/components/AmountField.module.css',
            ), 'not all and (min-width: 400px)');
            expect(ruleBody(amountNarrow, '.amountFooter')).toMatch(/flex-direction:\s*column/);
        } finally {
            cleanup();
            if (widthDescriptor) {
                Object.defineProperty(window, 'innerWidth', widthDescriptor);
            }
        }
    });
});
