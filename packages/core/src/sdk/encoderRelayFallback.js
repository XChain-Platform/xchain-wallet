// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A keyed encoder refuses every call that carries no key, and a wallet cannot
// hold a server secret. The hub holds the key, so a refused call is replayed
// once through the hub's encoder relay, which adds the key server-side.
// An open encoder never refuses, so the same build works with or without a relay.

/** Path appended to the hub endpoint to reach the keyed encoder relay. */
export const ENCODER_RELAY_PATH = '/encoder';

const UNAUTHORIZED_RPC_CODE = -32001;

/**
 * True when the encoder refused the call for want of a key. The refusal is
 * issued before the body is read, so replaying the same call is side-effect free.
 *
 * @param {any} err
 * @returns {boolean}
 */
export function isEncoderUnauthorized(err) {
    if (!err || typeof err !== 'object') return false;
    return err.code === 'ENCODER_HTTP_401'
        || err.details?.rpcError?.code === UNAUTHORIZED_RPC_CODE;
}

/**
 * The relay endpoint for a hub endpoint, or '' when the hub is not a usable base.
 *
 * @param {string} hubUrl
 * @returns {string}
 */
export function encoderRelayUrl(hubUrl) {
    if (typeof hubUrl !== 'string' || !hubUrl.trim()) return '';
    return `${hubUrl.trim().replace(/\/+$/, '')}${ENCODER_RELAY_PATH}`;
}

/**
 * Route a key refusal on an encoder client's `rpc` through the relay. Every
 * encoder method funnels through `rpc`, so one hook covers compose, broadcast
 * and reads. Once a refusal is seen, later calls go to the relay first so each
 * call costs one request against the encoder's rate limit.
 *
 * @param {any} encoder         the direct encoder client, changed in place
 * @param {() => any} getRelay  returns the relay encoder client, built on first use
 * @returns {any} the same encoder
 */
export function installEncoderRelayFallback(encoder, getRelay) {
    if (!encoder || typeof encoder.rpc !== 'function' || encoder.__xcRelayFallback) return encoder;
    const direct = encoder.rpc;
    let useRelay = false;
    const viaRelay = (args, refusal) => {
        const relay = getRelay();
        if (!relay || typeof relay.rpc !== 'function') throw refusal;
        return Reflect.apply(relay.rpc, relay, args);
    };
    encoder.rpc = async function rpcWithRelayFallback(...args) {
        if (useRelay) return viaRelay(args, new Error('encoder relay unavailable'));
        try {
            return await Reflect.apply(direct, this, args);
        } catch (err) {
            if (!isEncoderUnauthorized(err)) throw err;
            useRelay = true;
            return viaRelay(args, err);
        }
    };
    Object.defineProperty(encoder, '__xcRelayFallback', { value: true });
    return encoder;
}
