// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.SleepForm.addressWakeBlock': "Automatically at block {block}. The address can't wake itself early.",
    'screen.SleepForm.currentBlockRefreshFailed': "The current block couldn't be refreshed. Check your connection and try again.",
    'screen.SleepForm.invalidSourceForChain': "The selected source address isn't valid for {chain}.",
    'screen.SleepForm.tokenStateReadFailed': "Couldn't read the token's current state. Try again in a moment.",
};

addEnglish(messages);

export default messages;
