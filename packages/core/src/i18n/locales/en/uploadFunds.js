// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// English copy for the `uploadFunds.*` keys of the three file forms.

import { addEnglish } from '../../store.js';

const messages = {
    'uploadFunds.short': 'Not enough {ticker} for this file. For the whole upload this address must hold about {need} {ticker}, and what is left over comes back. It holds {have} {ticker}.',
    'uploadFunds.shortLeast': 'Not enough {ticker} for this file. The whole upload sets aside up to about {need} {ticker}, and what is left over comes back. This address must hold at least {least} {ticker}. It holds {have} {ticker}.',
    'uploadFunds.help': 'Choose a smaller file or a lower fee, or add {ticker}.',
    'uploadFunds.helpSize': 'A file of up to about {size} fits this balance. Choose a smaller file or a lower fee, or add {ticker}.',
};

addEnglish(messages);

export default messages;
