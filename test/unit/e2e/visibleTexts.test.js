// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { collectVisibleTexts } from '../../e2e/fixtures/visibleTexts.js';
import { findEnglishFallbacks } from '../../../tools/i18n/route-fallback-check.mjs';

const collectFrom = (markup) => {
    document.body.innerHTML = markup;
    return collectVisibleTexts(document.body);
};

describe('collectVisibleTexts', () => {
    it('returns three paragraphs in document order', () => {
        expect(collectFrom(`
            <p>First</p>
            <p>Second</p>
            <p>Third</p>
        `)).toEqual(['First', 'Second', 'Third']);
    });

    it('collapses whitespace within a text node and trims its ends', () => {
        expect(collectFrom(`<p>  Send
            to   Alice </p>`)).toEqual(['Send to Alice']);
    });

    it('leaves out text in non-content elements', () => {
        expect(collectFrom(`
            <script>script text</script>
            <style>.example { content: 'style text'; }</style>
            <noscript>noscript text</noscript>
            <template>template text</template>
            <p>Visible</p>
        `)).toEqual(['Visible']);
    });

    it('leaves out descendants of hidden elements', () => {
        expect(collectFrom(`
            <section hidden><div><p>Hidden</p></div></section>
            <p>Visible</p>
        `)).toEqual(['Visible']);
    });

    it('leaves out descendants of inline display none elements', () => {
        expect(collectFrom(`
            <section style="display: none"><p>Hidden</p></section>
            <p>Visible</p>
        `)).toEqual(['Visible']);
    });

    it('leaves out elements hidden by a stylesheet rule', () => {
        expect(collectFrom(`
            <style>.gone { display: none; }</style>
            <p class="gone">Hidden</p>
            <p>Visible</p>
        `)).toEqual(['Visible']);
    });

    it('uses the nearest computed visibility', () => {
        expect(collectFrom(`
            <section style="visibility: hidden">
                Hidden
                <span>Inherited hidden</span>
                <span style="visibility: visible">Visible override</span>
            </section>
        `)).toEqual(['Visible override']);
    });

    it('keeps aria-hidden text because it remains on screen', () => {
        expect(collectFrom('<p aria-hidden="true">On screen</p>')).toEqual(['On screen']);
    });

    it('does not walk outside the supplied root', () => {
        document.body.innerHTML = `
            <p>Outside before</p>
            <main><p>Inside</p></main>
            <p>Outside after</p>
        `;
        expect(collectVisibleTexts(document.querySelector('main'))).toEqual(['Inside']);
    });

    it('preserves repeated text nodes', () => {
        expect(collectFrom('<p>Repeated</p><p>Repeated</p>')).toEqual(['Repeated', 'Repeated']);
    });

    it("uses the supplied root's own window", () => {
        const secondDom = new JSDOM(`
            <main>
                <style>.gone { display: none; }</style>
                <p class="gone">Hidden</p>
                <p>Visible</p>
            </main>
        `);
        const root = secondDom.window.document.querySelector('main');

        expect(collectVisibleTexts(root)).toEqual(['Visible']);
        secondDom.window.close();
    });

    it('is self-contained when rebuilt from its source', () => {
        const rebuilt = new Function(`return ${collectVisibleTexts.toString()}`)();
        document.body.innerHTML = '<main><p>Visible</p><p hidden>Hidden</p></main>';

        expect(rebuilt(document.querySelector('main'))).toEqual(['Visible']);
    });

    it('feeds collected text to the English fallback check', () => {
        const texts = collectFrom('<button>Send funds</button>');

        expect(findEnglishFallbacks({
            texts,
            english: { 'send.action': 'Send funds' },
            translated: {},
        })).toEqual([{ text: 'Send funds', keys: ['send.action'] }]);
    });
});
