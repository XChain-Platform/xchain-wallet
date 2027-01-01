// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import {
    cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { paymentsCsv } from '../../../packages/core/src/flows/largeMultiSend/parseSendCsv.js';
import { LargeMultiSend } from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';
import { LargeMultiSendJobPanel } from '../../../packages/core/src/shared/routes/LargeMultiSendJobPanel.jsx';

const LARGE_SEND_CSS = resolve(import.meta.dirname, '../../../packages/core/src/shared/routes/LargeMultiSend.module.css');
const PAUSED = {
    jobId: 'job-old',
    state: 'running',
    running: false,
    batchIndex: 0,
    batchCount: 1,
    chainId: 'bitcoin-mainnet',
    batches: [{ index: 0, state: 'planned', txids: [], rowCount: 5 }],
    stoppedReason: null,
};
const RESUME_HINT = /Tap Resume to continue/;
// One person listed twice: one line on the page, two lines in the file.
const UNPAID = [
    { address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', tick: 'XCHAIN', amount: '1' },
    { address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', tick: 'XCHAIN', amount: '0.5' },
];

function showPanel(job, props = {}) {
    const onResume = vi.fn();
    const onEnd = vi.fn();
    const onPeople = vi.fn();
    render(<LargeMultiSendJobPanel job={{ ...PAUSED, ...job }} onResume={onResume} onEnd={onEnd} onPeople={onPeople} onDone={() => {}} {...props} />);
    return { onResume, onEnd, onPeople };
}

const CHECK_FIRST = 'Check in a block explorer who has been paid before you pay anyone else.';
const WAITING = '4 payments are waiting in another large send that is running. They aren’t paid yet. If that send stops first, they count as not paid here again.';

const button = (name) => screen.queryByRole('button', { name });
// The buttons of a page in order: its actions, then the rows that lead on.
const buttons = () => screen.getAllByRole('button').map((entry) => (
    entry.closest('li') ? `row: ${entry.textContent}` : entry.textContent));
const elsewhere = (paid, unclear, rest, canSplit = true, left = {}) => ({
    paidElsewhere: { id: 'found', paid, unclear, rest, canSplit },
    left: { paid, unclear, unpaid: rest, ...left },
});

afterEach(cleanup);

describe('the notice about payment lists', () => {
    it.each([
        ['paused', {}, true],
        ['running', { running: true }, true],
        ['stopped', { state: 'stopped', batches: [{ index: 0, state: 'stopped', txids: [], rowCount: 5 }] }, true],
        ['finished', { state: 'complete', batches: [{ index: 0, state: 'confirmed', txids: ['a'.repeat(64)], rowCount: 5 }] }, false],
    ])('on a %s list', (_label, job, shown) => {
        showPanel(job);
        expect(Boolean(screen.queryByText(
            "Finish this list on the device where you started it. Another device doesn’t know who has been paid already.",
        ))).toBe(shown);
    });
});

describe('a paused large send whose payments another one made', () => {
    it('says how many are paid and how many are not, and sends only the others', () => {
        const { onResume } = showPanel({ paidElsewhere: { id: 'found', paid: 3, unclear: 0, rest: 2, canSplit: true } });

        expect(screen.getByText('Check Who Has Been Paid')).toBeInTheDocument();
        expect(screen.getByText('3 payments left here were already sent by another send.')).toBeInTheDocument();
        expect(screen.getByText('2 other payments haven’t been made. You can send only those, or end this send.')).toBeInTheDocument();
        expect(screen.queryByText(RESUME_HINT)).toBeNull();
        expect(button('Resume')).toBeNull();
        expect(button('Unclear Too')).toBeNull();
        fireEvent.click(button('Pay the Others'));
        expect(onResume.mock.calls).toEqual([[{ id: 'found', choice: 'leaveOut' }]]);
    });

    it('asks about payments it cannot tell', () => {
        const { onResume } = showPanel({ paidElsewhere: { id: 'found', paid: 0, unclear: 1, rest: 1, canSplit: true } });

        expect(screen.getByText('The wallet can’t tell if 1 payment was already made. Check in a block explorer before you pay them. “Pay the Others” leaves them out of this send for good. “Unclear Too” pays them as well.')).toBeInTheDocument();
        expect(screen.getByText('1 other payment hasn’t been made. You can send only that one, or end this send.')).toBeInTheDocument();
        fireEvent.click(button('Unclear Too'));
        expect(onResume.mock.calls).toEqual([[{ id: 'found', choice: 'sendUnclear' }]]);
    });

    it('offers to finish when nothing else is left', () => {
        const { onResume } = showPanel({ paidElsewhere: { id: 'found', paid: 5, unclear: 0, rest: 0, canSplit: true } });

        expect(screen.getByText('Nothing else is left to send, so you can finish this send without paying anyone twice.')).toBeInTheDocument();
        fireEvent.click(button('Finish Send'));
        expect(onResume.mock.calls).toEqual([[{ id: 'found', choice: 'leaveOut' }]]);
    });

    it('offers only to end a send that cannot leave out single people', () => {
        const { onEnd } = showPanel({ paidElsewhere: { id: 'found', paid: 1, unclear: 0, rest: 4, canSplit: false } });

        expect(screen.getByText('It’s too late to leave people out of this send one at a time. End it, then pay only the others with a new list.')).toBeInTheDocument();
        expect(button('Pay the Others')).toBeNull();
        expect(button('Resume')).toBeNull();
        fireEvent.click(button('End Send'));
        expect(onEnd).toHaveBeenCalledOnce();
    });
});

it('puts two buttons for one decision in one row, each half as wide', () => {
    const css = readFileSync(LARGE_SEND_CSS, 'utf8');
    expect(css).toMatch(/\.jobActions \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    // The copy button brings a status text of its own, so only buttons are counted.
    expect(css).toMatch(/\.jobActions > button:last-of-type:nth-of-type\(odd\) \{\s*grid-column: 1 \/ -1;/);
});

describe('the page of a send that is not running', () => {
    const UNCLEAR = 'The wallet can’t tell if 2 payments were already made.';
    const CHECK = `${UNCLEAR} Check in a block explorer before you pay them.`;
    const LEAVES = (drop, pay) => `${CHECK} “${drop}” leaves them out of this send for good. “${pay}” pays them as well.`;
    const SPLIT = ['row: Sent by another send1 payment', 'row: Unclear2 payments', 'row: Not paid yet3 payments'];
    const END = 'End Send';

    it.each([
        ['others left', elsewhere(1, 0, 3), [SPLIT[0], SPLIT[2], 'Pay the Others', END], null],
        ['others and unclear left', elsewhere(1, 2, 3), [...SPLIT, 'Pay the Others', 'Unclear Too', END], LEAVES('Pay the Others', 'Unclear Too')],
        ['only unclear left', elsewhere(1, 2, 0), [SPLIT[0], SPLIT[1], 'Finish Send', 'Pay Unclear'], LEAVES('Finish Send', 'Pay Unclear')],
        ['nobody left', elsewhere(1, 0, 0), [SPLIT[0], 'Finish Send'], null],
        ['only ending is left', elsewhere(1, 0, 5, false, { unclear: 2, unpaid: 3 }), [...SPLIT, END], CHECK],
        ['coins gone', { coinTaken: true, left: { paid: 1, unclear: 2, unpaid: 3 } }, [...SPLIT, END], UNCLEAR],
        ['coins gone at its last run', { state: 'stopped', stoppedReason: 'set-aside-coin-taken', left: { paid: 1, unclear: 2, unpaid: 3 } }, [...SPLIT, 'Done'], UNCLEAR],
        ['ended', { state: 'stopped', stoppedReason: 'ended-by-owner', left: { paid: 1, unclear: 2, unpaid: 3 } }, [...SPLIT, 'Done'], CHECK],
    ])('offers one clear set of choices with %s', (_name, job, expected, unclear) => {
        showPanel(job);

        expect(buttons().sort()).toEqual([...expected].sort());
        if (unclear) expect(screen.getByText(unclear)).toBeInTheDocument();
        else expect(screen.queryByText(/The wallet can’t tell/)).toBeNull();
        expect(document.body.textContent).not.toContain('Resume');
    });

    it('does not promise that finishing pays nobody twice while some are unclear', () => {
        showPanel(elsewhere(1, 2, 0));
        expect(screen.queryByText(/without paying anyone twice/)).toBeNull();
    });

    it('opens the people behind a count', () => {
        const { onPeople } = showPanel(elsewhere(1, 2, 3));
        fireEvent.click(button(/^Unclear\s*\d/));
        expect(onPeople).toHaveBeenCalledWith('unclear');
    });

    it('asks to end a send only while it can be ended', () => {
        const left = { paid: 0, unclear: 0, unpaid: 3 };
        showPanel({ state: 'stopped', stoppedReason: 'set-aside-coin-taken', left });
        expect(screen.getByText('To pay the people who aren’t paid yet, save their list, then start a new large send with it. If you load the same file instead, the wallet shows who was already paid and lets you pay only the others.')).toBeInTheDocument();
        expect(screen.getByText(CHECK_FIRST)).toBeInTheDocument();
        expect(screen.queryByText(/End this send/)).toBeNull();
        cleanup();
        showPanel({ coinTaken: true, left: { ...left, unpaid: 0, unclear: 3 } });
        expect(screen.getByText('End this send to free its other coins.')).toBeInTheDocument();
        expect(screen.queryByText(CHECK_FIRST)).toBeNull();
        cleanup();
        // An ended send whose coin was gone keeps the warning; an ordinary one has none.
        showPanel({ state: 'stopped', stoppedReason: 'ended-by-owner', coinTaken: true, left });
        expect(screen.getByText(CHECK_FIRST)).toBeInTheDocument();
        cleanup();
        showPanel({ state: 'stopped', stoppedReason: 'ended-by-owner', left });
        expect(screen.queryByText(CHECK_FIRST)).toBeNull();
        cleanup();
        // Without a readable list nobody is known to be unpaid.
        showPanel({ coinTaken: true });
        expect(screen.getByText(CHECK_FIRST)).toBeInTheDocument();
    });

    it('never calls people paid who only wait in another running send', () => {
        const { onPeople } = showPanel({
            paidElsewhere: { id: 'found', paid: 1, coming: 4, unclear: 0, rest: 3, canSplit: true },
            left: { own: 2, paid: 1, coming: 4, unclear: 0, unpaid: 3 },
        });
        expect(screen.getByText('1 payment left here was already sent by another send.')).toBeInTheDocument();
        expect(screen.getByText(`${WAITING} “Pay the Others” leaves them out of this send for good.`)).toBeInTheDocument();
        expect(buttons()).toEqual([
            'row: Sent by this send2 payments', 'row: Sent by another send1 payment', 'row: Waiting in another send4 payments',
            'row: Not paid yet3 payments', 'Pay the Others', 'End Send',
        ]);
        fireEvent.click(button(/^Waiting in another send/));
        expect(onPeople).toHaveBeenCalledWith('coming');
        cleanup();
        showPanel({ state: 'stopped', stoppedReason: 'ended-by-owner', left: { own: 2, paid: 0, coming: 4, unclear: 0, unpaid: 0 } });
        expect(screen.getByText(WAITING)).toBeInTheDocument();
        expect(screen.queryByText('Nobody is left to pay.')).toBeNull();
    });

    it('says when an ended send has nobody left to pay', () => {
        showPanel({ state: 'stopped', stoppedReason: 'ended-by-owner', left: { paid: 5, unclear: 0, unpaid: 0 } });
        expect(screen.getByText('Nobody is left to pay.')).toBeInTheDocument();
    });

    it('says how many payments a finished send left out', () => {
        const batches = [
            { index: 0, state: 'confirmed', rowCount: 400, txids: ['a'.repeat(64)] },
            { index: 1, state: 'skipped', rowCount: 200, txids: [] },
        ];
        showPanel({ state: 'complete', batchCount: 2, batches, leftOut: 200 });
        expect(screen.getByText('All 400 payments are recorded.')).toBeInTheDocument();
        expect(screen.getByText('200 payments were left out.')).toBeInTheDocument();
        expect(button(/^Left out/)).toBeInTheDocument();
    });

    it('does not call payments recorded when every one was left out', () => {
        showPanel({ state: 'complete', batches: [{ index: 0, state: 'skipped', rowCount: 5, txids: [] }], leftOut: 5 });
        expect(screen.queryByText(/recorded/)).toBeNull();
        expect(screen.getByText('5 payments were left out.')).toBeInTheDocument();
    });
});

describe('a paused large send', () => {
    it('says why it cannot go on once its coins are gone, and offers only to end it', () => {
        showPanel({ coinTaken: true, left: { paid: 0, unclear: 0, unpaid: 5 } });

        expect(screen.getByText('Large Send Stopped')).toBeInTheDocument();
        expect(screen.getByText(/Another transaction used the coins set aside for it, so it can’t go on\./)).toBeInTheDocument();
        expect(screen.getByText('End this send to free its other coins, then pay the people who aren’t paid yet with a new list.')).toBeInTheDocument();
        expect(screen.queryByText(RESUME_HINT)).toBeNull();
        expect(button('Resume')).toBeNull();
        expect(buttons()).toEqual(['row: Not paid yet5 payments', 'End Send']);
    });

    it('still offers Resume when nothing stands against it', () => {
        const { onResume, onEnd } = showPanel({});

        expect(screen.getByText(RESUME_HINT)).toBeInTheDocument();
        // One row holds both, Resume first.
        expect([...button('Resume').parentElement.children].map((entry) => entry.textContent)).toEqual(['Resume', 'End Send']);
        expect(buttons()).toEqual(['Resume', 'End Send']);
        fireEvent.click(button('Resume'));
        expect(onResume.mock.calls).toEqual([[]]);
        fireEvent.click(button('End Send'));
        expect(onEnd).toHaveBeenCalledOnce();
    });

    it('does not call a group sent that the network no longer has', () => {
        const batch = { index: 0, state: 'broadcast', txids: ['a'.repeat(64)], rowCount: 5 };
        showPanel({ batches: [batch] });
        expect(screen.getByText('Sent')).toBeInTheDocument();
        cleanup();
        showPanel({ batches: [{ ...batch, missing: true }] });
        expect(screen.getByText('May Be Sent')).toBeInTheDocument();
    });

    it('can be ended when only groups the network no longer has are left', () => {
        const batches = [
            { index: 0, state: 'confirmed', mined: true, txids: ['a'.repeat(64)], rowCount: 5 },
            { index: 1, state: 'broadcast', missing: true, txids: ['b'.repeat(64)], rowCount: 5 },
        ];
        showPanel({ batchCount: 2, batches, ...elsewhere(1, 0, 4, false) });
        expect(button('End Send')).toBeInTheDocument();
        cleanup();
        showPanel({ batchCount: 2, batches: [batches[0], { ...batches[1], missing: undefined }] });
        expect(button('End Send')).toBeNull();
    });

    it('is ended only after the person confirms it', async () => {
        const messaging = {
            largeMultiSendList: vi.fn().mockResolvedValueOnce({ jobs: [PAUSED] }).mockResolvedValue({ jobs: [] }),
            largeMultiSendStatus: vi.fn(async ({ people }) => {
                if (messaging.largeMultiSendEnd.mock.calls.length === 0) return PAUSED;
                return {
                    ...PAUSED,
                    state: 'stopped',
                    stoppedReason: 'ended-by-owner',
                    batches: [{ ...PAUSED.batches[0], state: 'stopped' }],
                    left: { paid: 1, unclear: 0, unpaid: 2 },
                    ...(people ? { people: { paid: [], unclear: [], unpaid: UNPAID, leftOut: [] } } : {}),
                };
            }),
            largeMultiSendEnd: vi.fn().mockResolvedValue({ jobId: 'job-old' }),
            estimateFee: vi.fn().mockResolvedValue({ low: { rate: 1 }, normal: { rate: 1 }, fast: { rate: 1 } }),
            getSettings: vi.fn().mockResolvedValue({}),
        };
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend
                    walletId="wallet-a"
                    chainId="bitcoin-mainnet"
                    from="1QLbz7JHiBTspS962RLKV8GndWFwi5j6Qr"
                    balances={{ BTC: '10' }}
                    divisibilityByTick={{ BTC: 8 }}
                    nativeTick="BTC"
                    onBack={() => {}}
                />
            </MessagingProvider>,
        );
        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));
        fireEvent.click(await screen.findByRole('button', { name: 'End Send' }));

        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText('It won’t pay anyone else, and this can’t be undone.')).toBeInTheDocument();
        expect(messaging.largeMultiSendEnd).not.toHaveBeenCalled();
        fireEvent.click(within(dialog).getByRole('button', { name: 'End Send' }));

        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(messaging.largeMultiSendEnd).toHaveBeenCalledWith({ walletId: 'wallet-a', jobId: 'job-old' });
        expect(await screen.findByText('To pay the people who aren’t paid yet, save their list now, then start a new large send with it. This page won’t open again. If you load the same file instead, the wallet shows who was already paid and lets you pay only the others.')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /^Not paid yet/ }));
        expect(await screen.findByRole('heading', { name: 'Not Paid Yet' })).toBeInTheDocument();
        const list = screen.getByRole('list', { name: 'People' });
        expect(within(list).getAllByRole('listitem')).toHaveLength(1);
        expect(within(list).getByText('1.5 XCHAIN')).toBeInTheDocument();
        const listRow = screen.getByRole('button', { name: 'Copy List' }).parentElement;
        expect([...listRow.querySelectorAll(':scope > button')].map((entry) => entry.textContent)).toEqual(['Copy List', 'Save List']);
        const saved = [];
        vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { saved.push(blob); return 'blob:list'; });
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        fireEvent.click(screen.getByRole('button', { name: 'Save List' }));
        expect(saved).toHaveLength(1);
        expect(saved[0].size).toBe(paymentsCsv(UNPAID).length);

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
        expect(await screen.findByLabelText('Large send CSV file')).toBeInTheDocument();
        expect(screen.queryByText('Large Send Waiting')).toBeNull();
    });
});
