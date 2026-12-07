// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const messages = {
    'addressDiscovery.checking':
        "사용된 주소 확인 중 (전체 {total, plural, one {#개 네트워크} other {#개 네트워크}} 중 {done}개 확인됨)",
    'addressDiscovery.found':
        "{count, plural, =0 {사용된 다른 주소 없음} one {사용된 주소 #개 발견} other {사용된 주소 #개 발견}}",
    'addressDiscovery.failed': "{chains}에서 사용된 주소 확인을 완료할 수 없습니다. 다시 시도하세요",
    'addressDiscovery.action': "사용된 주소 확인",
};

export default messages;
