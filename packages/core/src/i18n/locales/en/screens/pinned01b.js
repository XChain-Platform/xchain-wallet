// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.OracleForm.consumerCheckFailed': "Couldn't check",
    'screen.OracleForm.firstPriceWarning': "This is the first price for this pair. It won't price anything for 24 hours, and a dispenser pointed at it before then can't settle.",
    'screen.OracleForm.crossChainConsumerWarning': "The wallet couldn't check which dispensers use this oracle. Treat the publish as if buyers are watching; dispensers selling {priceCoin} tokens aren't visible from this network.",
    'screen.OracleForm.consumerWarning': "The wallet couldn't check which dispensers use this oracle. Treat the publish as if buyers are watching.",
    'screen.OracleForm.noPublishedPrices': "This address hasn't published any prices yet. The first one you publish starts pricing 24 hours later.",
};

addEnglish(messages);

export default messages;
