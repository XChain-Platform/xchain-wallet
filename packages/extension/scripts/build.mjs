#!/usr/bin/env node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Release build of the MV3 extension: two Vite builds into one dist/.
//
//   1. everything: popup, side panel, approval page, content script, page
//      provider and a service worker that still shares chunks with the pages.
//   2. the service worker alone, with every import() inlined, written over
//      background.js. Chrome refuses import() on ServiceWorkerGlobalScope, so
//      the worker cannot share the lazily loaded chunks the pages use.
//
// vite.config.js reads XCHAIN_EXTENSION_PASS; unset, it is build 1 (also what
// watch builds and the config tests see).

import { build } from 'vite';

if (process.argv.slice(2).some((arg) => arg === '--help' || arg === '-h')) {
    console.log(`build.mjs - build the Chrome MV3 extension into packages/extension/dist.

Usage:
  node packages/extension/scripts/build.mjs

This is the "build" script of @xchain-wallet/extension (pnpm -C packages/extension
build), so the release workflow, the reproducible build and a local build all
run it. It takes no arguments. It builds everything, then rebuilds the service
worker alone as one self-contained file, and fails if the worker graph holds an
import() call or a specifier a browser cannot resolve.`);
    process.exit(0);
}

delete process.env.XCHAIN_EXTENSION_PASS;
await build();
process.env.XCHAIN_EXTENSION_PASS = 'worker';
await build();
