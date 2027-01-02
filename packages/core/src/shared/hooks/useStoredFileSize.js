// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// useStoredFileSize: how a picked file is stored, for the forms' quote and for
// the red box. Both judge one reading, so they price the same bytes.

import { useEffect, useState } from 'react';
import { storedFileSize } from '../utils/storedFileSize.js';

/**
 * @param {{ size?: number, file?: Blob | null, bytes?: Uint8Array | null } | null} picked  null reads nothing
 * @param {object | null} key  one object per picked file, so an edited name re-reads nothing
 * @returns {{ bytes: number | null } | null}  null while it is read; bytes null when it cannot be known here
 */
export function useStoredFileSize(picked, key) {
    const [state, setState] = useState(/** @type {{ key: object | null, stored: { bytes: number | null } | null }} */ ({ key: null, stored: null }));
    const reads = Boolean(picked && key);
    useEffect(() => {
        if (!reads) return undefined;
        const abort = new AbortController();
        storedFileSize(picked, abort.signal).catch(() => null).then((bytes) => {
            if (!abort.signal.aborted) setState({ key, stored: { bytes } });
        });
        return () => abort.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, reads]);
    return reads && state.key === key ? state.stored : null;
}
