// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'manageToken.sellName.priceTooLarge': '价格过大。网络最多允许小数点前有 {digits} 位数字。',
    'manageToken.sellName.priceAboveSupply': '价格不能超过可能存在的 {supply} {tick} 总供应量。',
};
addEnglish(messages);
export default messages;
