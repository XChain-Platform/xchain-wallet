// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cleanContactName } from '../../schemas/contact.js';
import { getNativePlugin } from '../nativeShell.js';

const VCARD_TYPE = 'text/vcard';

export function downloadText(fileName, text, type, env = globalThis) {
    const blob = new env.Blob([text], { type });
    const url = env.URL.createObjectURL(blob);
    const anchor = env.document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    env.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    env.setTimeout(() => env.URL.revokeObjectURL(url), 1000);
    return true;
}

export async function saveContactCard(fileName, text, env = globalThis) {
    const plugin = getNativePlugin('XChainContacts', { env, method: 'saveCard' });
    if (plugin) {
        const result = await plugin.saveCard({ fileName, text });
        return result?.saved === true;
    }
    return downloadText(fileName, text, VCARD_TYPE, env);
}

export function contactCardFileName(contactOrNull, now = Date.now()) {
    if (!contactOrNull) {
        return `contacts-${new Date(now).toISOString().slice(0, 10)}.vcf`;
    }
    const name = cleanContactName(contactOrNull.name)
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/^[.\s-]+|[.\s-]+$/g, '') || 'contact';
    return `${name}.vcf`;
}
