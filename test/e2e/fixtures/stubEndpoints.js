// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';

import { bitcoinDescriptors } from '../../../packages/core/src/registry/descriptors/bitcoin.js';

export const STUB_CHAIN_ID = 'bitcoin-regtest';
export const STUB_COIN = 'RBTC';
export const STUB_TICK = 'BTC';
export const STUB_BALANCE = '12.34567891';

const descriptor = bitcoinDescriptors.find(({ id }) => id === STUB_CHAIN_ID);
const testServerKey = createPrivateKey({
    key: Buffer.from(readFileSync(
        new URL('./stub-endpoints-test-key.pk8', import.meta.url),
        'ascii',
    ), 'base64'),
    format: 'der',
    type: 'pkcs8',
});
const testServerKeyPem = testServerKey.export({ type: 'pkcs8', format: 'pem' });
const responseHeaders = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'content-type': 'application/json',
};

function derLength(length) {
    if (length < 0x80) return Buffer.from([length]);
    const bytes = [];
    for (let value = length; value > 0; value >>= 8) bytes.unshift(value & 0xff);
    return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function der(tag, ...parts) {
    const body = Buffer.concat(parts);
    return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}

function utcTime(date) {
    const value = date.toISOString()
        .replace(/^(\d{2})(\d{2})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2}).*$/, '$2$3$4$5$6$7Z');
    return der(0x17, Buffer.from(value, 'ascii'));
}

function testCertificate() {
    const sequence = (...parts) => der(0x30, ...parts);
    const signatureAlgorithm = sequence(Buffer.from('06082a8648ce3d040302', 'hex'));
    const commonName = sequence(
        Buffer.from('0603550403', 'hex'),
        der(0x0c, Buffer.from('127.0.0.1')),
    );
    const name = sequence(der(0x31, commonName));
    const serial = randomBytes(16);
    serial[0] = (serial[0] & 0x7f) || 1;
    const now = Date.now();
    const subjectPublicKey = createPublicKey(testServerKey).export({ type: 'spki', format: 'der' });
    const subjectAlternativeName = sequence(
        Buffer.from('0603551d11', 'hex'),
        der(0x04, sequence(Buffer.from([0x87, 0x04, 127, 0, 0, 1]))),
    );
    const extendedKeyUsage = sequence(
        Buffer.from('0603551d25', 'hex'),
        der(0x04, sequence(Buffer.from('06082b06010505070301', 'hex'))),
    );
    const tbsCertificate = sequence(
        der(0xa0, Buffer.from('020102', 'hex')),
        der(0x02, serial),
        signatureAlgorithm,
        name,
        sequence(utcTime(new Date(now - 60_000)), utcTime(new Date(now + 86_400_000))),
        name,
        subjectPublicKey,
        der(0xa3, sequence(subjectAlternativeName, extendedKeyUsage)),
    );
    const certificate = sequence(
        tbsCertificate,
        signatureAlgorithm,
        der(0x03, Buffer.concat([Buffer.from([0]), sign('sha256', tbsCertificate, testServerKey)])),
    );
    const base64 = certificate.toString('base64').match(/.{1,64}/g).join('\n');
    return `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`;
}

function json(response, body, statusCode = 200) {
    response.writeHead(statusCode, responseHeaders);
    response.end(JSON.stringify(body));
}

async function requestBody(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (chunks.length === 0) return null;
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        return null;
    }
}

function statusBody() {
    return {
        available: { [STUB_COIN]: true },
        supported: { [STUB_COIN]: true },
        stale: { [STUB_COIN]: false },
        last_block: { [STUB_COIN]: 100 },
        last_block_time: { [STUB_COIN]: Math.floor(Date.now() / 1000) },
        decoder_lag_blocks: { [STUB_COIN]: 0 },
        tip_age_seconds: { [STUB_COIN]: 0 },
        replica_halted: { [STUB_COIN]: false },
    };
}

function balanceEntry(confirmed = STUB_BALANCE) {
    return {
        balances: { total: 0, data: [] },
        address: { balances: { confirmed, pending: '0', received: confirmed } },
        error: null,
    };
}

export const DEFAULT_REGTEST_ORIGIN = /^http:\/\/localhost:(18080|10000|3123|3223)\//;

function coinFromPath(pathname) {
    return /^\/([A-Z]+)\//.exec(pathname)?.[1] ?? STUB_COIN;
}

function defaultRegtestAnswer(method, pathname, body) {
    const coin = coinFromPath(pathname);
    if (method === 'GET' && pathname === '/status') {
        return { status: 'healthy', tracker_reachable: true, tracker_synced: true, tracker_lag: 0 };
    }
    if (method === 'GET' && /(?:\/api)?\/status$|\/api\/(?:available-coins|available)$/.test(pathname)) {
        return Object.fromEntries(Object.entries(statusBody()).map(([key, value]) => (
            [key, { [coin]: value[STUB_COIN] }]
        )));
    }
    if (method === 'POST' && pathname === `/${coin}/api/balances`) {
        const addresses = Array.isArray(body?.addresses) ? body.addresses : [];
        return Object.fromEntries(addresses.map((address) => [address, balanceEntry('0')]));
    }
    if (method === 'GET' && pathname.startsWith(`/${coin}/api/address/`)) return balanceEntry('0').address;
    if (method === 'GET' && pathname.startsWith(`/${coin}/api/balances/`)) return { total: 0, data: [] };
    if (method === 'POST' && body?.method === 'ping') return { jsonrpc: '2.0', id: body.id ?? 1, result: true };
    return null;
}

/**
 * Answers the default regtest service ports for the other regtest networks with
 * empty balances. Anything it cannot answer falls through to the refusing route
 * registered before it.
 */
export async function serveDefaultRegtestEndpoints(page) {
    await page.route(DEFAULT_REGTEST_ORIGIN, async (route) => {
        const request = route.request();
        if (request.method() === 'OPTIONS') {
            await route.fulfill({ status: 204, headers: responseHeaders });
            return;
        }
        let body = null;
        try {
            body = request.postDataJSON();
        } catch {
            body = null;
        }
        const answer = defaultRegtestAnswer(request.method(), new URL(request.url()).pathname, body);
        if (answer === null) {
            await route.fallback();
            return;
        }
        await route.fulfill({ status: 200, headers: responseHeaders, body: JSON.stringify(answer) });
    });
}

export async function startStubEndpoints() {
    const requests = [];
    const server = createServer({ key: testServerKeyPem, cert: testCertificate() }, async (request, response) => {
        const url = new URL(request.url, 'https://127.0.0.1');
        const body = await requestBody(request);
        requests.push({ method: request.method, pathname: url.pathname, body });

        if (url.pathname.startsWith('/unreachable')) {
            request.socket.destroy();
            return;
        }
        if (request.method === 'OPTIONS') {
            response.writeHead(204, responseHeaders);
            response.end();
            return;
        }
        if (request.method === 'GET' && url.pathname === '/api/v1/chain-registry') {
            json(response, {
                schema_version: 1,
                generatedAt: new Date().toISOString(),
                descriptors: [descriptor],
            });
            return;
        }
        if (request.method === 'GET' && /(?:\/api)?\/status$/.test(url.pathname)) {
            json(response, url.pathname === '/status'
                ? { status: 'healthy', tracker_reachable: true, tracker_synced: true, tracker_lag: 0 }
                : statusBody());
            return;
        }
        if (request.method === 'GET' && /\/api\/(?:available-coins|available)$/.test(url.pathname)) {
            json(response, statusBody());
            return;
        }
        if (request.method === 'POST' && url.pathname === `/${STUB_COIN}/api/balances`) {
            const addresses = Array.isArray(body?.addresses) ? body.addresses : [];
            json(response, Object.fromEntries(addresses.map((address, index) => [
                address,
                balanceEntry(index === 0 ? STUB_BALANCE : '0'),
            ])));
            return;
        }
        if (request.method === 'GET' && url.pathname.startsWith(`/${STUB_COIN}/api/address/`)) {
            json(response, balanceEntry().address);
            return;
        }
        if (request.method === 'GET' && url.pathname.startsWith(`/${STUB_COIN}/api/balances/`)) {
            json(response, { total: 0, data: [] });
            return;
        }
        if (request.method === 'POST' && body?.method === 'ping') {
            json(response, { jsonrpc: '2.0', id: body.id ?? 1, result: true });
            return;
        }
        json(response, { error: 'not found' }, 404);
    });

    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    const origin = `https://127.0.0.1:${address.port}`;

    return {
        explorerUrl: origin,
        encoderUrl: origin,
        hubUrl: origin,
        unreachableUrl: `${origin}/unreachable`,
        requests,
        async close() {
            server.closeAllConnections();
            server.close();
            await once(server, 'close');
        },
    };
}
