// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'createWallet.backToPreviousStep': '返回上一步',
    'createWallet.walletCreationStatus': '钱包创建状态',
    'createWallet.step3Of3': '第 3 步，共 3 步',
    'createWallet.createWallet': '创建钱包',
    'createWallet.walletAlreadyCreated': '钱包已创建',
    'createWallet.staleWindowNotice': '另一个窗口已经创建了钱包，因此此窗口中显示的助记词未被保存。请勿记录此窗口中的任何内容。',
    'createWallet.verifyRecoveryPhrase': '验证助记词',
    'createWallet.word': '第 {p} 个词',
    'createWallet.wordHelp': '输入您刚刚记下的助记词中的第 {p} 个词，必须与原文完全一致。',
    'createWallet.step2Of3': '第 2 步，共 3 步',
    'createWallet.copyingIsDisabledToKeep': '为防止助记词进入共享剪贴板，复制功能已禁用。',
    'createWallet.iHaveSavedMyRecovery': '我已安全保存助记词。',
    'createWallet.revealPhraseFirst': '请先显示助记词。',
    'createWallet.tickSavedFirst': '保存助记词后，请勾选此框。',
    'createWallet.savedPhraseHelp': '确认助记词已记录并存放在安全之处。接下来，您需要输入其中几个词以证明已正确记录。',
    'createWallet.step1Of3': '第 1 步，共 3 步',
    'createWallet.walletNameHelp': '此钱包在本设备上显示的名称。以后可以重命名。',
    'createWallet.passwordAdvice': '您的密码用于加密本设备上的钱包。如果忘记密码，可以使用下一步显示的助记词恢复钱包。密码至少需要 {MIN_PASSWORD_LENGTH} 个字符；请使用独一无二的密码，越长越安全。',
    'createWallet.confirmPasswordHelp': '再次输入相同密码，避免因输入错误而无法进入钱包。',
    'createWallet.recoveryPhraseLengthHelp': '助记词的词数。两种长度都很安全；12 个词记录和检查起来更快。',
    'createWallet.confirmPassphraseHelp': '再次输入额外密码短语。必须完全一致，包括大小写和空格。',
    'createWallet.useABip39PassphraseAdvanced': '使用额外密码短语',
    'createWallet.extraPassphraseTitle': '额外密码短语',
    'createWallet.extraPassphraseOn': '开启',
    'createWallet.extraPassphraseOff': '关闭',
    'createWallet.thisExtraSecretCombinesWith': '此额外秘密会与助记词结合，创建不同的钱包，恢复时必须输入完全一致。硬件钱包会在设备上处理它。',
    'createWallet.saveThisPassphraseSeparatelyFrom': '请将此密码短语与助记词分开保存。恢复此钱包时两者缺一不可。密码短语无法重置或找回；缺失或输入错误会在没有提示的情况下打开另一个钱包。大小写和空格均有影响。',
    'createWallet.requiredWhenEnabled': '开启后必填。',
    'createWallet.recoveryPhraseLength': '助记词长度',
    'createWallet.xchainPlatformIsEncryptingYour': 'XChain Platform 正在使用您的密码加密钱包。在某些设备上可能需要一分钟。请保持应用打开。',
    'createWallet.showRecoveryPhraseTitle': '显示助记词',
    'createWallet.showRecoveryPhrasePasswordHelp': '用于在本设备上解锁此钱包的密码。请输入密码，然后按“显示”；验证通过后才会显示助记词。',
    'createWallet.recoveryPhraseScreenShare': '如果您正在共享或录制屏幕，请立即停止。',
    'createWallet.recoveryPhraseNotice': '请抄下这些词，离线妥善保存，绝不要与任何人分享。',
    'createWallet.enterTheExtraPassphraseOrUncheck': '请输入额外密码短语，或取消勾选以创建不使用额外密码短语的钱包。',
    'createWallet.extraPassphrasesDoNotMatch': '两次输入的额外密码短语不一致。',
};

export default messages;
