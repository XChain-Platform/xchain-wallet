// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

export async function scaleImportPhotos(plan, scale) {
    const photos = [];
    for (const row of plan ?? []) {
        const photo = row?.candidate?.photo;
        if (!row?.include || typeof photo?.type !== 'string' || typeof photo?.base64 !== 'string') continue;
        try {
            const binary = atob(photo.base64);
            const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
            const scaled = await scale(new Blob([bytes], { type: photo.type }));
            if (typeof scaled === 'string' && scaled) photos[row.index] = scaled;
        } catch {
            continue;
        }
    }
    return photos;
}
