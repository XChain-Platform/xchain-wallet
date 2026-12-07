// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.DispenserDetail.addressCannotSignAPayment': "This address can't sign a payment.",
    'screen.DispenserDetail.cannotBuyAsPriced': "This dispenser can't be bought from as priced: every payment it can still pay out prices below the {floor} {feeCoinTicker} minimum the network will relay.",
    'screen.DispenserDetail.cannotSizeFiatPayment': "This wallet can't size a fiat-priced payment before it lands; use any {getCoin} wallet to trigger the dispense.",
    'screen.DispenserDetail.dispenserActions': 'Dispenser actions',
    'screen.DispenserDetail.dispenserIsNotOpen': "Dispenser isn't open",
    'screen.DispenserDetail.eachDispenseGivesLabel': 'Each dispense gives',
    'screen.DispenserDetail.inEscrow': 'In escrow',
    'screen.DispenserDetail.notOpenDoesNotSell': "This dispenser isn't open, so it doesn't sell right now.",
    'screen.DispenserDetail.payToBuy': 'Pay to buy',
    'screen.DispenserDetail.pricePerDispense': 'Price per dispense',
    'screen.DispenserDetail.pricePerToken': 'Price per token',
};

addEnglish(messages);

export default messages;
