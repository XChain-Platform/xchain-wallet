// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// English copy for the `fileName.*` keys of the three file forms.

import { addEnglish } from '../../store.js';

const messages = {
    'fileName.help': "The name saved on the chain with the file. Changing it doesn't rename the file on your device or change the file's type, which stays {type}. It can't contain | or ;.",
    'fileName.endingHint': 'The picked file ends in {ending}. Its type stays {type}.',
    'fileName.emptyHint': 'The file will be saved without a name.',
    'fileName.none': 'No file name',
    'fileName.tooLong': "File name can't be longer than {max} characters.",
    'fileName.brokenCharacter': 'File name contains a broken character. Delete it and type it again.',
};

addEnglish(messages);

export default messages;
