// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { memoizeRetryablePromise } from './retryablePromise.js';
import { loadHostBridge, sendMessage } from './messagingTransport.js';
import * as bettingMessaging from './bettingMessaging.js';

export { sendMessage };
export const supportsNotificationSoundPlayback = true;

export async function getSessionStatus() {
    const { getSessionStatus: getStatus } = await loadHostBridge();
    return getStatus();
}

export async function unlockWallet(password, opts) {
    const bip39Passphrase = typeof opts?.bip39Passphrase === 'string' && opts.bip39Passphrase.length > 0
        ? opts.bip39Passphrase
        : undefined;
    const { unlockWalletLocal } = await loadHostBridge();
    return unlockWalletLocal(bip39Passphrase ? { password, bip39Passphrase } : { password });
}

export async function lockWallet() {
    const { lockWalletLocal } = await loadHostBridge();
    return lockWalletLocal();
}

export async function lockedAutopayStatus() {
    const { getLockedAutopayStatus } = await loadHostBridge();
    return getLockedAutopayStatus();
}

export async function stopLockedAutopay() {
    const { stopLockedAutopay: stop } = await loadHostBridge();
    return stop();
}

export function listWallets() {
    return sendMessage('wallet.list');
}

export function listAccounts(walletId) {
    return sendMessage('account.list', { walletId });
}

const loadCompleteClient = memoizeRetryablePromise(() => import('./messaging.js'));
const deferredMethods = new Map();

// Kept in parity with messaging.js by startupMessagingFacade.test.js. The
// allow-list prevents capability checks from turning absent web methods, or
// Promise's special `then` property, into functions that load the full client.
const COMPLETE_MESSAGING_EXPORT_NAMES = `
activateChainRequest addCustomChain addHardwareWallet addImportedWallet addressDiscoveryDismiss addressDiscoveryStatus addressPreferencesAction addressPreferencesActionHw addressUsage advancedAction advancedActionHw aggregateMultisigSession airdropAction airdropActionHw
blockOrigin broadcastAction broadcastActionHw broadcastQueuedRequest broadcastSignedTxRequest broadcastWatcherBundleRequest buildActionPsbtRequest buildBatchCommand buildCoinpayPsbtRequest buildControllerBindParams buildGatedPublishPsbtRequest buildSendPsbtRequest
callbackAction callbackActionHw cancelMultisigSigningSession cancelOrder cancelOrderHw capturePassphrase castBallotAction castBallotActionHw changePassword checkContractCodeSize checkDeployParts checkInputLiveness checkReachabilityRequest clearBlocklistAuditLog clearLockedSendOutcomes clearPendingAirdrop clearPendingDeploy clearPriceAlert clearVoteDelegationAction clearVoteDelegationActionHw clearWatchlistEntry coinpayAction coinpayActionHw collectAction collectActionHw composeForConfirm composeGatedPublishForConfirm composeMessageForConfirm composeVoteForConfirm contractStakeAction contractStakeActionHw contributeMultisigNonce contributeMultisigSignature copyGatedKeysToWallet cpfpTx createAccount createHardwareWallet createList createListHw createMultisigConfig createPollAction createPollActionHw createWallet
delegateAction delegateActionHw delegateVoteAction delegateVoteActionHw deleteAddress deleteConnectedSite deleteContact deployAction deployActionHw deployChunked deployChunkedHw depositAction depositActionHw destroyAssetHw destroyToken discardPendingFileUpload discardQueuedRequest discoverAddresses dismissFailedPendingTx dispenserAction dispenserActionHw dividendAction dividendActionHw dryRunRestoreRequest
editOrder editOrderHw enqueueBroadcastRequest estimateFee executeAction executeActionHw exportBackupFile exportPrivateKey fileAction fileActionHw fileMultipart finalizeMultisigSigningSession findContactByAddress focusCoSignRequest
gatedContentScan gatedPublishAction gatedPublishActionHw gatedSendReadiness generateDispenserAddress generateReceiveAddress getActionByIndex getActionByTxid getActionFields getActionFormats getActiveAddresses getAddressBalances getAddressHistory getAddressMempool getAddressPreferences getAddressUtxos getAddressesByChain getAddressesByWallet getAirdropRecipients getAutopayExposure getAutopayStatus getBroadcastsForAddress getCapabilityThresholds getChainRegistryStatus getChainTipBlockTime getCoSignerAccount getCoSignerAccountBalances getCoinpayMatchSides getCoinpayObligationsForAddress getCoinpaysForAddress getContractBalance getContractByActionIndex getContractExportedMeta getContractManifest getContractStakesForAddress getContractState getContractUnstakesForAddress getContractsBrowseAll getContractsForAddress getContractsForSource getControllerActionClasses getDelegationsForAddress getDepositsForAddress getDiagnosticDump getDispenserByActionIndex getDispenserLifecycle getDispensersForAddress getDispensersForSource getDispensersForToken getDispenses getDividendRecipients getEscrowedTokens getExecutionsForContract getFeeSchedule getGenesisForToken getHistoryForToken getHoldersForToken getIndexerWatermark getLinksForAddress getListByActionIndex getListsForSource getMarket getMarketHistory getMarketOrders getMarkets getMessagingInbox getMessagingInboxSweep getMintedAmountForAddress getMultisigCosignerInfo getMultisigReceiveAddress getMultisigSigningSession getNativeHistoryBatch getNativePricesRequest getNewestAddress getOrderCancelsForAddress getOrderDetail getOrderLifecycle getOrderbook getOrdersForAddress getOrdersForToken getOwnedTokens getPendingTxsForAddress getProjectForToken getRecipientPubkey getRewardClaimsForAddress getRewardsForAddress getSessionStatus getSettings getSharedLists getSignThrottleStatus getSignerStatus getSlashEventsForAddress getStakesForAddress getSubassetsForToken getSupplyHistory getSupportedAddressTypes getSwapCancelsForAddress getSwapDetail getSwapLifecycle getSwapsForAddress getSwapsForToken getTokenInfo getValidatorsForChain getWalletBalances getWalletHistoryBatch getWithdrawalsForAddress governancePoll governancePollResults governancePolls governanceVoteDelegations governanceVotes
hardwareBalances importBackupFresh importBackupPointerRequest importBackupRequest importMnemonic importMultisigSigningRequest importWifRequest isListRemoveByAddressIdActive isListTickCoinActive issueToken issueTokenHw labelSyncDismissRequest labelSyncRestoreResult labelSyncStatusRequest largeMultiSendEnd largeMultiSendEstimate largeMultiSendList largeMultiSendResume largeMultiSendStart largeMultiSendStatus linkAction linkActionHw listAccounts listActions listAlertInbox listAnyCoinItems listAutopayOrders listBlockedOrigins listBlocklistAuditLog listCoSignRequests listCoSignerAccounts listConnectedSites listContacts listContractTemplates listCustomChains listGatedContent listGatedKeys listLockedSendOutcomes listMultisigReceiveAddresses listMultisigSigningSessions listPendingAirdropsForWallet listPendingDeploys listPendingFileUploads listPriceAlertsForWallet listQueuedBroadcasts listSigners listWallets listWatchlistForWallet lockWallet lockedAutopayStatus
markAlertRead markAllAlertsRead messageAction messageActionHw mintAssetHw mintToken oracleConsumers oracleFeeds oraclePriceAction oraclePriceActionHw orderAction orderActionHw pairPartnerRequest pairingPayloadRequest parsePsbtRequest planDeploy preflight prepareLabelsRequest provisionCoSignerAccount publishLabelsRequest quoteMaxSendable quoteProtocolFee
rearmPriceAlert recoveryStatus refreshChainRegistry refuseCoSignRequest registerSigner releaseEncoderInputs releaseReservation removeCustomChain removeWallet renameAccount renameWallet replaceCustomChain replaceTx requoteNativeFee reserve resetPasswordWithPhrase resolveAutopayIndexes resolveCoSignerTokenIds restoreAddress restoreConnectedSite restoreLabelsRequest revealMnemonicRequest revokeDelegationAction revokeDelegationActionHw
saveContact saveContacts savePendingAirdrop savePriceAlert saveWatchlistEntry scaffoldContract searchTokens sendAssetHw sendHandshake sendHandshakeHw sendHoldCancel sendMessage sendToken setActiveAddress setActiveNetwork setActiveWallet setAddressHidden setAddressLabel setAutopayEnabled signMessageRequest signMultisigLocally signPsbtUserInitiated signPsbtUserInitiatedHw signWatcherBundleRequest signerReady sleepAction sleepActionHw sleepState stakeAction stakeActionHw startMultisigSend startMultisigSigningSession stopLockedAutopay suggestContractGasLimit supportsNotificationSoundPlayback swapAction swapActionHw sweepPreview sweepToken sweepTokenHw
tokenHolderSummary unblockOrigin unlockGatedContent unlockWallet unpairPartnerRequest unregisterSigner unstakeAction unstakeActionHw updateCoSignerAccount updatePendingAirdrop updateSettings validateAction validateContractCode verifyAction verifyBackupForRestore verifyBalance verifyMessageRequest verifyReceiveAddress verifyVaultPassword withdrawAction withdrawActionHw
`.trim().split(/\s+/)
    // The betting surface's methods, read from their own module so a build
    // that swaps in its empty twin lists none of them.
    .concat(Object.keys(bettingMessaging));
const COMPLETE_MESSAGING_EXPORTS = new Set(COMPLETE_MESSAGING_EXPORT_NAMES);

function deferredMethod(property) {
    if (!deferredMethods.has(property)) {
        deferredMethods.set(property, (...args) => (
            loadCompleteClient().then((client) => client[property](...args))
        ));
    }
    return deferredMethods.get(property);
}

// Later routes still receive the complete shell API synchronously. Each real
// method preserves its normal promise result while the complete wrapper table
// stays outside the entry's static import graph.
export function createMessagingFacade(startupClient) {
    // Copy the eager bindings onto an ordinary object so callers and test
    // shells retain the same property semantics as the pre-split client.
    const eagerClient = { ...startupClient };
    return new Proxy(eagerClient, {
        get(target, property) {
            if (typeof property !== 'string' || !COMPLETE_MESSAGING_EXPORTS.has(property)) return undefined;
            if (Object.prototype.hasOwnProperty.call(target, property)) return target[property];
            return deferredMethod(property);
        },
        has(_target, property) {
            return typeof property === 'string' && COMPLETE_MESSAGING_EXPORTS.has(property);
        },
        ownKeys() {
            return COMPLETE_MESSAGING_EXPORT_NAMES;
        },
        getOwnPropertyDescriptor(target, property) {
            if (!COMPLETE_MESSAGING_EXPORTS.has(property)) return undefined;
            return Object.getOwnPropertyDescriptor(target, property)
                || { configurable: true, enumerable: true };
        },
    });
}
