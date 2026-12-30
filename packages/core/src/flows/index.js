// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Exported for the shells' background hosts, which resolve the same
// "which address type does this wallet use" question the flows do.
export {
    defaultAddressTypeForFormat,
    defaultAddressTypeForWallet,
} from './_defaultAddressType.js';
export { defaultAddressTypeForAccount } from './_addressIndexSpace.js';
// Same reason: `addresses.byChain` in the extension's background host is
// the query AddressList actually reads, so it needs the imported-WIF rule
// as much as any flow does. Exporting it here is what keeps that host from
// growing a sixth private copy of the rule.
export {
    addressBelongsToWallet,
    importedAddressIdsFor,
    importedAddressIdsForStrict,
    importedAddressIdsOfWallet,
} from './_importedAddressIds.js';
export { createWallet } from './createWallet.js';
export { createAccount, LegacySingleAccountError } from './createAccount.js';
export { activateChain } from './activateChain.js';
// A seedless wallet whose keys live on a Trezor or Ledger.
export {
    addHardwareWallet,
    isHardwareWallet,
    hardwareNetworkSupport,
    refuseHardwareWallet,
    HARDWARE_NETWORK_SUPPORT,
    HardwareWalletHasNoSeedError,
    HardwareWalletAlreadyLinkedError,
} from './hardwareWallet.js';
export { fundBtcFromMiner } from './regtestFaucet.js';
export { renameWallet } from './renameWallet.js';
export { renameAccount } from './renameAccount.js';
export {
    unlockWallet,
    unlockWalletRecord,
    withUnlocked,
    withUnlockedRecord,
    WalletNotFoundError,
    PassphraseRequiredError,
    PassphraseMismatchError,
} from './unlockWallet.js';
export {
    importMnemonic,
    normalizeMnemonic,
    detectMnemonicFormat,
    InvalidMnemonicError,
    UnknownMnemonicFormatError,
} from './importMnemonic.js';
export { submitAction } from './submitAction.js';
export { sendToken, normalizeSource } from './sendToken.js';
export { buildSendPsbt } from './buildSendPsbt.js';
export {
    MultiSendUnsupportedError,
    normalizeSendLegs,
    buildSendParams,
    assertMultiSendSupported,
    assertNoGatedLegs,
    unsafeNumericAmount,
    summarizeSendLegs,
    totalsByTick,
} from './sendLegs.js';
export {
    NativeAmountPrecisionError,
    assertNativeAmountPrecision,
    nativePaymentOutput,
    nativeSendOutput,
    isBareNativePayment,
    withNativePaymentOutput,
    hasNativePaymentOutput,
} from './nativePayment.js';
export { composeActionForConfirm } from './composeActionForConfirm.js';
export { createReservationLedger } from './reservationLedger.js';
export { buildActionPsbt } from './buildActionPsbt.js';
// §20.5: watcher + signer auto-pairing over a shared seed.
export {
    PARTNER_PAIRING_VERSION,
    PARTNER_PAIRING_KIND,
    PARTNER_PAIRING_PREFIX,
    PAIRABLE_WALLET_MODES,
    PartnerPairingError,
    partnerModeFor,
    describePairingLane,
    accountPathOf,
    pairingKeyId,
    keySetIdOf,
    collectPairingKeys,
    buildPairingPayload,
    validatePairingPayload,
    encodePairingPayload,
    parsePairingPayload,
    verifyPartnerPairing,
    toPartnerPairingRecord,
    pairPartner,
    partnerPairingOf,
    isPartnerPaired,
    partnerPairingSourceKeys,
} from './pairPartner.js';
export { sweepToken } from './sweepToken.js';
export { sweepPreview } from './sweepPreview.js';
export { escrowedTokens } from './escrowedTokens.js';
export { quoteMaxSendable, insufficientFundsQuote } from './maxSendable.js';
export { issueToken } from './issueToken.js';
export { mintToken } from './mintToken.js';
export { destroyToken } from './destroyToken.js';
export { callbackAction } from './callbackAction.js';
export { tokenHolderSummary, mulFloorDecimal, addDecimal } from './tokenHolders.js';
export { sleepAction } from './sleepAction.js';
export { sleepStateFor, interpretSleep } from './sleepQueries.js';
export { broadcastAction } from './broadcastAction.js';
export {
    buildBatchCommand,
    validateBatchConstraints,
    batchEntryWeight,
    batchQueueWeight,
    BATCH_FORBIDDEN_ACTIONS,
    BATCH_SINGLETON_ACTIONS,
    BATCH_WEIGHT_BUDGET,
    BATCH_MAX_COMMANDS,
} from './batchCommand.js';
export { oraclePriceAction } from './oraclePriceAction.js';
export {
    addressPreferencesAction,
    currentAddressPreferences,
    feePreferenceLabel,
    requireMemoLabel,
    dispenserPreferenceLabel,
    DEFAULT_PREFERENCES,
    VALID_FEE_PREFERENCE,
    VALID_REQUIRE_MEMO,
    VALID_DISPENSER_PREFERENCE,
} from './addressPreferences.js';
export {
    myOracleFeeds,
    oracleConsumers,
    toQuote,
    pairKey,
    quoteDeviationPct,
    activationCountdownText,
    ORACLE_ACTIVATION_DELAY_S,
} from './oracleQueries.js';
export { dispenserAction } from './dispenserAction.js';
export { orderAction, cancelOrder, editOrder } from './orderAction.js';
export {
    isNativeGiveOrder,
    recordAutopayConsent,
    listAutopayOrders,
    setAutopayEnabled,
    autopayExposureBase,
    resolveOrderActionIndexes,
    recordAutopayPayment,
    disableAutopayForAddress,
} from './autopayConsent.js';
export { buildCoinpayPsbtRequest, coinpayAction } from './coinpayAction.js';
export { swapAction } from './swapAction.js';
export { linkAction } from './linkAction.js';
export { fileAction, fileActionParams } from './fileAction.js';
export {
    gatedPublishAction,
    buildGatedPublishPsbtRequest,
    composeGatedPublishForConfirm,
    MAX_GATED_PLAINTEXT_BYTES,
    gateMinAmountValidationError,
} from './gatedPublishAction.js';
export {
    MAX_COMPILED_ACTION_BYTES,
    ENVELOPE_MAX_PAYLOAD,
    compiledCeilingFor,
    maxPublicFileBytes,
    maxGatedPlaintextBytes,
    publicFileActionString,
    gatedBatchActionString,
} from './fileSizeLimits.js';
export {
    signerSupportsTapscript,
    encoderSignerOptions,
    TAPSCRIPT_CAPABLE_SOURCES,
    signerSupportsChunkReveal,
    CHUNK_REVEAL_CAPABLE_SIGNER_KINDS,
    signerSupportsEnvelopeReveal,
    ENVELOPE_REVEAL_CAPABLE_SIGNER_KINDS,
    LargeMultiSendSignerCapabilityError,
} from './signerCapability.js';
export { storedSizeSummary, storedSizeLine } from './storedSizeSummary.js';
export { getProjectForTick } from './projectQueries.js';
export { getMessagingInbox, getMessagingInboxSweep } from './messagingInbox.js';
export {
    unlockGatedFile,
    unlockGatedFileWithStatus,
    unlockGatedPack,
    unlockGatedFileForAddress,
    listGatedFiles,
    scanGatedKeyHandoffs,
    buildKeyHandoffPayload,
    getCachedGatedKey,
    clearGatedContentCaches,
    recoverGatedKeysForTick,
    copyGatedKeysToWallet,
} from './gatedContent.js';
export {
    prepareGatedSend,
    gatedSendReadiness,
    getGatedGroupsForSend,
    resolveGatedSendKeys,
    clearGatedGroupsCache,
    gatedGroupThreshold,
    splitGroupsByThreshold,
    GatedSendKeysMissingError,
    GatedRecipientPubkeyMissingError,
    GatedSendTickUnresolvedError,
} from './gatedSendGuard.js';
export {
    GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS,
    gateMinAmountScheduledHeight,
    isGateMinAmountActive,
    resolveGateMinAmountActive,
    WALLET_SIGNED_POLICY_UNARMED_HEIGHT,
    WALLET_SIGNED_POLICY_ACTIVATION_HEIGHTS,
    CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS,
    CONTRACT_CALL_GAS_LIMIT,
    LEGACY_CONTRACT_CALL_GAS_LIMIT,
    CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS,
    contractCallGasLimitAtHeight,
    CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS,
    CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS,
    ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS,
    LIST_REMOVE_BY_ADDRESS_ID_ACTIVATION_HEIGHTS,
    resolveWalletSignedPolicyActive,
    walletSignedPolicyScheduledHeight,
    walletPolicyBlockHeight,
    LIST_EDIT_REMOVE_ACTIVATION_HEIGHTS,
    LIST_EDIT_REMOVE_ACTIVATION_TIMES,
    isListEditRemoveActive,
} from './protocolActivations.js';
export {
    applyWalletPreflightPolicy,
    CROSS_CHAIN_OFFER_STATUS,
    CROSS_CHAIN_OFFER_FINDING,
    CONTRACT_GAS_LIMIT_FINDING,
} from './walletPreflightPolicy.js';
export {
    messageAction,
    buildMessageParams,
    buildHandshakeActionData,
    handshakeAction,
    getRecipientPubkey,
    PubkeyNotFoundError,
    PubkeyMismatchError,
} from './messageAction.js';
export {
    listContacts,
    findContactByAddress,
    saveContact,
    saveContacts,
    deleteContact,
} from './contacts.js';
export {
    buildRecentDestinations,
    filterSuggestions,
} from './recentDestinations.js';
export { checkRecipientNovelty } from './recipientNovelty.js';
export { classifySignRisk, assertNoDeceptiveCharacters } from './signRiskClassifier.js';
export {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    fetchNativeSendFeeTiers,
    customFeeEstimate,
    perByteRateToDisplay,
    displayRateToPerByte,
    settingsCustomToDisplayRate,
    displayRateToSettingsCustom,
    satsToCoinDecimal,
    resolveFeeUnit,
    isPerKbUnit,
} from './feeEstimate.js';
export {
    isEntryReplaceable,
    isReplaceCallAvailable,
    entryCarriesXChainAction,
    sendRbfRequest,
    replaceFromHistoryEntry,
    cancelUndoSnapshot,
    isCancelUndoable,
    buildCancelUndo,
    undoCancel,
    RbfNotSupportedError,
    RbfInvalidEntryError,
} from './rbfReplace.js';
export { planRbfReplacement, RbfPlanError } from './rbfPlan.js';
export { sigopCost, sigopAdjustedVsize, estimateSigopAdjustedVsize } from './txVsize.js';
export { configureReleaseFeedSource } from './releaseFeedSource.js';
export {
    getFiatRate,
    refreshFiatRates,
    subscribeFiatRates,
    configureFiatRateSource,
    isFiatRateSourceUrl,
    coinToFiat,
    coinToFiatExact,
    fiatToCoin,
} from './priceLookup.js';
export {
    getCoinpayObligationsForAddress,
    getCoinpaysForAddress,
} from './coinpayQueries.js';
export { getCoinpayMatchSides, matchSideKey } from './coinpayMatchSides.js';
export {
    dispensersForSource,
    dispensersForAddress,
    dispensersForToken,
    dispenserByActionIndex,
    dispensesFor,
    dispensesOfDispenser,
    dispenseIsValid,
    dispenseInvalidReason,
    vendedTotal,
    dispenserLiveState,
    dispenserLifecycleFor,
} from './dispenserQueries.js';
export {
    contractsForSource,
    contractsForAddress,
    contractsBrowseAll,
    depositsForAddress,
    withdrawalsForAddress,
} from './contractQueries.js';
export {
    contractByActionIndex,
    actionByIndex,
    contractState,
    contractBalance,
    executionsForContract,
    contractManifestFor,
} from './contractDetail.js';
export { deployAction } from './deployAction.js';
export {
    planChunkedDeploy,
    chunkCarrierParams,
    assembleParams,
    verifyRecordedChunks,
    deployChunkedRun,
    publishRunKey,
    listPendingDeploysForWallet,
    clearPendingDeploy,
} from './deployChunked.js';
export {
    selectDeployConstructorFee,
    applyNativeDustFloor,
    deployLastPartQuote,
    deployRefusalKind,
    startupFeeXchain,
    sumDeployFeeQuotes,
} from './deployFeeQuote.js';
export { contractHasStartup, deployRunsStartup } from './contractStartup.js';
export {
    DeployStoppedError, FINAL_DEPLOY_STOPS, PAUSED_DEPLOY_STOPS, finalPartOutcome, finalPartUsedParts,
} from './deployOutcome.js';
export { findUsedParts } from './deployPartsUsed.js';
export { quoteDeployPublish } from './deployRunQuote.js';
export { executeAction } from './executeAction.js';
export { controllerBindParams, controllerActionClasses } from './controllerBind.js';
export { depositAction, withdrawAction } from './contractFundsActions.js';
export {
    stakesForAddress,
    delegationsForAddress,
    rewardsForAddress,
    rewardClaimsForAddress,
    validatorsForChain,
    capabilityThresholds,
    contractStakesForAddress,
    contractUnstakesForAddress,
    slashEventsForAddress,
} from './stakingQueries.js';
export { stakeAction } from './stakeAction.js';
export { contractStakeAction } from './contractStakeAction.js';
export { unstakeAction, collectAction } from './unstakeClaimActions.js';
export { delegateAction, revokeDelegationAction } from './delegateRevokeActions.js';
export {
    createPollAction,
    castBallotAction,
    delegateVoteAction,
    clearVoteDelegationAction,
} from './voteActions.js';
export {
    pollsForChain,
    pollDetail,
    pollResults,
    votesForQuery,
    voteDelegationsForAddress,
} from './voteQueries.js';
// The betting surface's flows, through their own module so a build that
// hides the surface (packages/web/src/surfaces/registry.js) swaps in an
// empty twin and this barrel carries none of them.
export * from './bettingFlows.js';
export { broadcastsForAddress } from './broadcastQueries.js';
export { linksForAddress } from './linkQueries.js';
export {
    tokenInfoFor,
    extractImageUrl,
    normalizeTokenInfo,
    descriptionJsonUrl,
    legacyJsonToTis,
    tisToMediaBundle,
    fetchTisBundle,
} from './tokenInfo.js';
export { searchPlatformTokens } from './searchTokens.js';
export { listOwnedTokens } from './listOwnedTokens.js';
export { createMultisigConfig } from './createMultisigConfig.js';
export { getMultisigCosignerInfo, deriveCosignerKeys } from './multisigCosignerInfo.js';
export { receiveMultisigAddress, listMultisigReceiveAddresses } from './multisigAddress.js';
export {
    InsufficientMultisigSignaturesError,
    assembleMultisigTx,
    buildUnsignedMultisigSpend,
    decodeMultisigSpend,
    multisigSighash,
} from './multisigSpend.js';
export {
    estimateMultisigSpendVsize,
    startMultisigSend,
} from './multisigSend.js';
export {
    startMultisigSigningSession,
    getMultisigSigningSession,
    listMultisigSigningSessions,
    cancelMultisigSigningSession,
    contributeMultisigNonce,
    contributeMultisigSignature,
    aggregateMultisigSession,
    finalizeMultisigSigningSession,
    MultisigFinalizationConflictError,
    MULTISIG_FINALIZATION_CONFLICT,
    pendingCosignerPubkeys,
} from './multisigSigning.js';
export { signMultisigLocally } from './multisigSignLocally.js';
export { importMultisigSigningRequest } from './multisigImportRequest.js';
export { passiveCoSign } from './passiveCoSign.js';
export { passiveCoSignForAccount, CoSignerAccountNotFoundError } from './passiveCoSignForAccount.js';
export { provisionCoSignerAccount } from './provisionCoSignerAccount.js';
export { previewCoSignRequest } from './previewCoSignRequest.js';
export { listCoSignerAccounts, findCoSignerAccountByAddress, getCoSignerAccount } from './coSignerAccountQueries.js';
export { coSignerAccountBalances } from './coSignerAccountBalances.js';
export { resolveCoSignerTokenIds } from '../cosigner/tickIdResolver.js';
export { updateCoSignerAccount, CoSignerAccountNotFoundError as CoSignerAccountUpdateNotFoundError } from './updateCoSignerAccount.js';
export {
    contractValidate,
    contractCheckCodeSize,
    contractSuggestGasLimit,
    contractExportedMeta,
    deploySourceRefusal,
} from './contractUtilities.js';
export {
    CONTRACT_META_REQUIRED,
    normalizeMetaRead,
    readExportedMeta,
    preflightContractMeta,
    metaNameOf,
} from './contractMetaPreflight.js';
export { dividendAction, holdersFor } from './dividendAction.js';
export { createList } from './createList.js';
export { airdropAction } from './airdropAction.js';
export { actionByTxid, listByActionIndex, listsForSource } from './listQueries.js';
export {
    savePendingAirdrop,
    listPendingAirdropsForWallet,
    updatePendingAirdrop,
    clearPendingAirdrop,
} from './pendingAirdrops.js';
export { advancedAction } from './advancedAction.js';
export { composeTransferString, readActionString, assertReadsAs, shownActionParams } from './readBackAction.js';
export {
    getMarkets,
    getMarket,
    getMarketHistory,
    getMarketOrders,
    getOrderbook,
    ordersForToken,
    ordersForAddress,
    orderCancelsForAddress,
    orderDetail,
    swapsForToken,
    swapsForAddress,
    swapCancelsForAddress,
    swapDetail,
    orderLifecycleFor,
    swapLifecycleFor,
    historyForToken,
    genesisForToken,
    subtokensForTick,
} from './marketQueries.js';
export {
    listWatchlistForWallet,
    saveWatchlistEntry,
    clearWatchlistEntry,
} from './watchlist.js';
export {
    listAlertsForWallet,
    saveAlert,
    clearAlert,
    markAlertTriggered,
    rearmAlert,
} from './priceAlerts.js';
export {
    listActions,
    getActionFormats,
    getActionFields,
    validateActionDryRun,
} from './sdkIntrospection.js';
export {
    registerSigner,
    listSignersForWallet,
    unregisterSigner,
    SignerInUseError,
    findSigner,
} from './registerSigner.js';
export {
    resolveSigner,
    buildRemoteSigner,
    SignerResolutionError,
} from './resolveSigner.js';
export { seedSettingsForChains, ensureSettings } from './seedSettings.js';
export { getSettings, updateSettings } from './settings.js';
export { removeWallet } from './removeWallet.js';
export { receiveAddress, NoMatchingAccountError } from './receiveAddress.js';
// Derive the first address per chain when the active network changes,
// so switching networks cannot strand a wallet with no addresses.
export { ensureNetworkAddresses } from './ensureNetworkAddresses.js';
export { unconfirmedPendingDeltas } from './pendingDeltas.js';
export {
    verifyReceiveAddress,
    HardwareAddressMismatchError,
    NotHardwareAddressError,
} from './verifyReceiveAddress.js';
export { dispenserAddress } from './dispenserAddress.js';
// Settings > Privacy "fresh change address for every send".
export {
    resolveChangeAddress,
    forgetChangeAddress,
    deriveChangeAddress,
    changeRotationEnabled,
    nextChangeIndex,
    findSourceRecord,
    branchOf,
    CHANGE_BRANCH,
} from './changeAddress.js';
export { resolveActiveAddresses, setActiveAddress } from './activeAddress.js';
export { isBindingPoll, bindingPollErrors, CALLBACK_ON_VALUES } from './bindingPoll.js';
export { unclaimedRewards, cooldownStatus, cooldownText, toBaseUnits, fromBaseUnits } from './stakingDashboard.js';
export {
    addressBalances,
    addressHistory,
    addressMempool,
    chainTipBlockTime,
    indexerWatermark,
    walletBalances,
    BALANCE_MAX_AGE_MS,
    BALANCE_CHECK_INTERVAL_MS,
    PENDING_POLL_INTERVAL_MS,
} from './balances.js';
export { createPollThrottle } from './pollThrottle.js';
export { livePendingTxs, dismissFailedPendingTx } from './pendingTxFeed.js';
// A plain native-coin send carries no action, so the action feeds
// never retire its record; the chain's UTXO set is its confirmation source.
export {
    isNativePendingTx,
    nativeSendVerdict,
    utxoListOf,
    spentByConfirmedSibling,
    reconcileNativePendingTxs,
    INCLUSION_PROBE_AFTER_MS,
    INCLUSION_PROBE_INTERVAL_MS,
} from './nativePendingConfirmation.js';
export { inclusionOf, probeTxInclusion } from './txInclusionProbe.js';
export {
    verifyAddressBalance,
    verifyAddressAction,
} from './verifyBalances.js';
export {
    reconcileAddressSigners,
    AmbiguousSignerMatchError,
} from './reconcileAddressSigners.js';
export {
    importWif,
    InvalidWifError,
    WrongPasswordError,
    DuplicateImportError,
} from './importWif.js';
export { wifFailureMessage } from './_wifFailureMessage.js';
export { importSingleWif } from './importSingleWif.js';
export {
    exportPrivateKey,
    AddressNotFoundError,
    NoKeyForAddressError,
    ImportedKeyMissingError,
} from './exportPrivateKey.js';
export {
    exportBackupFile,
    importBackupFile,
    restoreFromBackupPointer,
    rekeyWalletRecord,
    verifyBackupFileForRestore,
    BackupConflictError,
    BackupPointerUnresolvedError,
    BackupSeedPasswordError,
    BackupSealDamagedError,
    RestoreDevicePasswordError,
    BACKUP_PAYLOAD_VERSION,
    MIN_BACKUP_PASSWORD_LENGTH,
} from './backupFile.js';
// Shells render the restore screen's copy, so they need the same
// labels and the same failure classification core throws against.
export {
    RESTORE_PASSWORD_INTRO,
    RESTORE_PASSWORD_LABELS,
    RESTORE_PASSWORD_HINTS,
    restoreDeviceHint,
    restoreDeviceLabel,
    restoreFailureKind,
    restoreFailureMessage,
    restorePasswordRequiredMessage,
} from './restorePasswordCopy.js';
export { dryRunRestore, DEFAULT_DRY_RUN_GAP } from './dryRunRestore.js';
export {
    buildLabelSyncPayload,
    applyLabelSyncPayload,
    prepareLabelsPublication,
    submitLabelsPublication,
    publishLabelsNow,
    fetchAndDecryptLabelSync,
    restoreLabelSyncAfterImport,
    labelSyncSearchChainIds,
    LABEL_SYNC_RESTORE_CHAIN_TIMEOUT_MS,
    selectLabelSyncCandidates,
    createLabelSyncScheduler,
    NoFundedAddressError,
    WifOnlyLabelSyncUnsupportedError,
    LABEL_SYNC_PAYLOAD_VERSION,
    LABEL_SYNC_MAX_CANDIDATES,
    LABEL_SYNC_AUTO_DEBOUNCE_MS,
    LABEL_SYNC_AUTO_MAX_WAIT_MS,
} from './labelSync.js';
export { signMessageFlow, signSignInChallengeFlow, signPsbtFlow } from './signFlows.js';
export { assertBatchExecuteGasSafe } from './batchExecuteGas.js';
export { assertPsbtBatchExecuteGasSafe } from './psbtBatchExecuteGas.js';
export { psbtInputCarriesAction } from './psbtInputAction.js';
export { createDemoWallet } from './createDemoWallet.js';
export {
    adsSettingsInForce,
    adsSettingsOf,
    isAdsOn,
    isAdsDue,
    resolveAdsPayout,
    stepAdsQueue,
    commitAdsStep,
    commitAdsStepWithBooking,
    releaseAdsBookingScopes,
    reverseAdsBooking,
    reverseAdsBookingInVault,
    isAdsCountedSend,
    adsReservationOf,
    reserveAdsPayout,
    releaseAdsReservation,
    settleAdsReservation,
    settleAdsReservationWithBooking,
    reconcileAdsReservation,
    returnAdsReservationToReview,
    ADS_RECIPIENT_ROLE,
} from './ads.js';
export { checkReachability } from './reachability.js';
export {
    bookQueuedCommitLeg,
    bookQueuedDelivery,
    canBookQueuedDeliveryBeforeTerminal,
} from './adsDelivery.js';
export { retiredRevealReleasesDonation } from './nativeFeeLane.js';
export {
    emptyLockoutState,
    delayForAttempts,
    getLockoutState,
    getRemainingMs,
    recordFailure as recordLockoutFailure,
    recordSuccess as recordLockoutSuccess,
    clearLockoutState,
    configureLockoutPersistence,
    applyExternalLockoutState,
    LOCKOUT_STORAGE_KEY,
} from './lockoutTracking.js';
export {
    readPhraseRecovery,
    phraseResetAvailable,
    vaultWalletIds,
    withPhraseRecovery,
    dropPhraseRecoveryWallet,
    dropPhraseRecoveryWalletInMeta,
    reconcilePhraseRecovery,
    reconcilePhraseRecoveryInMeta,
    reconcilePhraseRecoveryDetached,
    resetPasswordWithRecoveryPhrase,
    RecoveryPhraseMismatchError,
    PhraseResetUnavailableError,
    PhraseResetStaleError,
} from './phraseRecovery.js';
export {
    ERASE_HOLD_MS,
    ERASE_SCHEDULE_STORAGE_KEY,
    configureEraseSchedulePersistence,
    getEraseSchedule,
    scheduleErase,
    cancelEraseSchedule,
    eraseRemainingMs,
    isEraseDue,
    shouldRunDueErase,
    runDueErase,
    markEraseGuardUnavailable,
    EraseCancelError,
    ERASE_CANCELLED_STORAGE_KEY,
    VAULT_SESSION_LOCK_NAME,
} from './eraseSchedule.js';
export {
    isBiometricSupported,
    isBiometricRegistered,
    clearBiometricCredential,
    retireBiometricAfterPasswordChange,
    registerBiometricCredential,
    unlockWithBiometric,
    setBiometricProvider,
    biometricProviderName,
    describeBiometric,
    BIOMETRIC_GENERIC_MECHANISM,
    BIOMETRIC_GENERIC_UNAVAILABLE,
    BIOMETRIC_GENERIC_WRAP_NOTE,
    BiometricUnsupportedError,
    BiometricNotRegisteredError,
    BiometricPrfUnavailableError,
    BiometricCancelledError,
    BIOMETRIC_CANCELLED_DETAIL,
} from './biometricUnlock.js';
export {
    setDirectUpdateProvider,
    hasDirectUpdateLane,
    checkForUpdateNotice,
    isUpdateNoticeEnabled,
    setUpdateNoticeEnabled,
    directUpdateFeedUrl,
} from './directUpdate.js';
export {
    emptyPanicModeState,
    getPanicModeState,
    getPanicRemainingMs,
    isSigningFrozen,
    activatePanicMode,
    deactivatePanicMode,
    clearPanicModeState,
    assertSigningAllowed,
    configurePanicModePersistence,
    applyExternalPanicModeState,
    holdPanicModeFreeze,
    getPanicModeSaveStatus,
    subscribePanicModeSaveStatus,
    subscribePanicModeState,
    PANIC_SAVE_OK,
    PANIC_SAVE_UNSAVED,
    PANIC_SAVE_CLEAR_FAILED,
    PANIC_STORAGE_KEY,
    getPanicArmedBy,
    PANIC_ARMED_SELF,
    PANIC_ARMED_DURESS,
    PANIC_COVER_MESSAGE,
    panicCoverError,
    isPanicFreezeSelfArmed,
    PanicModeActiveError,
    DEFAULT_DURATION_MS as PANIC_MODE_DEFAULT_DURATION_MS,
    MIN_DURATION_MS as PANIC_MODE_MIN_DURATION_MS,
    MAX_DURATION_MS as PANIC_MODE_MAX_DURATION_MS,
} from './panicMode.js';
export {
    isDuressConfigured,
    setDuressPassphrase,
    clearDuressPassphrase,
    isDuressMatch,
    tripDuressIfMatch,
    DuressNotConfiguredError,
    configureDuressPersistence,
    applyExternalDuressRecord,
    DURESS_STORAGE_KEY,
} from './duressPassphrase.js';
export {
    revealMnemonic,
    NoMnemonicForWifOnlyError,
} from './revealMnemonic.js';
export {
    enqueueSignedTx,
    listQueuedBroadcasts,
    drainQueuedBroadcast,
    discardQueuedBroadcast,
    NoQueuedTxError,
} from './queuedBroadcast.js';
// §5.3 broadcast-failure permanence. Exported because BOTH queues need the
// same verdict: the core PendingTx drain above, and the extension host's own
// on-demand queue, which would otherwise retry a dead transaction forever.
export {
    classifyBroadcastFailure,
    isAlreadyOnNetworkRejection,
    isBroadcastUnanswered,
    isSpendConflictRejection,
    BROADCAST_FAILED_PERMANENT_NAME,
    BROADCAST_FAILED_TRANSIENT_NAME,
    QUEUED_BROADCAST_IN_FLIGHT_NAME,
} from './broadcastPermanence.js';
// §4.6 input liveness. The host route owns the utxo fetch; the comparison and
// the "which addresses do I have to ask" question are pure, so both live here
// and are unit-testable without a chain.
export {
    BROADCAST_QUEUE_UNAVAILABLE_NAME, COINS_HELD_NAME, INPUTS_ALREADY_SPENT_NAME, NAME_SALE_IN_FLIGHT_NAME,
    broadcastQueueUnavailableMessage, checkInputLiveness, coinsSetAsideMessage, inputAddresses, livenessMessage, nameSaleInFlightMessage,
} from './inputLiveness.js';
// Which transaction carries the native-coin protocol fee.
export {
    nativeFeeOutputOf,
    isChunkEncoding,
    withoutCustomOutput,
} from './nativeFeeLane.js';
// The Approve-time re-check of an already-sized native-coin fee. The
// host route owns the quote fetch; the band comparison and its sentence are
// pure, so they live here and are unit-testable without a chain.
export {
    NATIVE_FEE_CHANGED,
    compareNativeFeeQuote,
    isNativeFeeRefusal,
    nativeFeeChangedError,
    nativeFeeRequoteMessage,
    satsFromNativeDecimal,
} from './nativeFeeRequote.js';
// Host routes run signature guards and retried pre-flights with fresh explorer reads.
export { explorerFreshScope, retryRateLimitedPreflight } from '../sdk/explorerRateLimit.js';
// The host settles the newer amount rule on its own action's pre-flight report.
export { amountRulesFromSdk, settleAmountRepresentability } from './amountRepresentability.js';
export { diagnosticDump, createErrorRingBuffer } from './diagnosticDump.js';
export {
    markBackupVerified,
    getBackupVerifiedAt,
    dismissBackupReminder,
    computeBackupReminderState,
} from './backupReminder.js';
export {
    readMigrationSweeps,
    pendingMigrationSweeps,
    recordMigration,
    setMigrationRows,
    markMigrationSwept,
    dismissMigrationSweeps,
    clearMigrationSweeps,
    subscribeMigrationSweeps,
} from './migrationSweeps.js';
export {
    entriesToCsv,
    entriesToJson,
    buildExportFilename,
    filterEntriesByDateRange,
    EXPORT_COLUMNS,
    EXPORT_COLUMN_DETAILS,
} from './historyExport.js';
export {
    markDemoWallet,
    getDemoWalletId,
    getDemoWalletPassword,
    DEMO_WALLET_PASSWORD,
    getDemoWalletExpiry,
    clearDemoWalletId,
    holdDemoLock,
    isDemoLockHeld,
    releaseDemoLock,
    isDemoWallet,
    isDemoWalletExpired,
    DEMO_DEFAULT_TTL_MS,
} from './demoMode.js';
export {
    DEMO_CAPTURE_FLAG_KEY,
    DEMO_CAPTURE_MNEMONIC,
    DEMO_CAPTURE_CLOCK_MS,
    DEMO_CHART_SEED,
    isDemoCaptureMode,
    demoCaptureMnemonic,
} from './demoCapture.js';
export {
    synthesizeDemoBalances,
    synthesizeDemoNativePrices,
    synthesizeDemoStaking,
    synthesizeDemoContractStakes,
    synthesizeDemoContractMeta,
    synthesizeDemoHistory,
    synthesizeDemoLinks,
    synthesizeDemoDefiPositions,
    synthesizeDemoMarketActivity,
    synthesizeDemoMessages,
    synthesizeDemoContacts,
    synthesizeDemoDispensers,
    synthesizeDemoMarketDispensers,
    synthesizeDemoDispenses,
    synthesizeDemoOrders,
    synthesizeDemoSwaps,
    demoMessaging,
} from './demoFixtures.js';
export {
    discoverUsedAddresses,
    DEFAULT_GAP_LIMIT,
    DEFAULT_PER_QUERY_TIMEOUT_MS,
    DEFAULT_CHAIN_TIMEOUT_MS,
} from './discoverUsedAddresses.js';
export {
    discoverWalletAddresses,
    discoveryChainIds,
    DISCOVERY_GAP_LIMIT,
    UnrecognizedExplorerReplyError,
} from './walletAddressDiscovery.js';
export {
    createSignThrottle,
    SIGN_THROTTLE_DEFAULT_BURST,
    SIGN_THROTTLE_DEFAULT_WINDOW_MS,
} from './signThrottle.js';
export {
    normalizeOrigin,
    parseWildcardPattern,
    normalizeBlocklistEntry,
    isOriginBlocked,
    listBlockedOrigins,
    addBlockedOrigin,
    removeBlockedOrigin,
    listBlocklistAuditLog,
    clearBlocklistAuditLog,
} from './blocklist.js';
export {
    refreshChainRegistry,
    createChainRegistryStatus,
} from './refreshChainRegistry.js';
export {
    listCustomChains,
    addCustomChain,
    replaceCustomChain,
    removeCustomChain,
} from './customChains.js';
export {
    getDividendRecipients,
    getAirdropRecipients,
} from './recipientsByAction.js';
export {
    refreshFirmwareManifest,
    resolveActiveFirmwareManifest,
    createInMemoryFirmwareManifestCache,
    FIRMWARE_MANIFEST_CACHE_KEY,
} from './firmwareManifestRefresh.js';
export {
    getActiveNetwork,
    isChainOnActiveNetwork,
    filterChainIdsByActiveNetwork,
} from './effectiveNetwork.js';
// Seed a newly added wallet/account from the vault's active chain
// set, so adding a wallet on regtest/testnet cannot mint an inert wallet
// whose only addresses are on a network the user is not looking at.
export {
    activeChainIdsFromSettings,
    offerableChainIds,
    resolveSeedChainIds,
    seedChainIdsForVault,
} from './seedChainIds.js';
export {
    createPriceOracle,
    COINGECKO_SUPPORTED_CHAINS,
} from './priceOracle.js';
