// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Whether this build offers camera QR scanning.
//
// This module exists to be REPLACED. The Mac App Store renderer
// (XCHAIN_BUILD_MAS=1) swaps it for `cameraScan.hidden.js` (surface
// `cameraScan`, packages/web/src/surfaces/registry.js), because Apple review
// ruled the camera unneeded there (guideline 2.4.5(i)) and its entitlement is
// not granted. Every other build keeps the camera: the direct-download Mac
// app, iOS, Android, Windows, Linux, the web wallet and the extension.
//
// Scan buttons, the Scan wallet-menu row and the Scan route all read this one
// flag, so no screen carries its own check. Paste and file input stay.
// Keep the export list identical to the twin (a unit test holds both).

export const CAMERA_SCAN_ENABLED = true;
