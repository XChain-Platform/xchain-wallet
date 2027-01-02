// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Every form that lets the user pick a network fee starts from the choice saved
// in Settings. The list below names those forms. A new fee picker fails here
// until it takes its choice from useFeeChoice and is added to the list.

import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';
import { describe, expect, it } from 'vitest';
import { cachedSourceFiles } from '../../helpers/sourceScan.js';

const traverse = _traverse.default || _traverse;

// The fee pickers each file draws.
const FEE_PICKERS = Object.freeze({
    'components/PlaceOrderPanel.jsx': 1,
    'routes/AddressPreferencesForm.jsx': 1,
    'routes/AdvancedActionsForm.jsx': 1,
    'routes/AirdropForm.jsx': 1,
    'routes/AttachContentForm.jsx': 1,
    'routes/BatchComposerForm.jsx': 1,
    'routes/BetFeedDetail.jsx': 1,
    'routes/BridgeMoveForm.jsx': 1,
    'routes/BroadcastForm.jsx': 1,
    'routes/CallbackForm.jsx': 1,
    'routes/CoinpayForm.jsx': 1,
    'routes/ComposeMessage.jsx': 1,
    'routes/ContractFundsForm.jsx': 1,
    'routes/ControllerBindForm.jsx': 1,
    'routes/CreateBetFeedForm.jsx': 1,
    'routes/CreateOrderForm.jsx': 1,
    'routes/CreatePollForm.jsx': 1,
    'routes/CrossChainOrderForm.jsx': 1,
    'routes/CrossChainSwapForm.jsx': 1,
    'routes/DelegateVoteForm.jsx': 1,
    'routes/DeployContractForm.jsx': 1,
    'routes/DestroyForm.jsx': 1,
    'routes/DispenserDetail.jsx': 1,
    'routes/DispenserForm.jsx': 1,
    'routes/DividendForm.jsx': 1,
    'routes/ExecuteContractForm.jsx': 1,
    'routes/GatedPublishForm.jsx': 1,
    'routes/IssueTokenForm.jsx': 1,
    'routes/LargeMultiSend.jsx': 1,
    'routes/LinkForm.jsx': 1,
    // Create, Edit and Fork, and Share. Union and Transfer take no fee pick.
    'routes/ListCreateForm.jsx': 3,
    'routes/MintForm.jsx': 1,
    'routes/MultisigSendForm.jsx': 1,
    'routes/OracleConsole.jsx': 2,
    'routes/OracleForm.jsx': 1,
    'routes/ParallelComposer.jsx': 1,
    'routes/PollDetail.jsx': 1,
    'routes/ProjectRosterForm.jsx': 1,
    'routes/PublishFileForm.jsx': 1,
    'routes/SellOwnershipForm.jsx': 1,
    'routes/Send.jsx': 1,
    'routes/SleepForm.jsx': 1,
    'routes/StakingForm.jsx': 1,
    'routes/SwapForm.jsx': 1,
    'routes/SweepForm.jsx': 1,
    'routes/TokenAdminForm.jsx': 1,
    'routes/TradeOwnerActionForm.jsx': 1,
    'routes/UnbindForm.jsx': 1,
});

// Large Send shows its totals from a live quote that has to land together with
// the saved choice, so it reads that choice itself, from the same function.
const READS_IT_ITSELF = new Set(['routes/LargeMultiSend.jsx']);

const SHARED = 'core/src/shared/';
const SKIP = /^(web\/src\/style-guide\/|core\/src\/shared\/components\/formStandard\/FeeSection\.jsx|core\/src\/ui\/FeeSelector\.jsx)/;

function attribute(node, name) {
    return node.attributes.find((item) => item.type === 'JSXAttribute' && item.name.name === name)?.value?.expression ?? null;
}

/** The fee pickers of one source, each with the call its value comes from. */
function feePickers(source) {
    const found = [];
    traverse(parse(source, { sourceType: 'module', plugins: ['jsx'] }), {
        JSXOpeningElement(path) {
            const { node } = path;
            if (!['FeeSection', 'FeeSelector'].includes(node.name.name) || attribute(node, 'fixedFee')) return;
            const value = attribute(node, 'value');
            const init = value?.type === 'Identifier' ? path.scope.getBinding(value.name)?.path.node.init : null;
            found.push(init?.type === 'CallExpression' ? init.callee.name : null);
        },
    });
    return found;
}

const pickers = cachedSourceFiles('packages', '**/*.jsx')
    .filter(({ relativePath, source }) => !SKIP.test(relativePath) && /<Fee(Section|Selector)\b/.test(source))
    .map(({ relativePath, source }) => [relativePath.replace(SHARED, ''), feePickers(source), source])
    .filter(([, found]) => found.length > 0);

describe('the saved fee reaches every form with a fee picker', () => {
    it('lists every fee picker in the wallet', () => {
        expect(Object.fromEntries(pickers.map(([file, found]) => [file, found.length]))).toEqual(FEE_PICKERS);
    });

    it.each(pickers)('%s starts from the saved choice', (file, found, source) => {
        if (READS_IT_ITSELF.has(file)) {
            expect(source).toMatch(/savedFeeChoice\(\{ settings, chainId: feeChainId/);
            return;
        }
        expect(found).toEqual(found.map(() => 'useFeeChoice'));
    });

    it('notices a form that keeps a fee choice of its own', () => {
        const own = `function Form() {
            const [pick, setPick] = useState({ mode: 'normal' });
            return <FeeSection value={pick} onChange={setPick} />;
        }`;
        expect(feePickers(own)).toEqual(['useState']);
    });
});
