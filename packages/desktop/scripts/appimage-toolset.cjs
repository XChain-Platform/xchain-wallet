//*********************************************************************
//
// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
//
//*********************************************************************

// Builds a shimmed copy of electron-builder's AppImage toolset whose
// `mksquashfs` is scripts/mksquashfs-deterministic.cjs, and points
// electron-builder at it via APPIMAGE_TOOLS_PATH (DD7).
//
// The one interesting design point is WHERE this runs. It is called from
// the `beforePack` hook in electron-builder.config.cjs, which
// app-builder-lib awaits inside `doPack`, and `doPack` completes before
// `packageInDistributableFormat` calls `AppImageTarget.build` - which is
// where `getAppImageTools` reads APPIMAGE_TOOLS_PATH. So the hook is early
// enough, and it is the only seam that is:
//
//   - automatic: no lane, Dockerfile or npm script has to remember a step,
//     and there is nothing to leave out of a NEW lane later;
//   - scoped: it fires only for the linux platform, so the macOS and
//     Windows lanes never touch the network for a toolset they cannot use;
//   - fail-closed: if the toolset cannot be shimmed the build stops here,
//     rather than producing an AppImage that merely looks fine.
//
// The toolset itself is NOT pinned here on purpose. It is downloaded by
// app-builder-lib's own `getAppImageTools`, so it stays exactly the archive
// and sha256 that the installed electron-builder pins (today:
// appimage-12.0.1.7z, d12ff7eb...). Duplicating that pin would create a
// second source of truth that drifts silently on an electron-builder bump.
//
// THE RUNTIMES ARE REPLACED, AND THOSE ARE PINNED HERE. A runtime is the
// executable at the front of an AppImage. The toolset's own ones need
// libraries a clean desktop does not have: both open `libfuse.so.2`, which
// an Ubuntu desktop no longer installs, and the arm64 one is also linked against
// `libz.so`, a name only the zlib development package installs. The
// replacements are the statically linked runtimes from electron-builder's
// appimage@1.0.3 toolset. They need no library, only `fusermount3` or
// `fusermount` on PATH.

'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { archName } = require('./linux-native-arch.cjs');

const TAG = '[appimage-toolset]';
const WRAPPER_SOURCE = path.join(__dirname, 'mksquashfs-deterministic.cjs');
const SHIM_SUFFIX = '-xchain-deterministic';
const SOURCE_MARKER = '.xchain-shim-source';

// `runtimes` holds the SHA-256 of each `runtimes/runtime-<arch>` file and
// `archiveSha256` that of the download holding them. Both are needed:
// app-builder-lib checks the archive only before it extracts it, so a file
// taken from an already extracted cache is checked by its own.
const STATIC_RUNTIMES = Object.freeze({
    releaseName: 'appimage@1.0.3',
    archive: 'appimage-tools-runtime-20251108.tar.gz',
    archiveSha256: '84021a78ee214ae6fd33a2d62a92ba25542dd10bc86bf117a9b2d0bba44e7665',
    runtimes: Object.freeze({
        x64: '2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d',
        arm64: '00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444',
    }),
});

// One materialization per process. `beforePack` fires once per arch, and
// on a `--x64 --arm64` run those can overlap, so hand every caller the same
// promise instead of racing two builders over one directory.
let inFlight = null;
let runtimesInFlight = null;

class AppImageToolsetError extends Error {}

function fail(message) {
    throw new AppImageToolsetError(`${TAG} ${message}`);
}

// app-builder-lib is electron-builder's own dependency, not ours. Resolve
// it THROUGH the package we actually declare, so that under pnpm's strict
// layout we are reading the same copy the build is using rather than
// whatever happens to be hoisted.
function loadBuilderModule(request, exportName) {
    let modulePath;
    try {
        const electronBuilderDir = path.dirname(require.resolve('electron-builder/package.json'));
        modulePath = require.resolve(request, {
            paths: [electronBuilderDir],
        });
    } catch {
        try {
            modulePath = require.resolve(request);
        } catch {
            fail(
                `cannot resolve ${request}. electron-builder `
                    + 'moved or renamed it; the AppImage cannot be built reproducibly '
                    + 'until this shim is re-pointed. See '
                    + 'https://docs.xchain.io/components/wallet/reproducible-builds.',
            );
        }
    }

    const loaded = require(modulePath);
    if (typeof loaded[exportName] !== 'function') {
        fail(`${modulePath} no longer exports ${exportName}`);
    }
    return loaded;
}

async function fetchStaticRuntimes() {
    const { downloadBuilderToolset } = loadBuilderModule(
        'app-builder-lib/out/util/electronGet',
        'downloadBuilderToolset',
    );
    const root = await downloadBuilderToolset({
        releaseName: STATIC_RUNTIMES.releaseName,
        filenameWithExt: STATIC_RUNTIMES.archive,
        checksums: { [STATIC_RUNTIMES.archive]: STATIC_RUNTIMES.archiveSha256 },
    });
    return path.join(root, 'runtimes');
}

/**
 * Put `runtime-<arch>` from `sourceDir` in the shim, refusing an arch with no
 * pin and any file whose SHA-256 is not the pinned one.
 *
 * The shim's entry is a symlink into electron-builder's cache, so it is
 * replaced by a rename. Writing to it would change the cached toolset.
 */
function installStaticRuntime(shimRoot, sourceDir, arch, pins = STATIC_RUNTIMES.runtimes) {
    const name = archName(arch);
    const sha256 = pins[name];
    if (!sha256) {
        fail(`no static runtime is pinned for ${name}; refusing to build an AppImage that needs libraries a clean desktop lacks`);
    }
    const source = path.join(sourceDir, `runtime-${name}`);
    const runtime = fs.readFileSync(source);
    const actual = createHash('sha256').update(runtime).digest('hex');
    if (actual !== sha256) {
        fail(`${source} has SHA-256 ${actual}, expected ${sha256}; refusing to build the ${name} AppImage with it`);
    }
    const destination = path.join(shimRoot, `runtime-${name}`);
    if (!fs.existsSync(destination)) {
        fail(`${shimRoot} has no runtime-${name} to replace; the AppImage toolset layout changed`);
    }
    const staged = `${destination}.new`;
    fs.writeFileSync(staged, runtime);
    fs.renameSync(staged, destination);
}

function link(source, destination) {
    try {
        fs.symlinkSync(source, destination);
    } catch {
        // Filesystems without symlinks (or a Windows host building linux
        // targets) still get a working tree, just a fatter one.
        fs.cpSync(source, destination, { recursive: true });
    }
}

// Install the wrapper with the shebang pointing at THIS node, rather than
// at `/usr/bin/env node`. electron-builder spawns mksquashfs directly, so
// the kernel resolves the shebang, and the build environment is not
// obliged to have a `node` on PATH just because it is running one.
//
// AND DECLARE THE MODULE TYPE, WHICH IS NOT OPTIONAL AND COST A BUILD TO
// LEARN. The wrapper source is `.cjs`, but it has to be installed under
// the name electron-builder spawns - `mksquashfs`, no extension - so the
// extension can no longer say what it is. Node then falls back to the
// nearest `package.json` walking UP from the installed file, and where
// that lands depends entirely on where the electron-builder cache is:
//
//   HOME outside the repo   ->  no package.json above it, CommonJS, fine
//   HOME inside the repo    ->  finds the workspace root, `"type":
//                               "module"`, and the wrapper dies at its
//                               first `require` with
//                               "require is not defined in ES module scope"
//
// The reproduce container is the second case (`HOME=/workspace/.reproduce-home`),
// so the AppImage lane could not build there AT ALL - and nothing noticed,
// because until DD7 that container ran electron-builder in `--dir` mode
// and never invoked mksquashfs. Writing the type next to the installed
// file pins it regardless of where the shim root lives, which is what
// this field is for.
function installWrapper(destination) {
    const source = fs.readFileSync(WRAPPER_SOURCE, 'utf8');
    const newline = source.indexOf('\n');
    if (!source.startsWith('#!') || newline === -1) {
        fail(`${WRAPPER_SOURCE} does not start with a shebang line`);
    }
    fs.writeFileSync(destination, `#!${process.execPath}${source.slice(newline)}`, { mode: 0o755 });
    fs.chmodSync(destination, 0o755);

    // The shim directory is one we created and marked, so an existing
    // package.json here would be ours from a previous run; anything else
    // is a surprise worth refusing rather than overwriting.
    const marker = path.join(path.dirname(destination), 'package.json');
    if (fs.existsSync(marker)) {
        let existing;
        try {
            existing = JSON.parse(fs.readFileSync(marker, 'utf8'));
        } catch {
            fail(`${marker} exists and is not JSON; refusing to overwrite it`);
        }
        if (existing.type !== 'commonjs') {
            fail(`${marker} exists and does not declare "type": "commonjs"`);
        }
        return;
    }
    fs.writeFileSync(marker, `${JSON.stringify({ type: 'commonjs' }, null, 4)}\n`);
}

async function materialize(arch, log) {
    const { getAppImageTools } = loadBuilderModule('app-builder-lib/out/toolsets/linux', 'getAppImageTools');

    // An APPIMAGE_TOOLS_PATH the operator set is a legitimate SOURCE
    // toolset and gets shimmed like a downloaded one. A path WE produced
    // is different: shimming it would stack a wrapper on a wrapper, and
    // every layer would re-run the one below it. Each shim records the
    // toolset it was built from, so that case resolves back to the
    // original rather than throwing the pointer away and re-downloading.
    const previous = process.env.APPIMAGE_TOOLS_PATH;
    const isOurs = typeof previous === 'string' && previous.endsWith(SHIM_SUFFIX);
    if (isOurs) {
        const marker = path.join(previous, SOURCE_MARKER);
        if (!fs.existsSync(marker)) {
            fail(`${previous} looks like one of our shims but has no ${SOURCE_MARKER}`);
        }
        process.env.APPIMAGE_TOOLS_PATH = fs.readFileSync(marker, 'utf8').trim();
    }
    let tools;
    try {
        // `null` selects the legacy FUSE2 toolset, which is what this config
        // builds with (it sets no `toolsets.appimage`). If that ever changes,
        // the layout changes with it and the assertions below will say so.
        tools = await getAppImageTools(null, arch);
    } finally {
        if (isOurs) {
            process.env.APPIMAGE_TOOLS_PATH = previous;
        }
    }

    const realRoot = path.dirname(tools.runtime);
    if (!fs.existsSync(path.join(realRoot, path.basename(tools.mksquashfs)))
        && !fs.existsSync(tools.mksquashfs)) {
        fail(`resolved toolset at ${realRoot} has no mksquashfs`);
    }

    const shimRoot = path.join(
        path.dirname(realRoot),
        `${path.basename(realRoot)}${SHIM_SUFFIX}`,
    );
    fs.rmSync(shimRoot, { recursive: true, force: true });
    fs.mkdirSync(shimRoot, { recursive: true });

    // Shim every directory that directly holds an mksquashfs, rather than
    // recomputing app-builder-lib's host-arch -> subdirectory rule here.
    // That rule is theirs to change; "the directory with the binary in it"
    // is a property of the tree we can see.
    let shimmed = 0;
    for (const entry of fs.readdirSync(realRoot, { withFileTypes: true })) {
        const source = path.join(realRoot, entry.name);
        const destination = path.join(shimRoot, entry.name);
        const holdsTool = entry.isDirectory() && fs.existsSync(path.join(source, 'mksquashfs'));
        if (!holdsTool) {
            link(source, destination);
            continue;
        }
        fs.mkdirSync(destination);
        for (const tool of fs.readdirSync(source)) {
            link(path.join(source, tool), path.join(destination, tool === 'mksquashfs' ? 'mksquashfs.real' : tool));
        }
        installWrapper(path.join(destination, 'mksquashfs'));
        shimmed += 1;
    }

    if (shimmed === 0) {
        fail(
            `no mksquashfs found in any subdirectory of ${realRoot}. The AppImage `
                + 'toolset layout changed; re-point this shim before releasing.',
        );
    }

    fs.writeFileSync(path.join(shimRoot, SOURCE_MARKER), `${realRoot}\n`);

    log(`${TAG} deterministic mksquashfs installed for ${shimmed} host arch(es): ${shimRoot}`);
    return shimRoot;
}

/**
 * Point electron-builder at a toolset whose mksquashfs pins the squashfs
 * `mkfs_time` to SOURCE_DATE_EPOCH and whose runtime for the target arch is
 * the pinned static one. Idempotent; safe to call per arch.
 *
 * @param {number} arch app-builder-lib Arch enum value for the target
 * @param {(message: string) => void} [log]
 * @param {object} [source] where the runtimes come from; only tests replace it
 * @param {() => Promise<string>} [source.fetchRuntimes] resolves to the directory holding them
 * @param {Record<string, string>} [source.pins] SHA-256 by arch name
 * @returns {Promise<string>} the shimmed toolset directory
 */
async function prepareDeterministicAppImageToolset(
    arch,
    log = (m) => process.stdout.write(`${m}\n`),
    { fetchRuntimes = fetchStaticRuntimes, pins = STATIC_RUNTIMES.runtimes } = {},
) {
    if (inFlight === null) {
        inFlight = materialize(arch, log).then((shimRoot) => {
            process.env.APPIMAGE_TOOLS_PATH = shimRoot;
            return shimRoot;
        });
    }
    const shimRoot = await inFlight;
    runtimesInFlight ??= fetchRuntimes();
    installStaticRuntime(shimRoot, await runtimesInFlight, arch, pins);
    log(`${TAG} ${archName(arch)} runtime from ${STATIC_RUNTIMES.releaseName} installed`);
    return shimRoot;
}

module.exports = {
    AppImageToolsetError,
    STATIC_RUNTIMES,
    prepareDeterministicAppImageToolset,
};
