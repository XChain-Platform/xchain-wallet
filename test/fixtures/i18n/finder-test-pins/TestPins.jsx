// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

export function TestPins() {
    return (
        <section>
            {/* i18n-ignore: test/unit/i18n/findInlineStringsTestPins.test.js */}
            <p>Line-above test pin</p>
            <p>Inline test pin</p> {/* i18n-ignore: test/unit/i18n/findInlineStringsTestPins.test.js pins this wording */}
            {/* i18n-ignore: brand name */}
            <p>Branded wording</p>
            <p>Unmarked wording</p>
        </section>
    );
}
