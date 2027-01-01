// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// composeActionForConfirm (§5.3): the HOST half of the single-
// encode pipeline. Every SDK primitive the confirm pipeline needs -
// createAction, the encoder, the vault (for ADS settings), decomposePsbt,
// and decodeActionFromPsbt - lives host-side (the React tree only ever
// talks to the host over `messaging`, there is no client-side SDK). So
// compose AND the tamper check both run here, and the popup receives a
// already-tamper-verified HostComposeEnvelope.
//
//   composeForConfirm (build the one PSBT + resolve ADS/fee) ->
//   assertNoTamper (output-set + inline action-byte, HOST-side) ->
//   return the confirmation envelope
//
// A tamper failure THROWS (TamperDetectedError): it crosses the messaging
// boundary as a plain error and the invoking form renders it exactly like
// any other compose failure (§5.3.1 - compose failures reject unwrapped,
// the modal never opens). Reaching the return means the bytes the user is
// about to preview are the bytes that will be signed.

import { composeForConfirm } from './composeForConfirm.js';
import { isBareNativePayment } from './nativePayment.js';
import { assertNoTamper, TamperDetectedError } from './confirmChecks.js';
import { checkEnvelopeReveal, envelopeNetworkFees, envelopeRevealRefusalMessage } from './envelopeRevealCheck.js';
import { totalNetworkFeeSats, sumExactSats, exactSats } from './psbtNetworkFee.js';
import { satsToCoinDecimal } from './feeEstimate.js';
import { addressBalances } from './balances.js';
import { simulateAction } from '../decoder/txSimulator.js';
import { balancesFromSdk } from '../decoder/balanceAdapter.js';
import { withListRemovalDescriptions } from '../decoder/list_removal_description.js';
import { withContractCallDescriptions } from '../decoder/contract_call_description.js';
import { withDispenserSaleDescriptions } from '../decoder/dispenser_sale_description.js';
import { actionWarningIds } from './actionWarnings.js';
import { quoteContractActionInXchain, resolveDustThreshold } from '../sdk/nativeFeePreflight.js';
import { selectDeployConstructorFee } from './deployFeeQuote.js';
import { contractActionKind } from './feeQuoteRetry.js';

// The built PSBT is checked after the encoder has reserved its inputs. A check
// that refuses the bytes ends the compose without a confirm surface to hand the
// release back to, so the refusal gives the inputs back before it propagates.
async function releasingOnRefusal(composed, check) {
    try {
        return check();
    } catch (err) {
        try { await composed.releaseEncoderInputs?.(); } catch { /* the reservation lapses on its own */ }
        throw err;
    }
}

function hasOwnChangeOutput(outputs, expectedOutputs, ownAddresses) {
    const consumed = new Set();
    for (const expected of expectedOutputs?.addressed || []) {
        const expectedValue = exactSats(expected?.value);
        const index = expectedValue === null ? -1 : outputs.findIndex((output, outputIndex) => {
            const outputValue = exactSats(output?.value);
            return !consumed.has(outputIndex)
                && String(output?.address || '') === String(expected?.address || '')
                && outputValue !== null
                && outputValue === expectedValue;
        });
        if (index >= 0) consumed.add(index);
    }
    return outputs.some((output, outputIndex) => (
        !consumed.has(outputIndex)
        && output?.address
        && ownAddresses.has(output.address)
    ));
}

/**
 * @typedef {Object} ComposeActionForConfirmOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {{ action: string, params: object }} actionData
 * @property {import('../sdk/submitWithSigner.js').SubmitEncoderOpts} encoderOpts  must include pubkey
 * @property {string} source                     spender address (native-fee quote + own-change baseline)
 * @property {string[]} [ownAddresses]           wallet-owned addresses on this chain (change is allowed there)
 * @property {{ source?: string }|null} [signer]  the spending Address record; lets an oversized payload ride the Taproot envelope
 * @property {AbortSignal} [signal]
 * @property {boolean} [adsPayout]               false leaves the automatic donation out of the build
 * @property {boolean} [simulate]                false skips the balance read; `simulation` is then null
 */

/**
 * The confirmation surface receives this shape, not `ComposedAction`.
 *
 * `ComposedAction` is the INTERNAL shape composeForConfirm returns; the
 * envelope below drops three of its fields (`encoderOpts`, `carrierScripts`,
 * `approvedActionString` - host-side build material the popup neither needs nor can act on), carries
 * every other one (the envelope-shape tests hold each `ComposedAction`
 * property to "carried or on the drop list"), and adds the fields the
 * compose step never had: the target `chainId`, the exact fees
 * (`envelopeFees`, `networkFeeSats`, `protocolFeeSats`, `xchainFee`), the
 * projection (`simulation`), the decoded intent (`decoded`) and
 * `tamperVerified`. Declaring it as
 * `ComposedAction & { tamperVerified: true }` was wrong in both directions at
 * once, and the three shells each restated a nine-field subset of it whose
 * types also denied the nullability the bare-payment lane relies on. There is
 * no typecheck on these packages, so this typedef is the only contract there
 * is, and JSDoc alone cannot fail a build here. The key-set assertions in
 * `test/unit/flows/composeActionForConfirm.test.js` are what enforce it: they
 * read the @property names below back out of this file and compare them to the
 * keys the function actually returns, so a field added to one and not the
 * other is a red test rather than a fourth stale declaration.
 *
 * @typedef {Object} HostComposeEnvelope
 * @property {string|null} actionString      the composed action string; NULL on a bare native payment
 * @property {string|null} action            action name; NULL on a bare native payment
 * @property {number|string|null} version    action version; NULL on a bare native payment
 * @property {boolean} bareNativePayment     true when there is no XChain action, only a coin payment
 * @property {string} chainId                the chain these bytes were built for
 * @property {string} psbt                   the exact PSBT hex the modal previews and the signer signs
 * @property {string|null} encoding          the encoder's chosen encoding; NULL on a bare native payment
 * @property {object|null} quote             native-fee quote, when native-fee mode was active
 * @property {boolean} payFeeInNativeCoin    which lane pays the protocol fee
 * @property {boolean} xchainFeeChosen       true when the user chose the XCHAIN balance on a chain whose default is coin
 * @property {{ address: string, value: number|string }|null} deferredFeeOutput  protocol-fee output the reveal emits
 * @property {Array<{ address: string, value: number|string }>} deferredOutputs  every output the reveal emits
 * @property {{ change: string|null, rawData: string|null, rbf?: boolean|null, feePerKb?: number|null, fee?: number|null }|null} revealOpts     what the reveal must be built with
 * @property {string|null} revealPsbt       TAPROOT envelope reveal PSBT built against `psbt`; NULL off the envelope lane
 * @property {object|null} envelope         TAPROOT recovery record the submit path persists before the commit; NULL off the envelope lane
 * @property {{ commitFeeSats: number|null, revealFeeSats: number|null, totalFeeSats: number|null }|null} envelopeFees  TAPROOT only: each transaction's exact miner fee; NULL off the envelope lane
 * @property {object|null} oracleFeeQuote    Mode B dispenser oracle usage fee quote; NULL when none was priced
 * @property {object} adsPlan                resolved ADS plan
 * @property {ReturnType<typeof import('./confirmChecks.js').buildExpectedOutputs>} expectedOutputs
 * @property {(() => Promise<any>)|undefined} releaseEncoderInputs  releases the encoder's held inputs when this compose is rejected
 * @property {{ compressed: boolean, data?: string, rawData?: string }|null} compression  the encoder's transparent-compression report for these bytes; NULL when it did not report one
 * @property {Array<{ role: string, feeSats: number|string, rawVsize: number, adjustedVsize: number }>} transactionVsizes  miner-counted size of each returned PSBT
 * @property {number|null} networkFeeVsize    total miner-counted size used by the fee-rate line
 * @property {number|null} rawVsize           total raw unsigned size beside networkFeeVsize
 * @property {number|null} networkFeeSats    exact miner fee of the built bytes; NULL when not derivable
 * @property {number|null} dustChangeLimitSats  native payment only: the coin dust floor when no spendable change output was created
 * @property {number|null} protocolFeeSats   protocol fee in the native coin; NULL in XCHAIN-fee mode
 * @property {string|null} xchainFee         protocol fee in XCHAIN; NULL in native mode / unquotable
 * @property {boolean} protocolFeeKnownFree  true only when a valid quote positively reported zero
 * @property {{ deltas: object[], sideEffects: object[], notes: string[] }|null} simulation  NULL when uncomputable
 * @property {object|null} decoded           the intent described from the action string; NULL when undescribable
 * @property {string[]} actionWarnings       ids from flows/actionWarnings.js for what the parsed action does that cannot be taken back; empty when none
 * @property {true} tamperVerified          reaching the caller at all means the checks passed
 */

/**
 * The envelope as a shell receives it: MessageHost swaps the release function for a
 * single-use token, redeemed with `action.releaseEncoderInputs` (messaging.releaseEncoderInputs).
 *
 * @typedef {Omit<HostComposeEnvelope, 'releaseEncoderInputs'> & { releaseEncoderInputsToken?: string }} HostComposeWireEnvelope
 */

/**
 * @param {ComposeActionForConfirmOpts} opts
 * @returns {Promise<HostComposeEnvelope>}
 */
export async function composeActionForConfirm({
    vault, chainRegistry, sdkRegistry, chainId, actionData, encoderOpts, source, ownAddresses, signal, signer = null,
    adsPayout = true, simulate = true,
}) {
    if (!sdkRegistry) throw new Error('composeActionForConfirm: sdkRegistry is required');
    if (!chainRegistry) throw new Error('composeActionForConfirm: chainRegistry is required');
    if (!vault) throw new Error('composeActionForConfirm: vault is required');
    if (!actionData?.action) throw new Error('composeActionForConfirm: actionData.action is required');
    if (!encoderOpts?.pubkey) throw new Error('composeActionForConfirm: encoderOpts.pubkey is required');

    // Kick the balances read off CONCURRENTLY with the compose: the §5.2.3
    // deltas below need it, but it depends only on (chain, source), so
    // serializing it behind the encoder would add its round-trip to the
    // pre-open compose of every single action for no reason. Pre-rejected to
    // null so a dead explorer never fails the compose.
    const balancesPromise = source && simulate
        ? addressBalances({ vault, sdkRegistry, chainRegistry, chainId, address: source })
            .catch(() => null)
        : Promise.resolve(null);

    // The XCHAIN lane's own protocol-fee quote, for the confirm
    // screen's disclosure line.
    //
    // That line used to read only `report.quote.xchainFee`, i.e. the fee record
    // the Tier-1 dry run staged - and the dry run is BEST-EFFORT: it has a
    // 4000ms budget and the wallet drops the verdict when the indexer misses
    // it. So on a merely busy venue the fee silently stopped being disclosed
    // and the screen went back to quoting the miner fee alone, which is
    // that screen. Measured twice in one hour on the same action (campaign
    // §11.1).
    //
    // Asked here, concurrently, from the same `/feequote` call the NATIVE lane
    // sizes a real on-chain output from - a number good enough to spend is good
    // enough to display - and only in the XCHAIN lane, because the native lane
    // discloses its fee as a coin debit and must not also state it in XCHAIN.
    // Pre-rejected to null: a fee the wallet cannot quote is a line it does not
    // draw, never a compose that fails.
    // Skipped for a bare native payment for the same reason a later change skips the
    // dry run on one: there is no XChain action to price, and asking anyway
    // spends a round trip on the wallet's commonest operation.
    const quotable = source
        && !encoderOpts.payFeeInNativeCoin
        && !isBareNativePayment(actionData, chainRegistry.get(chainId));
    const xchainFeeStatePromise = quotable
        ? quoteXchainFeeState({
            sdkRegistry, chainId, actionData, source, signal,
            fundConstructor: encoderOpts.fundDeployConstructor,
            feeMode: encoderOpts.payFeeInNativeCoin === false ? 'xchain' : undefined,
        })
            .catch((err) => ({
                xchainFee: null,
                protocolFeeKnownFree: false,
                // The network's final refusal of a contract action ends the compose below.
                refusal: err?.name === 'NativeFeeForfeitError' ? err : null,
            }))
        : Promise.resolve({ xchainFee: null, protocolFeeKnownFree: false });

    const composed = await composeForConfirm({
        sdkRegistry, chainRegistry, vault, chainId, actionData, encoderOpts, source, signal, signer, adsPayout,
    });

    // Tamper check on the exact built PSBT, HOST-side (this is where
    // decomposePsbt + decodeActionFromPsbt live). Throws on any mismatch.
    // The source address always counts as own (encoder funds change back
    // to it when no explicit change address is supplied).
    const sdk = sdkRegistry.get(chainId);
    const own = new Set(Array.isArray(ownAddresses) ? ownAddresses : []);
    if (source) own.add(source);
    // §5.2.5: the EXACT fee of the PSBT that will broadcast, taken from the
    // built bytes rather than a rate estimate. Decomposed once here and reused
    // for the fee; null when an input value is missing from the PSBT, in which
    // case the UI falls back to its estimate and says so.
    //
    // totalNetworkFeeSats, not exactNetworkFeeSats, because a chunk-lane
    // action is TWO transactions and this PSBT is only the first. The reveal's
    // miner fee is pre-funded by the carrier outputs this PSBT creates, so it is
    // knowable here and belongs in the number the user is asked to approve.
    // Off the chunk lanes the two functions agree exactly.
    const decomposed = sdk.wallet.decomposePsbt(composed.psbt);
    // Everything the reveal re-emits as a real output, which is the WHOLE
    // deferred set and not the protocol fee alone: a Mode B dispenser's oracle
    // usage fee, an ADS donation and a native payment output all ride the reveal
    // too. Subtracting only the fee reported the rest of the carrier value as
    // miner fee, and the confirm screen presents that number as the exact
    // network fee - so a 1,000-sat commit fee carrying 6,000 sats of reveal
    // payments in an 8,000-sat carrier read as 8,000 instead of 3,000.
    //
    // Same precedence submitWithSigner applies when it BUILDS the reveal (the
    // whole set, else the fee alone, else nothing), so the number on screen and
    // the outputs on chain cannot come from different rules. The quote is the
    // last fallback, for an envelope from a composer that carries neither field.
    const revealOutputs = Array.isArray(composed.deferredOutputs) && composed.deferredOutputs.length
        ? composed.deferredOutputs
        : (composed.deferredFeeOutput ? [composed.deferredFeeOutput] : []);
    let networkFeeSats = totalNetworkFeeSats(decomposed, {
        carrierScripts: composed.carrierScripts,
        ownAddresses: own,
        // Sum exactly: a DOGE output can exceed 2^53, and a malformed value must read
        // as "fee unknown" (null), never as a zero that turns the carrier into miner fee.
        revealOutputSats: revealOutputs.length
            ? sumExactSats(revealOutputs.map((o) => o?.value))
            : (composed.quote?.requiredFeeSats ?? 0),
    });
    // The exact fee above already includes every input satoshi not returned by an
    // output. For a native payment with no change output, the encoder has therefore
    // folded any sub-dust remainder into that fee. Expected outputs are consumed
    // first so a self-payment is not mistaken for change merely because its
    // destination is wallet-owned.
    const dustFloor = resolveDustThreshold(sdk);
    const dustChangeLimitSats = composed.bareNativePayment
        && Number.isFinite(networkFeeSats)
        && dustFloor
        && !hasOwnChangeOutput(decomposed.outputs || [], composed.expectedOutputs, own)
        ? dustFloor
        : null;
    await releasingOnRefusal(composed, () => assertNoTamper({
        psbtHex: composed.psbt,
        expected: composed.expectedOutputs,
        ownAddresses: [...own],
        decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
        actionString: composed.actionString,
        // Self-sign byte-match: we already hold the intended action string and
        // only need to prove the PSBT's OP_RETURN encodes exactly those bytes,
        // so use the raw string extractor - NOT decodeActionFromPsbt, whose
        // fail-closed rest/multi-leg refusals are a CO-SIGNER policy concern and
        // would wrongly flag rest-field actions (EXECUTE, LIST) as tampered even
        // when the bytes are correct.
        decodeActionFromPsbt: (hex) => sdk.decoder.decodeActionStringFromPsbt(hex),
        // §5.3.2 check 3: the chunk lanes, which the byte-match above skips.
        // The scripts ride on the encoder's create_tx response, so they are
        // the ones it actually committed to, not a re-derivation. Passed as
        // the PSBT hex, which is what survives the host messaging boundary.
        psbt: composed.psbt,
        carrierScripts: composed.carrierScripts,
        // The payload the caller handed the encoder, not the stored form: the SDK
        // inflates the stored push and compares it to this, so the rawData push
        // is bound to the approved bytes rather than to whatever the encoder wrote.
        rawData: encoderOpts.rawData ?? null,
        rawDataCompressed: composed.compression?.compressed === true,
        network: sdk.config && sdk.config.network,
        verifyCarrierScripts: sdk.decoder.verifyCarrierScripts,
        rawDataMatches: sdk.decoder.rawDataMatches,
    }));

    // A Taproot envelope is two transactions signed on one Approve, so the
    // reveal is checked too and each transaction's own fee is stated.
    const envelopeFees = await releasingOnRefusal(composed, () => (composed.revealPsbt
        ? checkedEnvelopeFees({
            sdk, composed, commit: decomposed, own, rawData: encoderOpts.rawData ?? null,
        })
        : null));
    if (envelopeFees) networkFeeSats = envelopeFees.totalFeeSats;

    // §5.2.3 balance deltas. Computed HERE, not per-form, for the same reason
    // the tamper check is: this is where the SDK, the balances and the canonical
    // parse all live, so one implementation serves every confirm surface
    // instead of ~24 forms each wiring their own simulator (they all passed
    // `simulation={null}`, so the section was dead everywhere).
    //
    // Fed the PARSED COMPOSED action string, never the caller's form params
    // (§5.2.3): intent and deltas must provably read one canonical source. Uses
    // the exact fee from above, so the projected coin delta matches the fee the
    // user is shown. Best-effort: any failure leaves `simulation` null and the
    // section simply does not render, exactly as before.
    // A bare native payment has no action string to parse. Its
    // canonical source is the payment output itself, and the output-set
    // tamper check above has already proven the PSBT matches exactly the
    // outputs these params produced - so they are as canonical here as a
    // re-parse would be, and there is nothing else to read.
    let parsed = null;
    try {
        parsed = composed.bareNativePayment
            ? { ok: true, action: actionData.action, params: actionData.params }
            : sdk.decoder.parse(composed.actionString);
    } catch {
        parsed = null;
    }

    // §1.1 / §5.2.2: the INTENT the user reads is described from that same
    // parsed composed action, for the same reason the deltas are.
    //
    // It was not, until now. Every form built its own `decoded` by calling
    // `decodeAction` on its FORM PARAMS and passing it down, which is exactly
    // the "renders from form state or a caller's claimed intent" that §1
    // forbids - and the deltas' own comment claimed intent already read one
    // canonical source with them. Describing what was actually composed makes
    // that true, and makes it true ONCE instead of per form: the VOTE
    // mirror and the MESSAGE ciphertext both needed bespoke fixes to keep the
    // rendered intent honest, and a surface that describes the composed bytes
    // needs none.
    //
    // Described by `sdk.decoder.describe`, not by the wallet's own
    // copy of it. §3.2 promoted the describer to the SDK precisely so the
    // words a signer reads come from the same library that parsed the bytes,
    // and a second implementation is a second thing to drift: the SDK's
    // covers 30 actions to the wallet copy's 13 (ORDER, SWAP, STAKE, VOTE,
    // DEPLOY, EXECUTE and the rest were all landing on the generic
    // "no plain-English summary available" fallback on the signing screen).
    // `ownAddresses` is passed because §3.2's extended ctx marks a
    // destination the user already owns, which is the cheapest way to catch
    // a send that is not going where the signer thinks.
    let decoded = null;
    try {
        if (parsed?.ok) {
            decoded = sdk.decoder.describe(parsed, {
                chainId,
                chainRegistry,
                ownAddresses: [...own],
            });
            decoded = withListRemovalDescriptions(decoded, parsed);
            decoded = withContractCallDescriptions(decoded, parsed);
            decoded = withDispenserSaleDescriptions(decoded, parsed);
        }
    } catch {
        // Leave it null: the confirm screen takes no caller-supplied `decoded`,
        // so an undescribable action cannot be approved there, rather than
        // showing intent rebuilt from form params (which §1.1 forbids).
        decoded = null;
    }

    // The miner fee is not the whole cost. A fee-bearing action
    // (ISSUE, the BET_* and VM_* families, per-recipient AIRDROP/DIVIDEND)
    // also pays a protocol fee, and `networkFeeSats` cannot see it: in
    // native-coin mode it is an extra OUTPUT to FEE_DESTINATION, and
    // `inputs - outputs` excludes outputs by construction. The quote that
    // sized that output is right here on the envelope, so the projection
    // gets the same number the transaction pays. Null in XCHAIN-fee mode -
    // no quote was fetched there, and the simulator must stay silent rather
    // than project a fee it does not know.
    const protocolFeeSats = Number(composed.quote?.requiredFeeSats);
    const protocolFee = Number.isFinite(protocolFeeSats) && protocolFeeSats > 0
        ? { amount: satsToCoinDecimal(protocolFeeSats) }
        : null;

    // And only for the disclosure LINE: the XCHAIN-lane fee is not fed
    // to the simulator above. The projection folds a fee into a balance row,
    // and in this lane the debit is contingent on acceptance rather than spent
    // on broadcast, so it belongs in a sentence that can say so. Kept as the
    // wire's own 8dp string; the line trims it for display and never parses it
    // through a float.
    const quotedFeeState = await xchainFeeStatePromise;
    if (quotedFeeState.refusal) {
        try { await composed.releaseEncoderInputs?.(); } catch { /* the reservation lapses on its own */ }
        throw quotedFeeState.refusal;
    }
    const xchainFee = quotedFeeState.xchainFee;
    const protocolFeeKnownFree = quotedFeeState.protocolFeeKnownFree
        || knownFreeProtocolFeeQuote(composed.quote);

    let simulation = null;
    try {
        const sdkBalances = await balancesPromise;
        if (parsed?.ok && sdkBalances) {
            simulation = simulateAction({
                action: parsed.action,
                params: parsed.params,
                balances: balancesFromSdk(sdkBalances),
                // NULL, not '0'. `networkFeeSats` is null exactly when the fee
                // could not be read from the built bytes (a PSBT missing an
                // input value, a carrier count that does not match the scripts),
                // and '0' told the simulator the transaction was free: a 1 BTC
                // send from 10 BTC then projected a flat 10 -> 9 with the charge
                // nowhere on the screen and nothing saying it was missing. The
                // same rule as the catch below, one step earlier: a number the
                // wallet cannot compute is absent, never a zero.
                feeEstimate: Number.isFinite(networkFeeSats)
                    ? satsToCoinDecimal(networkFeeSats)
                    : null,
                protocolFee,
                source,
                chainId,
                chainRegistry,
            });
        }
    } catch {
        // Leave simulation null: a delta the wallet cannot compute must be
        // absent, never a zero that reads as "nothing changes".
        simulation = null;
    }

    // Keep only what the confirmation surface needs. Reject retains the release
    // callback so the encoder does not hold inputs after the action is abandoned.
    return {
        actionString: composed.actionString,
        action: composed.action,
        version: composed.version,
        // Lets the confirm surface describe the payment directly and skip
        // pre-flight: there is no XChain action here to dry-run.
        bareNativePayment: !!composed.bareNativePayment,
        // The chain these bytes were built for. Carried so display code can
        // resolve chain-scoped formatting (the native ticker for the §5.2.5 fee
        // line) from the envelope itself, instead of every one of the ~24
        // confirm call sites having to thread it separately.
        chainId,
        psbt: composed.psbt,
        encoding: composed.encoding,
        quote: composed.quote,
        // WHICH LANE these bytes pay the protocol fee through. It has to cross
        // the boundary, and this whitelist is where D-119 actually broke: the
        // compose knew, the confirm screen did not, so the network dry run was
        // asked about the chain default and told a payer with no XCHAIN that a
        // correct action would fail. A field the popup cannot see may as well
        // not exist.
        payFeeInNativeCoin: !!composed.payFeeInNativeCoin,
        // The line above is false for every action composed without a flag, so
        // a stated XCHAIN choice needs its own field: only then may the dry run
        // be asked about the XCHAIN lane instead of the chain's default.
        xchainFeeChosen: encoderOpts.payFeeInNativeCoin === false,
        // The protocol fee output the two-phase lane moved to the
        // reveal. Rides the envelope so the form can hand it back on Approve
        // and the submit path attaches it without re-quoting.
        deferredFeeOutput: composed.deferredFeeOutput || null,
        // ...and every OTHER output the commit reserved but did not emit (a Mode B
        // dispenser's oracle usage fee, an ADS donation, a native payment output).
        // Left out of the envelope they were burned as miner fee on the reveal.
        deferredOutputs: composed.deferredOutputs || [],
        // The change (and rawData) the phase-2 reveal has to be built with to
        // agree with this commit. The full `encoderOpts` is still dropped below;
        // this is the one slice the submit path cannot re-derive, because it
        // builds the reveal fresh from opts that never saw the rotated change.
        revealOpts: composed.revealOpts || null,
        // A TAPROOT envelope's reveal and recovery record. Approve signs the reveal
        // and persists the record before the commit goes out, and refuses the
        // commit when either is missing, so dropping them here refuses every envelope.
        revealPsbt: composed.revealPsbt || null,
        envelope: composed.envelope || null,
        // The commit and reveal fees, so the confirm screen can show both
        // transactions rather than one total.
        envelopeFees,
        // The oracle usage fee a Mode B dispenser pays as a real coin output,
        // which neither fee line nor the projection covers; the confirm screen
        // names it from this quote.
        oracleFeeQuote: composed.oracleFeeQuote || null,
        adsPlan: composed.adsPlan,
        expectedOutputs: composed.expectedOutputs,
        releaseEncoderInputs: composed.releaseEncoderInputs,
        // The encoder's compression report for these bytes: the submit path
        // hands it to the success screen's stored-size line, and this envelope
        // is its only route there.
        compression: composed.compression || null,
        transactionVsizes: composed.transactionVsizes || [],
        networkFeeVsize: composed.networkFeeVsize ?? null,
        rawVsize: composed.rawVsize ?? null,
        // §5.2.5: exact fee in the chain's smallest unit, or null when the PSBT
        // does not carry every input value. Never a rate estimate.
        networkFeeSats,
        // The review uses this to explain why the exact fee can be higher than
        // the selected rate implies. It states the bound, not an invented
        // remainder amount, because a no-change transaction can also spend its
        // inputs exactly.
        dustChangeLimitSats,
        // The action's own protocol fee in the chain's smallest unit,
        // when it is being paid in the native coin and therefore known. Null
        // in XCHAIN-fee mode, which pays no coin output.
        protocolFeeSats: protocolFee ? protocolFeeSats : null,
        // The same fee in XCHAIN, when THAT is the lane paying it. The
        // confirm screen's disclosure line prefers the dry run's own staged fee
        // record and falls back to this, so the fee stays on screen when the
        // dry run does not answer. Null in native mode and whenever the quote
        // was unavailable, refused or zero.
        xchainFee,
        // A supported, valid zero quote is different from a missing quote. It
        // proves the composed action carries no protocol fee, including an
        // ISSUE that updates a token the indexer already knows.
        protocolFeeKnownFree,
        // §5.2.3: projected balance deltas, or null when they could not be
        // computed. Never a zero that would read as "nothing changes".
        simulation,
        // §1.1 / §5.2.2: the intent, described from the composed action
        // string. Null when it could not be described, in which case the
        // confirm screen shows no intent line (there is no caller fallback).
        decoded,
        // What the parsed composed action does that cannot be taken back, as
        // registry ids the confirm screen turns into one notice card. Read
        // from the same parse as the intent, so the warning names these bytes.
        actionWarnings: parsed?.ok && !composed.bareNativePayment ? actionWarningIds(parsed) : [],
        tamperVerified: true,
    };
}

/**
 * Check a composed envelope reveal and return both transactions' fees.
 *
 * Throws TamperDetectedError when the reveal does not spend the commit's
 * envelope output, pays an address outside the wallet, or carries any action
 * other than the approved one: the user signs it on the same Approve, so an
 * unchecked reveal would be an unchecked signature.
 *
 * The reveal's payload push is bound to `rawData`, the bytes the caller handed
 * the encoder, and not to the stored form the encoder may have deflated.
 *
 * @returns {{ commitFeeSats: number|null, revealFeeSats: number|null, totalFeeSats: number|null }}
 */
function checkedEnvelopeFees({ sdk, composed, commit, own, rawData }) {
    const reveal = sdk.wallet.decomposePsbt(composed.revealPsbt);
    const verdict = checkEnvelopeReveal({
        commit,
        reveal,
        envelope: composed.envelope,
        ownAddresses: own,
        actionString: composed.actionString,
        approvedActionString: composed.approvedActionString ?? composed.actionString,
        rawData,
        // The co-signer decoder reads the envelope leaf; the inline extractor
        // the commit check uses cannot see it.
        decodeRevealAction: () => sdk.decoder.decodeActionFromPsbt(composed.revealPsbt),
        revealPsbt: composed.revealPsbt,
        network: sdk.config && sdk.config.network,
        assertEnvelopeCarrierBinding: sdk.decoder.assertEnvelopeCarrierBinding,
    });
    if (!verdict.ok) {
        throw new TamperDetectedError(
            envelopeRevealRefusalMessage(verdict.reason),
            { reason: verdict.reason, decodeReason: verdict.decodeReason });
    }
    return envelopeNetworkFees(commit, reveal);
}

/**
 * The action's protocol fee state in XCHAIN, including whether a valid quote
 * positively said the action is free.
 *
 * Read through `sdk.quoteNativeFee`, whose name is about the lane it was built
 * for rather than what it returns: `/feequote` answers `xchainFee` in every
 * payment mode, because the fee row is XCHAIN-denominated and the mode only
 * decides how it settles.
 *
 * The display amount is null, never zero and never a guess, on every unusable answer:
 *   - a quote the indexer refused (`supported: false` / `valid: false`), whose
 *     `xchainFee` is either absent or about an action that will not run. The
 *     native lane REFUSES to sign on those (NativeFeeForfeitError) because it
 *     is about to spend coin; this one only draws a line, so it stays quiet and
 *     leaves the dry run's own verdict to say what is wrong;
 *   - `valid: null`, which is the third answer, not a failure (DEPLOY/EXECUTE
 *     are priced from the gas schedule without a dry run) - so those DO get a
 *     line, and the unverified-ness is already stated elsewhere on the screen;
 *   - a zero fee. Its amount stays null while `protocolFeeKnownFree` preserves
 *     the positive result so the confirmation screen does not call it unavailable.
 */
async function quoteXchainFeeState({ sdkRegistry, chainId, actionData, source, signal, fundConstructor, feeMode }) {
    const sdk = sdkRegistry.get(chainId);
    if (!sdk || typeof sdk.quoteNativeFee !== 'function') {
        return { xchainFee: null, protocolFeeKnownFree: false };
    }
    const quote = selectDeployConstructorFee(
        contractActionKind(actionData)
            ? await quoteContractActionInXchain({ sdk, actionData, source, signal, feeMode })
            : await sdk.quoteNativeFee(actionData, { source, signal }),
        {
            sdk,
            action: actionData?.action,
            params: actionData?.params,
            fundConstructor,
        },
    );
    if (!quote || quote.supported === false || quote.valid === false) {
        return { xchainFee: null, protocolFeeKnownFree: false };
    }
    const raw = quote.xchainFee;
    if (raw === undefined || raw === null) {
        return { xchainFee: null, protocolFeeKnownFree: false };
    }
    const amount = String(raw).trim();
    // A plain non-negative decimal. Tested as a STRING: an 8dp fee through a
    // float is the one thing a fee display must not do.
    if (!/^\d+(\.\d+)?$/.test(amount)) {
        return { xchainFee: null, protocolFeeKnownFree: false };
    }
    if (!/[1-9]/.test(amount)) {
        return {
            xchainFee: null,
            protocolFeeKnownFree: quote.valid === true,
        };
    }
    return { xchainFee: amount, protocolFeeKnownFree: false };
}

function knownFreeProtocolFeeQuote(quote) {
    if (!quote || quote.supported === false || quote.valid !== true) return false;
    const raw = quote.xchainFee;
    if (raw === undefined || raw === null) return false;
    return /^0+(?:\.0+)?$/.test(String(raw).trim());
}
