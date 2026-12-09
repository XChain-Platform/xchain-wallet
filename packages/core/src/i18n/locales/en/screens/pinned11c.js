// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.StakingForm.activeDelegationUnknown': "Couldn't verify which delegation is currently active. Enter the signing public key manually.",
    'screen.StakingForm.stakeLockedUntilBlock': "This stake can't be unstaked until block {height}.",
};

addEnglish(messages);

export default messages;
