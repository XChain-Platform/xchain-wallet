// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Pass-through stand-ins for the pre-signing build guards, for flow suites
// whose encoder stubs return placeholder PSBT strings the SDK cannot decode.
// The guards themselves are covered by the tests beside this file.

const pass = () => {};

export function ownSpendStub() {
    return {
        decodeBuild: () => ({ inputs: [], outputs: [] }),
        assertSpendsOnlyOutpoint: pass,
        assertOutputsAccounted: pass,
        assertSpendBound: pass,
        assertSelfFundingBuild: pass,
    };
}

export function multipartPieceStub() {
    return {
        assertEnvelopeRevealBuild: pass,
        assertPieceCommitBuild: pass,
        assertStandardRevealBuild: pass,
    };
}
