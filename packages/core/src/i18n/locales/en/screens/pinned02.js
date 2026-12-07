// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.send.maxFeeUsesBalance': "The selected network fee uses the available balance, so Max can't create a payment.",
    'screen.send.paymentRequestUnsupportedFeature': "This payment request requires a feature this wallet doesn't support.",
    'screen.send.paymentRequestUnsupportedNetwork': "This payment request names a network this wallet can't use.",
};

addEnglish(messages);

export default messages;
