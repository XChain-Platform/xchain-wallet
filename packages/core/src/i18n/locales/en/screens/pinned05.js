// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.psbtSignForm.addressUnavailable': "This address can't sign on this network.",
    'screen.psbtSignForm.invalidFile': "This file doesn't contain a valid PSBT, either as a binary file or as text code.",
    'screen.psbtSignForm.watchOnly': "This watch-only wallet can't sign transactions. Move the unsigned transaction to your offline signer to sign it.",
};

addEnglish(messages);

export default messages;
