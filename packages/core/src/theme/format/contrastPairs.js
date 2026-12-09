// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const SURFACES = [
    '--xc-bg',
    '--xc-bg-muted',
    '--xc-surface',
    '--xc-surface-raised',
];

const SURFACE_TEXT = [
    '--xc-text',
    '--xc-text-muted',
    '--xc-accent-text',
    '--xc-danger-fg',
    '--xc-warning',
    '--xc-success',
];

export const CONTRAST_PAIRS = Object.freeze(SURFACE_TEXT.flatMap((foreground) => (
    SURFACES.map((background) => Object.freeze({ foreground, background }))
)));
