// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.


import { describe, expect, it } from 'vitest';
import { contractHasStartup, deployRunsStartup, sourceMayExportStartup } from '../../../packages/core/src/flows/contractStartup.js';
import { sdkWithQuote } from '../../helpers/batchExecutePsbt.js';

const M = "meta:{name:'P',description:'P'}";
const SOURCES = {
    'method shorthand initialize(){}': `module.exports={${M},initialize(){},run(){return 1}};`,
    'function property': `module.exports={${M},initialize:function(){},run(){return 1}};`,
    'arrow function': `module.exports={${M},initialize:()=>{},run(){return 1}};`,
    'async method': `module.exports={${M},async initialize(){},run(){return 1}};`,
    'quoted key': `module.exports={${M},"initialize":function(){}};`,
    'shorthand { initialize }': `function initialize(){} module.exports={${M},initialize};`,
    'identifier value (minified)': `function a(){}module.exports={${M},initialize:a};`,
    'computed name': `const k='initialize';module.exports={${M},[k]:function(){}};`,
    'exports.initialize =': `exports.meta={name:'P',description:'P'};exports.initialize=function(){};`,
    'module.exports.initialize =': `module.exports={${M}};module.exports.initialize=function(){};`,
    'const api; module.exports=api': `const api={${M},initialize(){}};module.exports=api;`,
    'class instance': `class C{initialize(){}} const c=new C();c.meta={name:'P',description:'P'};module.exports=c;`,
    'Object.assign': `module.exports=Object.assign({${M}},{initialize(){}});`,
    'spread': `const b={initialize(){}};module.exports={${M},...b};`,
    'commented out': `module.exports={${M},/* initialize(){}, */ run(){return 1}};`,
    'only in a string': `module.exports={${M},run(){return 'initialize(){}'}};`,
    'exports replaced later without it': `module.exports={initialize(){}};module.exports={${M},run(){return 1}};`,
    'getter': `module.exports={${M},get initialize(){return 1}};`,
    'escaped name': `module.exports={${M},initi\\u0061lize(){}}`,
    'joined name': `module.exports={${M},['init'+'ialize'](){}}`,
    'name from a template': `module.exports={${M},run(){return 1}};module.exports[\`${'$'}{'initialize'}\`]=()=>1;`,
    'unreadable source': 'module.exports={',
    'a map written while running': `module.exports={${M},pay:function(a,b){var s={};s[a]=b;return {[a]:b};}}`,
    'division beside a pattern': `module.exports={${M},run:function(x){return x/2/3+(/['"]/.test(x)?1:0)}}`,
};
const inRun = (name) => `module.exports={${M},run:function(a,b){var m={};m[${name}]=1;return m}};`;
/** Computed names: only one that can be the start-up export counts. */
const COMPUTED = [
    ['two values around a colon', inRun('`${a}:${b}`'), false],
    ['a fixed start no start-up name has', inRun("'bal_'+a"), false],
    ['a fixed middle no start-up name has', inRun("a+'|'+b"), false],
    ['calls around a colon', inRun('`${a.toLowerCase()}:${b[0]}`'), false],
    ['a key made while loading', "const T={['k:'+x]:1};module.exports={meta:{}}", false],
    ['a start the name shares', inRun("'init'+a"), true],
    ['a changed text', inRun("'xinitialize'.slice(1)"), true],
    ['a choice', inRun("a?':'+a:b"), true],
    ['a value alone', inRun('`${a}`'), true],
    ['a text inside a template', inRun("`${'xinit'.slice(1)}ialize`"), true],
    ['a call before a value', inRun("f(':')+a"), true],
    ['a name in brackets', inRun("(a+':')"), true],
    ['a key of the exports', "const n='x';module.exports={[n]:function(){}}", true],
    ['an export by value', 'module.exports[n]=1', true],
    ['an export by a shared start', "module.exports['ini'+x]=1", true],
];
const WITHOUT = new Set(['commented out', 'only in a string', 'a map written while running', 'division beside a pattern']);
const sdk = sdkWithQuote('litecoin-mainnet', null);
const encoded = (code) => Buffer.from(code, 'utf8').toString('base64');

describe('start-up code in a contract source', () => {
    it.each(Object.entries(SOURCES))('%s', (name, source) => {
        const expected = !WITHOUT.has(name);
        expect(sourceMayExportStartup(source)).toBe(expected);
        expect(contractHasStartup(sdk, source)).toBe(expected);
        // The params, the built action string and the run reach one answer.
        expect(deployRunsStartup({ sdk, params: { VERSION: '0', CODE: source } })).toBe(expected);
        expect(deployRunsStartup({ sdk, actionString: `DEPLOY|0|${encoded(source)}|100000` })).toBe(expected);
        expect(deployRunsStartup({ sdk, params: {}, sourceCode: source })).toBe(expected);
    });

    it.each(COMPUTED)('reads a computed name: %s', (_name, source, expected) => {
        expect(sourceMayExportStartup(source)).toBe(expected);
    });

    it('counts constructor parameters as start-up code in every version but a part', () => {
        const plain = SOURCES['only in a string'];
        for (const params of [
            { VERSION: '0', CODE: plain, CONSTRUCTOR_PARAMS: ['a'] },
            { VERSION: '1', CODE: plain, CONSTRUCTOR_PARAMS: 'a' },
            { VERSION: '2', CODE_HASH: 'ab', CONSTRUCTOR_PARAMS: ['a'] },
        ]) expect(deployRunsStartup({ sdk, params, sourceCode: plain })).toBe(true);
        expect(deployRunsStartup({ sdk, actionString: `DEPLOY|0|${encoded(plain)}|100000|a` })).toBe(true);
        expect(deployRunsStartup({ sdk, actionString: `DEPLOY|1|${encoded(plain)}|100000||144|BURN` })).toBe(false);
        expect(deployRunsStartup({ sdk, params: { VERSION: '4', CODE_PART: 'a' } })).toBe(false);
    });

    it('says yes for a last part whose source nobody has', () => {
        expect(deployRunsStartup({ sdk, params: { VERSION: '2', CODE_HASH: 'ab' } })).toBe(true);
        expect(deployRunsStartup({ sdk, actionString: 'DEPLOY|2|ab|100000' })).toBe(true);
    });
});
