// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
    Button,
    FormPage,
    Icon,
    ListRow,
    SectionHeader,
    StatusMessage,
} from '@xchain-wallet/core/ui';
import { jobProgressView } from '../../flows/largeMultiSend/jobProgressView.js';
import { t } from '../../i18n/index.js';
import { explorerPageUrl } from '../utils/explorerLinks.js';
import styles from './LargeMultiSend.module.css';
import '../../i18n/locales/en/actionDetail.js';
import '../../i18n/locales/en/batch.js';
import '../../i18n/locales/en/common.js';
import '../../i18n/locales/en/firstPaint.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/multisig.js';
import '../../i18n/locales/en/screens/largeMultiSend.js';
import '../../i18n/locales/en/ui.js';

const countFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

function formatCount(value) {
    return countFormatter.format(value);
}

function transactionName(transaction, batchCount) {
    let name;
    if (transaction.kind === 'prepare') {
        name = t('screen.LargeMultiSend.transaction.prepare');
    } else if (batchCount > 1) {
        name = t('screen.LargeMultiSend.transaction.sendGroup', {
            group: formatCount(transaction.batchNumber),
        });
    } else if (transaction.people === null) {
        name = t('send.title');
    } else {
        name = t('screen.LargeMultiSend.transaction.sendPeople', {
            people: transaction.people,
        });
    }
    return transaction.transactionCount > 1 ? t('screen.LargeMultiSend.transaction.part', {
        name,
        transaction: formatCount(transaction.transactionNumber),
        count: formatCount(transaction.transactionCount),
    }) : name;
}

const STATE_KEYS = {
    confirmed: 'history.status.confirmed',
    sent: 'multisig.sessions.pillSent',
    maySent: 'screen.LargeMultiSend.transactionState.maySent',
    notSent: 'screen.LargeMultiSend.transactionState.notSent',
    refused: 'screen.LargeMultiSend.transactionState.refused',
    stopped: 'actionDetail.stepState.problem',
};

const STATE_CLASSES = {
    confirmed: styles.transactionState_confirmed,
    sent: styles.transactionState_sent,
    maySent: styles.transactionState_notSent,
    notSent: styles.transactionState_notSent,
    refused: styles.transactionState_refused,
    stopped: styles.transactionState_stopped,
};

function StatePill({ state }) {
    return (
        <span className={`${styles.transactionState} ${STATE_CLASSES[state] || ''}`}>
            {t(STATE_KEYS[state])}
        </span>
    );
}

function TransactionRow({ transaction, batchCount, chainId }) {
    const name = transactionName(transaction, batchCount);
    const state = t(STATE_KEYS[transaction.state]);
    const href = transaction.txid && explorerPageUrl({
        chainId,
        kind: 'transaction',
        value: transaction.txid,
    });
    return (
        <ListRow
            className={styles.transactionRow}
            title={<span className={styles.transactionName}>{name}</span>}
            trailing={<StatePill state={transaction.state} />}
            chevron={Boolean(href)}
            {...(href ? {
                href,
                target: '_blank',
                rel: 'noopener noreferrer',
                'aria-label': t('screen.LargeMultiSend.transaction.open', { name, state }),
            } : {})}
        />
    );
}

function TransactionList({ progress, chainId }) {
    if (progress.transactions.length === 0) return null;
    return (
        <section className={styles.section} aria-labelledby="large-send-transactions">
            <SectionHeader id="large-send-transactions" title={t('batch.transactionsLabel')} />
            <ul className={styles.transactions}>
                {progress.transactions.map((transaction) => (
                    <li key={transaction.key}>
                        <TransactionRow
                            transaction={transaction}
                            batchCount={progress.batchCount}
                            chainId={chainId}
                        />
                    </li>
                ))}
            </ul>
        </section>
    );
}

const STOP_NEXT = {
    mayArrive: () => t('screen.LargeMultiSend.stopNext.mayArrive'),
    mayBePaid: () => t('screen.LargeMultiSend.stopNext.mayBePaid'),
    payOthers: () => t('screen.LargeMultiSend.stopNext.payOthers'),
};

const STOP_COPY = {
    coinsSpent: [() => t('screen.LargeMultiSend.stopReason.coinsSpent'), STOP_NEXT.mayArrive],
    fundingMissing: [() => t('screen.LargeMultiSend.stopReason.fundingMissing'), STOP_NEXT.mayArrive],
    dropped: [() => t('screen.LargeMultiSend.stopReason.dropped'), STOP_NEXT.mayArrive],
    unchecked: [() => t('screen.LargeMultiSend.stopReason.unchecked'), STOP_NEXT.mayArrive],
    notSigned: [() => t('screen.LargeMultiSend.stopReason.notSigned'), STOP_NEXT.payOthers],
    refused: [() => t('screen.LargeMultiSend.stopReason.refused'), STOP_NEXT.payOthers],
    partlyRefused: [() => t('screen.LargeMultiSend.stopReason.partlyRefused'), STOP_NEXT.payOthers],
    unconfirmed: [() => t('screen.LargeMultiSend.stopReason.unconfirmed'), STOP_NEXT.mayBePaid],
    delayed: [() => t('screen.LargeMultiSend.stopReason.delayed'), STOP_NEXT.mayBePaid],
    noReason: [() => t('screen.LargeMultiSend.noStoppedReason'), STOP_NEXT.mayArrive],
    unknownStopped: [() => t('screen.LargeMultiSend.stopReason.unknown'), STOP_NEXT.mayArrive],
    unknownFailed: [() => t('screen.LargeMultiSend.stopReason.unknown'), STOP_NEXT.mayBePaid],
    unknownHeld: [() => t('screen.LargeMultiSend.stopReason.unknown'), STOP_NEXT.mayBePaid],
};

function stoppedTransactionName(progress) {
    if (progress.batchCount === 0) return t('screen.LargeMultiSend.title');
    const transaction = progress.transactions.find(({ state }) => state === 'refused' || state === 'stopped')
        ?? progress.transactions.find((entry) => entry.kind === 'send'
            && entry.batchNumber === progress.stopped.batchNumber);
    return transaction
        ? transactionName(transaction, progress.batchCount)
        : t('screen.LargeMultiSend.transaction.sendGroup', {
            group: formatCount(progress.stopped.batchNumber),
        });
}

function StoppedNotice({ progress }) {
    const [reason, next] = STOP_COPY[progress.stopped.kind];
    return (
        <StatusMessage
            variant="error"
            title={t('screen.LargeMultiSend.stoppedTitle')}
            details={progress.stopped.reason}
        >
            <p>
                {t('screen.LargeMultiSend.stoppedMessage', {
                    transaction: stoppedTransactionName(progress),
                    reason: reason(),
                })}
            </p>
            <p>{next()}</p>
        </StatusMessage>
    );
}

/** The words for a job that only needs its payments checked. */
export function checkMessage({ payments }, paused) {
    if (paused) {
        return t(payments === null
            ? 'screen.LargeMultiSend.pausedCheck.unknown'
            : 'screen.LargeMultiSend.pausedCheck', {
            people: payments,
        });
    }
    return t(payments === null
        ? 'screen.LargeMultiSend.waitingForRecords.unknown'
        : 'screen.LargeMultiSend.waitingForRecords', {
        people: payments,
    });
}

function progressMessage(progress, paused) {
    if (progress.done) {
        return t(progress.payments === null
            ? 'screen.LargeMultiSend.recorded.unknown'
            : 'screen.LargeMultiSend.recorded', {
            people: progress.payments,
        });
    }
    if (progress.onlyChecks) return checkMessage(progress, paused);
    if (paused) {
        return t(progress.hasGroupNumbers
            ? 'screen.LargeMultiSend.pausedGroup'
            : 'screen.LargeMultiSend.pausedUnknown', {
            group: formatCount(progress.batchNumber),
            count: formatCount(progress.batchCount),
        });
    }
    return t('screen.LargeMultiSend.sendingGroup', {
        group: formatCount(progress.batchNumber),
        count: formatCount(progress.batchCount),
    });
}

export function LargeMultiSendJobPanel({
    job, busy, status, onResume, onDone, children,
}) {
    const safeJob = job && typeof job === 'object' && !Array.isArray(job) ? job : null;
    if (!safeJob) return null;
    const progress = jobProgressView(safeJob);
    const halted = Boolean(progress.stopped);
    const paused = progress.state === 'running' && !busy && !safeJob.running;
    const message = halted ? null : progressMessage(progress, paused);
    let actions = null;
    if (progress.done || halted) {
        actions = (
            <Button type="button" icon={<Icon.CheckIcon />} onClick={onDone}>
                {t('common.done')}
            </Button>
        );
    }
    const resume = paused ? (
        <div className={styles.jobActions}>
            <Button type="button" icon={<Icon.RefreshIcon />} onClick={onResume}>
                {t('ui.animatedQrFrames.resume')}
            </Button>
        </div>
    ) : null;

    return (
        <FormPage
            as="div"
            status={halted ? <StoppedNotice progress={progress} /> : status}
            actions={actions}
        >
            {message ? (
                <div className={styles.progress} aria-live="polite">
                    <Icon.SendIcon aria-hidden="true" />
                    <p>{message}</p>
                </div>
            ) : null}
            {paused ? children : null}
            {resume}
            <TransactionList progress={progress} chainId={safeJob.chainId || ''} />
        </FormPage>
    );
}
