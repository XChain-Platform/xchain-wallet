// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import styles from './AddressText.module.css';

/**
 * Keeps both identifying ends of a long address visible.
 *
 * @param {string} address
 * @returns {string}
 */
export function truncateAddress(address) {
    if (typeof address !== 'string' || address.length <= 14) {
        return address;
    }
    return `${address.slice(0, 6)}…${address.slice(-6)}`;
}

/**
 * Monospace address display.
 *
 * G99: an address shows in full whenever it fits its room, and is cut in the
 * middle only when it does not, keeping as much of both ends as fits. That is
 * the default (`fit`). Before the first measurement, and wherever there is no
 * width to measure, the value renders as `first6…last6`. Focusing a cut value
 * reveals the full identifier without wrapping it, and copying always writes
 * the full value.
 *
 * - When `highlight` is set, the address renders as three spans:
 *   first 6 (head, accent) / middle (muted) / last 6 (tail, accent).
 *   This is the §21.5 "checksum-positional highlighting" treatment.
 *   The head and tail still mark the identifying ends; the muted middle
 *   holds every character that fits, with the cut (if any) inside it.
 *
 * @param {object} props
 * @param {string} props.address
 * @param {boolean} [props.truncate]    false: always the whole value, wrapping onto more lines if it must
 * @param {boolean} [props.highlight]
 * @param {'sm' | 'md'} [props.size]
 * @param {string} [props.className]
 * @param {boolean} [props.focusable]   false when a focusable control already owns the value, such as a read-only field's preview
 * @param {boolean} [props.fit] default true. The room is the nearest block,
 *   flex or grid box around the address (an inline parent such as a strong or
 *   a span is looked through), less its inline padding. In a row flex box (an
 *   address beside its copy icon) the box's other items and the gaps between
 *   them are taken off first, so the pair fits on one line; in a block box the
 *   other text on the address's line ("Owner: … (you)") is taken off. Give the
 *   box a width of its own (a block, a `minmax(0, 1fr)` cell or a
 *   `flex: 1 1 auto; min-width: 0` item), not shrink-to-content, or the
 *   address keeps its six-and-six form. `fit={false}` keeps the fixed
 *   six-and-six form for a place that must stay short by design.
 */
// A control inside a button, link or menu row is not a second tab stop: the
// enclosing control is the one stop and nesting focusable content in it is invalid.
const INTERACTIVE_ANCESTOR = 'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]';

export function AddressText({
    address,
    truncate = true,
    highlight = false,
    size = 'md',
    className = '',
    focusable = true,
    fit = true,
}) {
    const [focused, setFocused] = useState(false);
    const [nested, setNested] = useState(false);
    const [fitted, setFitted] = useState(null);
    const [pass, setPass] = useState(0);
    const ref = useRef(null);
    const measureRef = useRef(null);
    const fitHistoryRef = useRef({ address: null, readings: [], cycle: null });
    const fits = fit && truncate && typeof address === 'string' && address.length > 14;
    useLayoutEffect(() => {
        const next = Boolean(ref.current?.parentElement?.closest(INTERACTIVE_ANCESTOR));
        setNested((current) => (current === next ? current : next));
    }, [address, fits, highlight, focusable]);
    useLayoutEffect(() => {
        if (!fits) {
            setFitted(null);
            return undefined;
        }
        const element = ref.current;
        const box = roomBox(element);
        const measure = measureRef.current;
        if (!box || !measure) return undefined;
        fitHistoryRef.current = { address, readings: [], cycle: null };
        const batch = fitBatchFor(element.ownerDocument?.defaultView);
        const job = {
            address, element, box, measure, highlight,
            settle: (reading) => {
                const count = convergedFitCount(fitHistoryRef, address, reading);
                setFitted((current) => (
                    current?.address === address && current.count === count
                        ? current
                        : { address, count }
                ));
            },
        };
        // The first fit waits for the rest of this commit: every address on the
        // page queues here, and the `pass` effect below fits them all at once
        // in the synchronous re-render React runs before the browser paints.
        batch.jobs.add(job);
        setPass((n) => n + 1);
        const view = element.ownerDocument?.defaultView;
        const refresh = () => {
            fitHistoryRef.current.cycle = null;
            batch.schedule(job);
        };
        view?.addEventListener?.('resize', refresh);
        // A web font that lands after the first paint changes every width.
        let live = true;
        element.ownerDocument?.fonts?.ready?.then?.(() => { if (live) refresh(); }, () => {});
        const Observer = globalThis.ResizeObserver;
        let observer = null;
        if (typeof Observer === 'function') {
            observer = new Observer(() => batch.schedule(job));
            observer.observe(box);
            // A grid or flex cell held open by a long value does not shrink
            // with the page, but the box around it does: watch that too.
            if (box.parentElement) observer.observe(box.parentElement);
        }
        return () => {
            live = false;
            view?.removeEventListener?.('resize', refresh);
            observer?.disconnect();
            batch.drop(job);
        };
    }, [address, fits, highlight]);
    useLayoutEffect(() => {
        if (pass > 0) fitBatchFor(ref.current?.ownerDocument?.defaultView).flush();
    }, [pass]);
    const cls = `${styles.addr} ${styles[size]} ${className}`.trim();
    if (typeof address !== 'string' || address.length === 0) {
        return <span className={cls} dir="ltr">…</span>;
    }
    if (address.length <= 14) {
        return (
            <span className={cls} title={address} aria-label={address} dir="ltr">
                {address}
            </span>
        );
    }
    const head = address.slice(0, 6);
    const tail = address.slice(-6);
    const middleFull = address.slice(6, -6);
    // Only a truncated value is held to one line. A full value (truncate=false)
    // wraps, so a read-only Receive field never clips the address.
    const displayStyle = !truncate ? { overflowWrap: 'anywhere' } : {
        display: 'inline-block',
        maxWidth: '100%',
        overflowX: focused ? 'auto' : 'hidden',
        // As a flex item it may shrink below its text until the next fit.
        minWidth: 0,
        verticalAlign: 'bottom',
        whiteSpace: 'nowrap',
        wordBreak: 'normal',
    };
    // How many characters of each end the room holds; address.length means
    // the whole value, null means not measured (the six-and-six form).
    const count = fits && fitted?.address === address ? fitted.count : null;
    const whole = focused || !truncate || (count !== null && count * 2 >= address.length);
    const measureSpan = fits ? (
        <span ref={measureRef} className={styles.measure} aria-hidden="true" data-address-measure />
    ) : null;
    const commonProps = {
        ref,
        className: cls,
        title: address,
        'aria-label': address,
        dir: 'ltr',
        // A preview drawn over a focusable input stays out of the tab order:
        // the input is the one stop for that value.
        tabIndex: focusable && !nested ? 0 : undefined,
        style: displayStyle,
        onFocus: focusable ? () => setFocused(true) : undefined,
        onBlur: focusable ? () => setFocused(false) : undefined,
        onCopy: (event) => {
            if (event.clipboardData) {
                event.clipboardData.setData('text/plain', address);
                event.preventDefault();
            }
        },
    };
    if (!highlight) {
        let displayed = truncateAddress(address);
        if (whole) displayed = address;
        else if (count !== null) displayed = count > 0 ? cutAddress(address, count) : '…';
        return (
            <span {...commonProps}>
                {displayed}
                {measureSpan}
            </span>
        );
    }
    // The accented ends stay six and six; the muted middle carries the rest of
    // what fits, cut at its own middle when the whole value does not.
    let middle = '…';
    if (whole) middle = middleFull;
    else if (count !== null && count > 6) middle = `${address.slice(6, count)}…${address.slice(-count, -6)}`;
    return (
        <span {...commonProps}>
            <span className={styles.head}>{head}</span>
            <span className={styles.middle}>{middle}</span>
            <span className={styles.tail}>{tail}</span>
            {measureSpan}
        </span>
    );
}

// Content-sized boxes can alternate between the room for the current fitted
// value and the room created by the next one. Once A/B/A is observed, retain
// the smaller fit until a genuinely different reading or a resize arrives.
function convergedFitCount(historyRef, address, next) {
    let history = historyRef.current;
    if (history.address !== address) {
        history = { address, readings: [], cycle: null };
        historyRef.current = history;
    }
    let resolved = next;
    if (history.cycle?.some((value) => Object.is(value, next))) {
        [resolved] = history.cycle;
    } else {
        history.cycle = null;
        const [twoAgo, previous] = history.readings;
        if (history.readings.length === 2 && Object.is(next, twoAgo) && !Object.is(next, previous)) {
            resolved = smallerFitCount(next, previous);
            history.cycle = [resolved, Object.is(resolved, next) ? previous : next];
        }
    }
    history.readings = [...history.readings.slice(-1), next];
    return resolved;
}

function smallerFitCount(a, b) {
    if (a === null || b === null) return null;
    return Math.min(a, b);
}

function cutAddress(address, count) {
    return `${address.slice(0, count)}…${address.slice(-count)}`;
}

function px(value) {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : 0;
}

function styleOf(el) {
    const view = el?.ownerDocument?.defaultView;
    return view?.getComputedStyle ? view.getComputedStyle(el) : null;
}

function widthOf(el) {
    const width = el?.getBoundingClientRect?.().width;
    return Number.isFinite(width) ? width : 0;
}

// The box whose width is the address's room: the nearest ancestor that lays
// out as a box. An inline parent (a strong, a plain span) has no width of its
// own, so it is looked through.
function roomBox(element) {
    let box = element?.parentElement || null;
    while (box && box.parentElement) {
        // An empty reading (no layout engine) counts as inline.
        const display = styleOf(box)?.display || '';
        if (display !== '' && display !== 'inline' && display !== 'contents') break;
        box = box.parentElement;
    }
    return box;
}

// Every address of a window that waits for a fit. Reading a width after
// changing any text makes the browser lay the whole page out again, so
// addresses fitted one after another cost a layout each and a page of hundreds
// froze for half a minute. Fitted together, all the text is written, then all
// the widths are read: the layouts stay the same few however many there are.
const fitBatches = new WeakMap();
const windowless = {};

function fitBatchFor(view) {
    const key = view || windowless;
    let batch = fitBatches.get(key);
    if (!batch) {
        batch = createFitBatch(view);
        fitBatches.set(key, batch);
    }
    return batch;
}

function createFitBatch(view) {
    const jobs = new Set();
    let frame = null;
    const byFrame = typeof view?.requestAnimationFrame === 'function';
    const flush = () => {
        const due = [...jobs];
        jobs.clear();
        if (due.length > 0) fitEach(due);
    };
    return {
        jobs,
        flush,
        schedule(job) {
            jobs.add(job);
            if (frame !== null) return;
            const run = () => {
                frame = null;
                // Shown in this same frame: a later render would let a
                // resized page paint once with the old text cut off.
                flushSync(flush);
            };
            frame = byFrame ? view.requestAnimationFrame(run) : setTimeout(run, 16);
        },
        drop(job) {
            jobs.delete(job);
            if (jobs.size > 0 || frame === null) return;
            if (byFrame) view.cancelAnimationFrame?.(frame);
            else clearTimeout(frame);
            frame = null;
        },
    };
}

// An address that cannot be measured keeps the form it has and is reported;
// the others are still fitted.
function fitEach(jobs) {
    try {
        fitTogether(jobs);
    } catch (error) {
        if (jobs.length > 1) {
            for (const job of jobs) fitEach([job]);
        } else if (typeof globalThis.reportError === 'function') {
            globalThis.reportError(error);
        } else {
            console.error(error);
        }
    }
}

const shortForm = (job) => (job.highlight ? '…' : truncateAddress(job.address));
const wholeForm = (job) => (job.highlight ? job.address.slice(6, -6) : job.address);

function fitTogether(jobs) {
    for (const round of fitRounds(jobs)) {
        const crowded = new Set();
        const rooms = withForms(round, shortForm, (job) => {
            if (overflowsParent(job.box)) crowded.add(job);
            return roomWidth(job.box, job.element);
        });
        const counts = fitAddressesToWidths(round, rooms);
        // A box sized by its content (a flex item, an inline-flex pair of
        // address and copy icon, a list row's trailing value) is only as
        // wide as the short form, so it is read again with the whole value
        // in place. That reading counts only when it does not push the box
        // out of its parent.
        const again = round.filter((job) => {
            const count = counts.get(job);
            return count !== null && count < job.address.length && sizesToContent(job.box);
        });
        const wide = wholeRooms(again, crowded);
        const wider = again.filter((job) => wide.get(job) > rooms.get(job));
        for (const [job, count] of fitAddressesToWidths(wider, wide)) counts.set(job, count);
        for (const job of round) job.settle(counts.get(job));
    }
}

// Each address's room with its whole value in place; 0 when that pushes its
// box out of the parent. Boxes stacked in one parent are read together, so an
// overflow is put down to the boxes that stick out and the rest are read again
// without them; when none does, that parent's addresses are read one by one.
// `crowded` holds the addresses whose parent overflows even with short forms.
function wholeRooms(jobs, crowded) {
    const rooms = new Map();
    let waiting = jobs;
    let reading = jobs;
    while (reading.length > 0) {
        const read = withForms(reading, wholeForm, (job) => (
            overflowsParent(job.box)
                ? { over: true, out: sticksOut(job.box) }
                : { over: false, room: roomWidth(job.box, job.element) }
        ));
        const sharing = new Map();
        for (const job of reading) {
            const { over, room } = read.get(job);
            if (!over) rooms.set(job, room);
            else sharing.set(job.box.parentElement, [...(sharing.get(job.box.parentElement) || []), job]);
        }
        const single = new Set();
        for (const [parent, group] of sharing) {
            const out = group.filter((job) => crowded.has(job) || read.get(job).out);
            const blamed = group.length === 1 ? group : out;
            for (const job of blamed) rooms.set(job, 0);
            if (blamed.length === 0) single.add(parent);
        }
        waiting = waiting.filter((job) => !rooms.has(job));
        const taken = new Set();
        reading = waiting.filter((job) => {
            const parent = job.box.parentElement;
            if (!single.has(parent)) return true;
            if (taken.has(parent)) return false;
            taken.add(parent);
            return true;
        });
    }
    return rooms;
}

function sticksOut(box) {
    const parent = box.parentElement;
    if (!parent) return true;
    const mine = box.getBoundingClientRect();
    const left = parent.getBoundingClientRect().left + parent.clientLeft;
    return mine.right > left + parent.clientWidth + 1 || mine.left < left - 1;
}

// Addresses side by side in one parent share its width, so each is measured
// with the others as they are shown: they go in separate rounds. Addresses on
// lines of their own (the rows of a list) are all measured in the first round.
function fitRounds(jobs) {
    const rounds = [];
    const placed = new Map();
    for (const job of jobs) {
        const parent = job.box.parentElement || job.box;
        const rect = job.box.getBoundingClientRect();
        const others = placed.get(parent) || [];
        let round = 0;
        for (const other of others) {
            const beside = other.box === job.box
                || (rect.top < other.rect.bottom && rect.bottom > other.rect.top);
            if (beside) round = Math.max(round, other.round + 1);
        }
        others.push({ box: job.box, rect, round });
        placed.set(parent, others);
        (rounds[round] ||= []).push(job);
    }
    return rounds;
}

// An address's room is measured with a known form in place (the six-and-six
// form first), so a long value already shown never holds its own box open:
// the reading is the width the layout gives, whatever the address shows now.
// The text is put back before the browser paints.
function withForms(jobs, formOf, read) {
    const shown = [];
    try {
        for (const job of jobs) {
            const holder = job.highlight ? job.element.children[1] : job.element;
            const text = holder?.firstChild;
            if (!text || text.nodeType !== 3) continue;
            shown.push([text, text.data]);
            text.data = formOf(job);
        }
        return new Map(jobs.map((job) => [job, read(job)]));
    } finally {
        for (const [text, data] of shown) text.data = data;
    }
}

// A box whose width follows its content: an inline-block or inline-flex box,
// or an item of a flex or grid container.
function sizesToContent(box) {
    const display = styleOf(box)?.display || '';
    if (display.startsWith('inline-')) return true;
    const parent = styleOf(box.parentElement)?.display || '';
    return /flex|grid/.test(parent);
}

function overflowsParent(box) {
    const parent = box.parentElement;
    if (!parent) return true;
    return parent.scrollWidth > parent.clientWidth + 1;
}

// The width the address may take in its box: the box's content width less
// what else sits on the address's line. In a row flex box that is the other
// items and the gaps between them; in a grid, the other cells of its row; in
// a block box, the other text and inline boxes on the address's line.
function roomWidth(box, element) {
    const style = styleOf(box);
    const content = box.clientWidth - px(style?.paddingLeft) - px(style?.paddingRight);
    if (!(content > 0)) return 0;
    const own = styleOf(element);
    const chrome = px(own?.paddingLeft) + px(own?.paddingRight)
        + px(own?.borderLeftWidth) + px(own?.borderRightWidth);
    const display = style?.display || '';
    const direction = style?.flexDirection || 'row';
    let item = element;
    while (item.parentElement && item.parentElement !== box) item = item.parentElement;
    let taken = 0;
    if (/flex/.test(display) && direction.startsWith('row')) {
        // In a wrapping row only the items on the address's own line count.
        const wraps = (style.flexWrap || '').startsWith('wrap');
        const mine = element.getBoundingClientRect();
        const others = Array.from(box.children).filter((child) => {
            if (child === item || isOutOfFlow(child)) return false;
            if (!wraps) return true;
            const r = child.getBoundingClientRect();
            return r.top < mine.bottom && r.bottom > mine.top;
        });
        const gap = px(style.columnGap);
        taken = others.reduce((sum, child) => sum + widthOf(child), gap * others.length);
        // The address inside a wrapper item ("Owner: <address>"): the
        // wrapper's other text is taken too.
        if (item !== element) taken += Math.max(0, widthOf(item) - widthOf(element));
    } else if (/grid/.test(display)) {
        const mine = element.getBoundingClientRect();
        const others = Array.from(box.children).filter((child) => {
            if (child === item || isOutOfFlow(child)) return false;
            const r = child.getBoundingClientRect();
            return r.top < mine.bottom && r.bottom > mine.top;
        });
        const gap = px(style.columnGap);
        taken = others.reduce((sum, child) => sum + widthOf(child), gap * others.length);
        if (item !== element) taken += Math.max(0, widthOf(item) - widthOf(element));
    } else {
        taken = lineOthersWidth(box, element, content);
    }
    return content - taken - chrome;
}

function isOutOfFlow(el) {
    const position = styleOf(el)?.position || '';
    return position === 'absolute' || position === 'fixed' || el.hidden;
}

// The width of everything else on the address's line in a block box, from
// the client rects of the box's contents that share the address's line.
function lineOthersWidth(box, element, content) {
    const doc = box.ownerDocument;
    if (typeof doc?.createRange !== 'function') return 0;
    const range = doc.createRange();
    if (typeof range.getClientRects !== 'function') return 0;
    range.selectNodeContents(box);
    const mine = element.getBoundingClientRect();
    if (!(mine.bottom > mine.top)) return 0;
    let left = mine.left;
    let right = mine.right;
    for (const r of Array.from(range.getClientRects())) {
        if (!(r.width > 0) || r.top >= mine.bottom || r.bottom <= mine.top) continue;
        left = Math.min(left, r.left);
        right = Math.max(right, r.right);
    }
    const others = Math.max(0, (right - left) - mine.width);
    // A line already full of wrapping copy gives the address only the room it
    // has now: the address keeps its place in the sentence. A reading with the
    // whole value in place (wider than the box, as in a one-line summary's
    // "Bitcoin, <address>") has no such room to hold, so the text beside it
    // still counts in full or the prefix would be given back to the address.
    // The browser holds an inline-block address to the box width, so a value
    // that reads as wide as the box (within clientWidth's rounding) is that case too.
    if (mine.width >= content - 1) return others;
    return Math.min(others, Math.max(0, content - mine.width));
}

// Characters of each end that fit each address's room: address.length when the
// whole value fits, else the most that fit around one middle ellipsis; null
// when there is no room to measure. One halving step reads every address.
function fitAddressesToWidths(jobs, widths) {
    const counts = new Map(jobs.map((job) => [job, null]));
    const measured = jobs.filter((job) => widths.get(job) > 0);
    const fitting = (list, valueOf) => {
        for (const job of list) job.measure.textContent = valueOf(job);
        return new Set(list.filter((job) => {
            const width = job.measure.getBoundingClientRect().width || job.measure.scrollWidth;
            return width <= widths.get(job);
        }));
    };
    try {
        const whole = fitting(measured, (job) => job.address);
        const spans = new Map();
        for (const job of measured) {
            if (whole.has(job)) counts.set(job, job.address.length);
            else spans.set(job, { low: 0, high: Math.floor((job.address.length - 1) / 2) });
        }
        const middle = (job) => Math.ceil((spans.get(job).low + spans.get(job).high) / 2);
        for (;;) {
            const open = [...spans.keys()].filter((job) => spans.get(job).low < spans.get(job).high);
            if (open.length === 0) break;
            const fit = fitting(open, (job) => cutAddress(job.address, middle(job)));
            for (const job of open) {
                const count = middle(job);
                if (fit.has(job)) spans.get(job).low = count;
                else spans.get(job).high = count - 1;
            }
        }
        for (const [job, span] of spans) counts.set(job, span.low);
        return counts;
    } finally {
        for (const job of measured) job.measure.textContent = '';
    }
}
