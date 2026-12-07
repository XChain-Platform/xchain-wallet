// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.Pinned07.addressCheckFailed': "Couldn't check for used addresses. Try again.",
    'screen.Pinned07.dispenserAddressError': "Couldn't derive a dispenser address.",
    'screen.Pinned07.dispenserOpened': 'Dispenser opened',
    'screen.Pinned07.invalidChainAddress': "This isn't a valid {chain} address. Check it for typos.",
};

addEnglish(messages);

export default messages;
