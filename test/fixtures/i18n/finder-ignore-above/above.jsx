// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

export function IgnoredJsx() {
    return (
        <section>
            <ListField
                // i18n-ignore: test-pinned attribute
                label="Ignored attribute"
            />
            {/* i18n-ignore: test-pinned title */}
            <p title="Ignored title" />
            <p>Plain visible text</p>
        </section>
    );
}
