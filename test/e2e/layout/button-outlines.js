// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

/**
 * Runs inside the page. Every visible button, as the buttons-outline spec
 * judges it: whether it is a shared Button (and with which variant and
 * size classes), whether it draws a button shape, and for a light button on
 * a light backdrop whether its edge shows. Plain function body: no closures
 * over Node values.
 */
export function measureButtons() {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    ctx.canvas.width = 1; ctx.canvas.height = 1;
    const rgba = (c) => {
        ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3])).concat(1);
    const lum = ([r, g, b]) => {
        const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    // The colour painted behind an element: its ancestors' fills composited
    // down to an opaque one (or white).
    const backdrop = (el) => {
        const layers = [];
        for (let a = el; a; a = a.parentElement) {
            const c = rgba(getComputedStyle(a).backgroundColor);
            if (c[3] > 0) layers.push(c);
            if (c[3] >= 1) break;
        }
        let base = [255, 255, 255, 1];
        for (let i = layers.length - 1; i >= 0; i -= 1) base = over(layers[i], base);
        return base;
    };
    const classes = (el) => [...el.classList];
    // CSS modules name a class _<local>_<hash>_<line> in dev and keep the
    // local name in production builds.
    const hasModuleClass = (el, local) => classes(el).some((c) => c === local || new RegExp(`^_?${local}_`).test(c) || c.endsWith(`_${local}`));
    const VARIANTS = ['primary', 'secondary', 'ghost', 'link', 'danger', 'success'];
    const SIZES = ['sm', 'md', 'lg'];
    const out = [];
    for (const el of document.querySelectorAll('button, [role="button"]')) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
        if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue;
        const hit = document.elementFromPoint(cx, cy);
        if (!hit || !(hit === el || el.contains(hit))) continue; // covered by a dialog or sheet
        const shared = hasModuleClass(el, 'btn');
        const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '').trim().split('\n')[0].slice(0, 40);
        const own = rgba(cs.backgroundColor);
        const behind = backdrop(el.parentElement || el);
        const fill = own[3] > 0 ? over(own, behind) : behind;
        const borderWidth = parseFloat(cs.borderTopWidth) || 0;
        const borderColor = over(rgba(cs.borderTopColor), behind);
        const edgeContrast = borderWidth >= 1 && cs.borderTopStyle !== 'none' ? ratio(borderColor, behind) : 1;
        const shadow = cs.boxShadow && cs.boxShadow !== 'none';
        const outline = parseFloat(cs.outlineWidth) >= 1 && cs.outlineStyle !== 'none';
        out.push({
            name,
            tag: el.tagName.toLowerCase(),
            role: el.getAttribute('role') || '',
            shared,
            // Select triggers, pickers and section headers are field controls, not action Buttons.
            trigger: el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded') || hasModuleClass(el, 'control'),
            variants: VARIANTS.filter((v) => hasModuleClass(el, v)),
            sizes: SIZES.filter((s) => hasModuleClass(el, s)),
            iconOnly: hasModuleClass(el, 'iconOnly'),
            inHeader: Boolean(el.closest('header, nav')),
            h: Math.round(r.height),
            lightOnLight: lum(fill) > 0.85 && lum(behind) > 0.85,
            edgeContrast: Math.round(edgeContrast * 100) / 100,
            border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
            fill: `rgb(${fill.slice(0, 3).map(Math.round).join(', ')})`,
            shadow: Boolean(shadow),
            outline,
        });
    }
    return out;
}

/**
 * Runs inside the page. The computed edge of every visible button: its own
 * fill, the nearest painted fill behind it, and its border, shadow and
 * outline as the browser reports them. It needs no canvas or hit test, so it
 * also runs under jsdom. Plain function body: no closures over Node values.
 */
export function measureButtonEdges() {
    const painted = (c) => Boolean(c) && c !== 'transparent' && !/^rgba\([^)]*,\s*0\)$/.test(c);
    const backdrop = (el) => {
        for (let a = el; a; a = a.parentElement) {
            const c = getComputedStyle(a).backgroundColor;
            if (painted(c)) return c;
        }
        return 'rgb(255, 255, 255)';
    };
    const shared = (el) => [...el.classList].some((c) => c === 'btn' || /^_?btn_/.test(c) || c.endsWith('_btn'));
    const out = [];
    for (const el of document.querySelectorAll('button, [role="button"]')) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const cs = getComputedStyle(el);
        // jsdom leaves an unset opacity empty, which Number() reads as 0.
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
        const label = el.getAttribute('aria-label') || el.innerText || el.textContent || el.getAttribute('title') || '';
        out.push({
            name: label.trim().split('\n')[0].slice(0, 40),
            tag: el.tagName.toLowerCase(),
            shared: shared(el),
            bg: cs.backgroundColor,
            behind: backdrop(el.parentElement || el),
            border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
            shadow: cs.boxShadow && cs.boxShadow !== 'none' ? cs.boxShadow : '',
            outline: `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`,
        });
    }
    return out;
}

/**
 * Runs inside any wallet shell and records button geometry without canvas or
 * hit testing. Layout sweeps use this smaller record so browser mobile,
 * extension and Electron runs all report the buttons they actually rendered.
 * `kind` separates full-surface navigation, row, slider, help and card targets
 * from ordinary actions while keeping their native button semantics visible.
 */
export function measureButtonSizes() {
    const classes = (el) => [...el.classList];
    const hasModuleClass = (el, local) => classes(el).some((name) => (
        name === local || new RegExp(`^_?${local}_`).test(name) || name.endsWith(`_${local}`)
    ));
    const describedTooltip = (el) => {
        const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        return ids.some((id) => document.getElementById(id)?.getAttribute('role') === 'tooltip');
    };
    const kindOf = (el) => {
        if (el.getAttribute('role') === 'tab' || el.hasAttribute('data-bottom-tab')) return 'tab';
        if (el.closest('[aria-hidden="true"]') && hasModuleClass(el, 'sliderTick')) return 'slider-tick';
        if (describedTooltip(el)) return 'help';
        if (el.closest('nav, [role="navigation"]')) return 'navigation';
        if (hasModuleClass(el, 'row') || hasModuleClass(el, 'interactive') || hasModuleClass(el, 'drillRow')) return 'row';
        if (classes(el).some((name) => /card/i.test(name))) return 'card';
        return 'action';
    };
    const out = [];
    for (const el of document.querySelectorAll('button, [role="button"]')) {
        const rect = el.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
        const name = (el.getAttribute('aria-label') || el.innerText || el.textContent || el.getAttribute('title') || '')
            .trim().replace(/\s+/g, ' ').slice(0, 60);
        out.push({
            name,
            tag: el.tagName.toLowerCase(),
            role: el.getAttribute('role') || '',
            kind: kindOf(el),
            shared: hasModuleClass(el, 'btn'),
            sizes: ['sm', 'md', 'lg'].filter((size) => hasModuleClass(el, size)),
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
        });
    }
    return out;
}

/** Base visual heights from packages/core/src/ui/tokens.css. */
export const BUTTON_SIZE_TOKEN_HEIGHTS = Object.freeze({ sm: 28, md: 36, lg: 44 });

const BUTTON_SIZE_EXEMPT_KINDS = new Set(['tab', 'navigation', 'row', 'slider-tick', 'help', 'card']);

/**
 * Returns shared action buttons whose measured height is below their size
 * token. Role-like button surfaces have separate layout and hit-area rules.
 */
export function buttonSizeProblems(buttons = []) {
    const problems = [];
    for (const button of buttons) {
        if (!button?.shared || BUTTON_SIZE_EXEMPT_KINDS.has(button.kind)) continue;
        const size = button.sizes?.find((name) => Object.hasOwn(BUTTON_SIZE_TOKEN_HEIGHTS, name)) || 'md';
        const expected = BUTTON_SIZE_TOKEN_HEIGHTS[size];
        if (typeof button.height === 'number' && button.height >= expected) continue;
        const name = button.name || button.tag || 'unnamed button';
        const actual = typeof button.height === 'number' ? `${button.height}px` : 'an unread height';
        problems.push(`${name}: shared ${size} button is ${actual}, expected at least ${expected}px`);
    }
    return problems;
}
