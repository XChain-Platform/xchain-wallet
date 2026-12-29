// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// §8.6 scenario 2: the two-window same-balance race (§4.7).
//
// `approvalBroker` intentionally allows N concurrent approval windows, so
// two of them can be looking at the same balance at the same time. Without
// a shared ledger each window pre-flights against the full balance, both
// say "you can afford this", and the user authorises two payments the
// balance can only cover once. The second broadcast is then rejected by
// the chain after it was signed.
//
// The reservation ledger closes that window by registering an approved
// but not-yet-broadcast amount and netting it into the NEXT window's
// pre-flight as a local delta. `dfc6a20` made it HOST-shared for exactly
// this reason.
//
// This can only be tested in the extension. The web shell builds one host
// per PAGE, so two tabs get two independent ledgers and no protection at
// all - a fact worth stating in the threat model rather than leaving
// implied by a passing extension test.
//
// WHY A TOKEN SEND, NOT A NATIVE ONE. The reservation ledger nets
// a reservation into the NEXT window's PRE-FLIGHT, and it reserves the TOKEN
// tick only: `reserveFromSimulation` excludes the native coin on purpose
// (its debit is dominated by the miner fee), and a native-coin send is a
// `bareNativePayment` that skips pre-flight entirely (useConfirmAction.js).
// So a native send neither registers nor nets a reservation - it is
// deliberately outside §4.7. To exercise the protection the wallet actually
// implements, both windows send an XChain TOKEN (XCHAIN, free-mintable on
// regtest), which has a pre-flight and a reservable delta.

import { createWallet, gotoSection, mainButton } from '../../fixtures/wallet.js';
import { expect, openSecondPopup, test } from '../../fixtures/extension.js';
import {
    approveConfirm,
    expectConfirmModal,
    REGTEST_DESTINATION, fundAddress, minerRpc, mintXchain, readReceiveAddress,
    selectVenueSendAsset, switchToRegtest, unlockAfterReload, waitForTokenBalance,
} from '../../fixtures/regtest.js';

const PASSWORD = 'extpassword1234';
const FUNDING_BTC = 1;
// Mint this much XCHAIN, then send more than half of it in each window: the
// two sends cannot both succeed, so the second is only affordable if the
// first reservation is ignored.
const MINT_XCHAIN = 1000;
const SEND_XCHAIN = '600';

// `mintXchain` and `waitForTokenBalance` live in fixtures/regtest.js: they
// are venue machinery, not properties of this scenario, and the pre-flight
// gate walk needs the same token funding.

// Compose an XCHAIN send: pick the token in the Send asset picker, then fill
// the destination + amount.
async function fillTokenSend(page) {
    await gotoSection(page, 'Send');
    await selectVenueSendAsset(page, 'XCHAIN');
    await page.getByLabel('To', { exact: true }).fill(REGTEST_DESTINATION);
    await page.getByRole('textbox', { name: /^Amount/ }).fill(SEND_XCHAIN);
}

test.describe('two-window same-balance race (extension)', () => {

    //The venue miner auto-mines every few seconds while window 2 needs
    // ~8s to onboard and compose, so window 1's send often CONFIRMS in that gap.
    // The netting deliberately stops at `indexed` (a confirmed spend is
    // supposed to be reflected in the balance) but the indexer lags a beat, so
    // window 2 briefly sees the full balance and reports "Looks good" - a venue
    // artifact, not a protection failure: production blocks are ~10 minutes, so a
    // real second popup always pre-flights while the first send is unconfirmed.
    // The race is therefore run with auto-mining PAUSED, which pins the venue to
    // the state the protection exists for. Explicit generate_blocks still works
    // while paused, so funding and the mint are unaffected.
    test.afterEach(async () => {
        // Unconditional: a failed or timed-out race must never leave the shared
        // regtest miner parked for the next spec (or the next session).
        await minerRpc('continue_mining', {}).catch(() => {});
    });

    test('one service worker serves every popup, so the ledger can be shared', async ({ context, extensionId, page }) => {
        // The structural precondition for the whole scenario. If this ever
        // stops holding, the race test below would still pass while
        // protecting nothing, so assert it separately and first.
        const second = await openSecondPopup(context, extensionId);
        await expect(second).toHaveTitle(/XChain/i);
        expect(context.serviceWorkers().length,
            'more than one service worker means the popups no longer share a host').toBe(1);
        await second.close();
        expect(page.url()).toContain(extensionId);
    });

    // Native sends are deliberately outside §4.7, so this uses a TOKEN
    // send (XCHAIN, free-mintable on regtest). Getting here fixed two §4.7 bugs:
    // The pre-flight coalescer keyed on (chainId, actionString, source)
    //     and omitted localDeltas, so a reservation-carrying pre-flight coalesced
    //     onto the un-netted producer (fixed in xchain-sdk with a unit test).
    // The reservation is released the instant window 1's send is signed
    //     and handed off, and nothing covered the broadcast -> confirmation gap.
    //     Fixed by netting the source's UNCONFIRMED pendingTx debits (submitAction
    //     now records the SEND's tick/amount; the host pre-flight nets them), so
    //     window 1's broadcast-but-unconfirmed 600 XCHAIN reduces window 2's
    //     available balance even after the reservation released.
    test('the second window sees the first window reservation and warns', async ({ context, extensionId, page }) => {
        await createWallet(page, { password: PASSWORD, navigate: false });
        await switchToRegtest(page, PASSWORD);

        const own = await readReceiveAddress(page);
        // BTC funds the miner fee; the reservable balance is the minted token.
        await fundAddress(own, FUNDING_BTC);
        await page.reload();
        await unlockAfterReload(page, PASSWORD);

        await mintXchain(page, MINT_XCHAIN);
        await minerRpc('generate_blocks', { count: 2 });
        await waitForTokenBalance(own, 'XCHAIN', MINT_XCHAIN);

        // The mint left the popup on the advanced-action terminal screen;
        // reload back to a clean unlocked Home before composing the send.
        await page.reload();
        await unlockAfterReload(page, PASSWORD);

        // From here the race must run against an UNCONFIRMED window-1 send
        //: stop the venue's auto-miner so no block can land between
        // window 1's broadcast and window 2's pre-flight.
        await minerRpc('pause_mining', {});

        // Window 1: compose and APPROVE, which registers the reservation.
        await fillTokenSend(page);
        await mainButton(page, 'Send').click();
        await expectConfirmModal(page, 'the first window send', 30_000);
        await approveConfirm(page, 'the first window send');
        await expect(page.getByRole('heading', { name: /Broadcast pending|Signed\./ }))
            .toBeVisible({ timeout: 120_000 });
        // The terminal heading renders only after submitAction persists the
        // signed or broadcast pendingTx that the next popup reads.

        // Window 2: the same token balance, reserved by window 1. Its
        // unconfirmed send must come off the balance this window can spend.
        const second = await openSecondPopup(context, extensionId);
        await unlockAfterReload(second, PASSWORD);
        await fillTokenSend(second);

        // The form nets the first window's unconfirmed send, so the second
        // window is refused before a confirm screen can offer the payment. The
        // exact remainder shows that the refusal comes from that send and not
        // from a balance that failed to load.
        const form = second.getByRole('main');
        await expect(form.getByText(`${MINT_XCHAIN - Number(SEND_XCHAIN)} XCHAIN available`),
            'second window must show the balance less the first window send')
            .toBeVisible({ timeout: 60_000 });
        await mainButton(second, 'Send').click();
        await expect(form.getByText('Amount exceeds the available balance.').first(),
            'second window must refuse an already-spent balance')
            .toBeVisible({ timeout: 30_000 });
        await expect(second.getByTestId('confirm-modal')).toHaveCount(0);
    });
});
