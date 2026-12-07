import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

import {
    WEB_INITIAL_JS_SIZE_LIMIT,
    initialBundleSizes,
} from '../../packages/web/bundleBudget.js';

function maximumFrom(args) {
    let maximum = WEB_INITIAL_JS_SIZE_LIMIT;
    for (let index = 0; index < args.length; index += 1) {
        if (args[index] !== '--max' || index + 1 >= args.length) {
            throw new Error('usage: node tools/bundle/web-initial-size.mjs [--max <bytes>]');
        }
        maximum = Number(args[index + 1]);
        if (!Number.isSafeInteger(maximum) || maximum < 0) {
            throw new Error('--max must be a non-negative integer');
        }
        index += 1;
    }
    return maximum;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const webRoot = resolve(repoRoot, 'packages/web');
const temporaryRoot = resolve(repoRoot, 'tmp');
const maximum = maximumFrom(process.argv.slice(2));
const configFile = resolve(webRoot, 'vite.config.js');

await mkdir(temporaryRoot, { recursive: true });
const outDir = await mkdtemp(resolve(temporaryRoot, 'web-initial-size-'));
let sizes;
const measuringPlugin = {
    name: 'xchain-report-web-initial-size',
    generateBundle(_options, bundle) {
        sizes = initialBundleSizes(bundle);
    },
};

try {
    await build({
        root: webRoot,
        configFile,
        logLevel: 'silent',
        build: { outDir, emptyOutDir: true },
        plugins: [measuringPlugin],
    });
} finally {
    await rm(outDir, { recursive: true, force: true });
}

if (!sizes) throw new Error('web build did not emit an initial bundle');

console.log(`web initial JS ${sizes.jsBytes} bytes, CSS ${sizes.cssBytes} bytes`);
if (sizes.jsBytes > maximum) process.exitCode = 1;
