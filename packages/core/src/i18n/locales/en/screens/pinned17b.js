// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.ContactsList.deleteFailed': "Couldn't delete this contact. Try again.",
    'screen.ContactsList.invalidAddressEntry': "This isn't a valid Bitcoin, Litecoin, or Dogecoin address.",
    'screen.ContactsList.saveFailed': "Couldn't save this contact. Try again.",
    'screen.ContractsList.addressesLoadFailed': "Couldn't load addresses. Try again.",
    'screen.ContractsList.searchContracts': 'Search contracts',
};

addEnglish(messages);

export default messages;
