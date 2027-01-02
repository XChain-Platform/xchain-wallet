// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useMemo, useRef, useState } from 'react';
import { uploadMatchesKey } from '../../flows/multipartPanelProps.js';
import { useResumeFilePick } from './useResumeFilePick.js';
import { useRunningFileUpload } from './useRunningFileUpload.js';
import { useUnfinishedFileUploads } from './useUnfinishedFileUploads.js';

function matchesRunningUpload(entry, match) {
    return matchesLowerCase(entry?.chainId, match?.chainId)
        && matchesLowerCase(entry?.sourceAddress, match?.sourceAddress)
        && uploadMatchesKey(entry, match);
}

function matchesLowerCase(left, right) {
    return typeof left === 'string'
        && typeof right === 'string'
        && left.toLowerCase() === right.toLowerCase();
}

function visibleUploads(unfinished, uploadById, running, match) {
    if (!running || !match) return unfinished;
    return unfinished.filter(({ id }) => !matchesRunningUpload(uploadById(id), match));
}

function usePanelStart(uploadStart, refresh) {
    const [error, setError] = useState(null);
    const [runningMatch, setRunningMatch] = useState(null);
    const [topUp, setTopUp] = useState(null);
    const callsRef = useRef([]);
    const latestRef = useRef(null);
    const start = useCallback(async (request, match) => {
        setError(null);
        setTopUp(null);
        const token = { match };
        latestRef.current = token;
        callsRef.current.push(token);
        if (callsRef.current.length === 1) setRunningMatch(match);
        try {
            const reply = await uploadStart(request, match);
            if (reply?.topUp && latestRef.current === token) setTopUp({ ...reply.topUp, request, match });
            return reply;
        } catch (cause) {
            if (latestRef.current === token) setError(cause);
            throw cause;
        } finally {
            callsRef.current = callsRef.current.filter((call) => call !== token);
            setRunningMatch(callsRef.current[0]?.match ?? null);
            await refresh();
        }
    }, [refresh, uploadStart]);
    return { error, setError, runningMatch, topUp, start };
}

function usePanelPicker({
    uploadById, chainId, sourceAddress, gated, buildResumeRequest, start, setError,
}) {
    const onResume = useCallback(async (picked) => {
        let built;
        try {
            built = buildResumeRequest(picked);
        } catch (cause) {
            setError(cause);
            return;
        }
        try {
            await start(built.request, built.match);
        } catch {
            return;
        }
    }, [buildResumeRequest, setError, start]);
    return useResumeFilePick({
        uploadById, chainId, sourceAddress, gated, onResume,
    });
}

export function useMultipartUploadPanel({
    messaging,
    walletId,
    chainId,
    sourceAddress,
    gated,
    buildResumeRequest,
    pollMs,
}) {
    const list = useUnfinishedFileUploads({ messaging, walletId });
    const upload = useRunningFileUpload({ messaging, walletId, pollMs });
    const control = usePanelStart(upload.start, list.refresh);
    const picker = usePanelPicker({
        uploadById: list.uploadById, chainId, sourceAddress, gated,
        buildResumeRequest, start: control.start, setError: control.setError,
    });
    // A cost counts only for the wallet, chain and address it was worked out for.
    const shown = control.topUp;
    const topUp = shown && shown.request.walletId === walletId
        && matchesLowerCase(shown.match?.chainId, chainId)
        && matchesLowerCase(shown.match?.sourceAddress, sourceAddress) ? shown : null;
    const onContinue = useCallback((id) => {
        if (upload.running) return;
        if (topUp?.request.resumeId !== id) {
            picker.requestPick(id);
            return;
        }
        // The file is picked already: approve the shown cost, or ask for it again.
        control.start({
            ...topUp.request,
            approvedTopUp: topUp.more,
            approvedCost: topUp.cost,
            approvedPlan: topUp.plan,
        }, topUp.match).catch(() => {});
    }, [control.start, picker.requestPick, topUp, upload.running]);
    const onDiscard = useCallback((id) => {
        list.discard(id).catch(() => {});
    }, [list.discard]);

    const unfinished = useMemo(() => visibleUploads(
        list.unfinished, list.uploadById, upload.running, control.runningMatch,
    ), [list.unfinished, list.uploadById, upload.running, control.runningMatch]);
    const panelProps = {
        totalParts: upload.panel?.totalParts ?? null,
        transactions: upload.panel?.transactions ?? null,
        currentPart: upload.panel?.currentPart ?? null,
        stage: upload.panel?.stage ?? null,
        unfinished,
        // Shown only beside the upload it is for, so it leaves with a discarded one.
        topUp: unfinished.some(({ id }) => id === topUp?.request.resumeId) ? topUp : null,
        onContinue,
        onDiscard,
    };
    const fileInput = {
        ref: picker.inputRef,
        onChange: picker.onInputChange,
        type: 'file',
        hidden: true,
    };
    return {
        panelProps,
        fileInput,
        start: control.start,
        running: upload.running,
        result: upload.result,
        error: control.error,
        resumeReason: picker.reason,
        listError: list.error,
    };
}
