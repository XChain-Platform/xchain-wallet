// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const messages = {
    'fileName.help': 'Имя, которое сохраняется в блокчейне вместе с файлом. Его изменение не переименует файл на вашем устройстве и не изменит тип: он останется {type}. Имя не может содержать | или ;.',
    'fileName.endingHint': 'Выбранный файл оканчивается на {ending}. Его тип останется {type}.',
    'fileName.emptyHint': 'Файл будет сохранён без имени.',
    'fileName.none': 'Без имени файла',
    'fileName.tooLong': 'Имя файла не может быть длиннее {max} символов.',
    'fileName.brokenCharacter': 'Имя файла содержит повреждённый символ. Удалите его и введите снова.',
};

export default messages;
