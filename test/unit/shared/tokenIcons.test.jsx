// Copyright © 2025–2027 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The icon store: one list read per network, a picture only for a token the list names,
// on its own chain only, and today's look whenever anything fails.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AssetMark } from '../../../packages/core/src/ui/AssetMark.jsx';
import { TickerIcon } from '../../../packages/core/src/shared/components/TickerIcon.jsx';
import { SelectedTokenHero } from '../../../packages/core/src/shared/routes/Send.jsx';
import { markDemoWallet, clearDemoWalletId } from '../../../packages/core/src/flows/demoMode.js';
import { writeActiveWallet } from '../../../packages/core/src/shared/utils/activeWalletMemory.js';
import { PICTURES_AT_ONCE, startTokenIcons } from '../../../packages/core/src/shared/tokenIcons.js';

const BTC = 'bitcoin-mainnet';
const DOGE = 'dogecoin-mainnet';
const SOURCE = 'https://explorer.xchain.io';
const mark = (n) => n.toString(16).padStart(12, '0');
const srcOf = (request) => `data:image/png;base64,${btoa(`${request.chainId} ${request.tick} ${request.mark} ${request.large}`)}`;

/** A host whose explorer lists the given icons per chain. */
function hostWith(icons, { source = () => SOURCE } = {}) {
    return vi.fn(async (type, request) => {
        if (type === 'tokenIcons.index') {
            const held = typeof icons === 'function' ? icons(request.chainId) : icons[request.chainId];
            return held ? { ok: true, source: source(), icons: held } : { ok: false, status: 404 };
        }
        return { ok: true, source: source(), src: srcOf(request) };
    });
}

const asked = (send, type) => send.mock.calls.filter(([name]) => name === type).map(([, request]) => request);
const settle = (ms = 400) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const own = (container) => [...container.querySelectorAll('img')].map((img) => img.getAttribute('src')).filter((src) => src.startsWith('data:'));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    cleanup();
    startTokenIcons();
    clearDemoWalletId();
    localStorage.clear();
    vi.useRealTimers();
});

describe('token icons', () => {
    it.each([2, 200])('reads one list per network and only listed pictures for %i tokens', async (count) => {
        const send = hostWith({ [BTC]: [['T0', mark(1)], ['T1', mark(2)], ['NOTHELD', mark(3)]], [DOGE]: [] });
        startTokenIcons(send);
        const ticks = Array.from({ length: count }, (_, n) => `T${n}`);
        const { container } = render(<>{[BTC, DOGE].map((chainId) => ticks.map((tick) => <AssetMark key={chainId + tick} chainId={chainId} tick={tick} />))}</>);
        await settle();
        expect(asked(send, 'tokenIcons.index').map((r) => r.chainId).sort()).toEqual([BTC, DOGE]);
        expect(asked(send, 'tokenIcons.picture')).toEqual([
            { chainId: BTC, tick: 'T0', mark: mark(1), large: false },
            { chainId: BTC, tick: 'T1', mark: mark(2), large: false },
        ]);
        expect(own(container)).toHaveLength(2);
    });

    it('never gives the picture to the same name on another chain or to a name that only looks alike', async () => {
        const send = hostWith({ [BTC]: [['ARVIK', mark(1)]], [DOGE]: [] });
        startTokenIcons(send);
        const { container } = render(<>
            <div><AssetMark chainId={BTC} tick="ARVIK" /></div>
            <TickerIcon chainId={DOGE} tick="ARVIK" />
            <TickerIcon chainId={BTC} tick="arvik" />
            <AssetMark chainId={BTC} tick="ARVIK " />
        </>);
        await settle();
        expect(own(container.firstChild)).toHaveLength(1);
        expect(own(container)).toHaveLength(1);
        expect(asked(send, 'tokenIcons.picture')).toHaveLength(1);
    });

    it('asks for the large file only in a hero', async () => {
        const send = hostWith({ [BTC]: [['ARVIK', mark(1)]] });
        startTokenIcons(send);
        render(<>{['header', 'list', 'hero'].map((context) => <TickerIcon key={context} chainId={BTC} tick="ARVIK" context={context} />)}</>);
        await settle();
        expect(asked(send, 'tokenIcons.picture').map((r) => r.large)).toEqual([false, true]);
    });

    it('draws the icon as decoration with an empty alt and leaves the accessible name alone', async () => {
        const plain = render(<TickerIcon chainId={BTC} tick="ARVIK" context="hero" />).container.firstChild.getAttribute('aria-label');
        cleanup();
        startTokenIcons(hostWith({ [BTC]: [['ARVIK', mark(1)]] }));
        const { container } = render(<TickerIcon chainId={BTC} tick="ARVIK" context="hero" />);
        await settle();
        const picture = container.querySelector('img[src^="data:"]');
        expect(picture).toHaveAttribute('alt', '');
        expect(picture).toHaveAttribute('aria-hidden', 'true');
        expect(container.firstChild).toHaveAttribute('aria-label', plain);
    });

    it('draws exactly what it drew before when the list or the picture cannot be read', async () => {
        const marks = () => <>
            <TickerIcon chainId={BTC} tick="ARVIK" context="hero" /><AssetMark chainId={BTC} tick="ARVIK" />
            <AssetMark chainId={BTC} tick="OTHER" imageUrl="https://issuer.example/a.png" /><TickerIcon chainId={BTC} tick="BTC" />
            <SelectedTokenHero chainId={BTC} tick="ARVIK" descriptor={{ coin: 'bitcoin' }} allowRemoteImages />
        </>;
        const before = render(marks()).container.innerHTML;
        for (const send of [
            vi.fn(async () => { throw new Error('offline'); }),
            vi.fn(async () => ({ ok: false, status: 404 })),
            vi.fn(async (type) => (type === 'tokenIcons.index' ? { ok: true, source: SOURCE, icons: [['ARVIK', mark(1)]] } : { ok: false, status: 404 })),
        ]) {
            cleanup();
            startTokenIcons(send);
            const { container } = render(marks());
            await settle();
            expect(send).toHaveBeenCalled();
            expect(container.innerHTML).toBe(before);
        }
    });

    it('prefers the icon to a picture on a token owner\'s server, and artwork of this device to the icon', async () => {
        const send = hostWith({ [BTC]: [['A', mark(1)], ['B', mark(2)], ['BTC', mark(3)], ['XCHAIN', mark(4)]] });
        startTokenIcons(send);
        const inline = 'data:image/svg+xml;base64,PHN2Zy8+';
        const { container } = render(<>
            <AssetMark chainId={BTC} tick="A" imageUrl="https://issuer.example/a.png" />
            <AssetMark chainId={BTC} tick="B" imageUrl={inline} />
            <AssetMark chainId={BTC} tick="BTC" isNative /><TickerIcon chainId={BTC} tick="BTC" />
            <AssetMark chainId={BTC} tick="XCHAIN" /><TickerIcon chainId={BTC} tick="XCHAIN" />
        </>);
        await settle();
        expect(own(container)).toEqual([srcOf({ chainId: BTC, tick: 'A', mark: mark(1), large: false }), inline]);
        expect(container.innerHTML).not.toContain('issuer.example');
        expect(asked(send, 'tokenIcons.picture')).toHaveLength(1);
    });

    it('keeps the list for five minutes, then shows a new picture without a gap', async () => {
        let icons = [['ARVIK', mark(1)]];
        const send = hostWith(() => icons);
        startTokenIcons(send);
        const view = render(<AssetMark chainId={BTC} tick="ARVIK" />);
        await settle();
        icons = [['ARVIK', mark(2)]];
        view.rerender(<><AssetMark chainId={BTC} tick="ARVIK" /><AssetMark chainId={BTC} tick="B" /></>);
        await settle();
        expect(asked(send, 'tokenIcons.index')).toHaveLength(1);
        await settle(5 * 60 * 1000);
        view.rerender(<><AssetMark chainId={BTC} tick="ARVIK" /><AssetMark chainId={BTC} tick="C" /></>);
        await settle();
        expect(asked(send, 'tokenIcons.index')).toHaveLength(2);
        expect(own(view.container)).toEqual([srcOf({ chainId: BTC, tick: 'ARVIK', mark: mark(2), large: false })]);
    });

    it('drops the pictures of the explorer used before once another one is saved', async () => {
        let source = SOURCE;
        let icons = [['ARVIK', mark(1)]];
        const send = hostWith(() => icons, { source: () => source });
        startTokenIcons(send);
        const { container } = render(<AssetMark chainId={BTC} tick="ARVIK" />);
        await settle();
        expect(own(container)).toHaveLength(1);
        source = 'https://my.explorer.example';
        icons = [];
        await act(async () => { window.dispatchEvent(new CustomEvent('xc:settings-changed', { detail: {} })); });
        await settle();
        expect(own(container)).toEqual([]);
    });

    it('asks the new explorer for its own picture even when it lists the same one', async () => {
        let source = SOURCE;
        const icons = [['ARVIK', mark(1)]];
        const send = vi.fn(async (type, request) => {
            if (type === 'tokenIcons.index') return { ok: true, source, icons };
            return source === SOURCE ? { ok: true, source, src: srcOf(request) } : { ok: false, status: 404 };
        });
        startTokenIcons(send);
        const { container } = render(<AssetMark chainId={BTC} tick="ARVIK" />);
        await settle();
        expect(own(container)).toHaveLength(1);
        source = 'https://my.explorer.example';
        await act(async () => { window.dispatchEvent(new CustomEvent('xc:settings-changed', { detail: {} })); });
        await settle();
        expect(asked(send, 'tokenIcons.picture')).toHaveLength(2);
        expect(own(container)).toEqual([]);
    });

    it('does not use a list that was asked for before the explorer changed', async () => {
        const replies = [];
        const send = vi.fn((type) => new Promise((resolve) => { replies.push({ type, resolve }); }));
        startTokenIcons(send);
        render(<AssetMark chainId={BTC} tick="ARVIK" />);
        await settle();
        await act(async () => { window.dispatchEvent(new CustomEvent('xc:settings-changed', { detail: {} })); });
        await settle();
        expect(replies.map((r) => r.type)).toEqual(['tokenIcons.index', 'tokenIcons.index']);
        replies[1].resolve({ ok: true, source: 'https://my.explorer.example', icons: [] });
        replies[0].resolve({ ok: true, source: SOURCE, icons: [['ARVIK', mark(1)]] });
        await settle();
        expect(replies).toHaveLength(2);
    });

    it('loads a few pictures at a time and waits a minute when the explorer asks for a pause', async () => {
        const waiting = [];
        let busy = true;
        const icons = Array.from({ length: 20 }, (_, n) => [`T${n}`, mark(n + 1)]);
        const send = vi.fn((type, request) => {
            if (type === 'tokenIcons.index') return Promise.resolve({ ok: true, source: SOURCE, icons });
            if (!busy) return Promise.resolve({ ok: true, source: SOURCE, src: srcOf(request) });
            return new Promise((resolve) => { waiting.push(resolve); });
        });
        startTokenIcons(send);
        const { container } = render(<>{icons.map(([tick]) => <AssetMark key={tick} chainId={BTC} tick={tick} />)}</>);
        await settle();
        expect(waiting).toHaveLength(PICTURES_AT_ONCE);
        busy = false;
        for (const resolve of waiting) resolve({ ok: false, status: 429 });
        await settle();
        expect(asked(send, 'tokenIcons.picture')).toHaveLength(PICTURES_AT_ONCE);
        await settle(61_000);
        expect(own(container)).toHaveLength(20 - PICTURES_AT_ONCE);
    });

    it('reads nothing for the demo wallet, and nothing in a shell that did not start it', async () => {
        const send = hostWith({ [BTC]: [['ARVIK', mark(1)]] });
        render(<AssetMark chainId={BTC} tick="ARVIK" />);
        await settle();
        cleanup();
        markDemoWallet('demo-1');
        writeActiveWallet('demo-1');
        startTokenIcons(send);
        render(<AssetMark chainId={BTC} tick="ARVIK" />);
        await settle();
        expect(send).not.toHaveBeenCalled();
    });
});
