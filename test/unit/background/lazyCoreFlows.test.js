// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flows as coreFlows } from '@xchain-wallet/core';
import {
    EAGER_SYNC_CORE_FLOW_NAMES,
    createLazyFlowProxy,
} from '../../../packages/extension/src/background/createBackgroundHost.js';
import {
    callCoreFlow,
    createCoreFlowCaller,
} from '../../../packages/extension/src/background/lazyCoreFlows.js';

describe('lazy core flow dispatch', () => {
    it('loads and invokes a core flow on first use', async () => {
        await expect(callCoreFlow('broadcastQueueUnavailableMessage', []))
            .resolves.toEqual(expect.any(String));
    });

    it('rejects unknown flow names', async () => {
        await expect(callCoreFlow('notAFlow', []))
            .rejects.toThrow('Unknown core flow: notAFlow');
    });

    it('retries the core chunk after a rejected load', async () => {
        let attempts = 0;
        const caller = createCoreFlowCaller(async () => {
            attempts += 1;
            if (attempts === 1) throw new Error('chunk unavailable');
            return { answer: (value) => value };
        });

        await expect(caller('answer', [41])).rejects.toThrow('chunk unavailable');
        await expect(caller('answer', [42])).resolves.toBe(42);
        expect(attempts).toBe(2);
    });

    it('constructs the same eager-and-lazy proxy in every mode', async () => {
        const eager = { immediate: (value) => value };
        const loadCaller = async () => (name, args) => ({ name, args });
        const proxy = createLazyFlowProxy(eager, loadCaller);

        expect(proxy.immediate('ready')).toBe('ready');
        await expect(proxy.deferred('later')).resolves.toEqual({
            name: 'deferred',
            args: ['later'],
        });
    });

    it('keeps every synchronously-called core flow eager', () => {
        expect(EAGER_SYNC_CORE_FLOW_NAMES.length).toBeGreaterThan(0);
        for (const name of EAGER_SYNC_CORE_FLOW_NAMES) {
            expect(coreFlows[name], name).toEqual(expect.any(Function));
            expect(coreFlows[name].constructor.name, name).not.toBe('AsyncFunction');
        }
    });

    it('does not synchronously consume a lazy core flow', () => {
        const source = readFileSync(resolve(
            process.cwd(),
            'packages/extension/src/background/createBackgroundHost.js',
        ), 'utf8');
        const lazyNames = new Set();
        for (const match of source.matchAll(/const \{([^}]*)\} = (?:flows|lazyFlows);/g)) {
            for (const entry of match[1].split(',')) {
                const name = entry.trim().split(':')[0].trim();
                if (name) lazyNames.add(name);
            }
        }

        const unsafe = [];
        const eagerNames = new Set(EAGER_SYNC_CORE_FLOW_NAMES);
        for (const name of lazyNames) {
            const flow = coreFlows[name];
            if (typeof flow !== 'function' || flow.constructor.name === 'AsyncFunction') continue;
            const call = new RegExp(`(^|[^.\\w])${name}\\(`);
            for (const [index, line] of source.split('\n').entries()) {
                const found = line.match(call);
                if (!found) continue;
                const before = line.slice(0, found.index + found[0].length - name.length - 1);
                if (/await\s*$|await \(?\s*$/.test(before)) continue;
                unsafe.push(`${name}:${index + 1}`);
            }
        }
        for (const [index, line] of source.split('\n').entries()) {
            for (const found of line.matchAll(/flows\.([A-Za-z_$][\w$]*)\(/g)) {
                const name = found[1];
                const flow = coreFlows[name];
                if (typeof flow !== 'function'
                    || flow.constructor.name === 'AsyncFunction'
                    || eagerNames.has(name)) continue;
                const before = line.slice(0, found.index);
                if (/await\s*$|await \(?\s*$/.test(before)) continue;
                unsafe.push(`${name}:${index + 1}`);
            }
        }

        expect(unsafe).toEqual([]);
    });
});
