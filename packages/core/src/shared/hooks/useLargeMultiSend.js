// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMessaging } from '../useMessaging.js';
import { withAutoLockHold } from './autoLockGuard.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';
import { checkActivityFirst } from '../alertCopy.js';
import { jobProgressView } from '../../flows/largeMultiSend/jobProgressView.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/largeMultiSend.js';

export function useLargeMultiSend(walletId, { intervalMs = 2000 } = {}) {
    const { messaging } = useMessaging();
    const [unfinished, setUnfinished] = useState([]);
    const [job, setJobState] = useState(null);
    const [busy, setBusy] = useState(false);
    const [resuming, setResuming] = useState(false);
    const [starting, setStarting] = useState(null);
    const [error, setError] = useState(null);
    const [statusError, setStatusError] = useState(null);
    const aliveRef = useRef(false);
    const busyRef = useRef(false);
    const operationRef = useRef(0);
    const viewRef = useRef(0);
    const jobRef = useRef(null);
    // Follow the job while its start or resume request stays open, which lasts the whole run.
    const following = resuming || starting !== null;

    const setJob = useCallback((nextJob) => {
        jobRef.current = nextJob;
        setJobState(nextJob);
    }, []);

    const begin = useCallback(() => {
        if (busyRef.current) return null;
        busyRef.current = true;
        const operation = operationRef.current + 1;
        operationRef.current = operation;
        viewRef.current += 1;
        setBusy(true);
        setError(null);
        setStatusError(null);
        return operation;
    }, []);

    const finish = useCallback((operation) => {
        if (!aliveRef.current || operationRef.current !== operation) return;
        busyRef.current = false;
        setBusy(false);
    }, []);

    const current = useCallback(
        (operation) => aliveRef.current && operationRef.current === operation,
        [],
    );

    const reload = useCallback(async () => {
        const operation = begin();
        if (operation === null) return null;
        try {
            const response = await messaging.largeMultiSendList({ walletId });
            if (!current(operation)) return null;
            const jobs = Array.isArray(response?.jobs) ? response.jobs : [];
            setUnfinished(jobs);
            return jobs;
        } catch (cause) {
            if (current(operation)) setError(cause);
            return null;
        } finally {
            finish(operation);
        }
    }, [begin, current, finish, messaging, walletId]);

    // Take the job id from the estimate, so the job can be followed before the start answers.
    const start = useCallback(async ({ chainId, from, rows, feeRate, jobId: plannedJobId }) => {
        const operation = begin();
        if (operation === null) return null;
        setJob(null);
        setStarting(plannedJobId ? { jobId: plannedJobId, chainId } : null);
        try {
            const started = await withAutoLockHold(() => messaging.largeMultiSendStart({
                walletId,
                chainId,
                from,
                rows,
                feeRate,
            }));
            const jobId = started?.jobId;
            const status = await messaging.largeMultiSendStatus({ walletId, jobId });
            if (!current(operation)) return null;
            setJob({ jobId, ...status, chainId });
            return jobId;
        } catch (cause) {
            // Point to the unfinished job once any of its batch transactions may be out.
            const jobs = await messaging.largeMultiSendList({ walletId }).then((response) => response?.jobs, () => [jobRef.current]);
            const sent = jobs?.find((entry) => entry?.jobId === plannedJobId && entry?.batches?.some((batch) => batch.txids?.length > 0));
            const { batchNumber, batchCount } = jobProgressView(sent ?? {});
            if (current(operation)) {
                setJob(null);
                setError(sent ? `${checkActivityFirst()} ${t('screen.LargeMultiSend.resumeMessage', { batch: batchNumber.toLocaleString(), count: batchCount.toLocaleString() })}` : cause);
            }
            return null;
        } finally {
            setStarting(null);
            finish(operation);
        }
    }, [begin, current, finish, messaging, setJob, walletId]);

    const open = useCallback(async (jobId, chainId) => {
        const operation = begin();
        if (operation === null) return null;
        try {
            const status = await messaging.largeMultiSendStatus({ walletId, jobId });
            if (!current(operation)) return null;
            const listed = unfinished.find((entry) => entry?.jobId === jobId);
            const resumedChainId = chainId || listed?.chainId;
            setJob({
                jobId,
                ...status,
                ...(resumedChainId ? { chainId: resumedChainId } : {}),
            });
            return jobId;
        } catch (cause) {
            if (current(operation)) setError(cause);
            return null;
        } finally {
            finish(operation);
        }
    }, [begin, current, finish, messaging, setJob, unfinished, walletId]);

    // Pass a rate only for a stored job that has none, and an answer only when the
    // status asked about payments other jobs made.
    const resume = useCallback(async (feeRate, answer) => {
        const operation = begin();
        if (operation === null) return null;
        setResuming(true);
        const jobId = jobRef.current?.jobId;
        try {
            const answered = await withAutoLockHold(() => messaging.largeMultiSendResume({
                walletId, jobId, ...(Number(feeRate) > 0 ? { feeRate: Number(feeRate) } : {}),
                ...(answer ? { answer } : {}),
            }));
            const status = await messaging.largeMultiSendStatus({ walletId, jobId });
            const response = await messaging.largeMultiSendList({ walletId });
            if (!current(operation)) return null;
            const chainId = jobRef.current?.chainId;
            setJob({ jobId, ...status, ...(chainId ? { chainId } : {}) });
            setUnfinished(Array.isArray(response?.jobs) ? response.jobs : []);
            if (answered?.held === 'ended') setError(t('screen.LargeMultiSend.stopReason.ended'));
            if (answered?.held === 'setupLost') setError(t('screen.LargeMultiSend.stopReason.fundingMissing'));
            return jobId;
        } catch (cause) {
            if (current(operation)) setError(cause);
            return null;
        } finally {
            setResuming(false);
            finish(operation);
        }
    }, [begin, current, finish, messaging, setJob, walletId]);

    const end = useCallback(async () => {
        const operation = begin();
        if (operation === null) return null;
        const jobId = jobRef.current?.jobId;
        try {
            await messaging.largeMultiSendEnd({ walletId, jobId });
            const status = await messaging.largeMultiSendStatus({ walletId, jobId });
            const response = await messaging.largeMultiSendList({ walletId });
            if (!current(operation)) return null;
            const chainId = jobRef.current?.chainId;
            setJob({ jobId, ...status, ...(chainId ? { chainId } : {}) });
            setUnfinished(Array.isArray(response?.jobs) ? response.jobs : []);
            return jobId;
        } catch (cause) {
            if (current(operation)) setError(cause);
            return null;
        } finally {
            finish(operation);
        }
    }, [begin, current, finish, messaging, setJob, walletId]);

    // Read who is behind the counts of the job on the page, only when asked for.
    const people = useCallback(async () => {
        const jobId = jobRef.current?.jobId;
        const view = viewRef.current;
        const shown = () => aliveRef.current && viewRef.current === view;
        try {
            const status = await messaging.largeMultiSendStatus({ walletId, jobId, people: true });
            return shown() ? status?.people ?? null : null;
        } catch (cause) {
            if (shown()) setError(cause);
            return null;
        }
    }, [messaging, walletId]);

    useEffect(() => {
        aliveRef.current = true;
        setJob(null);
        setUnfinished([]);
        reload();
        return () => {
            aliveRef.current = false;
            operationRef.current += 1;
            viewRef.current += 1;
            busyRef.current = false;
        };
    }, [messaging, reload, setJob, walletId]);

    // A job that is over can still learn who was paid: a send that is running may
    // stop, and the network may show a payment that was unclear.
    const changes = job?.state === 'running' || job?.left?.coming > 0 || job?.left?.unclear > 0;

    // Ask the host to read whether the coins of a paused job are still there and
    // who was paid. The answer comes back with every later status, so the poll
    // below shows it.
    const checkedJobId = !busy && changes && job.running === false ? job.jobId : null;
    useEffect(() => {
        if (!checkedJobId) return;
        Promise.resolve(messaging.largeMultiSendStatus({ walletId, jobId: checkedJobId, check: true })).catch(() => {});
    }, [messaging, checkedJobId, walletId]);

    // Pick up the job being started once the host lists it as running.
    useEffect(() => {
        if (!starting || job) return undefined;
        let cancelled = false;
        let pending = false;
        const find = async () => {
            if (cancelled || pending) return;
            pending = true;
            try {
                const response = await messaging.largeMultiSendList({ walletId });
                const jobs = Array.isArray(response?.jobs) ? response.jobs : [];
                const listed = jobs.find((entry) => entry?.jobId === starting.jobId);
                if (!cancelled && aliveRef.current && listed?.state === 'running') {
                    setJob({ ...listed, chainId: starting.chainId });
                }
            } catch { /* leave any failure to the open start request */ } finally {
                pending = false;
            }
        };
        const stopFind = startVisibleInterval(find, intervalMs);
        return () => {
            cancelled = true;
            stopFind();
        };
    }, [intervalMs, job, messaging, setJob, starting, walletId]);

    useEffect(() => {
        if (!changes || (busy && !following)) return undefined;
        const jobId = job.jobId;
        const view = viewRef.current;
        let cancelled = false;
        let pending = false;
        const poll = async () => {
            if (cancelled || pending || (busyRef.current && !following)) return;
            pending = true;
            try {
                const status = await messaging.largeMultiSendStatus({ walletId, jobId });
                if (!cancelled && aliveRef.current && viewRef.current === view) {
                    const chainId = jobRef.current?.chainId;
                    setJob({ jobId, ...status, ...(chainId ? { chainId } : {}) });
                    setUnfinished((jobs) => jobs.map((entry) => (
                        entry?.jobId === jobId ? { ...entry, ...status } : entry
                    )));
                    setStatusError(null);
                }
            } catch (cause) {
                if (!cancelled && aliveRef.current && viewRef.current === view) {
                    setStatusError(cause);
                }
            } finally {
                pending = false;
            }
        };
        const stopPoll = startVisibleInterval(poll, intervalMs);
        return () => {
            cancelled = true;
            stopPoll();
        };
    }, [busy, changes, following, intervalMs, job, messaging, setJob, walletId]);

    return { unfinished, job, busy, error: error || statusError, start, open, resume, end, people, reload };
}
