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
import { ActionList, ActionListItem } from '../components/ActionList.jsx';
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
    leftOut: 'screen.LargeMultiSend.transactionState.leftOut',
    stopped: 'actionDetail.stepState.problem',
};

const STATE_CLASSES = {
    confirmed: styles.transactionState_confirmed,
    sent: styles.transactionState_sent,
    maySent: styles.transactionState_notSent,
    notSent: styles.transactionState_notSent,
    refused: styles.transactionState_refused,
    leftOut: styles.transactionState_notSent,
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
    // A send whose coin is gone has to be ended first, unless its last run stopped it.
    endFirst: (progress) => {
        if (progress.state !== 'running') return STOP_NEXT.payUnpaid(progress);
        return progress.left?.unpaid === 0
            ? t('screen.LargeMultiSend.stopNext.end')
            : t('screen.LargeMultiSend.stopNext.endThenPay');
    },
    payUnpaid: ({ left, stopped }) => {
        // Only the page of an ended send does not open again.
        const ended = stopped.kind === 'ended';
        if (!left) return t(ended ? 'screen.LargeMultiSend.stopNext.checkFirst' : 'screen.LargeMultiSend.stopNext.payOthers');
        if (left.unpaid > 0) return t(ended ? 'screen.LargeMultiSend.stopNext.payUnpaid' : 'screen.LargeMultiSend.stopNext.payUnpaidHere');
        return left.unclear > 0 || left.coming > 0 ? null : t('screen.LargeMultiSend.stopNext.nobodyLeft');
    },
};

const STOP_COPY = {
    coinsSpent: [() => t('screen.LargeMultiSend.stopReason.coinsSpent'), STOP_NEXT.mayArrive],
    coinTaken: [() => t('screen.LargeMultiSend.stopReason.coinTaken'), STOP_NEXT.endFirst],
    ended: [() => t('screen.LargeMultiSend.stopReason.ended'), STOP_NEXT.payUnpaid],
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

// The words for people another running send is about to pay. They are not paid yet.
function ComingPayments({ count, leaveOutLabel = null, payLabel = null }) {
    return (
        <p>
            {t('screen.LargeMultiSend.waitingElsewhere', { count })}
            {leaveOutLabel ? ` ${t('screen.LargeMultiSend.leavesOut', { button: leaveOutLabel })}` : null}
            {payLabel ? ` ${t('screen.LargeMultiSend.paysToo', { button: payLabel })}` : null}
        </p>
    );
}

// The words for payments the wallet cannot settle, and for the buttons that
// drop them or make them.
function UnclearPayments({ count, leaveOutLabel = null, payLabel = null, checks = true }) {
    return (
        <p>
            {t('screen.LargeMultiSend.unclearPaid', { count })}
            {checks ? ` ${t('screen.LargeMultiSend.checkExplorer')}` : null}
            {leaveOutLabel ? ` ${t('screen.LargeMultiSend.leavesOut', { button: leaveOutLabel })}` : null}
            {payLabel ? ` ${t('screen.LargeMultiSend.paysToo', { button: payLabel })}` : null}
        </p>
    );
}

function leaveOutLabel({ rest }) {
    return t(rest > 0
        ? 'screen.LargeMultiSend.sendOnlyOthers'
        : 'screen.LargeMultiSend.finishWithoutThem');
}

function payUnclearLabel({ rest }) {
    return t(rest > 0
        ? 'screen.LargeMultiSend.sendUnclear'
        : 'screen.LargeMultiSend.sendOnlyUnclear');
}

// The words for payments that other large sends made, or may have made.
function PaidElsewhereNotice({ progress }) {
    const { paidElsewhere, left } = progress;
    const { paid, coming = 0, rest, canSplit } = paidElsewhere;
    const everyone = paidElsewhere.canPayAgain ? t('screen.LargeMultiSend.payEveryone') : null;
    const unclear = left?.unclear ?? paidElsewhere.unclear;
    const leaveOut = canSplit ? leaveOutLabel(paidElsewhere) : null;
    let next = t('screen.LargeMultiSend.cannotSplit');
    if (canSplit) {
        next = rest > 0 ? t('screen.LargeMultiSend.othersUnpaid', { count: rest }) : null;
        if (rest === 0 && unclear === 0) next = t('screen.LargeMultiSend.nothingElse');
    }
    return (
        <StatusMessage variant="warning" title={t('screen.LargeMultiSend.checkTitle')}>
            {paid > 0 ? (
                <p>
                    {t('screen.LargeMultiSend.alreadyPaid', { count: paid })}
                    {everyone ? ` ${t('screen.LargeMultiSend.paysAgain', { button: everyone })}` : null}
                </p>
            ) : null}
            {coming > 0 ? <ComingPayments count={coming} leaveOutLabel={leaveOut} payLabel={everyone} /> : null}
            {unclear > 0 ? (
                <UnclearPayments
                    count={unclear}
                    leaveOutLabel={leaveOut}
                    payLabel={canSplit ? payUnclearLabel(paidElsewhere) : null}
                />
            ) : null}
            {next ? <p>{next}</p> : null}
        </StatusMessage>
    );
}

const PEOPLE_GROUPS = [
    ['own', <Icon.CheckIcon />, () => t('screen.LargeMultiSend.group.own')],
    ['paid', <Icon.CheckIcon />, () => t('screen.LargeMultiSend.group.paid')],
    ['coming', <Icon.ClockIcon />, () => t('screen.LargeMultiSend.group.coming')],
    ['unclear', <Icon.InfoIcon />, () => t('screen.LargeMultiSend.group.unclear')],
    ['unpaid', <Icon.UsersIcon />, () => t('screen.LargeMultiSend.group.unpaid')],
    ['leftOut', <Icon.MinusIcon />, () => t('screen.LargeMultiSend.group.leftOut')],
];

// Each row opens the people behind one count of the page.
function PeopleGroups({ progress, onPeople }) {
    const counts = { ...progress.left, leftOut: progress.leftOut };
    const groups = PEOPLE_GROUPS.filter(([group]) => counts[group] > 0);
    if (!onPeople || groups.length === 0) return null;
    return (
        <ActionList label={t('screen.LargeMultiSend.peopleList')}>
            {groups.map(([group, icon, title]) => (
                <ActionListItem
                    key={group}
                    icon={icon}
                    title={title()}
                    description={t('screen.LargeMultiSend.group.payments', { count: counts[group] })}
                    onClick={() => onPeople(group)}
                />
            ))}
        </ActionList>
    );
}

function PausedActions({ progress, onResume, onEnd }) {
    const { paidElsewhere, coinTaken, canEnd } = progress;
    const goesOn = !coinTaken && (!paidElsewhere || paidElsewhere.canSplit);
    // With nobody left to pay, finishing already ends the send and frees its coins.
    const endable = canEnd && onEnd && (!goesOn || !paidElsewhere || paidElsewhere.rest > 0);
    const leaveOut = paidElsewhere ? leaveOutLabel(paidElsewhere) : null;
    const payUnclear = paidElsewhere?.unclear > 0 ? payUnclearLabel(paidElsewhere) : null;
    const answer = (choice) => () => onResume({ id: paidElsewhere.id, choice });
    return (
        <div className={styles.jobActions}>
            {!paidElsewhere && !coinTaken ? (
                <Button type="button" icon={<Icon.RefreshIcon />} onClick={() => onResume()}>
                    {t('ui.animatedQrFrames.resume')}
                </Button>
            ) : null}
            {paidElsewhere?.canSplit ? (
                <Button
                    type="button"
                    icon={paidElsewhere.rest > 0 ? <Icon.SendIcon /> : <Icon.CheckIcon />}
                    onClick={answer('leaveOut')}
                >
                    {leaveOut}
                </Button>
            ) : null}
            {paidElsewhere?.canSplit && payUnclear ? (
                <Button type="button" variant="secondary" icon={<Icon.SendIcon />} onClick={answer('sendUnclear')}>
                    {payUnclear}
                </Button>
            ) : null}
            {paidElsewhere?.canPayAgain ? (
                <Button type="button" variant="secondary" icon={<Icon.SendIcon />} onClick={answer('sendAll')}>
                    {t('screen.LargeMultiSend.payEveryone')}
                </Button>
            ) : null}
            {endable ? (
                <Button type="button" variant={goesOn ? 'secondary' : 'primary'} icon={<Icon.BanIcon />} onClick={onEnd}>
                    {t('screen.LargeMultiSend.endConfirm')}
                </Button>
            ) : null}
        </div>
    );
}

function StoppedNotice({ progress }) {
    const { left } = progress;
    const [reason, next] = STOP_COPY[progress.stopped.kind];
    const nextStep = next(progress);
    // Its coin may have been spent by the same list sent from somewhere else, so
    // even people this wallet knows as unpaid have to be checked first.
    const checksEveryone = progress.coinTaken && (left ? left.unpaid > 0 : progress.state === 'running');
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
            {left?.unclear > 0 ? <UnclearPayments count={left.unclear} checks={!checksEveryone} /> : null}
            {left?.coming > 0 ? <ComingPayments count={left.coming} /> : null}
            {checksEveryone ? <p>{t('screen.LargeMultiSend.stopNext.checkFirst')}</p> : null}
            {nextStep ? <p>{nextStep}</p> : null}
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
        if (progress.onlyLeftOut) return null;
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
    job, busy, status, onResume, onEnd, onPeople, onDone, children,
}) {
    const safeJob = job && typeof job === 'object' && !Array.isArray(job) ? job : null;
    if (!safeJob) return null;
    const read = jobProgressView(safeJob);
    const paused = read.state === 'running' && !busy && !safeJob.running;
    // A paused job whose coin is gone reads like the stop its next run would store.
    const progress = paused && read.coinTaken
        ? { ...read, stopped: { batchNumber: read.batchNumber, kind: 'coinTaken', reason: null } }
        : read;
    const halted = Boolean(read.stopped);
    const asks = paused && Boolean(progress.paidElsewhere);
    const message = progress.stopped || asks ? null : progressMessage(progress, paused);
    const leftOut = progress.done && progress.leftOut > 0
        ? t('screen.LargeMultiSend.leftOutCount', { count: progress.leftOut })
        : null;
    const showsPeople = progress.done || asks || Boolean(progress.left);
    let actions = null;
    if (progress.done || halted) {
        actions = (
            <Button type="button" icon={<Icon.CheckIcon />} onClick={onDone}>
                {t('common.done')}
            </Button>
        );
    }
    const resume = paused ? (
        <PausedActions progress={progress} onResume={onResume} onEnd={onEnd} />
    ) : null;
    let notice = status;
    if (progress.stopped) notice = <StoppedNotice progress={progress} />;
    else if (asks) notice = <>{status}<PaidElsewhereNotice progress={progress} /></>;

    return (
        <FormPage
            as="div"
            status={notice}
            actions={actions}
        >
            {progress.done ? null : (
                <StatusMessage variant="warning" role="note" testId="large-send-device-notice">
                    {t('screen.LargeMultiSend.deviceNotice')}
                </StatusMessage>
            )}
            {message || leftOut ? (
                <div className={styles.progress} aria-live="polite">
                    <Icon.SendIcon aria-hidden="true" />
                    {message ? <p>{message}</p> : null}
                    {leftOut ? <p>{leftOut}</p> : null}
                </div>
            ) : null}
            {showsPeople ? <PeopleGroups progress={progress} onPeople={onPeople} /> : null}
            {paused && !progress.stopped ? children : null}
            {resume}
            <TransactionList progress={progress} chainId={safeJob.chainId || ''} />
        </FormPage>
    );
}
