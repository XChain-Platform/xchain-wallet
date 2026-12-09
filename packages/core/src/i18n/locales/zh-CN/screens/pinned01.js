// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': '第 {row} 行：{chain} 上不支持 {action}。',
    'screen.ParallelComposer.actionUnavailableInBuild': '第 {row} 行：此版本不支持 {action}。',
    'screen.ParallelComposer.backToComposer': '返回编排器',
    'screen.ParallelComposer.batchStepUnavailableInBuild': '第 {row} 行：此版本不支持 BATCH 步骤。',
    'screen.ParallelComposer.noRollbackLabel': '无法回滚：',
    'screen.ParallelComposer.rawActionHelp': '此行发送的原始操作。每一行都是独立交易，依次签名并广播；队列并非原子操作，因此后续失败不会撤销之前的交易。',
    'screen.ParallelComposer.resumePartWay': '先前的运行中途停止。已有 {sent} {sent, plural, one {行完成广播} other {行完成广播}}，不会再次发送。还有 {unsent} {unsent, plural, one {行尚未发送} other {行尚未发送}}。',
    'screen.ParallelComposer.rowTitle': '第 {row} 行',
    'screen.SweepForm.invalidAddress': '这不是有效的 {chainName} 地址。请检查是否有输入错误。',
    'screen.SweepForm.memoInvalidCharacters': '备注不能包含“|”或“;”。',
    'screen.SweepForm.recoverKeysFailed': '无法恢复解锁密钥。请检查网络连接，然后重试。',
    'screen.SweepForm.sweepDetails': '归集详情',
    'screen.AdvancedActionsForm.signerModeUnavailable': '此钱包处于签名器模式，因此无法使用高级操作。请使用“签署交易”为只读钱包中的未签名交易签名。钱包模式显示在“钱包详情”中。',
};

export default messages;
