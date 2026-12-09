// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.ControllerBindForm.sourceInvalid': "The selected source address isn't valid for this network.",
    'screen.ControllerBindForm.watcherNote': "Another phone signs for this wallet, so this creates an unsigned transaction and can't sign it.",
};

addEnglish(messages);

export default messages;
