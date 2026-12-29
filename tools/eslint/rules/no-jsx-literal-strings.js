// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// no-jsx-literal-strings. §54 / G172.
//
// Flags raw string literals that render in JSX so translators have a
// single index of user-facing copy in `i18n/locales/<bcp47>/index.js`.
// Wire the wallet's ESLint config to load this rule via the matching
// plugin in `tools/eslint/plugin.js`, from a flat config (that file's
// header carries the full runnable example):
//
//   import xchain from './tools/eslint/plugin.js';
//   plugins: { '@xchain': xchain },
//   rules: { '@xchain/no-jsx-literal-strings': 'warn' }
//
// The plugin object has to be registered under the key; an eslintrc
// `plugins: ['@xchain']` shortname resolves to an uninstalled npm
// package instead of to this file.
//
// What the rule checks:
//
//   - JSXText nodes:           <span>Hello</span>          → flagged
//   - JSXAttribute "literal"   <input placeholder="x" />   → flagged for
//     attributes whose names are user-visible: aria-label,
//     aria-description, aria-roledescription, aria-valuetext, alt,
//     title, placeholder, label, hint, help, caption, tooltip, data-label,
//     heading, emptyText, actionLabel, backLabel, text, body, ariaLabel,
//     iconLabel, aria, headline, statusLabel, allLabel, summaryNoun,
//     menuHeader, emptyTitle, emptyBody, confirmLabel, cancelLabel,
//     copyLabel, balanceText, submitLabel, what, prefix, noun, summary,
//     error, recovery, feeText, totalText, emptyActionLabel, warningNoun,
//     message, description, lead, legend, closeLabel, searchLabel, subtitle,
//     chainLabel, accessibleLabel, visibleLabel, labelPrefix,
//     unavailableMessage, intro, secondaryActionLabel, secondaryLabel,
//     doneLabel, addressLabel, pickerLabel, pickerLockedReason,
//     iconLockedReason, addressHelp, networkHelp, expiresHelp, flipLabel,
//     resizeLabel, resizeHint, listLabel, detailLabel, searchPlaceholder,
//     disabledReason, fallbackMessage, payBalance, amountLabel, give, get,
//     clearLabel, inputLabel, chooseLabel, pickLabel, viewLabel, winnerLabel,
//     chartRegionLabel, tabsLabel, infoLabel, infoAria, pill, tag, notice,
//     noneOption, walletName, targetName, fileLabel, getNote, valueText,
//     statusText, subLeft, subRight, badgeTitle, signed, aside, counter (the USER_FACING_ATTRS set below
//     is the authority; keep this list in step with it). The names from `heading` on are component props
//     rather than DOM attributes: shipping components
//     render copy through them, so a DOM-only set left that copy out of the
//     translator index.
//   - Destructured prop defaults  function C({ label = 'Copy' })  → flagged
//     when the property KEY is one of those same names and the default
//     is a non-trivial string or template. Copy shipped as a default
//     never appears in JSX, so the JSX visitors alone could not see it.
//   - JSXAttribute template   <img alt={`QR for ${addr}`} />  → flagged
//     for those same attribute names when any static chunk or direct
//     interpolation branch is non-trivial. A string literal, nested
//     template, ternary, `||` or `??` inside `${...}` is judged too.
//     Templates whose chunks are trivial and whose interpolations hold
//     only identifiers, member accesses or calls stay silent.
//   - A ternary or `||` branch holding a literal or template wrapped in
//     `.trim()`, `.trimStart()` or `.trimEnd()` is judged as the bare
//     value:  feeText={fee ? `Network fee: ${fee}`.trim() : undefined}.
//   - JSXAttribute inline object  recovery={{ label: 'Restore' }}  → flagged
//     for those same attribute names, written directly or as a ternary /
//     `||` branch, when a property whose KEY is in the set holds copy.
//     style={{ color: 'red' }} stays silent because `style` is not in it.
//   - Object-only copy attributes  action={{ label: 'Try again' }}  → flagged
//     for the OBJECT_COPY_ATTRS names (action, extra) through that same
//     inline-object judge and nothing else, so action="stake" stays silent.
//   - JSXExpressionContainer in JSX content, holding a Literal, a
//     template or a ternary / `||` fallback:
//                              <span>{'literal'}</span>          → flagged
//                              <span>{`+${n} more`}</span>       → flagged
//                              {side === 'buy' ? 'Buy' : 'Sell'} → flagged.
//     The same three value shapes the attribute paths judge; a
//     Literal-only test here read child ternary and template copy as
//     invisible, so that English never reached the translator index.
//     An attribute's container is covered by the JSXAttribute case, so
//     the content visitor skips it rather than reporting twice, which is
//     also what keeps className={cond ? 'btn' : 'btn--ghost'} silent.
//   - Constant tables feeding a sink: when one of those attributes, or a
//     JSX-content container, holds an identifier or member access rooted
//     at a module-scope `const NAME = { … }` / `[ … ]` in the same file,
//     the string values that access can reach are judged at their own
//     location:  const HINT = { flat: 'One vote' };  hint={HINT[mode]}
//     → 'One vote' flagged. Static member keys narrow the reach
//     (`T.file` judges only `file`), a computed key reaches every entry,
//     and only string-shaped values count, so an id or a nested object
//     beside the copy stays silent. A table no sink reads is never judged.
//   - Copy in translation variables: direct strings and templates, plus a
//     `??` / `||` fallback or ternary branch, are flagged. For example,
//     t('key', { label: 'How Many Dispenses' }) is copy. Empty strings,
//     pure-interpolation templates, runtime or translated values, `...State`
//     ICU ids, brand names, tickers and typed-confirmation words stay silent.
//
// What the rule cannot see, so a clean run is not proof a screen has no
// untranslated copy:
//
//   - Tables imported from another module, e.g. a `*Copy.js` file
//     consumed as hint={RESTORE_PASSWORD_HINTS.file}.
//   - Copy returned by a helper call, or built inside a component (a
//     descriptor array that is filtered and mapped before it renders, or
//     a function-local `const retry = { label: 'Try again' }` passed as
//     recovery={retry}).
//   - A t() variable named `...State`, which is skipped as an ICU select
//     argument. English written as its value (a branch id that happens to
//     read as a word) is not judged, so keep the words in the dictionary's
//     select branches.
//   - Copy props and descriptor keys outside USER_FACING_ATTRS, wherever
//     the copy is written; a component that renders copy through a new
//     prop name needs that name added to the set.
//   - A prop default bound to a module-scope STRING const, e.g.
//     DemoExitConfirm's `message = DEMO_EXIT_MESSAGE` forwarded as
//     message={message}. The default is an identifier, not a literal,
//     and the constant-table branch resolves only `{ … }` / `[ … ]` consts.
//   - Copy passed through a `value` prop, e.g. a row component that
//     renders <DetailRow label="x" value="Default window" /> as text.
//     `value` stays unchecked because CopyButton and form controls carry
//     data under it; give a copy-rendering prop a name in the set instead.
//   - Other `data-*` attributes that a stylesheet exposes as text through
//     CSS `attr()`. Add any such copy-bearing name to USER_FACING_ATTRS.
//
// What the rule allows:
//
//   - Empty / whitespace-only strings.
//   - Strings shorter than `minLength` (default 2), abbreviations like
//     "&" or ":" are punctuation.
//   - Strings made up entirely of whitespace / digits / punctuation /
//     symbols (e.g. "•", "-", "123"). Catches separator glyphs and
//     status dots. The filter has NO letter allowance, so a technical
//     token carrying one ("0x", "1d", "v2") is non-trivial and IS
//     flagged; the smoke test pins those three.
//   - Specific allow-listed values via the rule option `allow: [...]`.
//   - Technical attributes that never render to humans: `className`,
//     `style`, `id`, `key`, `role`, `type`, `htmlFor`, `name`, `data-*`
//     except `data-label`,
//     `on*`, and every `aria-*` outside USER_FACING_ATTRS (so
//     `aria-label`, `aria-description`, `aria-roledescription` and
//     `aria-valuetext` stay checked while `aria-labelledby`,
//     `aria-hidden` and the rest do not).
//   - Files whose full path matches DEFAULT_IGNORE_FILES (a name ending
//     `.smoke.js` or `.test.js` / `.jsx` / `.ts` / `.tsx`, or a path
//     through a `/test/`, `/tools/`, `/claude/`, `/dist/` or
//     `/node_modules/` directory) or an `ignoreFiles` entry. Each entry
//     is a regular-expression source string tested against the
//     absolute filename ESLint passes, so anchor on a directory, not the
//     repo root: `ignoreFiles: ['/src/legacy/']`. Glob notation such as
//     `src/legacy/**` or `src/*.jsx` is refused with an error naming the
//     entry, because as a regex it either fails to compile or repeats
//     the slash and skips the wrong files.
//
// To opt out at a specific call site, use the standard ESLint disable
// comment:
//   // eslint-disable-next-line @xchain/no-jsx-literal-strings
//   <span>Inline copy</span>
//
// The rule is designed to ship in the repo without enforcement
// (per project memory "no CI during wallet build phase"). Developers
// spot violations by writing the flat config from the plugin header
// locally and pointing eslint at it; `eslint --rule …` cannot load it,
// because the `@xchain` namespace only exists once a config registers
// the imported plugin object.

const USER_FACING_ATTRS = new Set([
    'aria-label',
    'aria-description',
    'aria-roledescription',
    // Assistive text a screen reader speaks in place of a slider's raw
    // value. The generic aria-* sweep read it as technical plumbing.
    'aria-valuetext',
    'alt',
    'title',
    'placeholder',
    'label',
    'hint',
    // Field help copy shown from the label-row InfoTip, the successor of
    // the static hint line under a field.
    'help',
    'caption',
    'tooltip',
    // DataTable.module.css exposes this value on screen through
    // `content: attr(data-label)` at narrow viewports.
    'data-label',
    // Component props, not DOM attributes. Shipping components render copy
    // through these (SideEditor heading, ChainGroup emptyText, the settings
    // and empty-state rows' actionLabel, PageHeader backLabel), and a
    // DOM-only set let it escape. Only props whose value reaches a user
    // verbatim belong here; a prop that merely names a key does not.
    'heading',
    'emptyText',
    'actionLabel',
    'backLabel',
    // Settings Status renders `text` verbatim into a styled div;
    // EmptyStateNudge and the HomeTabs Placeholder render `body` into a
    // paragraph; CopyButton, Skeleton and the style-guide ToggleBar
    // forward `ariaLabel`, AddressField / AddressCombobox forward
    // `iconLabel`, and InfoTip / MultisigBadge forward `aria`, each
    // straight into a DOM aria-label. None of these names is used for a
    // technical payload anywhere in packages/ (CopyButton takes its
    // clipboard payload as `value`).
    'text',
    'body',
    'ariaLabel',
    'iconLabel',
    'aria',
    // Notice (StatusMessage) renders `dismissLabel` as the aria-label of
    // its corner close X.
    'dismissLabel',
    // ConfirmActionModal renders `headline` verbatim as the header line
    // and inside its aria-label; HistoryRow renders `statusLabel` into
    // the status bubble; CheckboxPicker renders `allLabel` as its
    // trigger text, `menuHeader` as the menu heading and interpolates
    // `summaryNoun` into the summary line; BalanceList and
    // CollectiblesView forward `emptyTitle` to EmptyState's title. Each
    // was checked across packages/*/src for a technical use (a lookup
    // key, an id, an enum) and has none: the only same-named identifiers
    // are CSS-module class names (`styles.headline`, `L.emptyTitle`),
    // which are not JSX attribute names and never reach these gates.
    'headline',
    'statusLabel',
    'allLabel',
    'summaryNoun',
    'menuHeader',
    'emptyTitle',
    // `emptyTitle`'s siblings, admitted for the same reason and missed when
    // it was: BalanceList and CollectiblesView forward `emptyBody` to
    // EmptyState's `body` (both sink props are already here, but the English
    // is written one hop earlier under the prop name, e.g. HomeTabs
    // `emptyBody={…}`), and ConfirmModal / NoticeModal render `confirmLabel`
    // and `cancelLabel` verbatim as button text, which is exactly the shape
    // the prop-default branch exists for ('Confirm', 'Cancel', 'OK'; 'Cancel'
    // is already `common.cancel` in the dictionary). Checked across
    // packages/*/src for a technical use and there is none: every occurrence
    // is copy heading for a rendered string.
    'emptyBody',
    'confirmLabel',
    'cancelLabel',
    // Three more written one hop earlier than the sink prop that renders
    // them. PsbtSignForm's ArtifactBlock forwards `copyLabel` to
    // CopyButton, which renders it as the button text AND as the
    // accessible name, so covering the sink prop `label` never saw the
    // English ("Copy signed PSBT", "Copy signed transaction");
    // AmountField renders `balanceText` verbatim into the amount footer
    // and its call sites write "… available" as a template; TokenWizard
    // ships `submitLabel = 'Preview'` as a prop default rendered as the
    // submit button's text, which is the prop-default branch's shape.
    // Each was checked across packages/*/src for a technical use (a
    // lookup key, an id, an enum) and has none: `copyLabel` occurs only
    // at its declaration and its two literal call sites, `balanceText`
    // only as AmountField's footer prop, and `submitLabel` only in
    // TokenWizard. CopyButton still takes its clipboard payload as
    // `value`, which stays out of the set.
    'copyLabel',
    'balanceText',
    'submitLabel',
    // Three copy props the set still had no name for. ResultScreen
    // interpolates `what` into `Your ${what}` and renders it in the queued
    // hint, and nineteen routes pass it as a literal ("cross-chain swap",
    // "dispenser", "sweep"); StalenessLabel ships `prefix = 'Last synced'`
    // as a destructured default and renders it into `${prefix} … ago`,
    // mounted from History; tickerGrammarError defaults `{ noun = 'Ticker' }`
    // and interpolates it into the validation line the user reads. Checked
    // across packages/*/src for a technical use: the only same-named one is
    // nativeVault.decodeReadReply's `what = 'vault'`, a plain parameter
    // default rather than a JSX attribute or an ObjectPattern key, so it is
    // out of both gates' reach. `value` still stays out of the set, because
    // CopyButton takes its clipboard payload under that name.
    //
    // The style guide's `kicker` and `note` are deliberately NOT here: as
    // JSX attributes both are kept to packages/web/src/style-guide, a
    // developer surface no route outside that directory mounts, so their
    // prose documents components rather than addressing a wallet user. A
    // shipped component that renders copy through a prop uses a name in
    // this set instead (MultisigCosignerShare's row takes `hint`), and the
    // smoke test fails on a `note=` or `kicker=` attribute outside the style
    // guide, so this paragraph cannot go stale silently. If that surface is
    // ever meant to be in scope, the lever is the set AND a decision about
    // translating developer documentation, not one without the other.
    'what',
    'prefix',
    'noun',
    // DiagnosticDetails renders `summary` verbatim as its disclosure label,
    // and no JSX attribute or prop key in packages/*/src uses it technically.
    'summary',
    // Input, Textarea and Select render `error` verbatim in a role="alert" div,
    // and TokenField and Loading render it in a StatusMessage. Checked across
    // packages/*/src: every JSX `error=` either carries copy or a runtime value
    // (`error={err}`, `error={x || undefined}`), which no gate reports, and no
    // ObjectPattern gives `error` a string default.
    'error',
    // StatusMessage renders `recovery.label` as its button text and accessible
    // name. Call sites write the copy inside an inline object, which objectCopy judges.
    'recovery',
    // ConfirmActionModal renders `feeText` verbatim as the fee line, and the
    // forms write it as a `Network fee: …` template; no prop default or
    // attribute uses the name technically (the same-named locals are plain consts).
    'feeText',
    // ConfirmActionModal renders `totalText` verbatim as the total line under the
    // fee line, and callers write it as a `Total: …` template.
    'totalText',
    // BalanceList forwards `emptyActionLabel` to EmptyState's button text,
    // the one-hop-earlier shape of `emptyBody`.
    'emptyActionLabel',
    // SignApproval interpolates `warningNoun` into the sentence under the
    // signed text, the same shape as `noun` and `what`.
    'warningNoun',
    // ConfirmModal and NoticeModal render `message` verbatim as the dialog
    // body, and NotificationsSection's NotificationSaveError renders it in a
    // role="alert" span (Locked's delete-all confirm, the save-error lines).
    // Checked across packages/*/src: every other JSX `message=` is a runtime
    // value (`message={deepLinkNotice}` in the three App.jsx shells,
    // `message={request?.message || ''}` in SignMessageForm), which no gate
    // reports, and no ObjectPattern gives `message` a non-empty string default.
    'message',
    // SectionHeader renders `description` verbatim as the muted line under its
    // title, and FormSection plus the settings and route screens pass whole
    // sentences through it. Checked across packages/*/src: every JSX
    // `description=` carries copy or a runtime value (`description={hint}`),
    // no ObjectPattern gives it a string default, and the same-named
    // identifiers are locals, state or `styles.description`, which no gate reaches.
    'description',
    // FormNotice forwards `lead` to StatusMessage and NoticeLines, which render it
    // verbatim as the bold opening sentence. No JSX `lead=` in packages/*/src is technical.
    'lead',
    // RadioGroup renders `legend` verbatim as the fieldset's <legend>, its visible
    // caption and accessible name. No JSX `legend=` in packages/*/src is technical.
    'legend',
    // OverlaySurface forwards `closeLabel` straight into its close button's DOM
    // aria-label, the same one-hop shape as `ariaLabel`, `iconLabel` and `aria`.
    'closeLabel',
    // ListToolbar forwards `searchLabel` straight into its search box's DOM
    // aria-label, the same one-hop shape as `closeLabel`. Every JSX `searchLabel=`
    // in packages/*/src is copy (the list routes' "Search …" names).
    'searchLabel',
    // ListRow renders `subtitle` verbatim as the line under its title. Every JSX
    // `subtitle=` in packages/*/src is copy (routes and the style guide), a JSX
    // element or a runtime value, and no gate reports the last two.
    'subtitle',
    // TickItemsEditor interpolates `chainLabel` into its "Not found on …" warning.
    // Every JSX `chainLabel=` but one literal is a runtime display name, a
    // ChainBadge or null, which no gate reports (the same argument as `message`).
    'chainLabel',
    // The settings ToggleRow forwards `accessibleLabel` straight into its switch's
    // DOM aria-label, the same one-hop shape as `closeLabel`. Every JSX `accessibleLabel=` is copy.
    'accessibleLabel',
    // HistoryCopyButton forwards `visibleLabel` to CopyButton's `label`, its visible
    // text. Every JSX `visibleLabel=` is copy, and its only default is another prop.
    'visibleLabel',
    // ParallelComposer's StatusPill prefixes its aria-label with `labelPrefix`, as a
    // prop default and from its row call site; both are copy.
    'labelPrefix',
    // PsbtIntentPanel renders `unavailableMessage` verbatim in place of the
    // transaction view; its call site writes the reason as a ternary literal.
    'unavailableMessage',
    // FormPage and ListPage render `intro` verbatim as the muted paragraph
    // above their content. Every JSX `intro=` is copy, a JSX element or a
    // runtime value, and no gate reports the last two.
    'intro',
    // EmptyState renders `secondaryActionLabel` as its outline button text.
    // ResultScreen renders `secondaryLabel` and `doneLabel` as button text.
    // Across packages/*/src these names have no technical payload use.
    'secondaryActionLabel',
    'secondaryLabel',
    'doneLabel',
    // Props written one hop earlier than the sink they reach. FromSection
    // forwards `addressLabel`, `pickerLabel`, `addressHelp`, `networkHelp` and
    // `pickerLockedReason` (as AddressField's `iconLockedReason`) to field
    // labels, tips and the locked icon's title; the expiration fields
    // forward `expiresHelp` to the Expires tip; GiveGetQuick renders
    // `flipLabel` as the flip button's aria-label and title, and its `give` /
    // `get` objects carry `label` and `amountLabel` (the swap ticket's
    // `payBalance` becomes its `balanceText`); ListDetailSplit forwards
    // `resizeLabel`, `resizeHint`, `listLabel` and `detailLabel` to the
    // splitter's and regions' DOM aria-labels and title; the list toolbar's
    // `searchPlaceholder` is the search box's placeholder; ActionList renders
    // `disabledReason` verbatim; MultipartUploadSection renders
    // `fallbackMessage` as its status line. Across packages/*/src each name
    // is a JSX attribute or prop default carrying copy or a runtime value,
    // which no gate reports, and the same-named identifiers (CSS-module
    // classes, locals, helper functions) are not JSX attributes or prop
    // keys. `give` and `get` appear only as the GiveGet ticket objects.
    'addressLabel',
    'pickerLabel',
    'pickerLockedReason',
    'iconLockedReason',
    'addressHelp',
    'networkHelp',
    'expiresHelp',
    'flipLabel',
    'resizeLabel',
    'resizeHint',
    'listLabel',
    'detailLabel',
    'searchPlaceholder',
    'disabledReason',
    'fallbackMessage',
    'payBalance',
    'amountLabel',
    'give',
    'get',
    // The same one-hop shape in the field components: ListField and FileField
    // forward `clearLabel`, `inputLabel` and `chooseLabel` to button text and
    // aria-labels, TargetField and the GiveGet address row forward `pickLabel`,
    // FormFrame forwards `viewLabel` to its view switch, the outcome layouts
    // render `winnerLabel`, `chartRegionLabel` and `tabsLabel` as pill text and
    // aria-labels, and StopSlider forwards `infoLabel` to its InfoTip.
    'clearLabel',
    'inputLabel',
    'chooseLabel',
    'pickLabel',
    'viewLabel',
    'winnerLabel',
    'chartRegionLabel',
    'tabsLabel',
    'infoLabel',
    // StopSlider forwards infoAria to InfoTip and renders pill; IconSelect and
    // FormSection render tag; NetworksPickerScreen renders notice;
    // FiatCurrencyPicker renders noneOption's copy; walletName, targetName and
    // fileLabel are visible identity text in their respective components.
    'infoAria',
    'pill',
    'tag',
    'notice',
    'noneOption',
    'walletName',
    'targetName',
    'fileLabel',
    // Visible copy forwarded through component-specific props. SwapTicket
    // turns getNote into balanceText, ListField renders valueText as text and
    // title, DispenserHero renders the three status props in spans, and
    // DispensersList forwards badgeTitle to a DOM title.
    'getNote',
    'valueText',
    'statusText',
    'subLeft',
    'subRight',
    'badgeTitle',
    // Copy a component renders verbatim: BalanceChanges' ChangeLine renders
    // `signed`, OutcomeDetailLayout renders `aside` beside the result title,
    // and Input, Textarea and TradeHeader render `counter`. No call site under
    // packages/*/src passes a technical value through them: the other
    // `counter` sites use t() or a template whose only static text is ' / ',
    // and PollDetail's `aside` is a runtime value. OrderDetailBody's
    // `counter={`for ...`}` is reported and stays until that screen migrates.
    'signed',
    'aside',
    'counter',
]);

// Props whose copy only ever arrives inside an inline object, and whose name
// also carries technical values, so they cannot join USER_FACING_ATTRS.
// Notice (StatusMessage) prefers `action` over `recovery` and renders
// `action.label` as its button text and accessible name, but the three App.jsx
// shells pass `action="stake"`-style mode strings and the protocol builders use
// `action` as an object key. ActionsDetailsToggle renders `extra.label` as a
// tab label, while LeftNav takes a numeric width under `extra`. These names
// are judged only through inlineObjectCopy: never as a bare string, template,
// ternary of strings, constant table, object key or prop default.
const OBJECT_COPY_ATTRS = new Set(['action', 'extra']);

// There is deliberately no technical-attribute deny-list here. Both
// `create()` and `findViolations` decide by USER_FACING_ATTRS membership,
// plus the narrower OBJECT_COPY_ATTRS allow-list above, so a second list of
// names to exclude was unreachable code that could only drift out of step
// with the sets that actually decide.

const DEFAULT_IGNORE_FILES = [
    /\.smoke\.js$/,
    /\.test\.[jt]sx?$/,
    /\/test\//,
    /\/tools\//,
    /\/claude\//,
    /\/dist\//,
    /\/node_modules\//,
];

/**
 * Decide whether a string value is "trivial" enough to ignore: pure
 * whitespace, a single character, all digits / punctuation, or in
 * the explicit allowlist.
 */
export function isTrivialString(value, allow = [], minLength = 2) {
    if (typeof value !== 'string') return true;
    const trimmed = value.trim();
    if (trimmed.length === 0) return true;
    if (trimmed.length < minLength) return true;
    if (/^[\s\d\p{P}\p{S}]+$/u.test(trimmed)) return true;
    if (allow.includes(trimmed)) return true;
    return false;
}

/**
 * Return the first non-trivial chunk or direct interpolation copy from a
 * TemplateLiteral, or null.
 *
 * A template's static English lives in `quasis[].value.cooked`, so testing
 * only `Literal` nodes let interpolated copy through. Judging each chunk
 * with the same triviality filter keeps a pure-interpolation template such
 * as `${a}/${b}` silent for free: its chunks are "", "/" and "". Direct
 * string literals, nested templates and branch expressions are judged,
 * while identifiers, member accesses and calls stay silent.
 *
 * @param {object} node
 * @param {string[]} allow
 * @param {number} minLength
 * @returns {string | null}
 */
export function templateCopy(node, allow = [], minLength = 2) {
    if (node?.type !== 'TemplateLiteral') return null;
    for (const quasi of node.quasis ?? []) {
        const text = quasi?.value?.cooked ?? quasi?.value?.raw ?? '';
        if (!isTrivialString(text, allow, minLength)) return text;
    }
    for (const raw of node.expressions ?? []) {
        const expression = unwrapTrim(raw);
        if (expression?.type === 'Literal' && typeof expression.value === 'string'
            && !isTrivialString(expression.value, allow, minLength)) {
            return expression.value;
        }
        const nestedTemplate = templateCopy(expression, allow, minLength);
        if (nestedTemplate !== null) return nestedTemplate;
        const nestedBranch = branchCopy(expression, allow, minLength);
        if (nestedBranch !== null) return nestedBranch;
    }
    return null;
}

const TRIM_METHODS = new Set(['trim', 'trimStart', 'trimEnd']);

/**
 * Return the literal or template a bare `.trim()` / `.trimStart()` /
 * `.trimEnd()` call wraps, or the node itself for any other shape.
 *
 * The forms trim their `Network fee: …` template inside a ternary branch.
 * Any other call stays in the documented "copy returned by a helper call" blind spot.
 *
 * @param {object} node
 * @returns {object}
 */
function unwrapTrim(node) {
    if (node?.type !== 'CallExpression' || (node.arguments ?? []).length !== 0) return node;
    const callee = node.callee;
    if (callee?.type !== 'MemberExpression' || callee.computed) return node;
    if (!TRIM_METHODS.has(callee.property?.name)) return node;
    const receiver = callee.object;
    const isCopyShape = receiver?.type === 'TemplateLiteral'
        || (receiver?.type === 'Literal' && typeof receiver.value === 'string');
    return isCopyShape ? receiver : node;
}

/**
 * Return the first non-trivial copy carried by a ternary or a `||` / `??`
 * fallback, or null.
 *
 * Toggle copy is written as `aria-label={open ? 'Hide filters' : 'Show
 * filters'}` far more often in this codebase than as a template, and both
 * attribute paths enumerated exactly three value shapes: Literal, container
 * Literal, container TemplateLiteral. A ConditionalExpression matched none of
 * them, and the generic recursion is no rescue because nothing reports a BARE
 * Literal, so the string was walked and silently discarded. Same argument the
 * header already makes for templates.
 *
 * Nested branches recurse, which is how the three-state form
 * `a ? x : b ? y : z` is judged. Only the FIRST non-trivial branch is
 * returned, so one attribute is still one violation: exactly what
 * `templateCopy` does with a multi-chunk template.
 *
 * @param {object} node
 * @param {string[]} allow
 * @param {number} minLength
 * @returns {string | null}
 */
function branchCopy(node, allow = [], minLength = 2) {
    if (node?.type !== 'ConditionalExpression' && node?.type !== 'LogicalExpression') return null;
    const branches = node.type === 'ConditionalExpression'
        ? [node.consequent, node.alternate]
        : [node.left, node.right];
    for (const raw of branches) {
        const branch = unwrapTrim(raw);
        if (branch?.type === 'Literal' && typeof branch.value === 'string'
            && !isTrivialString(branch.value, allow, minLength)) {
            return branch.value;
        }
        const fromTemplate = templateCopy(branch, allow, minLength);
        if (fromTemplate !== null) return fromTemplate;
        const nested = branchCopy(branch, allow, minLength);
        if (nested !== null) return nested;
    }
    return null;
}

// Names that read the same in every language, so a fallback to one of them
// inside a translated template is not English copy.
const UNTRANSLATED_NAMES = ['BTC', 'Ledger', 'Trezor'];

// These are exact destructive-action tokens the user must type, not copy.
const TYPED_CONFIRMATION_WORDS = ['RECALL', 'DESTROY', 'WIPE', 'SWEEP', 'LOCK'];

// A variable named `...State` is the argument of an ICU `select`: its value
// picks a branch whose text lives in the dictionary, so it is an id, not copy.
const SELECT_ARGUMENT_KEY = /State$/;

/**
 * Return untranslated copy passed as a direct t() variable or through a
 * `??`, `||`, `&&` or ternary branch. The enclosing attribute or content
 * container holds a call, so no other gate opens these values.
 */
function translationVarViolations(node, allow = [], minLength = 2) {
    if (node?.type !== 'CallExpression' || node.callee?.type !== 'Identifier' || node.callee.name !== 't') {
        return [];
    }
    const vars = node.arguments?.[1];
    if (vars?.type !== 'ObjectExpression') return [];
    const out = [];
    const mergedAllow = [...allow, ...UNTRANSLATED_NAMES, ...TYPED_CONFIRMATION_WORDS];
    for (const prop of vars.properties ?? []) {
        if ((prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') || prop.computed) continue;
        if (prop.key?.type === 'Identifier' && SELECT_ARGUMENT_KEY.test(prop.key.name)) continue;
        const value = unwrapTrim(prop.value);
        const branched = value?.type === 'LogicalExpression' || value?.type === 'ConditionalExpression';
        let copy = null;
        if (value?.type === 'Literal' && typeof value.value === 'string'
            && !isTrivialString(value.value, mergedAllow, minLength)) {
            copy = value.value;
        } else if (value?.type === 'TemplateLiteral') {
            copy = templateCopy(value, mergedAllow, minLength);
        } else if (branched) {
            copy = branchCopy(value, mergedAllow, minLength);
        }
        if (copy === null) continue;
        out.push({
            node: prop.value,
            message: branched
                ? `Translation variable fallback "${truncate(copy)}" should use t('key').`
                : `Translation variable "${truncate(copy)}" should use t('key').`,
        });
    }
    return out;
}

/**
 * Return the first non-trivial copy an inline object holds under a
 * USER_FACING_ATTRS key, or null.
 *
 * StatusMessage takes `recovery={{ label: 'Restore', onAction }}`, so the
 * button's English sits inside an object no other gate opens. Keys decide,
 * as in propDefaultViolations: `label` and `ariaLabel` count, `onAction`
 * and `details` do not. Each value is judged as a literal, a template or
 * a ternary / `||` fallback, and only the FIRST hit is returned.
 *
 * @param {object} node
 * @param {string[]} allow
 * @param {number} minLength
 * @returns {string | null}
 */
function objectCopy(node, allow = [], minLength = 2) {
    if (node?.type !== 'ObjectExpression') return null;
    for (const prop of node.properties ?? []) {
        // Accept both parsers' property shapes; skip spreads and computed keys.
        if (prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') continue;
        if (prop.computed) continue;
        const keyName = prop.key?.type === 'Identifier' ? prop.key.name
            : prop.key?.type === 'Literal' ? prop.key.value : undefined;
        if (!USER_FACING_ATTRS.has(keyName)) continue;
        const value = prop.value;
        if (value?.type === 'Literal' && typeof value.value === 'string'
            && !isTrivialString(value.value, allow, minLength)) {
            return value.value;
        }
        const fromTemplate = templateCopy(value, allow, minLength);
        if (fromTemplate !== null) return fromTemplate;
        const fromBranch = branchCopy(value, allow, minLength);
        if (fromBranch !== null) return fromBranch;
    }
    return null;
}

/**
 * Return the first copy an attribute's inline object carries, written
 * directly or as a ternary / `||` branch, or null.
 *
 * Only the two attribute paths call this. Constant tables keep judging
 * strings alone, so a nested object in a table stays silent as documented.
 *
 * @param {object} node
 * @param {string[]} allow
 * @param {number} minLength
 * @returns {string | null}
 */
function inlineObjectCopy(node, allow = [], minLength = 2) {
    const direct = objectCopy(node, allow, minLength);
    if (direct !== null) return direct;
    if (node?.type !== 'ConditionalExpression' && node?.type !== 'LogicalExpression') return null;
    const branches = node.type === 'ConditionalExpression'
        ? [node.consequent, node.alternate]
        : [node.left, node.right];
    for (const branch of branches) {
        const nested = inlineObjectCopy(branch, allow, minLength);
        if (nested !== null) return nested;
    }
    return null;
}

/**
 * Return the copy an OBJECT_COPY_ATTRS attribute carries in an inline
 * object, as `{ node, copy }`, or null for any other attribute or shape.
 * Shared by findViolations and create() so the two paths cannot drift.
 *
 * @param {string} attrName
 * @param {object} value      the JSXAttribute's value
 * @param {string[]} allow
 * @param {number} minLength
 * @returns {{ node: object, copy: string } | null}
 */
function objectOnlyCopy(attrName, value, allow = [], minLength = 2) {
    if (!OBJECT_COPY_ATTRS.has(attrName) || value?.type !== 'JSXExpressionContainer') return null;
    const copy = inlineObjectCopy(value.expression, allow, minLength);
    return copy === null ? null : { node: value.expression, copy };
}

/**
 * Files we never check (tests, tools, claude/, dist/, etc).
 *
 * @param {string} filename
 * @param {string[]} extra
 */
export function shouldSkipFile(filename, extra = []) {
    if (typeof filename !== 'string') return true;
    const all = [...DEFAULT_IGNORE_FILES, ...extra.map(ignorePattern)];
    return all.some((re) => re.test(filename));
}

/**
 * Compile one `ignoreFiles` entry, refusing glob notation by name.
 *
 * An unescaped `/*` compiles but repeats the slash (`src/*.jsx` skips
 * the wrong files), and `**` or a leading `*` does not compile at all;
 * either way the author meant a glob, so say what the option takes.
 *
 * @param {string} entry
 * @returns {RegExp}
 */
function ignorePattern(entry) {
    // Refuse a non-string loudly, matching meta.schema (String() of a RegExp keeps its slashes and never matches).
    if (typeof entry !== 'string') {
        throw new TypeError(
            `no-jsx-literal-strings: ignoreFiles entries must be regex source strings (e.g. "/src/legacy/"), got ${entry instanceof RegExp ? 'a RegExp' : typeof entry}`,
        );
    }
    const source = entry;
    const refuse = () => new Error(
        `no-jsx-literal-strings: ignoreFiles entry "${source}" is not a regular-expression source; `
        + 'ignoreFiles takes regex sources tested against the full filename (e.g. "/src/legacy/"), not globs',
    );
    if (/(^|[^\\])\/\*/.test(source)) throw refuse();
    try {
        return new RegExp(source);
    } catch {
        throw refuse();
    }
}

/**
 * Return the violations carried by an ObjectPattern's defaulted
 * properties: `{ label = 'Copy' }` where the property KEY is a
 * USER_FACING_ATTRS name and the default is non-trivial copy.
 *
 * Gating on the key, not the local binding, keeps `{ label: lbl = 'Copy' }`
 * visible under the name `label`; gating on the set keeps `size = 'md'`
 * and `variant = 'action'` quiet. Shared by findViolations and create()
 * so the two paths cannot drift on this branch.
 *
 * @param {object} pattern   an ObjectPattern node
 * @param {string[]} allow
 * @param {number} minLength
 * @returns {Array<{ node: object, message: string }>}
 */
export function propDefaultViolations(pattern, allow = [], minLength = 2) {
    const out = [];
    if (pattern?.type !== 'ObjectPattern') return out;
    for (const prop of pattern.properties ?? []) {
        // ESTree (espree) names a pattern property `Property`; the Babel
        // parser names it `ObjectProperty`. Accept both so the judge is
        // the same whichever parser the ESLint config loads.
        if (prop?.type !== 'Property' && prop?.type !== 'ObjectProperty') continue;
        if (prop.value?.type !== 'AssignmentPattern') continue;
        const key = prop.key;
        const keyName = key?.type === 'Identifier' ? key.name
            : key?.type === 'Literal' ? key.value : undefined;
        if (!USER_FACING_ATTRS.has(keyName)) continue;
        const right = prop.value.right;
        if (right?.type === 'Literal' && typeof right.value === 'string'
            && !isTrivialString(right.value, allow, minLength)) {
            out.push({
                node: right,
                message: `Default ${keyName} = "${truncate(right.value)}" should use t('key').`,
            });
        } else if (right?.type === 'TemplateLiteral') {
            const copy = templateCopy(right, allow, minLength);
            if (copy !== null) {
                out.push({
                    node: right,
                    message: `Default ${keyName} = \`${truncate(copy)}\` should use t('key') with placeholders.`,
                });
            }
        }
    }
    return out;
}

/**
 * Map each module-scope `const NAME = { … } | [ … ]` in a Program to its
 * initializer. Any other root yields an empty map, so a gate fed by it
 * judges nothing.
 *
 * @param {object} program
 * @returns {Map<string, object>}
 */
function constTables(program) {
    const tables = new Map();
    if (program?.type !== 'Program') return tables;
    for (const stmt of program.body ?? []) {
        const decl = stmt?.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt;
        if (decl?.type !== 'VariableDeclaration' || decl.kind !== 'const') continue;
        for (const d of decl.declarations ?? []) {
            const init = d?.init;
            if (d?.id?.type === 'Identifier'
                && (init?.type === 'ObjectExpression' || init?.type === 'ArrayExpression')) {
                tables.set(d.id.name, init);
            }
        }
    }
    return tables;
}

/** Name a member access's static key, or null when it is computed from a value. */
function memberKey(member) {
    if (!member.computed) return member.property?.name ?? null;
    return member.property?.type === 'Literal' ? String(member.property.value) : null;
}

/** Return the values under `node` that `key` reaches (null reaches every entry). */
function tableEntries(node, key) {
    if (node?.type === 'ArrayExpression') {
        return key === null ? (node.elements ?? []).filter(Boolean) : [];
    }
    if (node?.type !== 'ObjectExpression') return [];
    return (node.properties ?? [])
        .filter((p) => (p?.type === 'Property' || p?.type === 'ObjectProperty')
            && (key === null || (!p.computed && (p.key?.name ?? String(p.key?.value)) === key)))
        .map((p) => p.value);
}

/**
 * Return the violations a sink value reaches through a constant table:
 * `hint={HINTS[mode]}` judges every entry of HINTS, `hint={HINTS.file}`
 * only `file`. Each table value is judged once per file, however many
 * sinks read it, so `judged` carries across calls.
 *
 * @param {object} expr        the sink's expression
 * @param {string} sink        attribute name, or 'JSX content'
 * @param {Map<string, object>} tables
 * @param {Set<object>} judged
 * @param {string[]} allow
 * @param {number} minLength
 * @returns {Array<{ node: object, message: string }>}
 */
function tableViolations(expr, sink, tables, judged, allow = [], minLength = 2) {
    const path = [];
    let root = expr;
    while (root?.type === 'MemberExpression') {
        path.unshift(memberKey(root));
        root = root.object;
    }
    if (root?.type !== 'Identifier' || !tables.has(root.name)) return [];
    let values = [tables.get(root.name)];
    for (const key of path) values = values.flatMap((n) => tableEntries(n, key));
    const out = [];
    for (const value of values) {
        if (judged.has(value)) continue;
        judged.add(value);
        const copy = value?.type === 'Literal' && typeof value.value === 'string'
            ? (isTrivialString(value.value, allow, minLength) ? null : value.value)
            : templateCopy(value, allow, minLength) ?? branchCopy(value, allow, minLength);
        if (copy !== null) {
            out.push({
                node: value,
                message: `Table copy "${truncate(copy)}" reaches ${sink} via ${root.name} and should use t('key').`,
            });
        }
    }
    return out;
}

/**
 * Top-level dispatch: given an AST node + filename, return the list
 * of violations { node, message }. The rule wraps this in an ESLint
 * `create()` and reports each violation through context.report.
 */
export function findViolations(node, options = {}) {
    const { allow = [], minLength = 2 } = options;
    const out = [];
    const tables = constTables(node);
    const judged = new Set();

    function visit(n) {
        if (!n || typeof n !== 'object') return;
        if (n.type === 'CallExpression') {
            out.push(...translationVarViolations(n, allow, minLength));
        }
        if (n.type === 'ObjectPattern') {
            // Copy shipped as a destructured prop default never reaches a
            // JSX node, so judge the pattern here and let the generic
            // recursion below still walk it for nested patterns.
            out.push(...propDefaultViolations(n, allow, minLength));
        }
        if (n.type === 'JSXText') {
            if (!isTrivialString(n.value, allow, minLength)) {
                out.push({
                    node: n,
                    message: `Inline JSX text "${truncate(n.value)}" should be moved to the i18n/locales/<lang>/ dictionary and accessed via t('key').`,
                });
            }
        } else if (n.type === 'JSXAttribute') {
            const attrName = n.name?.name;
            if (USER_FACING_ATTRS.has(attrName)) {
                const v = n.value;
                if (v?.type === 'Literal' && !isTrivialString(v.value, allow, minLength)) {
                    out.push({
                        node: v,
                        message: `Inline ${attrName}="${truncate(v.value)}" should use t('key').`,
                    });
                } else if (v?.type === 'JSXExpressionContainer'
                        && v.expression?.type === 'Literal'
                        && !isTrivialString(v.expression.value, allow, minLength)) {
                    out.push({
                        node: v.expression,
                        message: `Inline ${attrName}={"${truncate(v.expression.value)}"} should use t('key').`,
                    });
                } else if (v?.type === 'JSXExpressionContainer'
                        && v.expression?.type === 'TemplateLiteral') {
                    const copy = templateCopy(v.expression, allow, minLength);
                    if (copy !== null) {
                        out.push({
                            node: v.expression,
                            message: `Inline ${attrName}={\`${truncate(copy)}\`} should use t('key') with placeholders.`,
                        });
                    }
                } else if (v?.type === 'JSXExpressionContainer') {
                    // Toggle copy in a ternary / `||` fallback. See branchCopy.
                    const copy = branchCopy(v.expression, allow, minLength);
                    // Copy inside an inline object, e.g. recovery={{ label: 'Restore' }}. See objectCopy.
                    const objCopy = copy === null ? inlineObjectCopy(v.expression, allow, minLength) : null;
                    if (copy !== null) {
                        out.push({
                            node: v.expression,
                            message: `Inline ${attrName} branch copy "${truncate(copy)}" should use t('key').`,
                        });
                    } else if (objCopy !== null) {
                        out.push({
                            node: v.expression,
                            message: `Inline ${attrName} object copy "${truncate(objCopy)}" should use t('key').`,
                        });
                    }
                    out.push(...tableViolations(v.expression, attrName, tables, judged, allow, minLength));
                }
            }
            const objectOnly = objectOnlyCopy(attrName, n.value, allow, minLength);
            if (objectOnly) {
                out.push({ node: objectOnly.node, message: `Inline ${attrName} object copy "${truncate(objectOnly.copy)}" should use t('key').` });
            }
            // Descend once, and enter an expression container at its
            // *expression* rather than at the container itself. The
            // container belongs to this attribute and the branch above
            // has already judged it; re-entering it let the JSX-content
            // branch below report the same title={'…'} a second time and
            // the generic recursion a third, and made the helper flag
            // technical values such as className={'btn'} that the
            // shipping create() correctly ignores. Returning here keeps
            // the generic recursion from walking `value` again, while
            // stepping through the expression still finds JSX trees
            // hidden in render props.
            const value = n.value;
            visit(value?.type === 'JSXExpressionContainer' ? value.expression : value);
            return;
        } else if (n.type === 'JSXExpressionContainer'
                && n.expression?.type === 'Literal'
                && typeof n.expression.value === 'string'
                && !isTrivialString(n.expression.value, allow, minLength)) {
            // {'inline literal'} inside JSX content; flag.
            out.push({
                node: n.expression,
                message: `Inline JSX expression "${truncate(n.expression.value)}" should use t('key').`,
            });
            // Don't descend further; the literal is terminal.
            return;
        } else if (n.type === 'JSXExpressionContainer') {
            // Content copy written as a template or a ternary / `||`
            // fallback, e.g. {`+${n} more`} or {side === 'buy' ? 'Buy' :
            // 'Sell'}. The attribute paths above already judge these two
            // shapes; a Literal-only test here read the same English as
            // invisible, so child copy never reached the translator index.
            // An attribute's container never arrives here: the JSXAttribute
            // branch returns after stepping into its `expression`, which is
            // what keeps className={cond ? 'btn' : 'btn--ghost'} silent.
            const fromTemplate = templateCopy(n.expression, allow, minLength);
            if (fromTemplate !== null) {
                out.push({
                    node: n.expression,
                    message: `Inline JSX expression \`${truncate(fromTemplate)}\` should use t('key') with placeholders.`,
                });
            } else {
                const fromBranch = branchCopy(n.expression, allow, minLength);
                if (fromBranch !== null) {
                    out.push({
                        node: n.expression,
                        message: `Inline JSX branch copy "${truncate(fromBranch)}" should use t('key').`,
                    });
                }
                out.push(...tableViolations(n.expression, 'JSX content', tables, judged, allow, minLength));
            }
            // Fall through to the generic recursion rather than returning:
            // a branch can hold JSX of its own, e.g. {cond ? <p>Hi</p> :
            // 'Dismiss'}, and nothing below reports a bare Literal or a
            // bare TemplateLiteral, so no shape is counted twice.
        }

        // Generic recursion through the AST.
        for (const key of Object.keys(n)) {
            if (key === 'parent' || key === 'loc' || key === 'range') continue;
            const child = n[key];
            if (Array.isArray(child)) {
                for (const c of child) visit(c);
            } else if (child && typeof child === 'object' && typeof child.type === 'string') {
                visit(child);
            }
        }
    }
    visit(node);
    return out;
}

function truncate(s, max = 40) {
    const t = String(s).replace(/\s+/g, ' ').trim();
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const meta = {
    type: 'suggestion',
    docs: {
        description: 'Flag user-facing JSX strings that should be moved to the i18n dictionary',
        recommended: false,
    },
    schema: [{
        type: 'object',
        properties: {
            allow: { type: 'array', items: { type: 'string' } },
            minLength: { type: 'integer', minimum: 1 },
            ignoreFiles: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
    }],
    messages: {
        inline: 'Inline JSX text should be moved to the i18n dictionary',
    },
};

function create(context) {
    const options = context.options?.[0] ?? {};
    const allow = options.allow ?? [];
    const minLength = options.minLength ?? 2;
    const filename = context.getFilename ? context.getFilename() : context.filename;
    if (shouldSkipFile(filename, options.ignoreFiles ?? [])) return {};
    // Constant tables a sink reads: same shared judge as findViolations.
    let tables = new Map();
    const judged = new Set();
    const reportTables = (expr, sink) => {
        for (const v of tableViolations(expr, sink, tables, judged, allow, minLength)) context.report(v);
    };

    return {
        Program(node) {
            tables = constTables(node);
        },
        JSXText(node) {
            if (!isTrivialString(node.value, allow, minLength)) {
                context.report({ node, message: 'Inline JSX text should be moved to the i18n dictionary' });
            }
        },
        JSXAttribute(node) {
            const attrName = node.name?.name;
            // Mirrors the findViolations object-only branch.
            const objectOnly = objectOnlyCopy(attrName, node.value, allow, minLength);
            if (objectOnly) context.report({ node: objectOnly.node, message: `Inline ${attrName} object copy should use t('key')` });
            if (!USER_FACING_ATTRS.has(attrName)) return;
            const v = node.value;
            if (v?.type === 'Literal' && typeof v.value === 'string'
                && !isTrivialString(v.value, allow, minLength)) {
                context.report({ node: v, message: `Inline ${attrName} string should use t('key')` });
            }
            if (v?.type === 'JSXExpressionContainer'
                && v.expression?.type === 'Literal'
                && typeof v.expression.value === 'string'
                && !isTrivialString(v.expression.value, allow, minLength)) {
                context.report({ node: v.expression, message: `Inline ${attrName} string should use t('key')` });
            }
            // Static English inside an interpolated value, e.g.
            // aria-label={`Allow ${name}`}. Mirrors the findViolations
            // branch; the two attribute paths must stay in step.
            if (v?.type === 'JSXExpressionContainer'
                && v.expression?.type === 'TemplateLiteral'
                && templateCopy(v.expression, allow, minLength) !== null) {
                context.report({ node: v.expression, message: `Inline ${attrName} template copy should use t('key') with placeholders` });
            }
            // Toggle copy in a ternary / `||` fallback, e.g.
            // aria-label={open ? 'Hide filters' : 'Show filters'}. Mirrors the
            // findViolations branch; the two attribute paths must stay in step.
            if (v?.type === 'JSXExpressionContainer'
                && branchCopy(v.expression, allow, minLength) !== null) {
                context.report({ node: v.expression, message: `Inline ${attrName} branch copy should use t('key')` });
            }
            // Copy inside an inline object, e.g. recovery={{ label: 'Restore' }}.
            // Mirrors the findViolations branch: one report per attribute.
            if (v?.type === 'JSXExpressionContainer'
                && branchCopy(v.expression, allow, minLength) === null
                && inlineObjectCopy(v.expression, allow, minLength) !== null) {
                context.report({ node: v.expression, message: `Inline ${attrName} object copy should use t('key')` });
            }
            if (v?.type === 'JSXExpressionContainer') reportTables(v.expression, attrName);
        },
        JSXExpressionContainer(node) {
            // Only JSX *content* containers: an attribute's container is
            // already handled by JSXAttribute above, so an unguarded
            // handler would double-report user-facing attrs and would
            // newly flag technical ones like className={'btn'}.
            const parentType = node.parent?.type;
            if (parentType !== 'JSXElement' && parentType !== 'JSXFragment') return;
            const expr = node.expression;
            if (expr?.type === 'Literal' && typeof expr.value === 'string'
                && !isTrivialString(expr.value, allow, minLength)) {
                context.report({ node: expr, message: 'Inline JSX expression string should be moved to the i18n dictionary' });
                return;
            }
            // Template and ternary / `||` copy rendered as a child, e.g.
            // {`+${n} more`} or {side === 'buy' ? 'Buy' : 'Sell'}. Mirrors
            // the two attribute branches above; the paths must stay in step,
            // and a Literal-only test here let child copy ship untranslated.
            if (templateCopy(expr, allow, minLength) !== null) {
                context.report({ node: expr, message: "Inline JSX expression template copy should use t('key') with placeholders" });
                return;
            }
            if (branchCopy(expr, allow, minLength) !== null) {
                context.report({ node: expr, message: "Inline JSX branch copy should use t('key')" });
            }
            reportTables(expr, 'JSX content');
        },
        ObjectPattern(node) {
            // Prop defaults such as `{ label = 'Copy' }`: same shared
            // judge as findViolations, so the two paths stay in step.
            for (const v of propDefaultViolations(node, allow, minLength)) {
                context.report({ node: v.node, message: v.message });
            }
        },
        CallExpression(node) {
            for (const v of translationVarViolations(node, allow, minLength)) context.report(v);
        },
    };
}

export default { meta, create };
export { meta, create, USER_FACING_ATTRS, OBJECT_COPY_ATTRS };
