// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.AttachContentForm.artworkTypeInvalid': "That file type isn't accepted for artwork. Choose an image, audio file, SVG, JSON, or text file.",
    'screen.AttachContentForm.invalidSigningAddress': "The selected signing address isn't valid for this network.",
    'screen.AttachContentForm.titleTooLong': "Title can't be longer than {max} characters.",
    'screen.GatedPublishForm.reusablePacksLoadFailed': "Couldn't load reusable packs. You can still publish with a new pack.",
    'screen.GatedPublishForm.thresholdUnavailable': "Unlock thresholds aren't active on this network right now. Remove the threshold to continue.",
    'screen.pinned10.fileReadFailed': "Couldn't read that file.",
    'screen.projectRosterForm.addressHelp': 'Only the current owner of {tick} can publish its official-token list.',
    'screen.projectRosterForm.backToEdit': 'Back to Edit',
};

addEnglish(messages);

export default messages;
