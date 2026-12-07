// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.TokenAdminForm.bridgeSettingUnavailable': '此服务不提供代币当前的跨链桥设置，因此下方不会预填任何内容。应用后将完全按照您在此处的选择进行设置。',
    'screen.TokenAdminForm.callbackTokenFallback': '回收代币',
    'screen.TokenAdminForm.callbackWholeNumberUntilConfirmed': '在钱包确认{token}是否支持小数之前，回收数量必须为整数。',
    'screen.TokenAdminForm.descriptionPermanentlyLocked': '{tick}的描述已永久锁定，无法更新。',
    'screen.TokenAdminForm.enterNewDescription': '请输入新描述。',
    'screen.TokenAdminForm.enterNewOwnerAddress': '请输入新所有者地址。',
    'screen.TokenAdminForm.invalidBridgeSetting': '当前设置中包含{chains}，网络不接受这种拼写，因此不会开启任何网络。{remedy}',
    'screen.TokenAdminForm.invalidBridgeSettingCorrect': '请选择您所需的网络并应用更改以进行修正。',
    'screen.TokenAdminForm.invalidBridgeSettingFrozen': '设置已冻结，因此无法修正。',
    'screen.TokenAdminForm.invalidNewSupplyDestination': '新供应量的目标地址对{network}无效。',
    'screen.TokenAdminForm.invalidOwnerAddress': '这不是有效的{chainName}地址。请检查是否有拼写错误。',
    'screen.TokenAdminForm.typeLockPermanent': '输入 LOCK 以确认永久锁定。',
};

export default messages;
