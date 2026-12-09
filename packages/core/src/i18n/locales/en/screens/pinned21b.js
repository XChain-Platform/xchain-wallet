// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.MintForm.invalidDestination': "Destination isn't valid for {network}.",
    'screen.PlaceOrderPanel.sameTokenOnBothSides': "This market has the same token on both sides, so it can't take an order.",
};

addEnglish(messages);

export default messages;
