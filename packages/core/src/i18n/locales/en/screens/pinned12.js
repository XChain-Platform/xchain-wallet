// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../../store.js';

const messages = {
    'screen.pinned12.connectFailure': "Couldn't connect this site.",
    'screen.pinned12.licenseAgreement': 'By using XChain Platform you agree to the {licenseName}.',
    'screen.pinned12.licenseAsIs': "XChain Platform is provided as-is, without warranties. Keep access to your recovery phrase, any extra passphrase, and hardware wallet. Confirm transaction details because confirmed blockchain transactions can't be reversed.",
    'screen.pinned12.licenseFull': 'The full license is in {licenseFile} in the source repository. Continue only if you agree.',
    'screen.pinned12.licenseLocalLaws': "Software and tokens shown in XChain Platform may be subject to local laws on financial instruments, securities, money transmission, anti-money-laundering, or sanctions. Don't use the software where doing so is unlawful or to facilitate unlawful activity.",
    'screen.pinned12.licenseLocalRecovery': "XChain Platform keeps your recovery phrase on this device and doesn't upload it to a server. Store an offline copy in a safe place. XChain Platform and support can't retrieve it for you.",
    'screen.pinned12.licenseTax': "XChain Platform doesn't withhold or report taxes. You are responsible for your keys, transactions, and any tax or legal obligations.",
    'screen.pinned12.licenseThirdParty': 'Some XChain Platform features connect to third-party software, including hardware wallets and the dApp bridge. Those tools have their own security and reliability risks.',
    'screen.pinned12.licenseVerifyDownloads': 'Verify downloads from official XChain Platform sources and check the release signatures.',
};

addEnglish(messages);

export default messages;
