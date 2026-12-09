// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

export function collectVisibleTexts(root) {
    const window = root.ownerDocument.defaultView;
    const excludedTags = new Set(['script', 'style', 'noscript', 'template']);
    const walker = root.ownerDocument.createTreeWalker(root, window.NodeFilter.SHOW_TEXT);
    const texts = [];

    let node = walker.nextNode();
    while (node) {
        const text = node.nodeValue.replace(/\s+/g, ' ').trim();
        const parent = node.parentElement;
        let hidden = !parent || ['hidden', 'collapse'].includes(window.getComputedStyle(parent).visibility);

        for (let element = parent; element && !hidden; element = element.parentElement) {
            hidden = excludedTags.has(element.localName)
                || element.hidden
                || window.getComputedStyle(element).display === 'none';
            if (element === root) break;
        }

        if (text && !hidden) texts.push(text);
        node = walker.nextNode();
    }

    return texts;
}
