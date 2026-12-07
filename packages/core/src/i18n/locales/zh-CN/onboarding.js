// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'onboarding.carousel.getStarted': '开始使用',
    'onboarding.demo.walletExists': '此设备已有钱包。请解锁以继续。',
    'onboarding.demo.unlock': '解锁',
    'onboarding.carousel.skip': '跳过',
    'onboarding.carousel.steps': '新手引导步骤',
    'onboarding.carousel.stepLabel': '第 {current} 步，共 {count} 步：{title}',
    'onboarding.carousel.next': '下一步',
    'onboarding.backToWallets': '返回钱包列表',
    'onboarding.leaveTheDemo': '退出演示',
    'onboarding.licenseAgreement': '许可协议',
    'onboarding.acceptAndContinue': '接受并继续',
    'onboarding.licenseTerms': '许可条款',
    'onboarding.iHaveReadAndAgree': '我已阅读并同意这些条款。',
    'onboarding.scrollToTheEndTo': '滚动到底部以查看所有条款。',
    'onboarding.licenseAckHelp': '这些是使用此钱包应用的条款。滚动到条款末尾后，复选框将启用；勾选后即可继续设置钱包。',
    'onboarding.leaveTheDemoFirst': '请先退出演示',
    'onboarding.clearDemoCreateNewWallet': '清除演示并创建新钱包',
    'onboarding.clearDemoImportWallet': '清除演示并导入钱包',
    'onboarding.keepExploringTheDemo': '继续体验演示',
    'onboarding.theDemoUsesATemporary': '演示在此设备上使用临时密码。',
    'onboarding.clearTheDemoBeforeYou': '创建或导入钱包前请清除演示。之后，您的钱包可以使用您选择的密码。',
    'onboarding.demoBalancesAndActivityAre': '演示余额和活动均为示例，因此清除演示不会影响真实资金。',
    'onboarding.walletSetup': '钱包设置',
    'onboarding.welcomeTagline': '适用于 XChain 平台的多链钱包。',
    'onboarding.createNewWallet': '创建新钱包',
    'onboarding.connectHardwareWallet': '连接硬件钱包',
    'onboarding.settingUpDemo': '正在设置演示…',
    'onboarding.tryInDemoMode': '试用演示',
    'onboarding.OnboardingYourWallet': '您的钱包',
    'onboarding.OnboardingYourWalletBody': 'XChain Platform 为您提供自托管钱包。您的资产保留在各自的区块链上，您的密钥用于授权每笔交易。XChain Platform 无法访问或冻结您的资金。',
    'onboarding.OnboardingRecoveryPhraseBody': '创建钱包时，您会获得一组助记词。请离线保存，切勿分享。您可以用它在新设备上恢复钱包。',
    'onboarding.OnboardingReviewFirst': '请先检查',
    'onboarding.OnboardingReviewFirstBody': '已确认的区块链交易无法撤销。批准发送前，请检查网络、地址和金额。',
    'onboarding.OnboardingSupportedNetworks': '支持的网络',
    'onboarding.OnboardingSupportedNetworksBody': '可在目前支持的 Bitcoin、Litecoin 和 Dogecoin 网络上使用 XChain Platform。每个网络在此都有各自的地址，并彼此分开，让您始终清楚自己正在哪个网络上操作。',
    'onboarding.OnboardingReviewTermsError': '请查看所有许可条款以继续。',
    'onboarding.OnboardingAcceptTermsError': '勾选“我已阅读并同意这些条款”以继续。',
    'onboarding.OnboardingDemoUnavailableError': '此应用版本中无法使用演示模式。',
    'onboarding.OnboardingStartDemoError': '无法启动演示模式。',
    'onboarding.OnboardingConfirmDemoClearedError': '无法确认演示钱包已清除。请重新加载后重试。',
    'onboarding.OnboardingClearDemoError': '无法清除演示钱包。',
    'onboarding.importWalletAcknowledgeBackupWarning':
        '导入此私钥前，请确认您已了解备份警告。',
    'onboarding.importWalletCouldntAllocateDrawingContext': '无法分配 2D 绘图上下文。',
    'onboarding.importWalletCouldntImportPrivateKey':
        '无法导入该私钥。请检查私钥和网络，然后{tryAgain}。',
    'onboarding.importWalletTryAgainLower': '重试',
    'onboarding.importWalletCouldntLoadDroppedImage': '无法加载拖入的图像。',
    'onboarding.importWalletCouldntReadFile': '无法读取该文件。请选择其他文件并重试。',
    'onboarding.importWalletCouldntReadQrCode':
        '无法从该图像中读取 QR 码。请选择其他图像，或使用“扫描 QR”。',
    'onboarding.importWalletDroppedImageHasNoDimensions': '拖入的图像没有可解码的尺寸。',
    'onboarding.importWalletEnterRecoveryPhrase': '请输入助记词。',
    'onboarding.importWalletImageQrRequiresBarcodeDetector':
        '图像 QR 码解码需要支持 BarcodeDetector 的浏览器。请使用 Chrome 或 Edge，或改用“扫描 QR”按钮。',
    'onboarding.importWalletImportedWallet': '已导入的钱包',
    'onboarding.importWalletNoQrCodeInDroppedImage':
        '拖入的图像中未找到 QR 码。请选择其他图像，或使用“扫描 QR”。',
    'onboarding.importWalletPasswordMinimumLength': '密码必须至少包含 {minimum} 个字符。',
    'onboarding.importWalletPrivateKeyImportUnavailable': '此应用版本不支持导入私钥。',
    'onboarding.importWalletRestoredPublishedLabels':
        '已从您发布的标签中恢复{labelState, select, both {{contacts, plural, one {# 位联系人} other {# 位联系人}}和{labels, plural, one {# 个地址标签} other {# 个地址标签}}} contacts {{contacts, plural, one {# 位联系人} other {# 位联系人}}} other {{labels, plural, one {# 个地址标签} other {# 个地址标签}}}}。',
    'onboarding.importWalletUnsupportedDroppedFile':
        '只能将纯文本文件（.txt / .asc）或 QR 图像（.png / .jpg）拖入此处。',
    'onboarding.importWalletWalletImportedButCouldntContinue':
        '钱包已导入，但应用无法继续。请重试。',
    'onboarding.importWalletWalletNameMaximumLength': '钱包名称不得超过 {maximum} 个字符。',
    'onboarding.importWalletWifPrivateKeyRequired': '必须输入 WIF 私钥。',
};
addEnglish(messages);
export default messages;
