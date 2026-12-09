// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { writeConnectBuild } from '../../../packages/connect/scripts/build.mjs';

const execFileAsync = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, '../../..');
const connectDir = join(repoRoot, 'packages/connect');

function moduleExports(indexPath) {
    const program = ts.createProgram([indexPath], {
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2022,
    });
    const source = program.getSourceFile(indexPath);
    const symbol = source && program.getTypeChecker().getSymbolAtLocation(source);
    return symbol
        ? program.getTypeChecker().getExportsOfModule(symbol).map((entry) => entry.name)
        : [];
}

describe('connect declaration exports', { timeout: 90_000 }, () => {
    it('declares every export in the published runtime bundle', async () => {
        const root = await mkdtemp(join(tmpdir(), 'xchain-connect-types-'));
        const runtimeDir = join(root, 'runtime');
        const typesDir = join(root, 'types');
        const tsc = join(repoRoot, 'node_modules/typescript/bin/tsc');
        const paths = await writeConnectBuild({ outdir: runtimeDir });
        await execFileAsync(process.execPath, [
            tsc,
            '-p', join(connectDir, 'tsconfig.json'),
            '--outDir', typesDir,
        ]);

        const runtime = await import(`${pathToFileURL(paths.esm).href}?${Date.now()}`);
        const declared = new Set(moduleExports(join(typesDir, 'index.d.ts')));
        const missing = Object.keys(runtime).filter((name) => !declared.has(name));
        expect(missing).toEqual([]);

        const consumerPath = join(root, 'consumer.ts');
        await writeFile(consumerPath, [
            "import { createClient, buildRequest, parseRequest, parseReturn, RequestCodecError, ERROR_CODES, LOGIN_CHALLENGE_PREFIX, makeLoginParams } from './types/index.js';",
            "import type { ErrorCode } from './types/index.js';",
            "const client = createClient({});",
            "client.request('login', makeLoginParams('example'));",
            "const request = buildRequest('login', makeLoginParams('example'), { return: 'return-url' });",
            "parseRequest('xchain:request?v=1&req=value');",
            "parseReturn('#xchain=value');",
            "new RequestCodecError('REQUEST_EXPIRED', 'expired');",
            "const code = ERROR_CODES[0] as ErrorCode;",
            "type RequestResult = Awaited<ReturnType<typeof client.request>>;",
            "const shortSuccess: RequestResult = { id: 'a', ok: true, claim: 'b', solicited: true };",
            "const stringFailure: RequestResult = { id: 'a', ok: false, error: 'FAILED', claim: 'b', solicited: true };",
            "const objectFailure: RequestResult = { id: 'a', ok: false, error: { code: 'FAILED', message: 'failed' }, claim: 'b', solicited: true };",
            "void [request, code, shortSuccess, stringFailure, objectFailure, LOGIN_CHALLENGE_PREFIX, makeLoginParams('example')];",
        ].join('\n'));
        const consumer = ts.createProgram([consumerPath], {
            module: ts.ModuleKind.ESNext,
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            noEmit: true,
            strict: true,
            target: ts.ScriptTarget.ES2022,
        });
        expect(ts.getPreEmitDiagnostics(consumer).map((diagnostic) => (
            ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
        ))).toEqual([]);
    });
});
