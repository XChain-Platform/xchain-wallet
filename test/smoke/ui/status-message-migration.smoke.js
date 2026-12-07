// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Cluster K FOLLOWUP 1: the inline aria-live rows across
// `packages/core/src/shared/{routes,components}` migrate to the shared
// `<StatusMessage>` primitive, so a screen reader hears one grammar
// everywhere instead of 300 hand-rolled variations.
//
// The sweep is deliberately partial, and this smoke is where the CARVE-OUTS
// are written down, because a residual `role="alert"` is otherwise
// indistinguishable from one the sweep simply missed:
//
//   (a) retired: the route forms' warning boxes (`styles.warnings`) now render
//       through the primitive's warning variant, which takes a `role` override
//       so an interrupting warning keeps role="alert". The skip below stays for
//       any warning-named class a component still owns.
//   (b) rows carrying `data-testid` that have not moved yet. The primitive
//       takes the hook as its `testId` prop; the confirm-refusal /
//       psbt-undecodable hooks are what the fail-closed regression tests query.
//   (c) rows carrying inline `style`. Migrating drops the bespoke palette
//       rather than translating it; that is a per-row design call, not a
//       mechanical one.
//   (d) Toast / Banner / Overlay components, which the FOLLOWUP excludes by
//       name: they need bespoke role layouts.
//   (e) alert-role PANELS rather than message rows: block children (a
//       heading, several paragraphs, a button group). `<StatusMessage>`
//       now wraps its children in a block body, so a paragraph-per-line
//       warning fits; a panel with a heading and controls still stays out.
//   (f) field errors. These use the compact shared Input error row, or the
//       host's own error style, because the control references the message
//       through `aria-describedby`; the reference is what makes it a field error.
//   (g) an error appended inside a shared StatusMessage. The outer primitive
//       owns the status layout while the nested alert announces the new error.
//
// Static source-analysis smoke, matching error-recovery-sweep.smoke.js.

import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const shared = join(root, 'packages/core/src/shared');

function* walk(dir) {
    for (const name of readdirSync(dir).sort()) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) yield* walk(full);
        else if (name.endsWith('.jsx')) yield full;
    }
}

const files = [
    ...walk(join(shared, 'routes')),
    ...walk(join(shared, 'components')),
].map((f) => ({ path: relative(root, f), src: readFileSync(f, 'utf8') }));

// --- 1. the migration actually happened, at scale ---------------------

const adopters = files.filter((f) => /<StatusMessage[\s>]/.test(f.src));
assert.ok(
    adopters.length >= 90,
    `expected the sweep to reach 90+ shell files, saw ${adopters.length}`,
);

const elements = files.flatMap((f) =>
    [...f.src.matchAll(/<StatusMessage([^>]*)>/g)].map((m) => ({ file: f.path, attrs: m[1] })),
);
assert.ok(
    elements.length >= 240,
    `expected 240+ <StatusMessage> call sites across the shell, saw ${elements.length}`,
);

// --- 2. every adopter imports the primitive ---------------------------

// First-paint screens (Loading, Locked, VaultUnavailable, the startup banners)
// import the primitive from its own module, ui/StatusMessage.jsx, so the ui
// barrel stays out of the startup bundle (test/unit/web/startupImports.test.js);
// that is the same shared primitive, never a local copy.
for (const f of adopters) {
    assert.ok(
        /import \{[^}]*\bStatusMessage\b[^}]*\} from '(@xchain-wallet\/core\/ui|(?:\.\.\/)+ui\/index\.js|(?:\.\.\/)+ui\/StatusMessage\.jsx)';/.test(f.src),
        `${f.path} renders <StatusMessage> but does not import it from the ui barrel`,
    );
    assert.ok(
        !/\bStatusMessage,\s*StatusMessage\b/.test(f.src),
        `${f.path} imports StatusMessage twice`,
    );
}

// --- 3. warning-styled message rows use the warning variant ------------

for (const el of elements) {
    const cls = /className=\{styles\.([A-Za-z0-9_]+)\}/.exec(el.attrs);
    if (!cls || !/warn/i.test(cls[1])) continue;
    assert.match(
        el.attrs,
        /variant="warning"/,
        `${el.file}: a warning-styled <StatusMessage> must use variant="warning"`,
    );
}

// --- 4. carve-out (b): data-testid never rides on the primitive -------

for (const el of elements) {
    assert.ok(
        !/data-testid/.test(el.attrs),
        `${el.file}: <StatusMessage> carries a data-testid, which the primitive drops on the floor`,
    );
}

// --- 5. every residual role="alert" falls in a declared carve-out -----

// Walks the opening tag of each residual inline alert / aria-live row and
// checks it against the declared reasons above. A row matching none of them is a
// genuine miss and fails here rather than sitting in the tree unnoticed.
const CARVED_FILE = /(Toast|Banner|Overlay)[A-Za-z]*\.jsx$/;
const BLOCK_CHILD = /<(div|p|ul|ol|table|li|section|pre|h[1-6])[\s/>]/;
const unexplained = [];

for (const f of files) {
    if (CARVED_FILE.test(f.path)) continue;
    const tagRe = /<(?:div|p|span)\s[^>]*?(?:role="alert"|aria-live=)[^>]*?>/gs;
    for (const m of f.src.matchAll(tagRe)) {
        const tag = m[0];
        // A `role="status"` / `aria-live` container (spinner, banner, panel)
        // is not a message row; the FOLLOWUP leaves those alone too.
        if (!/role="alert"/.test(tag)) continue;
        if (/style=/.test(tag)) continue;                                    // (c)
        if (/data-testid/.test(tag)) continue;                               // (b)
        if (/className=\{inputStyles\.error\}/.test(tag)) continue;          // (f)
        // (f) also covers a field error drawn in its host's own style, as long
        // as a control in the same file names it through aria-describedby.
        const idExpr = /\sid=\{([A-Za-z0-9_.]+)\}/.exec(tag);
        if (idExpr && f.src.includes(`aria-describedby={${idExpr[1]}}`)) continue; // (f)
        const before = f.src.slice(0, m.index);
        if (before.lastIndexOf('<StatusMessage') > before.lastIndexOf('</StatusMessage>')) continue; // (g)
        const cls = /className=\{styles\.([A-Za-z0-9_]+)\}/.exec(tag);
        if (cls && /warn/i.test(cls[1])) continue;                           // (a)
        // (e): peek at the body. A row whose children are block elements is a
        // panel, not a message, and the primitive would nest it inside a span.
        const body = f.src.slice(m.index + tag.length, m.index + tag.length + 400);
        if (BLOCK_CHILD.test(body)) continue;
        unexplained.push(`${f.path}: ${tag.replace(/\s+/g, ' ').slice(0, 110)}`);
    }
}

assert.deepEqual(
    unexplained,
    [],
    `inline role="alert" rows left in the shell with no declared carve-out:\n  ${unexplained.join('\n  ')}`,
);

// --- 6. named call sites, so a wholesale revert cannot pass -----------

const named = {
    'packages/core/src/shared/components/TokenField.jsx': /<div id=\{errorId\} className=\{inputStyles\.error\} role="alert">\{error\}<\/div>/,
    // The address-load error carries a Try again recovery prop, so the row
    // may span lines; it must still be the error StatusMessage around loadError.
    'packages/core/src/shared/routes/Send.jsx': /<StatusMessage\s+variant="error"[\s\S]*?>\s*\{loadError\}\s*<\/StatusMessage>/,
};
for (const [path, re] of Object.entries(named)) {
    const f = files.find((x) => x.path === path);
    assert.ok(f, `${path} not found`);
    assert.match(f.src, re, `${path} lost its migrated StatusMessage row`);
}

// --- 7. the carve-outs are still real, not stale -----------------------

// The warning-box copies (Send, IssueTokenForm and
// ActionIntentSummary) are gone: their warnings render through the primitive.
for (const path of [
    'routes/Send.module.css',
    'routes/IssueTokenForm.module.css',
    'components/ActionIntentSummary.module.css',
]) {
    const css = readFileSync(join(shared, path), 'utf8');
    assert.ok(
        !/^\.(warnings|warning)\s*\{/m.test(css),
        `${path} draws its own warning box again; render the warning through <StatusMessage variant="warning">`,
    );
}

// StatusMessage owns the complete semantic status set.
const primitive = readFileSync(join(root, 'packages/core/src/ui/StatusMessage.jsx'), 'utf8');
assert.match(
    primitive,
    /'status' \| 'info' \| 'warning' \| 'error' \| 'success'/,
    'StatusMessage must expose info, warning, error and success variants',
);
assert.match(
    primitive,
    /data-testid=\{testId\}/,
    'StatusMessage takes a test hook as its testId prop',
);
assert.match(
    primitive,
    /role: roleOverride/,
    'StatusMessage lets a caller keep role="alert" on a warning',
);

// The banner owns its colours. Callers pass `className` for layout, and ten
// route modules name that class `.error` with `color: var(--xc-danger)`; at
// equal specificity the later rule in the bundle won, and on the Add
// addresses page that painted danger-red text on the danger-red banner (a
// public tester saw "a blank red bar", 2026-09-02). Compound selectors keep
// the variant colours above any single-class caller override.
const primitiveCss = readFileSync(join(root, 'packages/core/src/ui/StatusMessage.module.css'), 'utf8');
for (const variant of ['status', 'info', 'warning', 'error', 'success']) {
    assert.match(
        primitiveCss,
        new RegExp(`^\\.row\\.${variant}(?:,| \\{)`, 'm'),
        `StatusMessage.module.css paints the ${variant} variant through the compound .row.${variant} selector`,
    );
    assert.ok(
        !new RegExp(`^\\.${variant} \\{`, 'm').test(primitiveCss),
        `StatusMessage.module.css still carries a bare .${variant} rule that a caller's single class can override`,
    );
}
assert.match(
    primitiveCss,
    /^\.row\.error \{[^}]*background: var\(--xc-danger-bg\);[^}]*color: var\(--xc-danger-text\);[^}]*border: 1px solid var\(--xc-danger\);/m,
    'the error variant paints the Notice Standard danger look (tint, dark red text, thin red border; 2026-11-15)',
);

console.log(
    `OK: StatusMessage migration (Cluster K FOLLOWUP 1: ${elements.length} <StatusMessage> rows`
    + `across ${adopters.length} shell files; every residual role="alert" matches a declared carve-out)`,
);
