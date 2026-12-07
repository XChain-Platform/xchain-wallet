// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'pwaInstall.installApp': '安装应用',
    'pwaInstall.addToHomeScreen': '添加到主屏幕',
    'pwaInstall.addToHomeScreenSummary': '在此设备上安装此钱包',
    'pwaInstall.manualStepsSummary': '按照浏览器的安装步骤操作',
    'pwaInstall.iosTitle': '将 XChain Wallet 添加到主屏幕',
    'pwaInstall.iosSafariSteps': '点按“共享”，然后点按“添加到主屏幕”。',
    'pwaInstall.iosChromeSteps': '点按地址栏中的“共享”，然后点按“添加到主屏幕”。',
    'pwaInstall.otherBrowserSteps': '打开浏览器菜单，然后选择“安装应用”或“添加到主屏幕”。',
    'pwaInstall.dismissIosHint': '关闭安装说明。',
};
addEnglish(messages);
export default messages;
