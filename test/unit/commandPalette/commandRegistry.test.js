// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, it, expect, vi } from 'vitest';
import {
    buildCommands,
    contactsToCommands,
    parseFreeformCommands,
    settingsSectionsToCommands,
    helpToCommands,
    COMMAND_CATEGORIES,
} from '../../../packages/core/src/shared/commandPalette/commandRegistry.js';
import { filterCommands } from '../../../packages/core/src/shared/commandPalette/fuzzyMatch.js';
import { BITCOIN_ACTIONS } from '../../../packages/core/src/registry/actions.js';
import { ROUTE_REGISTRY } from '../../../packages/core/src/shared/routeRegistry.js';
import { SHORTCUTS } from '../../../packages/core/src/shared/keyboard/shortcuts.js';
import { visibleWalletMenu } from '../../../packages/core/src/shared/walletMenu.js';
import { Icon } from '../../../packages/core/src/ui/index.js';

const findById = (list, id) => list.find((c) => c.id === id);

describe('buildCommands', () => {
    it('throws when navigate is missing', () => {
        expect(() => buildCommands({})).toThrow(/navigate/);
    });

    it('every command has a unique id, a known category, a title, and a run fn', () => {
        const commands = buildCommands({ navigate() {} });
        const ids = new Set();
        for (const c of commands) {
            expect(typeof c.title).toBe('string');
            expect(c.title.length).toBeGreaterThan(0);
            expect(typeof c.run).toBe('function');
            expect(COMMAND_CATEGORIES).toContain(c.category);
            expect(ids.has(c.id)).toBe(false);
            ids.add(c.id);
        }
    });

    it('navigation command run() calls navigate with the matching view', () => {
        const navigate = vi.fn();
        const commands = buildCommands({ navigate });
        findById(commands, 'nav-send').run();
        expect(navigate).toHaveBeenCalledWith('send');
        findById(commands, 'nav-settings').run();
        expect(navigate).toHaveBeenCalledWith('settings');
        expect(findById(commands, 'nav-settings')).toMatchObject({
            title: 'Settings',
            Icon: Icon.GearIcon,
        });
        findById(commands, 'create-token').run();
        expect(navigate).toHaveBeenCalledWith('wizard');
        findById(commands, 'create-issue').run();
        expect(navigate).toHaveBeenLastCalledWith('wizard');
        findById(commands, 'create-mint-settings').run();
        expect(navigate).toHaveBeenLastCalledWith('mint-settings');
    });

    it('executes every command through a test router or its action handler', () => {
        const visited = [];
        const navigate = vi.fn((view) => {
            if (!ROUTE_REGISTRY[view]) throw new Error(`Unknown palette route: ${view}`);
            visited.push(view);
        });
        const actions = {
            lock: vi.fn(),
            refresh: vi.fn(),
            switchWallet: vi.fn(),
            openHelp: vi.fn(),
        };
        const commands = buildCommands({
            navigate,
            ...actions,
            hasBtcAddress: true,
            hasVmAddress: true,
            hasGovernanceAddress: true,
            hasDexSurface: true,
        });

        for (const command of commands) command.run();

        const actionRuns = Object.values(actions)
            .reduce((total, handler) => total + handler.mock.calls.length, 0);
        expect(visited.length + actionRuns).toBe(commands.length);
        expect(new Set(visited).size).toBeGreaterThan(30);
    });

    it('keeps every displayed global shortcut on a routed destination or real handler', () => {
        const handlerActions = new Set(['help', 'lock']);
        for (const shortcut of SHORTCUTS.filter((entry) => entry.dispatch)) {
            if (shortcut.action.startsWith('nav:')) {
                expect(ROUTE_REGISTRY[shortcut.action.slice(4)], shortcut.id).toBeDefined();
            } else {
                expect(handlerActions.has(shortcut.action), shortcut.id).toBe(true);
            }
        }
    });

    it('routes Marketplace when the DEX surface is available', () => {
        const navigate = vi.fn();
        const commands = buildCommands({ navigate, hasDexSurface: true });
        findById(commands, 'nav-marketplace').run();
        expect(navigate).toHaveBeenCalledWith('market-activity');

        expect(findById(buildCommands({ navigate, hasDexSurface: false }), 'nav-marketplace'))
            .toBeUndefined();
    });

    it('makes every visible wallet menu row a matching Navigate command', () => {
        const navigate = vi.fn();
        const gates = {
            hasDexSurface: true,
            hasVmAddress: true,
            hasBtcAddress: true,
        };
        const commands = buildCommands({ navigate, ...gates });
        const expectedRows = visibleWalletMenu(gates).flatMap((group) => group.rows);

        for (const row of expectedRows) {
            const command = commands.find((candidate) => {
                if (candidate.category !== 'Navigate') return false;
                navigate.mockClear();
                candidate.run();
                return navigate.mock.calls[0]?.[0] === row.id;
            });
            expect(command, row.id).toBeDefined();
            expect(command.title, row.id).toBe(row.label);
            expect(command.Icon, row.id).toBe(Icon[row.icon]);
        }
    });

    it('ranks the direct destination first for common palette searches', () => {
        const commands = [
            ...buildCommands({ navigate() {} }),
            ...settingsSectionsToCommands({ openSettings() {} }),
            ...helpToCommands({ openSettings() {} }),
        ];
        for (const [query, expectedId] of [
            ['rec', 'nav-receive'],
            ['all', 'nav-actions'],
            ['set', 'nav-settings'],
            ['backup', 'settings-backup'],
        ]) {
            expect(filterCommands(commands, query)[0]?.id, query).toBe(expectedId);
        }
    });

    it('returns exactly one Scan navigation destination row when searching for Scan', () => {
        const commands = buildCommands({ navigate() {}, scan() {} });
        const destinationRows = filterCommands(commands, 'scan')
            .filter((command) => ['nav-scan', 'wallet-scan'].includes(command.id));

        expect(destinationRows.map((command) => command.id)).toEqual(['nav-scan']);
    });

    it('offers no Cross chain templates destination row because that page is retired', () => {
        const commands = buildCommands({ navigate() {} });
        const destinationRows = filterCommands(commands, 'cross')
            .filter((command) => ['nav-cross-chain-templates', 'trade-xchain-templates'].includes(command.id));

        expect(destinationRows.map((command) => command.id)).toEqual([]);
    });

    it('marks integrated menu search sources without changing base categories', () => {
        const commands = buildCommands({ navigate() {}, lock() {} });
        expect(findById(commands, 'nav-settings')).toMatchObject({
            category: 'Navigate',
            searchGroup: 'Menu',
            searchOnlyTitle: true,
        });
        expect(findById(commands, 'create-bridge-settings')).toMatchObject({
            category: 'Create',
            searchGroup: 'In All actions',
            searchOnlyTitle: true,
        });
        expect(findById(commands, 'create-mint-settings').title).toBe('Mint settings');
        expect(findById(commands, 'wallet-lock')).toMatchObject({
            category: 'Wallet',
            searchGroup: 'Menu',
            searchOnlyTitle: true,
        });
    });

    it('gates BTC-only and governance surfaces behind the context flags', () => {
        const base = buildCommands({ navigate() {} });
        expect(findById(base, 'nav-contracts')).toBeUndefined();
        expect(findById(base, 'nav-staking')).toBeUndefined();
        expect(findById(base, 'nav-governance')).toBeUndefined();

        const gated = buildCommands({
            navigate() {},
            hasBtcAddress: true,
            hasVmAddress: true,
            hasGovernanceAddress: true,
        });
        expect(findById(gated, 'nav-contracts')).toBeDefined();
        expect(findById(gated, 'nav-staking')).toBeDefined();
        expect(findById(gated, 'nav-governance')).toBeDefined();
    });

    // Contracts and staking stopped sharing a gate when the registry moved
    // DEPLOY into COMMON_ACTIONS: Contracts asks for a chain advertising
    // DEPLOY and Staking for one advertising STAKE. The palette must pin the
    // two lanes apart, and an LTC/DOGE-only wallet reaches both.
    it('gates Contracts on hasVmAddress and Staking on hasStakeAddress, as separate lanes', () => {
        const ltcOnly = buildCommands({ navigate() {}, hasVmAddress: true, hasStakeAddress: true, hasBtcAddress: false });
        expect(findById(ltcOnly, 'nav-contracts')).toBeDefined();
        expect(findById(ltcOnly, 'nav-staking')).toBeDefined();
        expect(findById(ltcOnly, 'nav-multisig-create')).toBeUndefined();
        expect(findById(ltcOnly, 'nav-cosigner-accounts')).toBeUndefined();
        const noStake = buildCommands({ navigate() {}, hasVmAddress: true, hasStakeAddress: false, hasBtcAddress: true });
        expect(findById(noStake, 'nav-staking')).toBeUndefined();

        // A shell that wired hasVmAddress and found no VM chain hides Contracts
        // even when BTC is present (the VM set is a superset of BTC today, so
        // this is the only honest reading of an explicit false).
        const explicitNoVm = buildCommands({ navigate() {}, hasVmAddress: false, hasStakeAddress: true, hasBtcAddress: true });
        expect(findById(explicitNoVm, 'nav-contracts')).toBeUndefined();
        expect(findById(explicitNoVm, 'nav-staking')).toBeDefined();
    });

    it('finds both multisig surfaces for "multisig" behind the Bitcoin gate', () => {
        const navigate = vi.fn();
        const btc = buildCommands({ navigate, hasBtcAddress: true });
        const ids = filterCommands(btc, 'multisig').map((c) => c.id);
        expect(ids).toEqual(expect.arrayContaining(['nav-multisig-create', 'nav-multisig-sign']));
        findById(btc, 'nav-multisig-create').run();
        expect(navigate).toHaveBeenCalledWith('multisig-create');

        const noBtc = buildCommands({ navigate() {} });
        expect(findById(noBtc, 'nav-multisig-create')).toBeUndefined();
    });

    // Agent accounts is an actions-menu entry behind the Bitcoin gate, so the
    // palette finds it at every width, the way it finds the multisig surfaces.
    it('finds Agent accounts behind the Bitcoin gate and hides it in the demo wallet', () => {
        const navigate = vi.fn();
        const btc = buildCommands({ navigate, hasBtcAddress: true });
        for (const query of ['agent accounts', 'agent', 'cosigner']) {
            expect(filterCommands(btc, query).map((c) => c.id), query).toContain('nav-cosigner-accounts');
        }
        findById(btc, 'nav-cosigner-accounts').run();
        expect(navigate).toHaveBeenCalledWith('cosigner-accounts');

        expect(findById(buildCommands({ navigate() {} }), 'nav-cosigner-accounts')).toBeUndefined();
        expect(findById(buildCommands({ navigate() {}, hasBtcAddress: true, isDemoWallet: true }), 'nav-cosigner-accounts')).toBeUndefined();
    });

    // The betting views have direct palette entries for returning users who
    // check a market. Comparable destinations such as Governance, Staking,
    // Dispensers and My orders are also directly findable.
    it('routes the three betting views, ungated like the actions-menu entry', () => {
        const navigate = vi.fn();
        // No context flags: betting must be findable in a bare wallet, because
        // the hub itself explains when no chain here supports BET. A gate would
        // make the destination silently missing instead.
        const commands = buildCommands({ navigate });

        findById(commands, 'nav-betting').run();
        expect(navigate).toHaveBeenCalledWith('bet-markets');
        // My predictions and My markets are Prediction markets tabs, not routes of their own:
        // without a tab opener they land on the hub.
        navigate.mockClear();
        findById(commands, 'nav-my-bets').run();
        findById(commands, 'nav-bet-oracle-console').run();
        expect(navigate.mock.calls).toEqual([['bet-markets'], ['bet-markets']]);
    });

    it('opens Prediction markets on the My predictions and My markets tabs through the shell tab opener', () => {
        const navigate = vi.fn();
        const openBetTab = vi.fn();
        const commands = buildCommands({ navigate, openBetTab });

        findById(commands, 'nav-my-bets').run();
        findById(commands, 'nav-bet-oracle-console').run();

        expect(openBetTab.mock.calls).toEqual([['bets'], ['markets']]);
        // The retired my-bets and bet-oracle-console routes are never navigated to.
        expect(navigate).not.toHaveBeenCalled();
    });

    it('finds betting by the words users actually type', () => {
        // The titles are "Prediction markets" / "My predictions" / "My markets", so
        // old and specialist vocabulary only lands via keywords. Those are the
        // words a Counterparty-era user brings with them.
        const commands = buildCommands({ navigate() {} });
        const hub = findById(commands, 'nav-betting');
        for (const word of ['bet', 'betting', 'odds', 'oracle']) {
            expect(hub.keywords, `"${word}" should find the betting hub`).toContain(word);
        }
        expect(findById(commands, 'nav-bet-oracle-console').keywords).toContain('resolve');
    });

    // The dispenser search (the buyer's entry point) was reachable only through
    // the Token Actions catalogue: the palette carried the owner list and
    // Create dispenser, and a search for "browse" or "dispenser" never surfaced
    // it. A buyer who does not already hold a link to a dispenser finds one
    // here, by the words they would type.
    it('routes Browse dispensers to the dispenser-explorer view', () => {
        const navigate = vi.fn();
        const commands = buildCommands({ navigate });
        const browse = findById(commands, 'nav-browse-dispensers');
        expect(browse).toBeDefined();
        expect(browse.title).toBe('Browse dispensers');
        browse.run();
        expect(navigate).toHaveBeenCalledWith('dispenser-explorer');
    });

    it('surfaces Browse dispensers for the searches "browse", "dispenser" and "buy"', () => {
        const commands = buildCommands({ navigate() {} });
        for (const query of ['browse', 'dispenser', 'buy']) {
            const hits = filterCommands(commands, query).map((c) => c.id);
            expect(hits, `"${query}" should find Browse dispensers`).toContain('nav-browse-dispensers');
        }
    });

    it('uses the catalogue labels for navigation menu items', () => {
        const commands = buildCommands({ navigate() {} });
        expect(findById(commands, 'nav-my-tokens').title).toBe('My tokens');
        expect(findById(commands, 'nav-lists').title).toBe('Lists');
    });

    it('matches side-menu destination labels in palette search', () => {
        const commands = buildCommands({
            navigate() {},
            hasBtcAddress: true,
            hasGovernanceAddress: true,
        });
        expect(findById(commands, 'nav-my-tokens').searchTitle).toBe('My Tokens');
        expect(findById(commands, 'nav-betting').searchTitle).toBe('Prediction markets');
        expect(findById(commands, 'nav-governance').searchTitle).toBe('Governance');
        expect(findById(commands, 'nav-staking').searchTitle).toBeUndefined();
    });

    it('omits verb commands whose handler the shell did not supply', () => {
        const bare = buildCommands({ navigate() {} });
        expect(findById(bare, 'wallet-lock')).toBeUndefined();
        expect(findById(bare, 'wallet-refresh')).toBeUndefined();
        expect(findById(bare, 'wallet-switch')).toBeUndefined();
    });

    it('wires verb commands to the supplied handlers', () => {
        const lock = vi.fn();
        const refresh = vi.fn();
        const switchWallet = vi.fn();
        const commands = buildCommands({ navigate() {}, lock, refresh, switchWallet });
        findById(commands, 'wallet-lock').run();
        findById(commands, 'wallet-refresh').run();
        findById(commands, 'wallet-switch').run();
        expect(lock).toHaveBeenCalledOnce();
        expect(refresh).toHaveBeenCalledOnce();
        expect(switchWallet).toHaveBeenCalledOnce();
        expect(findById(commands, 'wallet-lock')).toMatchObject({
            title: 'Lock wallet',
            Icon: Icon.LockIcon,
        });
    });

    it('hides private-key-only commands from watch-only wallets', () => {
        const commands = buildCommands({
            navigate() {},
            hasBtcAddress: true,
            isWatcherMode: true,
        });
        const ids = new Set(commands.map((command) => command.id));

        expect(ids.has('sign-message')).toBe(false);
        expect(ids.has('sign-psbt')).toBe(false);
        expect(ids.has('nav-multisig-create')).toBe(true);
        expect(ids.has('nav-multisig-sign')).toBe(true);
        expect(ids.has('nav-send')).toBe(true);
        expect(ids.has('create-issue')).toBe(true);
        expect(ids.has('sign-verify')).toBe(true);
    });

    it('drops the create and trade forms from a signer wallet and keeps its signing tools', () => {
        const commands = buildCommands({
            navigate() {},
            hasBtcAddress: true,
            hasGovernanceAddress: true,
            isSignerMode: true,
        });
        const ids = commands.map((command) => command.id);

        expect(commands.filter((command) => ['Create', 'Trade'].includes(command.category))).toEqual([]);
        expect(ids).not.toEqual(expect.arrayContaining(['create-mint', 'trade-swap', 'trade-coinpay']));
        expect(ids).toEqual(expect.arrayContaining(['sign-message', 'sign-psbt', 'sign-verify', 'nav-home']));
        expect(ids).not.toEqual(expect.arrayContaining(['nav-send', 'nav-receive']));
    });

    it('keeps create and trade forms browsable for demo wallets but hides signing tools', () => {
        const commands = buildCommands({
            navigate() {},
            scan() {},
            hasBtcAddress: true,
            hasVmAddress: true,
            hasGovernanceAddress: true,
            isDemoWallet: true,
        });
        const ids = commands.map((command) => command.id);

        expect(ids).toEqual(expect.arrayContaining(['create-token', 'create-dispenser', 'trade-swap']));
        expect(ids).not.toEqual(expect.arrayContaining([
            'nav-actions',
            'nav-multisig-create',
            'nav-multisig-sign',
            'sign-message',
            'sign-psbt',
        ]));
        expect(ids).toEqual(expect.arrayContaining([
            'nav-send',
            'nav-receive',
            'nav-scan',
            'nav-home',
            'nav-history',
            'nav-markets',
            'sign-verify',
            'nav-settings',
        ]));
    });

    it('opens Action queue from its renamed palette command', () => {
        const navigate = vi.fn();
        const command = findById(buildCommands({ navigate }), 'create-action-queue');

        expect(command.title).toBe('Action queue');
        command.run();
        expect(navigate).toHaveBeenCalledWith('parallel-compose');
    });

    it('shows the Controller bind command with the link icon', () => {
        const command = findById(buildCommands({ navigate() {} }), 'create-controller-bind');

        expect(Icon.LinkIcon).toBeDefined();
        expect(command.Icon).toBe(Icon.LinkIcon);
        expect(command.Icon).not.toBe(Icon.LockIcon);
    });
});

describe('parseFreeformCommands (§33.3)', () => {
    const withSend = () => {
        const composeSend = vi.fn();
        return { composeSend, ctx: { composeSend } };
    };

    it('returns [] for an empty or unrecognized query', () => {
        expect(parseFreeformCommands('', withSend().ctx)).toEqual([]);
        expect(parseFreeformCommands('   ', withSend().ctx)).toEqual([]);
        expect(parseFreeformCommands('open settings', withSend().ctx)).toEqual([]);
        // Incomplete intent (no ticker yet) must not match.
        expect(parseFreeformCommands('send 100', withSend().ctx)).toEqual([]);
    });

    it('parses "send <amount> <TICK>" into a Send command that composes the intent', () => {
        const { composeSend, ctx } = withSend();
        const out = parseFreeformCommands('send 100 mytoken', ctx);
        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({ category: 'Suggested', title: 'Send 100 MYTOKEN' });
        out[0].run();
        expect(composeSend).toHaveBeenCalledWith({ amount: '100', tick: 'MYTOKEN' });
    });

    it('accepts "pay", decimals, and surrounding whitespace; upcases the ticker', () => {
        const { composeSend, ctx } = withSend();
        const out = parseFreeformCommands('  pay 1.5 xcp  ', ctx);
        expect(out[0].title).toBe('Send 1.5 XCP');
        out[0].run();
        expect(composeSend).toHaveBeenCalledWith({ amount: '1.5', tick: 'XCP' });
    });

    it('yields nothing when the shell did not supply composeSend', () => {
        expect(parseFreeformCommands('send 5 doge', {})).toEqual([]);
    });

    it('does not offer Send intents in demo or signer wallets', () => {
        const composeSend = vi.fn();
        expect(parseFreeformCommands('send 5 doge', { composeSend, isDemoWallet: true })).toEqual([]);
        expect(parseFreeformCommands('send 5 doge', { composeSend, isSignerMode: true })).toEqual([]);
        expect(composeSend).not.toHaveBeenCalled();
    });

    it("'Suggested' is a declared category so it groups correctly", () => {
        expect(COMMAND_CATEGORIES).toContain('Suggested');
    });
});

// The palette is a user-facing surface, so its rendered copy carries house
// voice, never protocol wire vocabulary. `subtitle: 'Pending COINPAY
// obligations'` was the one row that leaked an opcode, sitting next to a
// 'trade-coinpay' row that describes the same flow as 'Settle a matched
// order'. `keywords` are exempt and must STAY exempt: they are search-only,
// never rendered, and 'coinpay' living there is what keeps the opcode findable.
describe('palette copy carries no raw protocol opcodes', () => {
    const everyRow = () => [
        ...buildCommands({ navigate() {} }),
        ...buildCommands({
            navigate() {},
            hasBtcAddress: true,
            hasGovernanceAddress: true,
            hasDexSurface: true,
        }),
        ...buildCommands({ navigate() {}, isSignerMode: true, hasDexSurface: false }),
    ];

    it('no title or subtitle renders an uppercase action opcode', () => {
        const offenders = [];
        for (const c of everyRow()) {
            for (const field of ['title', 'subtitle']) {
                const text = typeof c[field] === 'string' ? c[field] : '';
                for (const op of BITCOIN_ACTIONS) {
                    // Case-SENSITIVE with word boundaries: 'Coin payment' and
                    // 'My Lists' pass, a bare 'COINPAY' / 'LIST' does not.
                    if (new RegExp(`\\b${op}\\b`).test(text)) {
                        offenders.push(`${c.id}.${field}: ${JSON.stringify(text)} contains ${op}`);
                    }
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    it('the obligations row keeps opcode findability in keywords', () => {
        const row = findById(buildCommands({ navigate() {} }), 'nav-obligations');
        expect(row.keywords).toContain('coinpay');
        expect(row.subtitle).not.toMatch(/COINPAY/);
    });
});

describe('contactsToCommands', () => {
    it('returns [] for non-array input', () => {
        expect(contactsToCommands(null, { navigate() {} })).toEqual([]);
        expect(contactsToCommands(undefined, { navigate() {} })).toEqual([]);
    });

    it('maps named contacts to commands, folding addresses into keywords', () => {
        const navigate = vi.fn();
        const out = contactsToCommands([
            { id: 'c1', name: 'Alice', entries: [{ address: 'bc1qalice' }, { address: 'ltc1qalice' }] },
            { id: 'c2', label: 'Bob', address: 'DBob' },
            { id: 'c3' }, // no name/label -> skipped
        ], { navigate });
        expect(out).toHaveLength(2);
        expect(out[0]).toMatchObject({ id: 'contact-c1', title: 'Alice', category: 'Contacts' });
        expect(out[0].keywords).toContain('bc1qalice');
        expect(out[1].keywords).toContain('DBob');
        out[0].run();
        expect(navigate).toHaveBeenCalledWith('contacts');
    });
});

// The palette lists every row at once, so a subtitle shared by several rows
// is the same help line repeated down the list (UI ruling U18: screens never
// repeat titles or help text).
describe('palette rows never repeat a subtitle', () => {
    it('no two commands in the full catalogue share a subtitle', () => {
        const ctx = {
            navigate() {},
            openSettings() {},
            openHelp() {},
            hasBtcAddress: true,
            hasVmAddress: true,
            hasGovernanceAddress: true,
        };
        const commands = [
            ...buildCommands(ctx),
            ...settingsSectionsToCommands(ctx),
            ...helpToCommands(ctx),
            ...contactsToCommands([
                { id: 'c1', name: 'Alice', address: 'bc1qalice' },
                { id: 'c2', name: 'Bob', address: 'DBob' },
                { id: 'c3', name: 'Carol', address: 'ltc1qcarol' },
            ], ctx),
        ];
        const byText = new Map();
        for (const c of commands) {
            if (!c.subtitle) continue;
            const key = String(c.subtitle).trim().toLowerCase();
            byText.set(key, [...(byText.get(key) || []), c.id]);
        }
        const repeated = [...byText].filter(([, ids]) => ids.length > 1).map(([text, ids]) => `${text}: ${ids.join(', ')}`);
        expect(repeated).toEqual([]);
    });
});
