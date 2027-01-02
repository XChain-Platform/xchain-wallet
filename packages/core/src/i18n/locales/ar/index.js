// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import accountPicker from './accountPicker.js';
import actionDetail from './actionDetail.js';
import actionWarnings from './actionWarnings.js';
import actionsMenu from './actionsMenu.js';
import addressDiscovery from './addressDiscovery.js';
import addressList from './addressList.js';
import addressPreferences from './addressPreferences.js';
import adsNotice from './adsNotice.js';
import airdrop from './airdrop.js';
import alerts from './alerts.js';
import backupReminder from './backupReminder.js';
import balanceList from './balanceList.js';
import balances from './balances.js';
import batch from './batch.js';
import betCreate from './betCreate.js';
import bridgeOrigin from './bridgeOrigin.js';
import coSigner from './coSigner.js';
import commandPalette from './commandPalette.js';
import common from './common.js';
import components from './components.js';
import composeMessage from './composeMessage.js';
import confirmStandard from './confirmStandard.js';
import contacts from './contacts.js';
import createOrder from './createOrder.js';
import createWallet from './createWallet.js';
import crossChainOrder from './crossChainOrder.js';
import crossChainSwap from './crossChainSwap.js';
import demo from './demo.js';
import desktopUpdate from './desktopUpdate.js';
import dispenserExplorer from './dispenserExplorer.js';
import dispenserForm from './dispenserForm.js';
import errors from './errors.js';
import execute from './execute.js';
import extension from './extension.js';
import firstPaint from './firstPaint.js';
import flows from './flows.js';
import gatedPublish from './gatedPublish.js';
import governance from './governance.js';
import hardwareConnect from './hardwareConnect.js';
import hardwareManage from './hardwareManage.js';
import hardwareSign from './hardwareSign.js';
import history from './history.js';
import home from './home.js';
import importWallet from './importWallet.js';
import issue from './issue.js';
import keyboard from './keyboard.js';
import locked from './locked.js';
import manageToken from './manageToken.js';
import market from './market.js';
import migration from './migration.js';
import multisig from './multisig.js';
import mySwaps from './mySwaps.js';
import onboarding from './onboarding.js';
import palette from './palette.js';
import panic from './panic.js';
import parallelComposer from './parallelComposer.js';
import pending from './pending.js';
import preflightCopy from './preflightCopy.js';
import projectRoster from './projectRoster.js';
import publishFile from './publishFile.js';
import pwaInstall from './pwaInstall.js';
import receive from './receive.js';
import renameAccount from './renameAccount.js';
import renameWallet from './renameWallet.js';
import routes from './routes.js';
import scan from './scan.js';
import send from './send.js';
import settings from './settings.js';
import shell from './shell.js';
import signerSelect from './signerSelect.js';
import siteRequest from './siteRequest.js';
import stakeNew from './stakeNew.js';
import tokenDetail from './tokenDetail.js';
import tokenMarket from './tokenMarket.js';
import transactionStatus from './transactionStatus.js';
import txTimeline from './txTimeline.js';
import ui from './ui.js';
import unbindForm from './unbindForm.js';
import undoSend from './undoSend.js';
import fileName from './fileName.js';
import uploadFunds from './uploadFunds.js';
import uploadMethod from './uploadMethod.js';
import encoding from './encoding.js';
import verifySignature from './verifySignature.js';
import walletDetails from './walletDetails.js';
import walletMenu from './walletMenu.js';
import walletPicker from './walletPicker.js';
import watch from './watch.js';

const screenModules = import.meta.glob('./screens/*.js', {
    eager: true,
    import: 'default',
});

const ar = {
    ...accountPicker,
    ...actionDetail,
    ...actionWarnings,
    ...actionsMenu,
    ...addressDiscovery,
    ...addressList,
    ...addressPreferences,
    ...adsNotice,
    ...airdrop,
    ...alerts,
    ...backupReminder,
    ...balanceList,
    ...balances,
    ...batch,
    ...betCreate,
    ...bridgeOrigin,
    ...coSigner,
    ...commandPalette,
    ...common,
    ...components,
    ...composeMessage,
    ...confirmStandard,
    ...contacts,
    ...createOrder,
    ...createWallet,
    ...crossChainOrder,
    ...crossChainSwap,
    ...demo,
    ...desktopUpdate,
    ...dispenserExplorer,
    ...dispenserForm,
    ...errors,
    ...execute,
    ...extension,
    ...firstPaint,
    ...flows,
    ...gatedPublish,
    ...governance,
    ...hardwareConnect,
    ...hardwareManage,
    ...hardwareSign,
    ...history,
    ...home,
    ...importWallet,
    ...issue,
    ...keyboard,
    ...locked,
    ...manageToken,
    ...market,
    ...migration,
    ...multisig,
    ...mySwaps,
    ...onboarding,
    ...palette,
    ...panic,
    ...parallelComposer,
    ...pending,
    ...preflightCopy,
    ...projectRoster,
    ...publishFile,
    ...pwaInstall,
    ...receive,
    ...renameAccount,
    ...renameWallet,
    ...routes,
    ...scan,
    ...send,
    ...settings,
    ...shell,
    ...signerSelect,
    ...siteRequest,
    ...stakeNew,
    ...tokenDetail,
    ...tokenMarket,
    ...transactionStatus,
    ...txTimeline,
    ...ui,
    ...unbindForm,
    ...undoSend,
    ...fileName,
    ...uploadFunds,
    ...uploadMethod,
    ...encoding,
    ...verifySignature,
    ...walletDetails,
    ...walletMenu,
    ...walletPicker,
    ...watch,
    ...Object.assign({}, ...Object.values(screenModules)),
};

export { ar };
export default ar;
