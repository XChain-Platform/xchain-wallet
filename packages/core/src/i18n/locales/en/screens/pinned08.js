// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.pinned08.dispenser.fiatPriced': "it's priced in {fiat}, so what you would receive is fixed only when the payment lands",
    'screen.pinned08.dispenser.ownershipRemainder': "you would receive ownership of {tick}; the other {kept} {priceTick} buys nothing and isn't refunded",
    'screen.pinned08.dispenser.escrowCapped': "you would receive {qty} {tick}, all it has left; the rest of this payment isn't refunded",
    'screen.pinned08.dispenser.wholeFillRemainder': "you would receive {qty} {tick}; the other {kept} {priceTick} buys no whole fill and isn't refunded",
    'screen.pinned08.dispenser.buyerRefused': "The address you are sending from isn't allowed to buy from this dispenser by its allow or block list. This payment would be refused and the coin isn't returned.",
    'screen.pinned08.dispenser.oracleUnavailable': "This dispenser's oracle has no current price. A payment made now is refused and the coin isn't returned.",
    'screen.pinned08.poll.ballotChoices': 'About ballot choices',
    'screen.pinned08.poll.splitShareHelp': "The positive share of this address's voting weight assigned to this option.",
    'screen.pinned08.poll.votingAddressHelp': "The address casting this ballot. Its governance-token balance determines this vote's weight.",
};

addEnglish(messages);

export default messages;
