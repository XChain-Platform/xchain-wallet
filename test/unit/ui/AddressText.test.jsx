// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AddressField } from '../../../packages/core/src/ui/AddressField.jsx';
import { AddressText, truncateAddress } from '../../../packages/core/src/ui/AddressText.jsx';

const ADDRESS = 'bc1q1234567890abcdefghijklmnopqrstuvwxyz';
const SHORT_ADDRESS = 'bc1qabcdefghijklmnopqrstuv';
const BTC_TESTNET_ADDRESS = 'tb1q1234567890abcdefghijklmnopqrstuvwxyzab';
const DOGE_ADDRESS = 'D123456789012345678901234567890123';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function mockAddressMeasurements() {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
        return Number(this.dataset.fitWidth || 0);
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
        const width = this.hasAttribute('data-address-measure') ? this.textContent.length * 10 : 0;
        return { width, height: 0, top: 0, right: width, bottom: 0, left: 0, x: 0, y: 0, toJSON() {} };
    });
}

describe('truncateAddress', () => {
    it('keeps short values intact', () => {
        expect(truncateAddress('bc1q1234567890')).toBe('bc1q1234567890');
    });

    it('keeps both identifying ends of long values', () => {
        expect(truncateAddress(ADDRESS)).toBe('bc1q12…uvwxyz');
    });
});

describe('<AddressText>', () => {
    it('converges after a network change makes content-sized measurements alternate', () => {
        const frames = [];
        const resizeCallbacks = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
            frames.push(callback);
            return frames.length;
        });
        vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
        vi.stubGlobal('ResizeObserver', class ResizeObserver {
            constructor(callback) {
                resizeCallbacks.push(callback);
            }

            observe() {
                resizeCallbacks.at(-1)();
            }

            disconnect() {}
        });
        let dogeReading = 0;
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
            const value = this.querySelector?.('[aria-label]');
            if (!value) return 500;
            const shown = value.firstChild?.data || '';
            if (value.getAttribute('aria-label') === DOGE_ADDRESS && shown === truncateAddress(DOGE_ADDRESS)) {
                dogeReading += 1;
                return dogeReading % 2 === 1 ? 170 : 190;
            }
            return shown.length * 10;
        });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            const width = this.textContent.length * 10;
            return { width, height: 20, top: 0, right: width, bottom: 20, left: 0, x: 0, y: 0, toJSON() {} };
        });

        const view = render(
            <div style={{ display: 'inline-flex' }}>
                <AddressText address={BTC_TESTNET_ADDRESS} fit />
            </div>,
        );
        expect(frames).toHaveLength(1);
        act(() => frames.shift()(8));
        view.rerender(
            <div style={{ display: 'inline-flex' }}>
                <AddressText address={DOGE_ADDRESS} fit />
            </div>,
        );

        expect(frames).toHaveLength(1);
        act(() => frames.shift()(16));
        act(() => resizeCallbacks.at(-1)());
        expect(frames).toHaveLength(1);
        act(() => frames.shift()(32));
        const converged = screen.getByLabelText(DOGE_ADDRESS).textContent;
        act(() => resizeCallbacks.at(-1)());
        act(() => frames.shift()(48));

        expect(screen.getByLabelText(DOGE_ADDRESS)).toHaveTextContent(converged);
    });

    it('shows one middle ellipsis and exposes the full value on focus, copy, and to screen readers', () => {
        render(<AddressText address={ADDRESS} />);

        const address = screen.getByLabelText(ADDRESS);
        expect(address).toHaveTextContent('bc1q12…uvwxyz');
        expect(address).toHaveAttribute('title', ADDRESS);
        expect(address).toHaveAttribute('tabindex', '0');
        expect(address).toHaveStyle({ whiteSpace: 'nowrap', wordBreak: 'normal' });

        fireEvent.focus(address);
        expect(address).toHaveTextContent(ADDRESS);

        const setData = vi.fn();
        fireEvent.copy(address, { clipboardData: { setData } });
        expect(setData).toHaveBeenCalledWith('text/plain', ADDRESS);

        fireEvent.blur(address);
        expect(address).toHaveTextContent('bc1q12…uvwxyz');
    });

    it('shows the whole address when the containing box is wide enough', () => {
        mockAddressMeasurements();
        render(<div data-fit-width="1000"><AddressText address={ADDRESS} fit /></div>);

        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
    });

    it('keeps the longest equal ends that fit a narrow box', () => {
        mockAddressMeasurements();
        render(<div data-fit-width="130"><AddressText address={ADDRESS} fit /></div>);

        expect(screen.getByLabelText(ADDRESS))
            .toHaveTextContent(`${ADDRESS.slice(0, 6)}…${ADDRESS.slice(-6)}`);
    });

    it('uses the standard truncation when the containing box has no width', () => {
        mockAddressMeasurements();
        render(<div data-fit-width="0"><AddressText address={ADDRESS} fit /></div>);

        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(truncateAddress(ADDRESS));
    });

    it('in a row flex box, takes the other items and the gap off the room first', () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
            return Number(this.dataset.fitWidth || 0);
        });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            const width = this.hasAttribute('data-address-measure')
                ? this.textContent.length * 10
                : Number(this.dataset.siblingWidth || 0);
            return { width, height: 0, top: 0, right: width, bottom: 0, left: 0, x: 0, y: 0, toJSON() {} };
        });
        // 400px row: the whole 40-character address (400px) would fit alone,
        // but a 100px copy icon and an 8px gap leave 292px, so 14 + … + 14.
        render(
            <div data-fit-width="400" style={{ display: 'flex', columnGap: '8px' }}>
                <AddressText address={ADDRESS} fit />
                <span data-sibling-width="100">copy</span>
            </div>,
        );

        expect(screen.getByLabelText(ADDRESS))
            .toHaveTextContent(`${ADDRESS.slice(0, 14)}…${ADDRESS.slice(-14)}`);
    });

    it('in a block box, gives nothing up to the box\'s other children', () => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
            return Number(this.dataset.fitWidth || 0);
        });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            const width = this.hasAttribute('data-address-measure')
                ? this.textContent.length * 10
                : Number(this.dataset.siblingWidth || 0);
            return { width, height: 0, top: 0, right: width, bottom: 0, left: 0, x: 0, y: 0, toJSON() {} };
        });
        render(
            <div data-fit-width="400">
                <AddressText address={ADDRESS} fit />
                <span data-sibling-width="100">note</span>
            </div>,
        );

        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
    });
});

// G99: fit is the default, so an address with room shows whole with no prop.
describe('<AddressText> default fit (G99)', () => {
    // Text measures 10px a character wherever it sits; a box's width comes from
    // its data-fit-width; Range rects come from the test's line model.
    function mockLayout({ lineRects } = {}) {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
            return Number(this.dataset.fitWidth || 0);
        });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            let width = Number(this.dataset.siblingWidth || 0);
            let left = Number(this.dataset.left || 0);
            if (this.hasAttribute('data-address-measure')) width = this.textContent.length * 10;
            else if (this.hasAttribute('aria-label')) {
                width = this.firstChild?.nodeType === 3 ? this.firstChild.data.length * 10 : this.textContent.length * 10;
                left = Number(this.parentElement?.closest('[data-address-left]')?.dataset.addressLeft || 0);
                // A browser holds an inline-block address to its box width, however long the text.
                const clamp = this.parentElement?.closest('[data-address-clamp]')?.dataset.addressClamp;
                if (clamp) width = Math.min(width, Number(clamp));
            }
            return { width, height: 20, top: 0, right: left + width, bottom: 20, left, x: left, y: 0, toJSON() {} };
        });
        // jsdom has no Range.getClientRects; the test lends one.
        if (lineRects) Range.prototype.getClientRects = lineRects;
    }

    afterEach(() => { delete Range.prototype.getClientRects; });

    it('shows the whole address with no fit prop when the box has room', () => {
        mockLayout();
        render(<div data-fit-width="1000"><AddressText address={ADDRESS} /></div>);
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
    });

    it('keeps the fixed six-and-six form with fit={false}', () => {
        mockLayout();
        render(<div data-fit-width="1000"><AddressText address={ADDRESS} fit={false} /></div>);
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(truncateAddress(ADDRESS));
    });

    it('looks through an inline parent to the box that has a width', () => {
        mockLayout();
        render(<div data-fit-width="1000"><strong><span><AddressText address={ADDRESS} /></span></strong></div>);
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
    });

    it('takes the box\'s inline padding off the room', () => {
        mockLayout();
        // 400px box with 10px padding each side leaves 380px: the 400px whole
        // address does not fit, 18 + … + 18 (370px) does.
        render(
            <div data-fit-width="400" style={{ paddingLeft: '10px', paddingRight: '10px' }}>
                <AddressText address={ADDRESS} />
            </div>,
        );
        expect(screen.getByLabelText(ADDRESS))
            .toHaveTextContent(`${ADDRESS.slice(0, 18)}…${ADDRESS.slice(-18)}`);
    });

    it('in a block box, takes the other text on the address\'s line off the room', () => {
        // "Owner: " sits 0..70px on the address's line; the box is 400px.
        mockLayout({
            lineRects: () => [
                { left: 0, right: 70, width: 70, top: 0, bottom: 20 },
                // A note on the next line does not count.
                { left: 0, right: 390, width: 390, top: 30, bottom: 50 },
            ],
        });
        render(
            <div data-fit-width="400" data-address-left="70">
                Owner: <AddressText address={ADDRESS} />
            </div>,
        );
        // 330px of room: 16 + … + 16 is 330px.
        expect(screen.getByLabelText(ADDRESS))
            .toHaveTextContent(`${ADDRESS.slice(0, 16)}…${ADDRESS.slice(-16)}`);
    });

    it('in a one-line summary beside a chevron, keeps the prefix off the room when the whole value is read', () => {
        // "Bitcoin, " sits 0..90px; the summary is a 380px flex item, so it is
        // read again with the whole (400px) value, which must still lose the prefix.
        mockLayout({
            lineRects: () => [{ left: 0, right: 90, width: 90, top: 0, bottom: 20 }],
        });
        render(
            <div style={{ display: 'flex' }}>
                <span style={{ display: 'block' }} data-fit-width="380" data-address-left="90">
                    Bitcoin, <AddressText address={ADDRESS} />
                </span>
                <span data-testid="chevron" />
            </div>,
        );
        // 290px of room: 14 + … + 14.
        expect(screen.getByLabelText(ADDRESS))
            .toHaveTextContent(`${ADDRESS.slice(0, 14)}…${ADDRESS.slice(-14)}`);
    });

    it('keeps the prefix off the room when the whole value is held to the summary width', () => {
        // The whole value reads as the summary's full width less a rounding sliver
        // (Send's From at 360), not wider, and the prefix must still come off the room.
        mockLayout({
            lineRects: () => [{ left: 0, right: 90, width: 90, top: 0, bottom: 20 }],
        });
        render(
            <div style={{ display: 'flex' }}>
                <span style={{ display: 'block' }} data-fit-width="380" data-address-left="90" data-address-clamp="379.98">
                    Bitcoin, <AddressText address={ADDRESS} />
                </span>
                <span data-testid="chevron" />
            </div>,
        );
        // 290px of room: 14 + … + 14.
        expect(screen.getByLabelText(ADDRESS))
            .toHaveTextContent(`${ADDRESS.slice(0, 14)}…${ADDRESS.slice(-14)}`);
    });

    it('fits a highlighted address, keeping the accented six-and-six ends', () => {
        mockLayout();
        render(<div data-fit-width="1000"><AddressText address={ADDRESS} highlight /></div>);
        const value = screen.getByLabelText(ADDRESS);
        expect(value.children[0]).toHaveTextContent(ADDRESS.slice(0, 6));
        expect(value.children[1]).toHaveTextContent(ADDRESS.slice(6, -6));
        expect(value.children[2]).toHaveTextContent(ADDRESS.slice(-6));
    });

    it('cuts a highlighted address inside its muted middle when the box is narrow', () => {
        mockLayout();
        render(<div data-fit-width="290"><AddressText address={ADDRESS} highlight /></div>);
        const value = screen.getByLabelText(ADDRESS);
        // 290px holds 14 + … + 14: head 6, middle 8 + … + 8, tail 6.
        expect(value.children[0]).toHaveTextContent(ADDRESS.slice(0, 6));
        expect(value.children[1]).toHaveTextContent(`${ADDRESS.slice(6, 14)}…${ADDRESS.slice(-14, -6)}`);
        expect(value.children[2]).toHaveTextContent(ADDRESS.slice(-6));
    });

    // A box that sizes to its content (an inline-flex address-and-copy pair, a
    // list row's trailing value) is as wide as whatever the address shows, so
    // it is read again with the whole value in place.
    function mockContentSizedBox({ parentOverflows }) {
        mockLayout();
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
            if (this.dataset.wholeWidth) {
                const shown = this.querySelector('[aria-label]').firstChild.data;
                return shown === ADDRESS ? Number(this.dataset.wholeWidth) : shown.length * 10;
            }
            return Number(this.dataset.fitWidth || 0);
        });
        vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function width() {
            return parentOverflows && this.dataset.fitWidth ? Number(this.dataset.fitWidth) + 50 : 0;
        });
    }

    it('reads a content-sized box again with the whole value and fits that room', () => {
        mockContentSizedBox({ parentOverflows: false });
        render(
            <div data-fit-width="600">
                <span style={{ display: 'inline-flex' }} data-whole-width="400"><AddressText address={ADDRESS} /></span>
            </div>,
        );
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
    });

    it('keeps the short form when the whole value would push a content-sized box out of its parent', () => {
        mockContentSizedBox({ parentOverflows: true });
        render(
            <div data-fit-width="600">
                <span style={{ display: 'inline-flex' }} data-whole-width="400"><AddressText address={ADDRESS} /></span>
            </div>,
        );
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(truncateAddress(ADDRESS));
    });

    it('measures its room with the short form in place, then shows the fitted form', () => {
        mockLayout();
        const seen = [];
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
            const label = this.querySelector?.('[aria-label]');
            if (label && this.dataset.fitWidth) seen.push(label.firstChild.data);
            return Number(this.dataset.fitWidth || 0);
        });
        render(<div data-fit-width="1000"><AddressText address={ADDRESS} /></div>);
        expect(seen.length).toBeGreaterThan(0);
        expect(seen.every((shown) => shown === truncateAddress(ADDRESS))).toBe(true);
        expect(screen.getByLabelText(ADDRESS).firstChild.data).toBe(ADDRESS);
    });
});

// A width read after a text change makes the browser lay the page out again, so
// the count of those reads is what a page of many addresses costs.
describe('<AddressText> on a page of many addresses', () => {
    function layoutsFor(rows) {
        let dirty = true;
        let layouts = 0;
        const read = () => {
            if (dirty) layouts += 1;
            dirty = false;
        };
        const watch = new Map();
        for (const [proto, name] of [[CharacterData.prototype, 'data'], [Node.prototype, 'textContent']]) {
            const own = Object.getOwnPropertyDescriptor(proto, name);
            watch.set(proto, [name, own]);
            Object.defineProperty(proto, name, { ...own, set(value) { dirty = true; own.set.call(this, value); } });
        }
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => { read(); return 290; });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            read();
            const width = this.textContent.length * 10;
            return { width, height: 20, top: 0, right: width, bottom: 20, left: 0, x: 0, y: 0, toJSON() {} };
        });
        const list = Array.from({ length: rows }, (_, i) => `${ADDRESS.slice(0, 36)}${String(1000 + i)}`);
        try {
            const view = render(<ul>{list.map((a) => <li key={a}><div style={{ display: 'flex' }}><AddressText address={a} /></div></li>)}</ul>);
            for (const a of list) {
                expect(screen.getByLabelText(a)).toHaveTextContent(`${a.slice(0, 14)}…${a.slice(-14)}`);
            }
            view.unmount();
        } finally {
            for (const [proto, [name, own]] of watch) Object.defineProperty(proto, name, own);
            vi.restoreAllMocks();
        }
        return layouts;
    }

    it('lays the page out no more often for 200 addresses than for 2', () => {
        const few = layoutsFor(2);
        expect(few).toBeGreaterThan(0);
        expect(layoutsFor(200)).toBe(few);
    });
});

describe('<AddressText> beside other addresses of one page', () => {
    const LONG = `tb1p${'023456789acdefghjklmnpqrstuvwx'.repeat(2).slice(0, 58)}`;
    const shownOf = (element) => element.firstChild.data;

    // 10px a character. A row is as wide as what it shows, and every row sits
    // on its own line of one 420px parent.
    function mockStackedRows() {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function width() {
            const values = this.querySelectorAll('[aria-label]');
            return values.length === 1 && this.dataset.row ? shownOf(values[0]).length * 10 : 420;
        });
        vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function width() {
            return Math.max(420, ...Array.from(this.querySelectorAll('[aria-label]'), (value) => shownOf(value).length * 10));
        });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            const row = Number(this.closest('[data-row]')?.dataset.row || 0) * 20;
            let width = 420;
            if (this.hasAttribute('data-address-measure')) width = this.textContent.length * 10;
            else if (this.hasAttribute('aria-label')) width = shownOf(this).length * 10;
            else if (this.dataset.row) width = shownOf(this.querySelector('[aria-label]')).length * 10;
            return { width, height: 20, top: row, right: width, bottom: row + 20, left: 0, x: 0, y: row, toJSON() {} };
        });
    }

    it('keeps a short address whole when a longer one in the list does not fit', () => {
        mockStackedRows();
        render(
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                {[LONG, ADDRESS, DOGE_ADDRESS].map((address, i) => (
                    <div key={address} data-row={i + 1}><AddressText address={address} /></div>
                ))}
            </div>,
        );
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
        expect(screen.getByLabelText(DOGE_ADDRESS)).toHaveTextContent(DOGE_ADDRESS);
        expect(screen.getByLabelText(LONG)).toHaveTextContent(truncateAddress(LONG));
    });

    it('still fits the others when one address cannot be measured', () => {
        const report = vi.fn();
        vi.stubGlobal('reportError', report);
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            if (this.closest(`[aria-label="${DOGE_ADDRESS}"]`)) throw new Error('no layout');
            const width = this.textContent.length * 10;
            return { width, height: 0, top: 0, right: width, bottom: 0, left: 0, x: 0, y: 0, toJSON() {} };
        });
        render(<>{[ADDRESS, DOGE_ADDRESS, BTC_TESTNET_ADDRESS].map((address) => (
            <div key={address}><AddressText address={address} /></div>
        ))}</>);
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
        expect(screen.getByLabelText(BTC_TESTNET_ADDRESS)).toHaveTextContent(BTC_TESTNET_ADDRESS);
        expect(screen.getByLabelText(DOGE_ADDRESS)).toHaveTextContent(truncateAddress(DOGE_ADDRESS));
        expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: 'no layout' }));
    });

    it('shows the new fit in the frame a resize is measured in, before it paints', () => {
        const frames = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
        vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
        let room = 1000;
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds() {
            const width = this.textContent.length * 10;
            return { width, height: 0, top: 0, right: width, bottom: 0, left: 0, x: 0, y: 0, toJSON() {} };
        });
        render(<div><AddressText address={ADDRESS} /></div>);
        expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(ADDRESS);
        room = 290;
        // Outside act, as in a browser: a render left for later would not be
        // in the document when the frame callback returns.
        const acting = globalThis.IS_REACT_ACT_ENVIRONMENT;
        globalThis.IS_REACT_ACT_ENVIRONMENT = false;
        try {
            window.dispatchEvent(new Event('resize'));
            for (const run of frames.splice(0)) run(16);
            expect(screen.getByLabelText(ADDRESS)).toHaveTextContent(`${ADDRESS.slice(0, 14)}…${ADDRESS.slice(-14)}`);
        } finally {
            globalThis.IS_REACT_ACT_ENVIRONMENT = acting;
        }
    });

    it('fits only the address shown now when it changes before its frame', () => {
        const frames = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
        mockAddressMeasurements();
        const page = (address) => <div data-fit-width="1000"><AddressText address={address} /></div>;
        const view = render(page(ADDRESS));
        act(() => { window.dispatchEvent(new Event('resize')); });
        view.rerender(page(DOGE_ADDRESS));
        act(() => { for (const run of frames.splice(0)) run(16); });
        expect(screen.getByLabelText(DOGE_ADDRESS)).toHaveTextContent(DOGE_ADDRESS);
        expect(screen.queryByLabelText(ADDRESS)).toBeNull();
        view.unmount();
        expect(() => { for (const run of frames.splice(0)) run(32); }).not.toThrow();
    });
});

describe('<AddressText> inside a control', () => {
    it('is not a second tab stop when a button or link already owns the row', () => {
        render(
            <div>
                <button type="button"><AddressText address={ADDRESS} /></button>
                <a href="#x"><AddressText address={ADDRESS} /></a>
                <div role="menuitem"><AddressText address={ADDRESS} /></div>
                <AddressText address={ADDRESS} />
            </div>,
        );
        const spans = screen.getAllByLabelText(ADDRESS);
        expect(spans.map((el) => el.getAttribute('tabindex'))).toEqual([null, null, null, '0']);
    });
});

describe('<AddressField>', () => {
    it('keeps the full read-only value available behind the middle-ellipsis display', () => {
        render(
            <AddressField
                label="From"
                icon="addresses"
                value={ADDRESS}
                readOnly
                onChange={() => {}}
                onIconClick={() => {}}
            />,
        );

        const input = screen.getByLabelText('From');
        expect(input).toHaveValue(ADDRESS);
        expect(input).toHaveAttribute('title', ADDRESS);
        expect(screen.getByText('bc1q12…uvwxyz').closest('[aria-hidden="true"]')).not.toBeNull();
    });
});

describe('<AddressText> rendering', () => {
    it('truncates long addresses visually while preserving the accessible value', () => {
        render(<AddressText address={SHORT_ADDRESS} />);
        const value = screen.getByLabelText(SHORT_ADDRESS);
        expect(value).toHaveTextContent(`${SHORT_ADDRESS.slice(0, 6)}…${SHORT_ADDRESS.slice(-6)}`);
        expect(value).toHaveAttribute('title', SHORT_ADDRESS);
    });

    it('renders the full address in explicit verification contexts', () => {
        render(<AddressText address={SHORT_ADDRESS} truncate={false} />);
        expect(screen.getByLabelText(SHORT_ADDRESS)).toHaveTextContent(SHORT_ADDRESS);
    });

    it('splits highlighted addresses into head, middle, and tail without changing their name', () => {
        const { container } = render(<AddressText address={SHORT_ADDRESS} highlight />);
        const value = screen.getByLabelText(SHORT_ADDRESS);
        // The fourth child is the hidden, empty measuring span the fit uses.
        expect(Array.from(value.children).filter((el) => !el.hasAttribute('data-address-measure'))).toHaveLength(3);
        expect(value.children[0]).toHaveTextContent(SHORT_ADDRESS.slice(0, 6));
        expect(value.children[1]).toHaveTextContent('…');
        expect(value.children[2]).toHaveTextContent(SHORT_ADDRESS.slice(-6));
        fireEvent.focus(value);
        expect(value.children[1]).toHaveTextContent(SHORT_ADDRESS.slice(6, -6));
        expect(container.firstChild).toBe(value);
    });

    it('lets a full address wrap instead of clipping it to one line', () => {
        render(<AddressText address={ADDRESS} truncate={false} />);
        const address = screen.getByLabelText(ADDRESS);
        expect(address).toHaveTextContent(ADDRESS);
        expect(address.style.whiteSpace).not.toBe('nowrap');
        expect(address.style.overflowX).toBe('');
        expect(address.style.overflowWrap).toBe('anywhere');
    });

    it('keeps a truncated address on one line', () => {
        render(<AddressText address={ADDRESS} />);
        expect(screen.getByLabelText(ADDRESS).style.whiteSpace).toBe('nowrap');
    });

    it('shows a neutral placeholder for absent addresses', () => {
        const { container } = render(<AddressText address="" size="sm" />);
        expect(container.firstChild).toHaveTextContent('…');
        expect(container.firstChild).not.toHaveAttribute('aria-label');
    });
});
