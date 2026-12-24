// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §54 / G172 no-jsx-literal-strings ESLint rule. Runs the
// rule's helper functions against synthesized AST fragments — no
// eslint dependency, just static analysis of the rule's own logic.

import { strict as assert } from 'node:assert';
import {
    closeSync, existsSync, openSync, readFileSync, readdirSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
// Read through a descriptor so the English-copy preload cannot rewrite source.
// This smoke audits literals as written and must not depend on its launcher.
function readRaw(file) {
    const descriptor = openSync(file, 'r');
    try {
        return readFileSync(descriptor, 'utf8');
    } finally {
        closeSync(descriptor);
    }
}
const read = (p) => readRaw(join(root, p));

// ─── Files exist ───────────────────────────────────────────────────

assert.ok(existsSync(join(root, 'tools/eslint/rules/no-jsx-literal-strings.js')),
    'rule file exists at the documented path');
assert.ok(existsSync(join(root, 'tools/eslint/plugin.js')),
    'plugin file exists at the documented path');

// ─── Helper behaviour ──────────────────────────────────────────────

const rule = await import(
    join(root, 'tools/eslint/rules/no-jsx-literal-strings.js')
);
const plugin = (await import(join(root, 'tools/eslint/plugin.js'))).default;

const { isTrivialString, findViolations, USER_FACING_ATTRS, OBJECT_COPY_ATTRS } = rule;

// Trivial-string heuristic.
assert.ok(isTrivialString(''),       'empty is trivial');
assert.ok(isTrivialString('  '),     'whitespace is trivial');
assert.ok(isTrivialString('•'),      'single punctuation is trivial');
assert.ok(isTrivialString('—'),      'em-dash is trivial');
assert.ok(isTrivialString('123'),    'all-digits is trivial');
// The filter admits no letters at all. The header used to advertise a
// one-ASCII-letter allowance naming these exact tokens, so pin them.
assert.ok(!isTrivialString('0x'),    '"0x" carries a letter, so it is non-trivial');
assert.ok(!isTrivialString('1d'),    '"1d" carries a letter, so it is non-trivial');
assert.ok(!isTrivialString('v2'),    '"v2" carries a letter, so it is non-trivial');
assert.ok(isTrivialString('—', ['—']), 'allowlisted is trivial (redundant but safe)');
assert.ok(!isTrivialString('Hello'), 'word is non-trivial');
assert.ok(!isTrivialString('Sign in to continue'), 'sentence is non-trivial');
assert.ok(isTrivialString('Hello', ['Hello']), 'allow-listed sentence is trivial');

// USER_FACING_ATTRS set covers the documented attribute list.
// The names from `heading` on are component props: copy shipped through them
// escaped the translator index while the set held DOM attribute names
// only.
// Every documented name is listed here, and the size assertion below
// closes the other direction: this loop once pinned 11 of 13 members, so
// dropping aria-description or aria-roledescription from the rule left
// the smoke green and the header's claim of coverage silently false.
const DOCUMENTED_USER_FACING_ATTRS = [
    'aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext',
    'alt', 'title', 'placeholder', 'label', 'hint', 'help', 'caption', 'tooltip', 'data-label',
    'heading', 'emptyText', 'actionLabel', 'backLabel',
    'text', 'body', 'ariaLabel', 'iconLabel', 'aria', 'dismissLabel',
    'headline', 'statusLabel', 'allLabel', 'summaryNoun',
    'menuHeader', 'emptyTitle', 'emptyBody', 'confirmLabel', 'cancelLabel',
    'copyLabel', 'balanceText', 'submitLabel',
    'what', 'prefix', 'noun', 'summary', 'error', 'recovery',
    'feeText', 'totalText', 'emptyActionLabel', 'warningNoun', 'message', 'description',
    'lead', 'legend', 'closeLabel', 'searchLabel', 'subtitle', 'chainLabel',
    'accessibleLabel', 'visibleLabel', 'labelPrefix', 'unavailableMessage', 'intro',
    'secondaryActionLabel', 'secondaryLabel', 'doneLabel',
    'addressLabel', 'pickerLabel', 'pickerLockedReason', 'iconLockedReason',
    'addressHelp', 'networkHelp', 'expiresHelp', 'flipLabel',
    'resizeLabel', 'resizeHint', 'listLabel', 'detailLabel',
    'searchPlaceholder', 'disabledReason', 'fallbackMessage',
    'payBalance', 'amountLabel', 'give', 'get',
    'clearLabel', 'inputLabel', 'chooseLabel', 'pickLabel', 'viewLabel',
    'winnerLabel', 'chartRegionLabel', 'tabsLabel', 'infoLabel',
    'infoAria', 'pill', 'tag', 'notice', 'noneOption', 'walletName', 'targetName', 'fileLabel',
    'getNote', 'valueText', 'statusText', 'subLeft', 'subRight', 'badgeTitle',
    'signed', 'aside', 'counter',
];
for (const attr of DOCUMENTED_USER_FACING_ATTRS) {
    assert.ok(USER_FACING_ATTRS.has(attr), `${attr} is in USER_FACING_ATTRS`);
}
assert.strictEqual(USER_FACING_ATTRS.size, DOCUMENTED_USER_FACING_ATTRS.length,
    'USER_FACING_ATTRS holds exactly the documented attributes (an undocumented addition fails here)');

// aria-* names outside the set stay technical; the set is what decides.
assert.ok(!USER_FACING_ATTRS.has('aria-labelledby'), 'aria-labelledby is not user-facing');
assert.ok(!USER_FACING_ATTRS.has('aria-hidden'), 'aria-hidden is not user-facing');

// AST fragments — synthesized to exercise findViolations without
// depending on a real parser.
const jsxText = (value) => ({ type: 'JSXText', value });
const literal = (value) => ({ type: 'Literal', value });
const jsxAttr = (name, value) => ({
    type: 'JSXAttribute',
    name: { name },
    value,
});
const jsxExpr = (expression) => ({ type: 'JSXExpressionContainer', expression });
const jsxElement = (children = []) => ({ type: 'JSXElement', children });
// A TemplateLiteral's static text lives in quasis[].value.cooked; chunks
// are the literal spans between interpolations.
const template = (...chunks) => ({
    type: 'TemplateLiteral',
    quasis: chunks.map((cooked) => ({ type: 'TemplateElement', value: { cooked, raw: cooked } })),
    expressions: [],
});
const templateWith = (chunks, expressions) => ({
    type: 'TemplateLiteral',
    quasis: chunks.map((cooked) => ({ type: 'TemplateElement', value: { cooked, raw: cooked } })),
    expressions,
});
// Toggle copy: `open ? 'Hide filters' : 'Show filters'` and `custom || 'Pin'`.
const identifier = (name) => ({ type: 'Identifier', name });
const conditional = (consequent, alternate) => ({
    type: 'ConditionalExpression', test: identifier('flag'), consequent, alternate,
});
const logical = (left, right, operator = '||') => ({ type: 'LogicalExpression', operator, left, right });

// 1. Plain text content is flagged.
let v = findViolations(jsxElement([jsxText('Sign in to continue')]));
assert.strictEqual(v.length, 1, 'flags plain JSX text');
assert.match(v[0].message, /Sign in to continue/);

// 2. Whitespace-only text is not flagged.
v = findViolations(jsxElement([jsxText('  \n  ')]));
assert.strictEqual(v.length, 0, 'allows whitespace-only text');

// 3. aria-label literal is flagged.
v = findViolations(jsxAttr('aria-label', literal('Open menu')));
assert.strictEqual(v.length, 1, 'flags inline aria-label literal');
assert.match(v[0].message, /aria-label/);

// 4. className literal is NOT flagged (technical).
v = findViolations(jsxAttr('className', literal('btn btn--primary')));
assert.strictEqual(v.length, 0, 'allows className literal');

// 5. Technical data-* literals stay silent, while DataTable's visible label
// is checked in both literal and template forms.
v = findViolations(jsxAttr('data-testid', literal('login-button')));
assert.strictEqual(v.length, 0, 'allows data-* literal');
v = findViolations(jsxAttr('data-label', literal('Price')));
assert.strictEqual(v.length, 1, 'flags a visible data-label literal');
assert.match(v[0].message, /data-label/);
v = findViolations(jsxAttr('data-label', jsxExpr(template('Size (', ')'))));
assert.strictEqual(v.length, 1, 'flags static copy inside a data-label template');

// 6. Allowlist suppresses a specific value.
v = findViolations(
    jsxElement([jsxText('XChain Wallet')]),
    { allow: ['XChain Wallet'] },
);
assert.strictEqual(v.length, 0, 'allowlist suppresses brand-name string');

// 7. JSX expression literal {'foo'} is flagged.
v = findViolations(jsxElement([jsxExpr(literal('Hello world'))]));
assert.strictEqual(v.length, 1, 'flags {literal} expression in JSX content');

// 8. minLength option respected.
v = findViolations(jsxElement([jsxText('OK')]), { minLength: 3 });
assert.strictEqual(v.length, 0, 'minLength=3 suppresses 2-char strings');

// 9. Template-literal copy in a supported attribute is flagged. A
// Literal-only test read aria-label={`Allow ${name}`} as invisible, so
// the interpolated copy never reached the translator index.
v = findViolations(jsxAttr('aria-label', jsxExpr(template('Allow ', ' '))));
assert.strictEqual(v.length, 1, 'flags static copy inside a template-literal aria-label');
assert.match(v[0].message, /Allow/);
assert.strictEqual(v[0].node.type, 'TemplateLiteral', 'reports the template node itself');

// 10. Trailing-chunk copy counts too: {`${n} unread`}.
v = findViolations(jsxAttr('aria-label', jsxExpr(template('', ' unread'))));
assert.strictEqual(v.length, 1, 'flags copy in a trailing template chunk');

// 11. Pure interpolation stays silent: every static chunk is trivial.
v = findViolations(jsxAttr('aria-label', jsxExpr(template('', '/', ''))));
assert.strictEqual(v.length, 0, 'allows a pure-interpolation template');

// Interpolations can carry copy even when every static chunk is trivial.
const buySellTemplate = () => templateWith(
    ['', ' ', ''],
    [conditional(literal('Buy'), literal('Sell')), identifier('asset')],
);
v = findViolations(jsxAttr('title', jsxExpr(buySellTemplate())));
assert.strictEqual(v.length, 1, 'flags ternary copy inside an attribute template');
assert.match(v[0].message, /Buy/);
v = findViolations(jsxElement([jsxExpr(buySellTemplate())]));
assert.strictEqual(v.length, 1, 'flags ternary copy inside a JSX child template');
v = findViolations(jsxAttr('className', jsxExpr(buySellTemplate())));
assert.strictEqual(v.length, 0, 'ignores interpolation copy on a technical attribute');
v = findViolations(jsxAttr('title', jsxExpr(templateWith(
    ['', ''],
    [conditional(literal(''), literal('s'))],
))));
assert.strictEqual(v.length, 0, 'ignores trivial suffixes inside template branches');
v = findViolations(jsxAttr('title', jsxExpr(templateWith(
    ['', '/', ''],
    [identifier('left'), identifier('right')],
))));
assert.strictEqual(v.length, 0, 'ignores identifier-only template interpolations');
v = findViolations(jsxAttr('title', jsxExpr(templateWith(['', ''], [literal('Hello there')]))));
assert.strictEqual(v.length, 1, 'flags a bare string literal inside a template');
v = findViolations(jsxAttr('title', jsxExpr(templateWith(
    ['', ''],
    [template('Nested copy ', '')],
))));
assert.strictEqual(v.length, 1, 'flags a nested template inside a template');
v = findViolations(jsxAttr('title', jsxExpr(templateWith(
    ['', ''],
    [logical(identifier('custom'), literal('Pin to top'))],
))));
assert.strictEqual(v.length, 1, 'flags logical fallback copy inside a template');
v = findViolations(jsxAttr('title', jsxExpr(templateWith(
    ['', ''],
    [{
        type: 'CallExpression',
        callee: identifier('format'),
        arguments: [literal('Hidden helper copy')],
    }],
))));
assert.strictEqual(v.length, 0, 'does not descend into helper calls inside templates');

// 12. A technical attribute's template is still ignored.
v = findViolations(jsxAttr('className', jsxExpr(template('btn btn--', ''))));
assert.strictEqual(v.length, 0, 'allows a template on a technical attribute');

// 13. The two props this rule gained because components forward them
// verbatim to a user: backLabel reaches aria-label through PageHeader,
// aria-valuetext is spoken in place of a slider's raw value.
v = findViolations(jsxAttr('backLabel', literal('Back to history')));
assert.strictEqual(v.length, 1, 'flags a backLabel literal');
assert.match(v[0].message, /backLabel/);
v = findViolations(jsxAttr('aria-valuetext', literal('Fast: 3 min')));
assert.strictEqual(v.length, 1, 'flags an aria-valuetext literal');
// DiagnosticDetails renders `summary` verbatim, in literal and template form alike.
v = findViolations(jsxAttr('summary', literal('Technical details')));
assert.strictEqual(v.length, 1, 'flags a summary literal');
assert.match(v[0].message, /summary/);
v = findViolations(jsxAttr('summary', jsxExpr(template('Skipped addresses (', ')'))));
assert.strictEqual(v.length, 1, 'flags a summary template');
v = findViolations(jsxAttr('intro', literal('Confirm your wallet password.')));
assert.strictEqual(v.length, 1, 'flags an intro literal');
assert.match(v[0].message, /intro/);
v = findViolations(jsxAttr(
    'intro',
    jsxExpr(logical(identifier('summary'), template('', ' order'))),
));
assert.strictEqual(v.length, 1, 'flags copy in an intro fallback template');
v = findViolations(jsxAttr('intro', jsxExpr(identifier('summary'))));
assert.strictEqual(v.length, 0, 'allows a runtime intro value');

// 14. Template copy is reported ONCE, not doubled by the generic
// content branch that also walks JSXExpressionContainer nodes.
v = findViolations(jsxElement([jsxAttr('title', jsxExpr(template('Send to ', '')))]));
assert.strictEqual(v.length, 1, 'attribute template reported once, not twice');

// 15. A *literal* attribute container is the case that actually tripled:
// the JSXAttribute branch reported it, re-entering the container let the
// JSX-content branch report it again, and the generic recursion made a
// third. One user-visible string is one violation.
v = findViolations(jsxElement([jsxAttr('title', jsxExpr(literal('Send to Alice')))]));
assert.strictEqual(v.length, 1, 'attribute literal container reported once, not three times');
assert.match(v[0].message, /title/, 'the surviving report is the attribute-shaped one');

// 16. Same shape on a technical attribute stays silent. Re-entering the
// container used to route className={'btn'} through the JSX-content
// branch, which never consults the attribute name, so the helper flagged
// copy the shipping create() correctly ignores.
v = findViolations(jsxElement([jsxAttr('className', jsxExpr(literal('btn btn--primary')))]));
assert.strictEqual(v.length, 0, 'technical attribute container is not flagged');

// 17. Skipping the container level must not blind the walk to JSX nested
// inside an attribute value, e.g. a render prop.
v = findViolations(jsxElement([
    jsxAttr('renderFooter', jsxExpr(jsxElement([jsxText('Nested copy')]))),
]));
assert.strictEqual(v.length, 1, 'still descends into JSX inside an attribute expression');
assert.match(v[0].message, /Nested copy/);

// 18. Component props that render copy verbatim: Status `text`,
// EmptyStateNudge / Placeholder `body`, and the three camelCase props
// forwarded straight into aria-label (CopyButton `ariaLabel`,
// AddressField `iconLabel`, InfoTip `aria`). Each once escaped the set
// while the surrounding JSXText was caught.
for (const [attr, copy] of [
    ['text', 'Settings unavailable.'],
    ['body', 'Generate a receive address to populate this list.'],
    ['ariaLabel', 'Copy tx hash'],
    ['iconLabel', 'Choose source address'],
    ['aria', 'Fee priority help'],
]) {
    v = findViolations(jsxAttr(attr, literal(copy)));
    assert.strictEqual(v.length, 1, `flags a ${attr} literal`);
    assert.match(v[0].message, new RegExp(attr));
}
v = findViolations(jsxAttr('text', jsxExpr(template('Settings unavailable: ', ''))));
assert.strictEqual(v.length, 1, 'flags template copy in a text prop');
v = findViolations(jsxAttr('aria-labelledby', literal('some-id')));
assert.strictEqual(v.length, 0, 'aria-labelledby stays technical');

// 18b. The three props admitted alongside emptyTitle: BalanceList /
// CollectiblesView forward `emptyBody` verbatim to EmptyState's body, and
// ConfirmModal / NoticeModal render `confirmLabel` / `cancelLabel` as button
// text. The English is written one hop earlier under these names, so the
// already-covered sink props (`title`, `body`) never saw it.
for (const [attr, copy] of [
    ['emptyBody', 'Receive Bitcoin, Litecoin, or Dogecoin to populate this list.'],
    ['confirmLabel', 'Delete'],
    ['cancelLabel', 'Keep it'],
]) {
    v = findViolations(jsxAttr(attr, literal(copy)));
    assert.strictEqual(v.length, 1, `flags an ${attr} literal`);
    assert.match(v[0].message, new RegExp(attr));
}
// 18d. The same one-hop-earlier shape on three more props. PsbtSignForm's
// ArtifactBlock forwards `copyLabel` to CopyButton, which renders it as the
// button text AND as the accessible name, so the sink prop `label` never
// sees the English. AmountField renders `balanceText` verbatim into the
// amount footer, and its shipping call sites write the copy as a template
// ("… available"). TokenWizard ships `submitLabel` as a prop default that
// renders as button text (item 19b). None of the three names is used for a
// technical payload anywhere in packages/*/src.
v = findViolations(jsxAttr('copyLabel', literal('Copy signed PSBT')));
assert.strictEqual(v.length, 1, 'flags a copyLabel literal');
assert.match(v[0].message, /copyLabel/);
v = findViolations(jsxAttr('balanceText', jsxExpr(template('', ' BTC available'))));
assert.strictEqual(v.length, 1, 'flags template copy in a balanceText prop');
assert.match(v[0].message, /balanceText/);
v = findViolations(jsxAttr('getNote', jsxExpr(template('at ', ' each'))));
assert.strictEqual(v.length, 1, 'flags template copy in a getNote prop');
v = findViolations(jsxAttr('valueText', literal('Free, 0 percent')));
assert.strictEqual(v.length, 1, 'flags literal copy in a valueText prop');
// 18e. Three props a component renders verbatim: ChangeLine's `signed`,
// OutcomeDetailLayout's `aside` and the field counter. A counter whose only
// static text is a separator stays silent.
v = findViolations(jsxAttr('signed', literal('− unknown')));
assert.strictEqual(v.length, 1, 'flags a signed literal');
assert.match(v[0].message, /signed/);
v = findViolations(jsxAttr('aside', jsxExpr(template('', ' positions'))));
assert.strictEqual(v.length, 1, 'flags template copy in an aside prop');
v = findViolations(jsxAttr('counter', jsxExpr(template('', ' / ', ' bytes'))));
assert.strictEqual(v.length, 1, 'flags a counter template ending in bytes');
v = findViolations(jsxAttr('counter', jsxExpr(template('', ' / ', ''))));
assert.strictEqual(v.length, 0, 'leaves a pure-interpolation counter silent');

// 18c. Toggle copy in a ternary attribute value. Both attribute paths
// enumerated three value shapes (Literal, container Literal, container
// TemplateLiteral); a ConditionalExpression matched none, and the generic
// recursion reports no bare Literal, so the copy was walked and discarded.
v = findViolations(jsxAttr('aria-label', jsxExpr(conditional(literal('Hide filters'), literal('Show filters')))));
assert.strictEqual(v.length, 1, 'flags copy in a ternary aria-label, once');
assert.match(v[0].message, /Hide filters/);
assert.strictEqual(v[0].node.type, 'ConditionalExpression', 'reports the whole ternary node');

// Only the first non-trivial branch is reported, the way templateCopy
// reports only the first non-trivial chunk: one attribute, one violation.
v = findViolations(jsxElement([
    jsxAttr('title', jsxExpr(conditional(literal('Unpin'), literal('Pin to top')))),
]));
assert.strictEqual(v.length, 1, 'a two-branch ternary is one violation, not two');

// The nested three-state form, and a `||` fallback, are the same shape.
v = findViolations(jsxAttr('label', jsxExpr(
    conditional(literal('a'), conditional(literal('Confirm password'), literal('b'))),
)));
assert.strictEqual(v.length, 1, 'flags copy in a nested ternary branch');
assert.match(v[0].message, /Confirm password/);
v = findViolations(jsxAttr('title', jsxExpr(logical(identifier('custom'), literal('Pin to top')))));
assert.strictEqual(v.length, 1, 'flags copy in a `||` fallback');

// An `error` prop renders verbatim (Input's role="alert", Loading's
// StatusMessage): ternary copy is flagged, a runtime value is not.
v = findViolations(jsxAttr('error', jsxExpr(conditional(literal('Cannot contain | or ; characters.'), identifier('undefined')))));
assert.strictEqual(v.length, 1, 'flags copy in an error ternary');
v = findViolations(jsxAttr('error', jsxExpr(identifier('err'))));
assert.strictEqual(v.length, 0, 'a runtime error value stays silent');
v = findViolations(jsxAttr('error', jsxExpr(logical(identifier('submitError'), identifier('undefined')))));
assert.strictEqual(v.length, 0, 'an || undefined error fallback stays silent');

// Templates inside a branch count, and a technical attribute stays silent.
v = findViolations(jsxAttr('aria-label', jsxExpr(conditional(template('Hide ', ' filters'), identifier('other')))));
assert.strictEqual(v.length, 1, 'flags template copy inside a ternary branch');
v = findViolations(jsxAttr('className', jsxExpr(conditional(literal('btn btn--primary'), literal('btn btn--ghost')))));
assert.strictEqual(v.length, 0, 'a technical attribute ternary stays silent');
v = findViolations(jsxAttr('aria-label', jsxExpr(conditional(identifier('a'), identifier('b')))));
assert.strictEqual(v.length, 0, 'a ternary with no static copy stays silent');
v = findViolations(jsxAttr('aria-label', jsxExpr(conditional(literal('Hide filters'), literal('Show filters')))),
    { allow: ['Hide filters', 'Show filters'] });
assert.strictEqual(v.length, 0, 'allowlist suppresses ternary branch copy');

// 18e. JSX CHILD copy written as a template or a ternary. Both content
// paths tested `expr.type === 'Literal'` only, so the shipping shapes
// RecentTradesPanel `{summary.side === 'buy' ? 'Buy' : 'Sell'}` and
// ToastHost ``{`+${hiddenCount} more`}`` reported nothing at all while
// the attribute paths judged the identical value shapes.
v = findViolations(jsxElement([jsxExpr(conditional(literal('Buy'), literal('Sell')))]));
assert.strictEqual(v.length, 1, 'flags ternary copy in JSX content');
assert.match(v[0].message, /Buy/);
assert.strictEqual(v[0].node.type, 'ConditionalExpression', 'reports the whole ternary node');
v = findViolations(jsxElement([jsxExpr(template('+', ' more'))]));
assert.strictEqual(v.length, 1, 'flags template copy in JSX content');
assert.match(v[0].message, /more/);
v = findViolations(jsxElement([jsxExpr(logical(identifier('custom'), literal('Pin to top')))]));
assert.strictEqual(v.length, 1, 'flags `||` fallback copy in JSX content');

// The must-stay-silent shapes, in the same position.
v = findViolations(jsxElement([jsxExpr(template('', '/', ''))]));
assert.strictEqual(v.length, 0, 'a pure-interpolation template child stays silent');
v = findViolations(jsxElement([jsxExpr(conditional(identifier('a'), identifier('b')))]));
assert.strictEqual(v.length, 0, 'a child ternary with no static copy stays silent');
v = findViolations(jsxElement([jsxExpr(conditional(literal('Buy'), literal('Sell')))]),
    { allow: ['Buy', 'Sell'] });
assert.strictEqual(v.length, 0, 'allowlist suppresses child branch copy');

// A branch can hold JSX of its own, so the content path reports and then
// keeps walking rather than returning the way the Literal case does.
v = findViolations(jsxElement([jsxExpr(conditional(jsxElement([jsxText('Nested copy')]), literal('Dismiss')))]));
assert.strictEqual(v.length, 2, 'reports the branch copy AND the JSX nested in a branch');

// 19. Copy shipped as a destructured prop default never reaches a JSX
// node, so `function C({ label = 'Copy' })` was invisible to the rule.
// The key decides, not the local binding, and the set keeps technical
// defaults quiet.
const literalKey = (name) => ({ type: 'Identifier', name });
const defaulted = (name, right, local = name) => ({
    type: 'Property',
    key: literalKey(name),
    value: { type: 'AssignmentPattern', left: literalKey(local), right },
});
const plainProp = (name) => ({ type: 'Property', key: literalKey(name), value: literalKey(name) });
const objectPattern = (...properties) => ({ type: 'ObjectPattern', properties });
const fn = (params) => ({ type: 'FunctionDeclaration', params, body: { type: 'BlockStatement', body: [] } });

v = findViolations(fn([objectPattern(plainProp('value'), defaulted('label', literal('Copy')))]));
assert.strictEqual(v.length, 1, 'flags a label = "Copy" prop default');
assert.match(v[0].message, /label/);
assert.strictEqual(v[0].node.type, 'Literal', 'reports the default value node');

// 19b. TokenWizard's `submitLabel = 'Preview'` is the same shape: the copy
// is a prop default that renders as the wizard's submit-button text, so no
// JSX visitor could ever see the English.
v = findViolations(fn([objectPattern(defaulted('submitLabel', literal('Preview')))]));
assert.strictEqual(v.length, 1, 'flags a submitLabel = "Preview" prop default');
assert.match(v[0].message, /submitLabel/);
assert.strictEqual(v[0].node.type, 'Literal', 'reports the submitLabel default value node');
v = findViolations(fn([objectPattern(defaulted('label', literal('Copy'), 'lbl'))]));
assert.strictEqual(v.length, 1, 'judges the property key, not the local binding');
v = findViolations(fn([objectPattern(defaulted('title', template('Copy ', ' items')))]));
assert.strictEqual(v.length, 1, 'flags template copy in a prop default');
v = findViolations(fn([objectPattern(
    defaulted('size', literal('md')),
    defaulted('variant', literal('action')),
    defaulted('fiatCurrency', literal('USD')),
    defaulted('feedbackMs', { type: 'Literal', value: 1500 }),
    defaulted('placeholder', literal('0.00')),
)]));
assert.strictEqual(v.length, 0, 'technical and trivial defaults are not flagged');
v = findViolations(fn([objectPattern(defaulted('label', literal('Copy')))]), { allow: ['Copy'] });
assert.strictEqual(v.length, 0, 'allowlist suppresses a prop default');

// 19b. The prop defaults the three newly admitted names ship: ConfirmModal
// `confirmLabel = 'Confirm', cancelLabel = 'Cancel'`, NoticeModal
// `confirmLabel = 'OK'`, BalanceList `emptyTitle = 'No balances yet'`. This is
// the shape the prop-default branch exists for, and the set is what gates it.
for (const [name, copy] of [
    ['confirmLabel', 'Confirm'],
    ['cancelLabel', 'Cancel'],
    ['emptyTitle', 'No balances yet'],
    ['emptyBody', 'Receive Bitcoin to populate this list.'],
]) {
    v = findViolations(fn([objectPattern(defaulted(name, literal(copy)))]));
    assert.strictEqual(v.length, 1, `flags a ${name} = "${copy}" prop default`);
    assert.match(v[0].message, new RegExp(name));
}

// 19c. The three names admitted for copy the set had no word for.
// ResultScreen interpolates `what` into `Your ${what}` and nineteen
// routes pass it as a literal; StalenessLabel ships `prefix = 'Last synced'`
// as a default and renders it into `${prefix} … ago`; tickerGrammarError
// defaults `{ noun = 'Ticker' }` into the validation line the user reads.
v = findViolations(jsxAttr('what', literal('cross-chain swap')));
assert.strictEqual(v.length, 1, 'flags a what literal');
assert.match(v[0].message, /what/);
for (const [name, copy] of [['prefix', 'Last synced'], ['noun', 'Ticker']]) {
    v = findViolations(fn([objectPattern(defaulted(name, literal(copy)))]));
    assert.strictEqual(v.length, 1, `flags a ${name} = "${copy}" prop default`);
    assert.match(v[0].message, new RegExp(name));
}
// The style guide passes `what={<>…</>}`, a JSX element rather than copy;
// and CopyButton's clipboard payload rides `value`, which stays out of the
// set. Neither may start reporting.
v = findViolations(jsxAttr('what', jsxExpr(jsxElement([jsxText('A named wrapper over ChainPicker')]))));
assert.strictEqual(v.length, 1, 'a JSX-element `what` reports only the text inside it');
assert.match(v[0].message, /Inline JSX text/, 'and reports it as JSX text, not as what= copy');
v = findViolations(jsxAttr('value', literal('bc1qexampleaddress')));
assert.strictEqual(v.length, 0, 'value stays out of the set (CopyButton clipboard payload)');

// 19d. Three copy props written one hop before their sink. HomeTabs passes
// 'Clear filter' as emptyActionLabel, SignApproval passes warningNoun literals,
// and the forms pass feeText a `Network fee: …` template wrapped in .trim().
const callOn = (receiver, method) => ({
    type: 'CallExpression', arguments: [],
    callee: { type: 'MemberExpression', computed: false, object: receiver, property: identifier(method) },
});
const trimmedFee = callOn(template('Network fee: ', ' ', ''), 'trim');
v = findViolations(jsxAttr('warningNoun', literal('message')));
assert.strictEqual(v.length, 1, 'flags a warningNoun literal');
assert.match(v[0].message, /warningNoun/);
v = findViolations(jsxAttr('emptyActionLabel', jsxExpr(conditional(literal('Clear filter'), identifier('undefined')))));
assert.strictEqual(v.length, 1, 'flags emptyActionLabel branch copy');
v = findViolations(jsxAttr('feeText', jsxExpr(conditional(trimmedFee, identifier('undefined')))));
assert.strictEqual(v.length, 1, 'flags a trimmed template in a feeText ternary branch');
assert.match(v[0].message, /Network fee/);
v = findViolations(jsxAttr('aria-label', jsxExpr(logical(identifier('custom'), callOn(literal('Pin to top'), 'trimEnd')))));
assert.strictEqual(v.length, 1, 'flags a trimmed literal in a fallback branch');
v = findViolations(jsxAttr('feeText', jsxExpr(conditional(callOn(template('', ' ', ''), 'trim'), identifier('undefined')))));
assert.strictEqual(v.length, 0, 'a trimmed pure-interpolation template stays silent');
v = findViolations(jsxAttr('feeText', jsxExpr(conditional(callOn(template('Network fee: ', ''), 'toUpperCase'), identifier('undefined')))));
assert.strictEqual(v.length, 0, 'only the three trim methods unwrap; another call stays a blind spot');
v = findViolations(jsxAttr('feeText', jsxExpr(identifier('feeText'))));
assert.strictEqual(v.length, 0, 'a runtime feeText value stays silent');
v = findViolations(jsxAttr('totalText', jsxExpr(logical(identifier('custom'),
    conditional(template('Total: ', ' ', ''), identifier('undefined'))))));
assert.strictEqual(v.length, 1, 'flags a Total template in a totalText fallback ternary');
assert.match(v[0].message, /Total/);
v = findViolations(jsxAttr('totalText', jsxExpr(identifier('totalText'))));
assert.strictEqual(v.length, 0, 'a runtime totalText value stays silent');
v = findViolations(jsxAttr('unavailableMessage', jsxExpr(conditional(literal('This request is missing the transaction to sign'), literal(null)))));
assert.strictEqual(v.length, 1, 'flags a literal reason in an unavailableMessage ternary');
assert.match(v[0].message, /unavailableMessage/);
v = findViolations(jsxAttr('unavailableMessage', jsxExpr({ type: 'CallExpression', callee: identifier('t'), arguments: [literal('k')] })));
assert.strictEqual(v.length, 0, 'a translated unavailableMessage stays silent');

// Button-label props rendered by EmptyState and ResultScreen stay in the
// translator index at both call sites and destructured defaults.
v = findViolations(jsxAttr('secondaryLabel', literal('Try again')));
assert.strictEqual(v.length, 1, 'flags a secondaryLabel literal');
assert.match(v[0].message, /secondaryLabel/);
v = findViolations(jsxAttr('secondaryActionLabel', jsxExpr(conditional(literal('Buy'), identifier('undefined')))));
assert.strictEqual(v.length, 1, 'flags secondaryActionLabel branch copy');
v = findViolations(fn([objectPattern(defaulted('doneLabel', literal('Finish')))]));
assert.strictEqual(v.length, 1, 'flags a doneLabel prop default');
assert.match(v[0].message, /doneLabel/);

// 19f. Dialog and section copy. ConfirmModal renders `message` as its body
// and SectionHeader renders `description` under its title, so literals,
// branch copy and templates there are flagged; runtime values stay silent.
v = findViolations(jsxAttr('message', literal('This cannot be undone.')));
assert.strictEqual(v.length, 1, 'flags a message literal');
assert.match(v[0].message, /message/);
v = findViolations(jsxAttr('message', jsxExpr(conditional(literal('Could not save quiet hours. Try again.'), literal(null)))));
assert.strictEqual(v.length, 1, 'flags message branch copy with a null alternate');
v = findViolations(jsxAttr('message', jsxExpr(identifier('deepLinkNotice'))));
assert.strictEqual(v.length, 0, 'a runtime message value stays silent');
const optionalMessage = {
    type: 'ChainExpression',
    expression: { type: 'MemberExpression', optional: true, computed: false, object: identifier('request'), property: identifier('message') },
};
v = findViolations(jsxAttr('message', jsxExpr(logical(optionalMessage, literal('')))));
assert.strictEqual(v.length, 0, 'a request?.message || \'\' fallback stays silent');
v = findViolations(jsxAttr('description', literal('Both swap legs settle on this chain.')));
assert.strictEqual(v.length, 1, 'flags a description literal');
assert.match(v[0].message, /description/);
v = findViolations(jsxAttr('description', jsxExpr(template('Write it on paper or store it in a password manager. ', ''))));
assert.strictEqual(v.length, 1, 'flags a description template with static copy');
v = findViolations(jsxAttr('description', jsxExpr(identifier('hint'))));
assert.strictEqual(v.length, 0, 'a runtime description value stays silent');

// 19g. FormNotice's bold `lead`, RadioGroup's `legend` and OverlaySurface's
// `closeLabel` all reach the user verbatim; runtime values stay silent.
v = findViolations(jsxAttr('lead', literal('Destroy is irreversible.')));
assert.strictEqual(v.length, 1, 'flags a lead literal');
assert.match(v[0].message, /lead/);
v = findViolations(jsxAttr('lead', jsxExpr(identifier('shownLead'))));
assert.strictEqual(v.length, 0, 'a runtime lead value stays silent');
v = findViolations(jsxAttr('legend', literal('Expiration')));
assert.strictEqual(v.length, 1, 'flags a legend literal');
assert.match(v[0].message, /legend/);
v = findViolations(jsxAttr('legend', jsxExpr(conditional(literal('Pause setting'), literal('Lock duration')))));
assert.strictEqual(v.length, 1, 'flags copy in a legend ternary, once');
assert.match(v[0].message, /Pause setting/);
v = findViolations(jsxAttr('closeLabel', literal('Close more navigation')));
assert.strictEqual(v.length, 1, 'flags a closeLabel literal');
assert.match(v[0].message, /closeLabel/);

// 19h. ListToolbar's `searchLabel` aria-label, ListRow's `subtitle` line and
// TickItemsEditor's `chainLabel` reach the user verbatim; runtime values and
// elements, the shapes most call sites pass, stay silent.
v = findViolations(jsxAttr('searchLabel', literal('Search contacts')));
assert.strictEqual(v.length, 1, 'flags a searchLabel literal');
assert.match(v[0].message, /searchLabel/);
v = findViolations(jsxAttr('subtitle', jsxExpr(conditional(template('', ' remaining'), identifier('none')))));
assert.strictEqual(v.length, 1, 'flags template copy in a subtitle ternary, once');
assert.match(v[0].message, /remaining/);
v = findViolations(jsxAttr('subtitle', jsxExpr(jsxElement())));
assert.strictEqual(v.length, 0, 'an element subtitle stays silent');
v = findViolations(jsxAttr('subtitle', jsxExpr(identifier('sendDisabledReason'))));
assert.strictEqual(v.length, 0, 'a runtime subtitle value stays silent');
v = findViolations(jsxAttr('chainLabel', literal('the selected network')));
assert.strictEqual(v.length, 1, 'flags a chainLabel literal');
assert.match(v[0].message, /chainLabel/);
v = findViolations(jsxAttr('chainLabel', jsxExpr(logical(identifier('displayName'), identifier('chainId')))));
assert.strictEqual(v.length, 0, 'a runtime chainLabel fallback stays silent');

// 19i. A settings switch's `accessibleLabel` aria-label, a copy button's
// `visibleLabel` text and a status pill's `labelPrefix` reach the user verbatim,
// whether written at the call site or shipped as a prop default.
v = findViolations(jsxAttr('accessibleLabel', jsxExpr(template('', ' allow fee bump (Replace-by-Fee)'))));
assert.strictEqual(v.length, 1, 'flags template copy in an accessibleLabel');
assert.match(v[0].message, /accessibleLabel/);
v = findViolations(jsxAttr('visibleLabel', literal('Copy')));
assert.strictEqual(v.length, 1, 'flags a visibleLabel literal');
v = findViolations(jsxAttr('labelPrefix', jsxExpr(template('Row ', ' status'))));
assert.strictEqual(v.length, 1, 'flags template copy in a labelPrefix');
v = findViolations(fn([objectPattern(plainProp('status'), defaulted('labelPrefix', literal('Status')))]));
assert.strictEqual(v.length, 1, 'flags a labelPrefix = "Status" prop default');
v = findViolations(jsxAttr('accessibleLabel', jsxExpr({ type: 'CallExpression', callee: identifier('t'), arguments: [literal('k')] })));
assert.strictEqual(v.length, 0, 'a translated accessibleLabel stays silent');

v = findViolations(jsxAttr('infoAria', literal('How the usage fee works')));
assert.strictEqual(v.length, 1, 'flags an infoAria literal');
v = findViolations(jsxAttr('walletName', jsxExpr(logical(identifier('walletName'), literal('Wallet')))));
assert.strictEqual(v.length, 1, 'flags a walletName literal fallback');
v = findViolations(jsxAttr('tag', jsxExpr(conditional(literal('Detected'), identifier('undefined')))));
assert.strictEqual(v.length, 1, 'flags copy in a tag ternary');
v = findViolations(jsxAttr('walletName', jsxExpr(identifier('walletName'))));
assert.strictEqual(v.length, 0, 'a runtime walletName stays silent');
v = findViolations(jsxAttr('notice', jsxExpr(jsxElement())));
assert.strictEqual(v.length, 0, 'an element notice stays silent');

// 19e. The style guide's note and kicker stay out of the set only while no
// shipped file passes them as an attribute; this walk keeps that true.
const STYLE_GUIDE_DIR = join('packages', 'web', 'src', 'style-guide');
const NOTE_OR_KICKER_ATTR = /(^|\s)(note|kicker)=["'{]/m;
// 19j. A copy prop the set does not name ships its English unseen, one hop
// before the attribute that renders it. Any JSX attribute named *Label,
// *Help, *Hint, *Reason, *Placeholder, *Message, *Aria, *Notice, *Text or
// *Title that holds a string literal
// must therefore be in the set, unless it is a DOM attribute for a keyboard
// or a technical id.
const COPY_SUFFIX_LITERAL_ATTR = /(?:^|\s)([A-Za-z]+(?:Label|Help|Hint|Reason|Placeholder|Message|Aria|Notice|Text|Title))=(?:"[^"]*[A-Za-z]{2}[^"]*"|'[^']*[A-Za-z]{2}[^']*')/gm;
const NON_COPY_SUFFIX_ATTRS = new Set(['enterKeyHint']);
function sourceFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return full.endsWith(STYLE_GUIDE_DIR) ? [] : sourceFiles(full);
        return /\.[jt]sx?$/.test(entry.name) ? [full] : [];
    });
}
const packageSrcDirs = readdirSync(join(root, 'packages'))
    .map((pkg) => join(root, 'packages', pkg, 'src'))
    .filter((dir) => existsSync(dir));
const packageSourceFiles = packageSrcDirs.flatMap(sourceFiles);
const stray = [];
const unenrolled = new Set();
for (const file of packageSourceFiles) {
    const source = readRaw(file);
    if (NOTE_OR_KICKER_ATTR.test(source)) stray.push(file);
    for (const match of source.matchAll(COPY_SUFFIX_LITERAL_ATTR)) {
        if (!USER_FACING_ATTRS.has(match[1]) && !NON_COPY_SUFFIX_ATTRS.has(match[1])) unenrolled.add(match[1]);
    }
}
assert.ok(packageSrcDirs.length > 0, 'the note/kicker walk reaches package sources');
assert.deepStrictEqual(stray, [], 'no note= or kicker= attribute outside the style guide');
assert.ok(packageSourceFiles.some((file) => file.startsWith(join(root, 'packages', 'web', 'src'))),
    'the walk still reads the web package');
assert.ok(NOTE_OR_KICKER_ATTR.test('<Row value={x} note={y} />'), 'the note/kicker pattern matches an attribute');
assert.ok(!NOTE_OR_KICKER_ATTR.test('<div role="note" />'), 'the note/kicker pattern ignores role="note"');

assert.deepStrictEqual([...unenrolled].sort(), [],
    'every *Label / *Help / *Hint / *Reason / *Placeholder / *Message attribute with a literal is in USER_FACING_ATTRS');
const probeAttr = (source) => [...source.matchAll(COPY_SUFFIX_LITERAL_ATTR)].map((m) => m[1]);
assert.deepStrictEqual(probeAttr('<Row fooHelp="Some help text" />'), ['fooHelp'], 'the sweep pattern matches a copy-suffixed literal attribute');
assert.deepStrictEqual(probeAttr('<Row fooAria="Some words" />'), ['fooAria'], 'the sweep pattern matches an Aria-suffixed literal attribute');
assert.deepStrictEqual(probeAttr('<Row fooHelp={t("k")} inputMode="numeric" />'), [], 'the sweep pattern ignores a translated value and other attributes');

// 22. Copy hoisted into a module-scope constant table reaches a sink
// through an identifier, which the four inline gates read as invisible.
// The sink decides: an unread table, a technical attribute and a
// non-string entry all stay silent.
const prop = (name, value) => ({ type: 'Property', key: identifier(name), value, computed: false });
const objectExpr = (...properties) => ({ type: 'ObjectExpression', properties });
const tCall = (value) => ({
    type: 'CallExpression',
    callee: identifier('t'),
    arguments: [literal('test.key'), objectExpr(prop('value', value))],
});
const tCallKey = (key, value) => ({
    type: 'CallExpression',
    callee: identifier('t'),
    arguments: [literal('test.key'), objectExpr(prop(key, value))],
});
v = findViolations(tCall(templateWith(
    ['', ''],
    [conditional(literal('Buy'), literal('Sell'))],
)));
assert.strictEqual(v.length, 1, 'flags branch copy inside a template passed to t()');
// `computed` models HINTS[mode]: the property is a runtime value, not a key.
const member = (object, name, computed = false) => ({
    type: 'MemberExpression', object, computed, property: identifier(name),
});
const constTable = (name, init) => ({
    type: 'VariableDeclaration', kind: 'const',
    declarations: [{ type: 'VariableDeclarator', id: identifier(name), init }],
});
const program = (...body) => ({ type: 'Program', body });
const hints = () => constTable('HINTS', objectExpr(
    prop('flat', literal('One address, one vote')),
    prop('balance', literal('Weight = token balance')),
    prop('id', literal('-')),
    prop('nested', objectExpr(prop('tone', literal('warning')))),
    // A nested object stays silent even under a copy key: tables judge strings only.
    prop('panel', objectExpr(prop('label', literal('Open panel')))),
));
const sinkRef = (name, value) => jsxElement([jsxAttr(name, jsxExpr(value))]);

v = findViolations(program(hints(), sinkRef('hint', member(identifier('HINTS'), 'mode', true))));
assert.deepStrictEqual(v.map((x) => x.node.value), ['One address, one vote', 'Weight = token balance'],
    'a computed read judges every string entry and skips trivial and nested values');
assert.match(v[0].message, /reaches hint via HINTS/, 'the message names the sink and the table');
v = findViolations(program(hints(), sinkRef('hint', member(identifier('HINTS'), 'flat'))));
assert.deepStrictEqual(v.map((x) => x.node.value), ['One address, one vote'], 'a static key judges only that entry');
v = findViolations(program(hints(), jsxElement([jsxExpr(member(identifier('HINTS'), 'balance'))])));
assert.strictEqual(v.length, 1, 'a JSX-content read is a sink too');
v = findViolations(program(hints(), sinkRef('className', member(identifier('HINTS'), 'mode', true))));
assert.strictEqual(v.length, 0, 'a technical attribute reading the table is not a sink');
v = findViolations(program(hints(), sinkRef('hint', identifier('OTHER'))));
assert.strictEqual(v.length, 0, 'a table no sink reads is never judged');
v = findViolations(program(hints(),
    sinkRef('hint', member(identifier('HINTS'), 'mode', true)),
    sinkRef('aria-label', member(identifier('HINTS'), 'mode', true))));
assert.strictEqual(v.length, 2, 'each table value is judged once, however many sinks read it');
v = findViolations(jsxElement([jsxAttr('hint', jsxExpr(member(identifier('HINTS'), 'mode', true)))]));
assert.strictEqual(v.length, 0, 'without a Program root there are no tables and nothing changes');

// 22b. Copy written as an inline object in a copy-carrying prop, the shape
// StatusMessage's `recovery={{ label: 'Restore', onAction }}` ships in. The
// object's own keys are judged by the same set, so `label` and `ariaLabel`
// count and `onAction` or `details` never do.
const recoveryAttr = (value) => jsxAttr('recovery', jsxExpr(value));
const onAction = prop('onAction', identifier('restoreDraft'));
v = findViolations(recoveryAttr(objectExpr(prop('label', literal('Restore')), onAction)));
assert.strictEqual(v.length, 1, 'flags a literal label in an inline recovery object');
assert.match(v[0].message, /recovery/);
assert.match(v[0].message, /Restore/);
assert.strictEqual(v[0].node.type, 'ObjectExpression', 'reports the object node itself');
v = findViolations(jsxAttr('noneOption', jsxExpr(objectExpr(prop('label', literal('None, coin-paid'))))));
assert.strictEqual(v.length, 1, 'flags a literal label in an inline noneOption object');
v = findViolations(recoveryAttr(conditional(objectExpr(prop('label', literal('Try again')), onAction), identifier('undefined'))));
assert.strictEqual(v.length, 1, 'flags an object held in a ternary branch, once');
assert.match(v[0].message, /Try again/);
v = findViolations(recoveryAttr(conditional(
    objectExpr(prop('label', literal('Open Backup')), onAction),
    objectExpr(prop('label', literal('Dismiss')), onAction),
)));
assert.strictEqual(v.length, 1, 'two object branches are one violation, not two');
v = findViolations(recoveryAttr(objectExpr(prop('label', conditional(literal('Merging…'), literal('Merge'))), onAction)));
assert.strictEqual(v.length, 1, 'flags ternary copy inside the label value');
v = findViolations(recoveryAttr(objectExpr(prop('label', template('Sell ', ' per fill at ', '')), onAction)));
assert.strictEqual(v.length, 1, 'flags template copy inside the label value');
v = findViolations(recoveryAttr(objectExpr(prop('ariaLabel', literal('Retry the import')), prop('label', identifier('lbl')))));
assert.strictEqual(v.length, 1, 'judges every copy key, ariaLabel included');
v = findViolations(recoveryAttr(objectExpr({ type: 'ObjectProperty', key: identifier('label'), value: literal('Clear') })));
assert.strictEqual(v.length, 1, 'accepts the Babel ObjectProperty shape');
v = findViolations(recoveryAttr(objectExpr({ type: 'Property', key: literal('label'), value: literal('Clear'), computed: false })));
assert.strictEqual(v.length, 1, 'accepts a string-literal key');
// The must-stay-silent shapes.
v = findViolations(recoveryAttr(objectExpr(prop('label', identifier('restoreLabel')), onAction)));
assert.strictEqual(v.length, 0, 'a runtime label stays silent');
v = findViolations(recoveryAttr(objectExpr(onAction, prop('id', literal('retry-btn')), prop('details', literal('stack trace text')))));
assert.strictEqual(v.length, 0, 'keys outside the set stay silent');
v = findViolations(recoveryAttr(objectExpr({ type: 'Property', key: identifier('kind'), value: literal('Restore'), computed: true })));
assert.strictEqual(v.length, 0, 'a computed key stays silent');
v = findViolations(recoveryAttr(objectExpr({ type: 'SpreadElement', argument: identifier('base') }, onAction)));
assert.strictEqual(v.length, 0, 'a spread element stays silent');
v = findViolations(jsxAttr('style', jsxExpr(objectExpr(prop('label', literal('red'))))));
assert.strictEqual(v.length, 0, 'an object on a technical attribute stays silent');
v = findViolations(recoveryAttr(objectExpr(prop('label', literal('Restore')), onAction)), { allow: ['Restore'] });
assert.strictEqual(v.length, 0, 'allowlist suppresses inline object copy');

// 22c. Notice's preferred `action` and ActionsDetailsToggle's `extra` tab carry
// copy only inside an inline object, while the same names also hold shell
// mode strings, protocol object keys and a numeric width. They are judged by
// the inline-object judge alone, and never join the main set.
assert.deepStrictEqual([...OBJECT_COPY_ATTRS].sort(), ['action', 'extra'], 'OBJECT_COPY_ATTRS holds exactly action and extra');
for (const name of OBJECT_COPY_ATTRS) {
    assert.ok(!USER_FACING_ATTRS.has(name), `${name} stays out of USER_FACING_ATTRS, so it is never reported twice`);
}
const actionAttr = (value) => jsxAttr('action', jsxExpr(value));
v = findViolations(actionAttr(objectExpr(prop('label', literal('Try Again')), onAction)));
assert.strictEqual(v.length, 1, 'flags a literal label in an inline action object');
assert.match(v[0].message, /action/);
assert.match(v[0].message, /Try Again/);
assert.strictEqual(v[0].node.type, 'ObjectExpression', 'reports the action object node itself');
v = findViolations(actionAttr(conditional(identifier('undefined'), objectExpr(prop('label', literal('Retry')), onAction))));
assert.strictEqual(v.length, 1, 'flags an action object held in a ternary branch, once');
v = findViolations(actionAttr(objectExpr(prop('ariaLabel', literal('Retry the import')), prop('label', identifier('lbl')))));
assert.strictEqual(v.length, 1, 'judges every copy key inside an action object');
v = findViolations(jsxAttr('extra', jsxExpr(objectExpr(prop('id', literal('markets')), prop('label', literal('Markets')), prop('panel', identifier('marketsPanel'))))));
assert.strictEqual(v.length, 1, 'flags the tab label in an inline extra object, and only once');
assert.match(v[0].message, /extra/);
assert.match(v[0].message, /Markets/);
// The must-stay-silent shapes for the two object-only names.
v = findViolations(jsxAttr('action', literal('edit')));
assert.strictEqual(v.length, 0, 'a shell mode string action="edit" stays silent');
v = findViolations(actionAttr(literal('stake')));
assert.strictEqual(v.length, 0, 'a container mode string stays silent');
v = findViolations(actionAttr(conditional(literal('stake'), literal('unstake'))));
assert.strictEqual(v.length, 0, 'a ternary of mode strings stays silent');
v = findViolations(actionAttr(logical(identifier('initialMode'), literal('stake'))));
assert.strictEqual(v.length, 0, 'a mode fallback stays silent');
v = findViolations(actionAttr(template('claim-', '')));
assert.strictEqual(v.length, 0, 'a mode template stays silent');
v = findViolations(actionAttr(objectExpr(prop('label', identifier('retryLabel')), onAction)));
assert.strictEqual(v.length, 0, 'a runtime action label stays silent');
v = findViolations(actionAttr(jsxElement()));
assert.strictEqual(v.length, 0, 'an element action stays silent');
v = findViolations(jsxAttr('extra', jsxExpr(identifier('appliedExtra'))));
assert.strictEqual(v.length, 0, 'a runtime extra stays silent');
v = findViolations(jsxAttr('extra', jsxExpr(objectExpr(prop('id', literal('x')), prop('label', tCall(identifier('k')))))));
assert.strictEqual(v.length, 0, 'a translated extra label stays silent');
v = findViolations(recoveryAttr(objectExpr(prop('action', literal('ISSUE')), prop('label', identifier('lbl')))));
assert.strictEqual(v.length, 0, 'an action key inside an enrolled object is not a copy key');
v = findViolations(fn([objectPattern(defaulted('action', literal('stake')), defaulted('extra', literal('wide')))]));
assert.strictEqual(v.length, 0, 'action and extra prop defaults stay silent');
v = findViolations(program(constTable('ACTIONS', objectExpr(prop('retry', literal('Try again')))), sinkRef('action', member(identifier('ACTIONS'), 'retry'))));
assert.strictEqual(v.length, 0, 'an object-only name does not open constant tables');
v = findViolations(actionAttr(objectExpr(prop('label', literal('Try Again')), onAction)), { allow: ['Try Again'] });
assert.strictEqual(v.length, 0, 'allowlist suppresses action object copy');

// Treat translation variables as user-facing even when the enclosing t()
// call reaches JSX through an attribute CallExpression.
v = findViolations(tCall(logical(identifier('label'), literal('Change unavailable'), '??')));
assert.strictEqual(v.length, 1, 'flags nullish fallback copy passed into t() variables');
v = findViolations(tCall(logical(identifier('label'), tCall(identifier('fallback')), '??')));
assert.strictEqual(v.length, 0, 'allows a translated nullish fallback passed into t() variables');
v = findViolations(tCall(logical(identifier('unit'), literal('coin'), '||')));
assert.strictEqual(v.length, 1, 'flags `||` fallback copy passed into t() variables');
v = findViolations(tCall(conditional(literal('buy bid'), literal('sell ask'))));
assert.strictEqual(v.length, 1, 'flags ternary copy passed into t() variables');
v = findViolations(tCall(conditional(literal('buy bid'), tCall(identifier('other')))));
assert.strictEqual(v.length, 1, 'flags a ternary with one literal branch passed into t() variables');
v = findViolations(tCall(logical(identifier('range'), literal(''), '||')));
assert.strictEqual(v.length, 0, 'a trivial `||` fallback in a t() variable stays silent');
v = findViolations(tCall(conditional(tCall(identifier('on')), tCall(identifier('off')))));
assert.strictEqual(v.length, 0, 'a ternary of translated values in a t() variable stays silent');
v = findViolations(tCallKey('sideState', conditional(literal('bid'), literal('ask'))));
assert.strictEqual(v.length, 0, 'an ICU select argument named ...State stays silent');
v = findViolations(tCall(conditional(literal('Trezor'), literal('Ledger'))));
assert.strictEqual(v.length, 0, 'brand names no language translates stay silent in a t() variable');
v = findViolations(tCall(logical(identifier('unit'), literal('BTC'), '||')));
assert.strictEqual(v.length, 0, 'a ticker fallback stays silent in a t() variable');
v = findViolations(tCall(literal('How Many Dispenses')));
assert.strictEqual(v.length, 1, 'flags direct literal copy passed into t() variables');
v = findViolations(tCall(template('About ', '')));
assert.strictEqual(v.length, 1, 'flags direct template copy passed into t() variables');
v = findViolations(tCall(callOn(literal('How Many Dispenses'), 'trim')));
assert.strictEqual(v.length, 1, 'flags trimmed direct copy passed into t() variables');
v = findViolations(tCall(literal('')));
assert.strictEqual(v.length, 0, 'an empty direct t() variable stays silent');
v = findViolations(tCall(template('', '/', '')));
assert.strictEqual(v.length, 0, 'a pure-interpolation direct t() variable stays silent');
for (const word of ['RECALL', 'DESTROY', 'WIPE', 'SWEEP', 'LOCK']) {
    v = findViolations(tCallKey('word', literal(word)));
    assert.strictEqual(v.length, 0, `typed confirmation word ${word} stays silent`);
}
v = findViolations(tCallKey('countState', literal('number')));
assert.strictEqual(v.length, 0, 'a direct ICU select argument stays silent');
v = findViolations(tCall(literal('Ledger')));
assert.strictEqual(v.length, 0, 'a direct brand name stays silent');
v = findViolations(tCall(identifier('label')));
assert.strictEqual(v.length, 0, 'a runtime t() variable stays silent');
v = findViolations(tCall(tCall(identifier('nested'))));
assert.strictEqual(v.length, 0, 'a nested translation in t() variables stays silent');

// ─── Export surface ───────────────────────────────────────────────
//
// The rule once exported isTechnicalAttr plus a TECHNICAL_ATTR_NAMES
// deny-list that nothing called: both sides of the rule decide by
// USER_FACING_ATTRS membership, so the second list could only drift.
// Pin the surface so a dead export has to be justified here first.
const EXPECTED_EXPORTS = [
    'OBJECT_COPY_ATTRS', 'USER_FACING_ATTRS', 'create', 'default', 'findViolations',
    'isTrivialString', 'meta', 'propDefaultViolations', 'shouldSkipFile',
    'templateCopy',
];
assert.deepStrictEqual(Object.keys(rule).sort(), [...EXPECTED_EXPORTS].sort(),
    'rule exports exactly the symbols that have callers');

// ─── Plugin export shape ──────────────────────────────────────────

assert.ok(plugin && typeof plugin === 'object', 'plugin default export is an object');
assert.ok(plugin.rules && plugin.rules['no-jsx-literal-strings'],
    'plugin exposes no-jsx-literal-strings under rules');
const pluginRule = plugin.rules['no-jsx-literal-strings'];
assert.ok(pluginRule.meta && pluginRule.create, 'plugin rule has meta + create');
assert.strictEqual(pluginRule.meta.type, 'suggestion',
    'rule meta.type is suggestion (not error / problem)');

// ─── Fake ESLint context exercises create() ──────────────────────

const reports = [];
const fakeContext = {
    options: [{ allow: [] }],
    getFilename() { return '/repo/xchain-wallet/packages/core/src/Demo.jsx'; },
    report(r) { reports.push(r); },
};
const visitors = pluginRule.create(fakeContext);
visitors.JSXText({ type: 'JSXText', value: 'Hello translator' });
assert.strictEqual(reports.length, 1, 'create() returns visitors that wire context.report');

// The shipping visitor, not just findViolations (test 7), must flag a
// JSX-content {'literal'}; create() carried no such visitor once, so the
// documented case escaped real ESLint while the helper smoke read green.
visitors.JSXExpressionContainer({
    ...jsxExpr(literal('Real user copy')),
    parent: { type: 'JSXElement' },
});
assert.strictEqual(reports.length, 2, 'create() flags {literal} in JSX content');

// An attribute's container is the JSXAttribute visitor's job; reporting
// it here too would double-count placeholder={'x'} and newly flag
// technical attrs like className={'btn'}.
visitors.JSXExpressionContainer({
    ...jsxExpr(literal('Real user copy')),
    parent: { type: 'JSXAttribute' },
});
assert.strictEqual(reports.length, 2,
    'create() leaves attribute containers to the JSXAttribute visitor');

// The shipping JSXAttribute visitor is a second implementation of the
// same rule as findViolations (tests 9-13); the two drift silently, so
// pin the template branch on this side too.
visitors.JSXAttribute(jsxAttr('aria-label', jsxExpr(template('Allow ', ' '))));
assert.strictEqual(reports.length, 3, 'create() flags template copy in a supported attribute');
visitors.JSXAttribute(jsxAttr('aria-label', jsxExpr(template('', '/', ''))));
assert.strictEqual(reports.length, 3, 'create() ignores a pure-interpolation template');
visitors.JSXAttribute(jsxAttr('backLabel', literal('Back to history')));
assert.strictEqual(reports.length, 4, 'create() flags a backLabel literal');
visitors.JSXAttribute(jsxAttr('aria-labelledby', literal('heading-id')));
assert.strictEqual(reports.length, 4, 'create() ignores a non-user-facing aria-* attribute');
visitors.JSXAttribute(jsxAttr('text', literal('Loading settings')));
visitors.JSXAttribute(jsxAttr('body', literal('Adjust or clear the filters to see more history.')));
visitors.JSXAttribute(jsxAttr('ariaLabel', literal('Copy tx hash')));
visitors.JSXAttribute(jsxAttr('iconLabel', literal('Choose source address')));
visitors.JSXAttribute(jsxAttr('aria', literal('Fee priority help')));
assert.strictEqual(reports.length, 9, 'create() flags the verbatim-rendered component props');
// The ternary branch, pinned on the shipping side too: the two attribute
// paths are two implementations of one rule and drift silently.
visitors.JSXAttribute(jsxAttr('aria-label', jsxExpr(conditional(literal('Hide filters'), literal('Show filters')))));
assert.strictEqual(reports.length, 10, 'create() flags ternary branch copy in a supported attribute');
visitors.JSXAttribute(jsxAttr('title', jsxExpr(logical(identifier('custom'), literal('Pin to top')))));
assert.strictEqual(reports.length, 11, 'create() flags `||` fallback copy');
visitors.JSXAttribute(jsxAttr('className', jsxExpr(conditional(literal('btn btn--primary'), literal('btn btn--ghost')))));
assert.strictEqual(reports.length, 11, 'create() ignores a technical attribute ternary');
visitors.JSXAttribute(jsxAttr('aria-label', jsxExpr(conditional(identifier('a'), identifier('b')))));
assert.strictEqual(reports.length, 11, 'create() ignores a ternary with no static copy');
visitors.JSXAttribute(jsxAttr('emptyBody', literal('Receive Bitcoin to populate this list.')));
visitors.JSXAttribute(jsxAttr('confirmLabel', literal('Delete')));
visitors.JSXAttribute(jsxAttr('cancelLabel', literal('Keep it')));
assert.strictEqual(reports.length, 14, 'create() flags the three newly admitted copy props');
// The shipping ObjectPattern visitor carries the prop-default branch too.
assert.ok(typeof visitors.ObjectPattern === 'function', 'create() returns an ObjectPattern visitor');
visitors.ObjectPattern(objectPattern(plainProp('value'), defaulted('label', literal('Copy'))));
assert.strictEqual(reports.length, 15, 'create() flags a label = "Copy" prop default');
visitors.ObjectPattern(objectPattern(defaulted('size', literal('md'))));
assert.strictEqual(reports.length, 15, 'create() ignores a technical prop default');

// The shipping content visitor is the second implementation of the JSX-child
// path, and it carried the same Literal-only gate findViolations did, so pin
// the template and ternary shapes on this side too.
visitors.JSXExpressionContainer({
    ...jsxExpr(conditional(literal('Buy'), literal('Sell'))),
    parent: { type: 'JSXElement' },
});
assert.strictEqual(reports.length, 16, 'create() flags ternary copy in JSX content');
visitors.JSXExpressionContainer({
    ...jsxExpr(template('+', ' more')),
    parent: { type: 'JSXFragment' },
});
assert.strictEqual(reports.length, 17, 'create() flags template copy in JSX content');
visitors.JSXExpressionContainer({
    ...jsxExpr(template('', '/', '')),
    parent: { type: 'JSXElement' },
});
assert.strictEqual(reports.length, 17, 'create() ignores a pure-interpolation template child');
visitors.JSXExpressionContainer({
    ...jsxExpr(conditional(identifier('a'), identifier('b'))),
    parent: { type: 'JSXElement' },
});
assert.strictEqual(reports.length, 17, 'create() ignores a child ternary with no static copy');
// An attribute's ternary container still belongs to the JSXAttribute
// visitor: reporting it here would newly flag style={{ color: x ? … }}.
visitors.JSXExpressionContainer({
    ...jsxExpr(conditional(literal('Buy'), literal('Sell'))),
    parent: { type: 'JSXAttribute' },
});
assert.strictEqual(reports.length, 17, 'create() leaves an attribute ternary container alone');

// The three copy props the set gained, on the shipping side.
visitors.JSXAttribute(jsxAttr('what', literal('cross-chain swap')));
assert.strictEqual(reports.length, 18, 'create() flags a what literal');
visitors.JSXAttribute(jsxAttr('value', literal('bc1qexampleaddress')));
assert.strictEqual(reports.length, 18, 'create() leaves value out of the set');
visitors.ObjectPattern(objectPattern(defaulted('prefix', literal('Last synced'))));
visitors.ObjectPattern(objectPattern(defaulted('noun', literal('Ticker'))));
assert.strictEqual(reports.length, 20, 'create() flags the prefix and noun prop defaults');

// Test 22b on the shipping side: the two attribute paths must stay in step.
visitors.JSXAttribute(recoveryAttr(objectExpr(prop('label', literal('Restore')), onAction)));
assert.strictEqual(reports.length, 21, 'create() flags a literal label in an inline recovery object');
visitors.JSXAttribute(recoveryAttr(conditional(objectExpr(prop('label', literal('Try again')), onAction), identifier('undefined'))));
assert.strictEqual(reports.length, 22, 'create() flags an object held in a ternary branch, once');
visitors.JSXAttribute(recoveryAttr(conditional(
    objectExpr(prop('label', literal('Open Backup')), onAction),
    objectExpr(prop('label', literal('Dismiss')), onAction),
)));
assert.strictEqual(reports.length, 23, 'create() reports two object branches once');
visitors.JSXAttribute(recoveryAttr(objectExpr(prop('label', identifier('restoreLabel')), onAction)));
visitors.JSXAttribute(jsxAttr('style', jsxExpr(objectExpr(prop('label', literal('red'))))));
assert.strictEqual(reports.length, 23, 'create() ignores a runtime label and a technical attribute object');

// Test 19d on the shipping side.
visitors.JSXAttribute(jsxAttr('warningNoun', literal('sign-in')));
visitors.JSXAttribute(jsxAttr('emptyActionLabel', jsxExpr(conditional(literal('Clear filter'), identifier('undefined')))));
visitors.JSXAttribute(jsxAttr('feeText', jsxExpr(conditional(trimmedFee, identifier('undefined')))));
assert.strictEqual(reports.length, 26, 'create() flags the three one-hop copy props, a trimmed fee template included');
visitors.CallExpression(tCall(logical(identifier('label'), literal('Change unavailable'), '??')));
assert.strictEqual(reports.length, 27, 'create() flags nullish fallback copy passed into t() variables');
visitors.CallExpression(tCall(logical(identifier('label'), tCall(identifier('fallback')), '??')));
assert.strictEqual(reports.length, 27, 'create() allows a translated nullish fallback in t() variables');
visitors.CallExpression(tCall(logical(identifier('unit'), literal('coin'), '||')));
assert.strictEqual(reports.length, 28, 'create() flags `||` fallback copy passed into t() variables');
visitors.CallExpression(tCall(conditional(literal('buy bid'), literal('sell ask'))));
assert.strictEqual(reports.length, 29, 'create() flags ternary copy passed into t() variables');
visitors.CallExpression(tCallKey('sideState', conditional(literal('bid'), literal('ask'))));
visitors.CallExpression(tCall(conditional(literal('Trezor'), literal('Ledger'))));
assert.strictEqual(reports.length, 29, 'create() skips select arguments and brand names in t() variables');
visitors.CallExpression(tCall(literal('How Many Dispenses')));
visitors.CallExpression(tCall(template('About ', '')));
visitors.CallExpression(tCall(callOn(literal('How Many Dispenses'), 'trim')));
assert.strictEqual(reports.length, 32, 'create() flags direct literal, template and trimmed t() variables');
visitors.CallExpression(tCall(literal('')));
visitors.CallExpression(tCall(template('', '/', '')));
for (const word of ['RECALL', 'DESTROY', 'WIPE', 'SWEEP', 'LOCK']) {
    visitors.CallExpression(tCallKey('word', literal(word)));
}
visitors.CallExpression(tCallKey('countState', literal('number')));
visitors.CallExpression(tCall(literal('Ledger')));
visitors.CallExpression(tCall(identifier('label')));
visitors.CallExpression(tCall(tCall(identifier('nested'))));
assert.strictEqual(reports.length, 32, 'create() keeps direct non-copy t() variable shapes silent');

// Test 22c on the shipping side: the object-only names stay in step too.
visitors.JSXAttribute(actionAttr(objectExpr(prop('label', literal('Try Again')), onAction)));
assert.strictEqual(reports.length, 33, 'create() flags a literal label in an inline action object');
assert.match(reports[32].message, /action object copy/);
visitors.JSXAttribute(jsxAttr('extra', jsxExpr(objectExpr(prop('id', literal('markets')), prop('label', literal('Markets'))))));
assert.strictEqual(reports.length, 34, 'create() flags the tab label in an inline extra object');
visitors.JSXAttribute(jsxAttr('action', literal('stake')));
visitors.JSXAttribute(actionAttr(conditional(literal('stake'), literal('unstake'))));
visitors.JSXAttribute(actionAttr(objectExpr(prop('label', identifier('retryLabel')), onAction)));
visitors.JSXAttribute(jsxAttr('extra', jsxExpr(identifier('appliedExtra'))));
visitors.ObjectPattern(objectPattern(defaulted('action', literal('stake'))));
assert.strictEqual(reports.length, 34, 'create() keeps action mode strings, runtime labels and defaults silent');
// Test 18e on the shipping side.
visitors.JSXAttribute(jsxAttr('signed', literal('− unknown')));
visitors.JSXAttribute(jsxAttr('aside', jsxExpr(template('', ' positions'))));
visitors.JSXAttribute(jsxAttr('counter', jsxExpr(template('', ' / ', ' bytes'))));
assert.strictEqual(reports.length, 37, 'create() flags the signed, aside and counter copy props');
visitors.JSXAttribute(jsxAttr('counter', jsxExpr(template('', ' / ', ''))));
assert.strictEqual(reports.length, 37, 'create() leaves a pure-interpolation counter silent');

// File filtering — smoke-file path is auto-skipped.
const smokeContext = {
    options: [],
    getFilename() { return join(root, 'test/smoke/ui/some.smoke.js'); },
    report() { throw new Error('should not have been called'); },
};
const skipVisitors = pluginRule.create(smokeContext);
assert.strictEqual(Object.keys(skipVisitors).length, 0,
    'create() returns empty visitors for ignored files (test paths)');

// The shipping side of test 22: Program collects the tables, the sink
// visitors judge them, and a second sink on the same table adds nothing.
const tableReports = [];
const tableVisitors = pluginRule.create({ ...fakeContext, report(r) { tableReports.push(r); } });
tableVisitors.Program(program(hints()));
tableVisitors.JSXAttribute(jsxAttr('hint', jsxExpr(member(identifier('HINTS'), 'mode', true))));
assert.strictEqual(tableReports.length, 2, 'create() flags table copy a sink reads');
tableVisitors.JSXExpressionContainer({
    ...jsxExpr(member(identifier('HINTS'), 'flat')),
    parent: { type: 'JSXElement' },
});
assert.strictEqual(tableReports.length, 2, 'create() judges each table value once per file');

const interpolationReports = [];
const interpolationVisitors = pluginRule.create({
    ...fakeContext,
    report(r) { interpolationReports.push(r); },
});
interpolationVisitors.JSXAttribute(jsxAttr('title', jsxExpr(buySellTemplate())));
assert.strictEqual(interpolationReports.length, 1,
    'create() flags branch copy inside an attribute template');
interpolationVisitors.JSXExpressionContainer({
    ...jsxExpr(buySellTemplate()),
    parent: { type: 'JSXElement' },
});
assert.strictEqual(interpolationReports.length, 2,
    'create() flags branch copy inside a JSX child template');

// `ignoreFiles` takes regex sources tested against the absolute filename;
// glob notation fails loudly rather than dying on a SyntaxError or
// silently skipping the wrong files.
const { shouldSkipFile } = rule;
const abs = (p) => `/repo/xchain-wallet/${p}`;
assert.ok(shouldSkipFile(abs('packages/core/src/legacy/Foo.jsx'), ['/src/legacy/']), 'a regex source skips its directory');
assert.ok(!shouldSkipFile(abs('packages/core/src/app/Foo.jsx'), ['/src/legacy/']), 'and nothing outside it');
assert.throws(() => shouldSkipFile(abs('packages/core/src/Old.jsx'), [/Old\.jsx$/]),
    (err) => err instanceof TypeError && /ignoreFiles/.test(err.message),
    'a RegExp entry is refused, matching meta.schema, rather than silently skipping nothing');
assert.strictEqual(rule.meta.schema[0].properties.ignoreFiles.items.type, 'string',
    'meta.schema takes ignoreFiles entries as strings, the one contract the helper enforces');
assert.ok(!shouldSkipFile(abs('packages/core/src/legacy/Foo.jsx'), ['^src/legacy/']),
    'a repo-root anchor never matches the absolute filename, which is why the header example is unanchored');
for (const glob of ['src/legacy/**', 'src/*.jsx', '*.test.jsx', 'src/(legacy']) {
    assert.throws(() => shouldSkipFile(abs('packages/core/src/Foo.jsx'), [glob]),
        (err) => err.message.includes(`"${glob}"`) && /not a regular-expression source/.test(err.message),
        `ignoreFiles refuses "${glob}" with a message naming it`);
}
assert.doesNotThrow(() => shouldSkipFile(abs('a.jsx'), ['\\/legacy\\/*']), 'an escaped slash before * is a real regex');
assert.ok(shouldSkipFile(abs('dist/app.jsx')), 'the defaults skip dist/');
assert.ok(shouldSkipFile(abs('node_modules/pkg/index.jsx')), 'the defaults skip node_modules/');

// ─── Documentation header pin ─────────────────────────────────────

const ruleSrc = read('tools/eslint/rules/no-jsx-literal-strings.js');
assert.match(ruleSrc, /§54.*G172/, 'rule header references §54 / G172');
assert.match(ruleSrc, /eslint-disable-next-line @xchain\/no-jsx-literal-strings/,
    'rule documents the per-line disable comment');
assert.doesNotMatch(ruleSrc, /ignoreFiles` glob/, 'the header does not document ignoreFiles as globs');
assert.match(ruleSrc, /ignoreFiles: \['\/src\/legacy\/'\]/, 'the header shows a regex-source ignoreFiles example');
assert.doesNotMatch(ruleSrc, /or a RegExp/, 'the header does not advertise RegExp ignoreFiles entries, which meta.schema rejects');
for (const dir of ['dist', 'node_modules']) {
    assert.match(ruleSrc, new RegExp(`\`/${dir}/\``), `the header lists the ${dir} default`);
}
assert.match(ruleSrc, /What the rule cannot see/, 'the header names what a clean run does not prove');

// The wiring recipe has to be the flat-config one, and this is the only
// thing standing between the prose and a fourth drift back. Both headers
// once documented an eslintrc `plugins: ['@xchain']`, which was measured
// to fail with "ESLint couldn't find the plugin \"@xchain/eslint-plugin\"":
// that shortname names an INSTALLED npm package, never a repo-relative
// file, and an eslintrc could not require() this ESM plugin anyway. The
// `eslint --rule` fallback failed the same way ("Definition for rule …
// was not found"). Only a config that imports the module and registers it
// as an object loads the rule.
const pluginSrc = read('tools/eslint/plugin.js');
for (const [name, src] of [['plugin.js', pluginSrc], ['no-jsx-literal-strings.js', ruleSrc]]) {
    assert.match(src, /import xchain from '\.\/tools\/eslint\/plugin\.js'/,
        `${name} documents importing the plugin module`);
    assert.match(src, /plugins: \{ '@xchain': xchain \}/,
        `${name} documents registering the plugin object, not the eslintrc shortname`);
    // Only the RECIPE line is forbidden: both headers still name the
    // eslintrc form in prose, to say why it does not work.
    assert.doesNotMatch(src, /^\/\/\s+plugins: \['@xchain'\]/m,
        `${name} no longer offers the unresolvable eslintrc shortname as a recipe line`);
}
// `ecmaFeatures.jsx` is load-bearing in the runnable example: without it
// every .jsx file dies on "Parsing error: Unexpected token <" before the
// rule is ever consulted, so a recipe that omits it is still unrunnable.
assert.match(pluginSrc, /ecmaFeatures: \{ jsx: true \}/,
    'plugin.js documents the jsx parser option its example needs to parse .jsx at all');
assert.doesNotMatch(pluginSrc, /^\/\/\s+(npx )?eslint --rule/m,
    'plugin.js no longer offers the --rule CLI fallback as a runnable line; it cannot resolve the namespace');

console.log('OK — no-jsx-literal-strings rule + plugin + filename filter smoke');
