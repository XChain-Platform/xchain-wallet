// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: MIT

import type { Balance, ErrorCode } from './index.ts';

export type RequestMethod = 'login' | 'signMessage' | 'signAction' | 'signPsbt';
export type JsonValue = null | boolean | number | string | JsonValue[] | {
    [key: string]: JsonValue;
};

export interface RequestOptions {
    id?: string;
    return?: string;
    callback?: string;
    state?: string;
    exp?: number;
    app?: { name: string };
    browser?: 'chrome' | 'firefox' | 'edge' | 'safari' | 'samsung';
    now?: number;
    developerMode?: boolean;
    randomBytes?: (length: number) => Uint8Array;
}

export interface RequestEnvelope {
    v: 1;
    id: string;
    method: RequestMethod;
    params: object;
    exp: number;
    return?: string;
    callback?: string;
    state?: string;
    app?: { name: string };
    browser?: RequestOptions['browser'];
}

export interface ReturnEnvelope<T = JsonValue> {
    v?: 1;
    id: string;
    method?: RequestMethod;
    ok: boolean;
    result?: T;
    error?: string | { code: string; message?: string };
    state?: string;
    claim: string;
}

export declare class RequestCodecError extends TypeError {
    constructor(code: string, message: string);
    code: string;
}

export declare const REQUEST_LINK_MAX_CHARS: number;
export declare const REQUEST_TARGET_MAX_CHARS: number;
export declare const REQUEST_EXP_MAX_MS: number;
export declare const REQUEST_DEFAULT_EXP_MS: number;
export declare const REQUEST_JSON_MAX_DEPTH: number;

export declare function buildRequest(
    method: RequestMethod,
    params: object,
    options?: RequestOptions,
): RequestEnvelope;
export declare function buildRequest(
    request: { method: RequestMethod; params: object } & RequestOptions,
    options?: RequestOptions,
): RequestEnvelope;
export declare function requestLink(envelope: RequestEnvelope, options?: Pick<RequestOptions, 'now' | 'developerMode'>): string;
export declare function parseRequest(text: string, options?: Pick<RequestOptions, 'now' | 'developerMode'>): RequestEnvelope;
export declare function parseReturn<T = JsonValue>(text: string): ReturnEnvelope<T> | null;

export interface ClientOptions {
    window?: Window & typeof globalThis;
    storage?: Storage;
    origin?: string;
    platform?: 'android' | 'ios' | 'desktop';
    fetch?: typeof fetch;
    explorerUrl?: string;
    now?: number;
    randomBytes?: (length: number) => Uint8Array;
}

export interface ClientRequestOptions extends RequestOptions {
    callback?: string;
    return?: string;
}

export interface ClientSuccess<T = unknown> {
    ok: true;
    method?: RequestMethod;
    result: T;
    solicited: boolean;
}

export type ClientError = ErrorCode | string | { code: string; message?: string };

export interface ClientFailure {
    ok: false;
    error: ClientError;
    message?: string;
}

export type DeliveredClientResult<T = JsonValue> = ReturnEnvelope<T> & {
    solicited: boolean;
};

export type ClientResult<T = unknown> =
    | ClientSuccess<T>
    | DeliveredClientResult<T>
    | ClientFailure;

export interface ExplorerBalanceResult {
    address: string;
    data: Array<{ tick: string; amount: string }>;
    total: number;
}

export interface XChainClient {
    request<T = unknown>(
        method: RequestMethod,
        params: object,
        options?: ClientRequestOptions,
    ): Promise<ClientResult<T>>;
    handleReturn(href?: string): DeliveredClientResult | ClientFailure | null;
    getBalances(chainId: string, address: string): Promise<Balance[] | ExplorerBalanceResult | ClientFailure>;
    start(): DeliveredClientResult | ClientFailure | null;
    onReturn(listener: (result: DeliveredClientResult) => void): () => void;
    close(): void;
}

export declare const WEB_WALLET_URL: string;
export declare const WEB_LINK_PREFIX: string;
export declare const GET_WALLET_URL: string;
export declare const PENDING_KEY: string;
export declare const CHANNEL_NAME: string;

export declare function createClient(options?: ClientOptions): XChainClient;
