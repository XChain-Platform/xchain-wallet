// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Mock XChainProvider for exercising @dankest-llc/xchain-connect without a
// real wallet. Useful for:
//
//   - dApp integration tests that don't want to spin up the extension
//   - Worked examples for third-party integrators
//   - Type conformance, enforced by the workspace typecheck gate
import {
    formatSignInChallenge,
    SIGN_IN_CHALLENGE_VERSION,
    SIGN_IN_DEFAULT_EXPIRY_MS,
    PROTOCOL_VERSION,
    BRIDGE_SPEC_VERSION,
    BRIDGE_SUPPORTED_VERSIONS,
    isBridgeVersionSupported,
    PROVIDER_READY_EVENT,
    type XChainProvider,
    type ConnectOpts,
    type ConnectResult,
    type Account,
    type Address,
    type Balance,
    type ChainDescriptor,
    type ChainId,
    type SignMessageParams,
    type SignMessageResult,
    type SignActionParams,
    type SignActionResult,
    type SignPsbtParams,
    type SignPsbtResult,
    type CoSignParams,
    type CoSignResult,
    type SignInParams,
    type SignInResult,
    type BridgeEventMap,
    type BridgeEvent,
    type SitePermissions,
} from '@dankest-llc/xchain-connect';
import { approvedCoSign, signingPathsError } from './mock-signing.js';

export interface MockProviderOptions {
    accounts?: Account[];
    addresses?: Record<ChainId, Address[]>;
    balances?: Record<string, Balance[]>; // key: `${chainId}|${address}`
    supportedChains?: ChainDescriptor[];
    activeChains?: ChainId[];
    // If true, connect() resolves without prompting (auto-approve). Matches
    // the "already-permissioned origin" case. Default true.
    autoApprove?: boolean;
    // If true, any sign* method returns USER_REJECTED. Lets tests exercise
    // the error path.
    rejectAll?: boolean;
    // If true, every connect / sign* call returns BLOCKED_BY_USER -
    // models the "user un-blocks in wallet Settings" flow. Higher priority
    // than `rejectAll` so the dApp branch for "blocked, no retry" is
    // reachable.
    blockedSite?: boolean;
    // If set, every sign* call returns THROTTLED with the supplied
    // `retryAfterMs` (and optional `burst` / `windowMs`). Higher priority
    // than `rejectAll`. Used to exercise the dApp's retry-after path.
    throttle?: { retryAfterMs: number; burst?: number; windowMs?: number };
    // Only these ACTION types are claimed as supported by signAction;
    // anything else returns UNSUPPORTED_ACTION. Default Phase 1 set. This
    // is the wallet's SIGNABLE set and is deliberately a SUBSET of the
    // descriptor's protocol set (DEFAULT_PROTOCOL_ACTIONS below): a chain
    // advertising ISSUE does not mean this wallet will sign ISSUE.
    supportedActions?: string[];
}

// Descriptor actions are the chain protocol set. The smaller signable set is
// returned only when signAction refuses an unsupported action.
export const DEFAULT_PROTOCOL_ACTIONS: readonly string[] = [
    'ADDRESS', 'AIRDROP', 'BATCH', 'BET', 'BROADCAST', 'CALLBACK', 'COINPAY',
    'COLLECT', 'DELEGATE', 'DEPLOY', 'DEPOSIT', 'DESTROY', 'DISPENSER',
    'DIVIDEND', 'EXECUTE', 'FILE', 'ISSUE', 'LINK', 'LIST', 'MESSAGE', 'MINT',
    'ORDER', 'PRICE', 'SEND', 'SLEEP', 'STAKE', 'SWAP', 'SWEEP', 'UNSTAKE',
    'VOTE', 'WITHDRAW', 'XBRIDGE',
];
export const DEFAULT_SIGNABLE_ACTIONS: readonly string[] = ['SEND', 'SWEEP'];

const hexEncode = (s: string): string =>
    Array.from(s, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(
        '',
    );

function mockSignatureFormat(addressType: string): 'legacy' | 'bip322-simple' {
    return addressType === 'p2tr' ? 'bip322-simple' : 'legacy';
}

function mockLoginChallenge(
    params: SignInParams,
    address: Address,
    now: number,
    expiresAt: number,
) {
    const parts = {
        version: SIGN_IN_CHALLENGE_VERSION as 2,
        appId: params.appId,
        origin: globalThis.location?.origin ?? 'https://mock-dapp.example',
        address: address.address,
        nonce: params.nonce ?? `mock-nonce-${now.toString(16)}`,
        timestamp: now,
        expiresAt,
    };
    return { parts, challenge: formatSignInChallenge(parts) };
}

// Builds the error the production bridge throws: a BridgeError whose `code`
// names the failure and whose extra hints (retryAfterMs and the like) ride along.
function codedError(code: string, message: string, hints: object = {}): Error & { code: string } {
    const error = Object.assign(new Error(message), hints, { code });
    error.name = 'BridgeError';
    return error;
}

const DEFAULT_ACCOUNT: Account = { id: 'acct-0', name: 'Main' };

const DEFAULT_CHAIN: ChainDescriptor = {
    id: 'bitcoin-regtest',
    coin: 'bitcoin',
    displayName: 'Bitcoin',
    networkKind: 'regtest',
    color: '#F7931A',
    icon: '',
    addressTypes: ['p2wpkh'],
    defaultAddressType: 'p2wpkh',
    // Protocol set, NOT the signable set: see DEFAULT_PROTOCOL_ACTIONS.
    supportedActions: [...DEFAULT_PROTOCOL_ACTIONS],
    uriScheme: 'bitcoin',
};

const DEFAULT_ADDRESS: Address = {
    id: 'addr-0',
    accountId: DEFAULT_ACCOUNT.id,
    chain: 'bitcoin',
    network: 'regtest',
    addressType: 'p2wpkh',
    address: 'bcrt1qexampleaddressforsmoketesting0000000000',
    label: 'Address #0',
};

export class MockXChainProvider implements XChainProvider {
    readonly version: string = PROTOCOL_VERSION;
    readonly isXChainWallet = true as const;

    private readonly opts: Required<Omit<MockProviderOptions, 'throttle'>> & {
        throttle: { retryAfterMs: number; burst?: number; windowMs?: number } | null;
    };
    private connected = false;
    private grantedPermissions: SitePermissions | null = null;
    private signInGrant = false;
    private readonly listeners = new Map<
        BridgeEvent,
        Set<BridgeEventMap[BridgeEvent]>
    >();

    constructor(opts: MockProviderOptions = {}) {
        this.opts = {
            accounts: opts.accounts ?? [DEFAULT_ACCOUNT],
            addresses: opts.addresses ?? {
                'bitcoin-regtest': [DEFAULT_ADDRESS],
            },
            balances: opts.balances ?? {
                [`bitcoin-regtest|${DEFAULT_ADDRESS.address}`]: [
                    {
                        asset: 'BTC',
                        assetType: 'native',
                        divisibility: 8,
                        confirmedRaw: '100000000',
                        unconfirmedRaw: '0',
                        confirmed: '1.00000000',
                        unconfirmed: '0.00000000',
                    },
                ],
            },
            supportedChains: opts.supportedChains ?? [DEFAULT_CHAIN],
            activeChains: opts.activeChains ?? [DEFAULT_CHAIN.id],
            autoApprove: opts.autoApprove ?? true,
            rejectAll: opts.rejectAll ?? false,
            blockedSite: opts.blockedSite ?? false,
            throttle: opts.throttle ?? null,
            supportedActions: opts.supportedActions ?? [...DEFAULT_SIGNABLE_ACTIONS],
        };
    }

    // Priority: blockedSite > connection > chain grant > throttle > rejectAll.
    // signIn bypasses only the connection check because production creates a
    // narrow site grant after approving a sign-in-first request.
    private maybeBlockedOrThrottled(forConnect = false, chainId?: ChainId, requireConnection = true): { ok: false; error: 'BLOCKED_BY_USER' | 'NOT_CONNECTED' | 'CHAIN_NOT_SUPPORTED'; message?: string } | { ok: false; error: 'THROTTLED'; retryAfterMs: number; burst?: number; windowMs?: number } | null {
        if (this.opts.blockedSite) {
            return { ok: false, error: 'BLOCKED_BY_USER' };
        }
        if (!forConnect && requireConnection && !this.connected) {
            return { ok: false, error: 'NOT_CONNECTED' };
        }
        if (!forConnect && chainId && !this.isChainGranted(chainId)) {
            return {
                ok: false,
                error: 'CHAIN_NOT_SUPPORTED',
                message: `CHAIN_NOT_SUPPORTED: ${chainId} is outside the connect grant`,
            };
        }
        if (!forConnect && this.opts.throttle) {
            const t = this.opts.throttle;
            const out: { ok: false; error: 'THROTTLED'; retryAfterMs: number; burst?: number; windowMs?: number } = {
                ok: false,
                error: 'THROTTLED',
                retryAfterMs: t.retryAfterMs,
            };
            if (typeof t.burst === 'number') out.burst = t.burst;
            if (typeof t.windowMs === 'number') out.windowMs = t.windowMs;
            return out;
        }
        return null;
    }

    // Install as window.xchain and fire the ready event. Returns an
    // uninstall function. Target defaults to globalThis; pass a plain
    // object in non-browser environments to avoid polluting globals.
    install(target?: Record<string, unknown>): () => void {
        const host = (target ?? globalThis) as Record<string, unknown>;
        host.xchain = this;
        if (typeof globalThis.dispatchEvent === 'function') {
            globalThis.dispatchEvent(new Event(PROVIDER_READY_EVENT));
        }
        return () => {
            if (host.xchain === this) delete host.xchain;
        };
    }

    async connect(opts: ConnectOpts = {}): Promise<ConnectResult> {
        const blockedOrThrottled = this.maybeBlockedOrThrottled(true);
        if (blockedOrThrottled) return blockedOrThrottled;
        if (!isBridgeVersionSupported(opts.requiredBridgeVersion)) {
            return { ok: false, error: 'BRIDGE_VERSION_MISMATCH' };
        }
        if (!this.opts.autoApprove) {
            return { ok: false, error: 'USER_REJECTED' };
        }
        const supportedIds = this.opts.supportedChains.map((c) => c.id);
        const chains = opts.requestedChains === undefined
            ? supportedIds
            : supportedIds.filter((id) => opts.requestedChains?.includes(id));
        if (chains.length === 0) return { ok: false, error: 'USER_REJECTED' };
        this.connected = true;
        this.signInGrant = false;
        this.grantedPermissions = {
            chains,
            accounts: this.opts.accounts.map((a) => a.id),
            canSignMessage: true,
            canSignAction: { SEND: 'ask', SWEEP: 'ask' },
        };
        return {
            ok: true,
            version: BRIDGE_SPEC_VERSION,
            supportedVersions: [...BRIDGE_SUPPORTED_VERSIONS],
            accounts: this.opts.accounts,
            chains,
            permissions: this.grantedPermissions,
        };
    }

    async disconnect(): Promise<void> {
        const wasConnected = this.connected;
        this.connected = false;
        this.grantedPermissions = null;
        this.signInGrant = false;
        if (wasConnected) this.emit('disconnect', 'user-requested');
    }

    async getAccounts(): Promise<Account[]> {
        this.assertConnected();
        const accounts = new Set(this.grantedPermissions?.accounts ?? []);
        return accounts.size === 0
            ? this.opts.accounts
            : this.opts.accounts.filter((account) => accounts.has(account.id));
    }

    async getAddresses(chainId: ChainId): Promise<Address[]> {
        this.assertConnected();
        this.assertChainGranted(chainId);
        return (this.opts.addresses[chainId] ?? [])
            .filter((address) => this.isAccountGranted(address.accountId));
    }

    async getBalances(chainId: ChainId, address: string): Promise<Balance[]> {
        this.assertConnected();
        this.assertChainGranted(chainId);
        if (!this.isAddressGranted(chainId, address)) {
            throw codedError(
                'ADDRESS_NOT_AUTHORIZED',
                `ADDRESS_NOT_AUTHORIZED: ${address} is outside the account grant`,
            );
        }
        return this.opts.balances[`${chainId}|${address}`] ?? [];
    }

    async getSupportedChains(): Promise<ChainDescriptor[]> {
        return this.opts.supportedChains;
    }

    async getActiveChains(): Promise<ChainId[]> {
        this.assertConnected();
        return this.opts.activeChains.filter((id) => this.isChainGranted(id));
    }

    async signMessage(params: SignMessageParams): Promise<SignMessageResult> {
        const blockedOrThrottled = this.maybeBlockedOrThrottled(false, params.chainId);
        if (blockedOrThrottled) return blockedOrThrottled;
        if (this.opts.rejectAll) return { ok: false, error: 'USER_REJECTED' };
        return {
            ok: true,
            address: params.address,
            signedMessage: params.message,
            signature: `mock-sig:${hexEncode(params.message).slice(0, 32)}`,
            signatureFormat: 'legacy',
        };
    }

    async signAction<TParams = Record<string, unknown>>(
        params: SignActionParams<TParams>,
    ): Promise<SignActionResult> {
        const blockedOrThrottled = this.maybeBlockedOrThrottled(false, params.chainId);
        if (blockedOrThrottled) return blockedOrThrottled;
        if (this.opts.rejectAll) return { ok: false, error: 'USER_REJECTED' };
        if (!this.opts.supportedActions.includes(params.action)) {
            return {
                ok: false,
                error: 'UNSUPPORTED_ACTION',
                supportedActions: this.opts.supportedActions,
                message: `Action ${params.action} not yet surfaced`,
            };
        }
        const actionParams = params.params as Record<string, unknown>;
        const usesTransferSource = (params.action === 'SEND' || params.action === 'SWEEP')
            && Object.prototype.hasOwnProperty.call(actionParams, 'fromAddress');
        const source = usesTransferSource ? actionParams.fromAddress : params.from;
        if (typeof source !== 'string' || source.length === 0) {
            const field = usesTransferSource
                ? 'params.fromAddress or a top-level "from" address'
                : 'a top-level "from" address';
            return {
                ok: false,
                error: 'INVALID_PARAMS',
                message: `signAction ${params.action} requires ${field}`,
            };
        }
        // No actionIndex: a real wallet resolves signAction at BROADCAST and
        // the index is assigned later by the indexer, so the field is optional
        // and a mock that always sends one teaches dApp authors to depend on
        // something the production bridge cannot give them.
        return {
            ok: true,
            chainId: params.chainId,
            txid: `mock-txid-${Date.now().toString(16)}`,
        };
    }

    async signPsbt(params: SignPsbtParams): Promise<SignPsbtResult> {
        const blockedOrThrottled = this.maybeBlockedOrThrottled(false, params.chainId);
        if (blockedOrThrottled) return blockedOrThrottled;
        const shapeError = signingPathsError(params.signingPaths);
        if (shapeError) return { ok: false, error: 'INVALID_PARAMS', message: shapeError };
        if (this.opts.rejectAll) return { ok: false, error: 'USER_REJECTED' };
        const signed = params.psbtHex + 'deadbeef';
        return { ok: true, signedPsbtHex: signed, txHex: 'mock-txhex' };
    }

    async coSign(params: CoSignParams): Promise<CoSignResult> {
        const blockedOrThrottled = this.maybeBlockedOrThrottled(false, params.chainId);
        if (blockedOrThrottled) return blockedOrThrottled;
        const { sighashType } = params;
        if (sighashType !== undefined && !Number.isInteger(sighashType)) {
            return { ok: false, error: 'INVALID_PARAMS', message: 'sighashType must be an integer' };
        }
        if (this.opts.rejectAll) return { ok: false, error: 'USER_REJECTED' };
        if (sighashType !== undefined && sighashType !== 0) {
            return {
                ok: true,
                approved: false,
                reason: 'SIGHASH_TYPE_NOT_ALLOWED',
                detail: { sighashType },
            };
        }
        return approvedCoSign(params);
    }

    async signIn(params: SignInParams): Promise<SignInResult> {
        const blockedOrThrottled = this.maybeBlockedOrThrottled(false, undefined, false);
        if (blockedOrThrottled) return blockedOrThrottled;
        if (this.opts.rejectAll) return { ok: false, error: 'USER_REJECTED' };
        if (typeof params.appId !== 'string' || params.appId.length === 0) {
            return { ok: false, error: 'INVALID_PARAMS' };
        }
        const maxAddresses = params.maxAddresses ?? 1;
        if (!Number.isInteger(maxAddresses) || maxAddresses < 1 || maxAddresses > 5) {
            return { ok: false, error: 'INVALID_PARAMS' };
        }
        const requireAccount = !this.connected && this.opts.accounts.length > 0;
        const candidates = this.opts.activeChains.flatMap((chainId) => (
            this.isChainGranted(chainId) && (!params.chainId || params.chainId === chainId)
                ? (this.opts.addresses[chainId] ?? [])
                    .filter((address) => !params.chains?.length
                        || params.chains.includes(address.chain)
                        || params.chains.includes(chainId))
                    .filter((address) => !requireAccount || typeof address.accountId === 'string')
                    .map((address) => ({ chainId, address }))
                : []
        )).slice(0, maxAddresses);
        if (candidates.length === 0) {
            return { ok: false, error: 'ADDRESS_NOT_AUTHORIZED' };
        }
        const expiresInMs = params.expiresInMs ?? SIGN_IN_DEFAULT_EXPIRY_MS;
        if (typeof expiresInMs !== 'number' || !Number.isFinite(expiresInMs) || expiresInMs <= 0) {
            return { ok: false, error: 'INVALID_PARAMS' };
        }
        const now = Date.now();
        const expiresAt = now + expiresInMs;
        const proofs = candidates.map(({ chainId, address }) => {
            const { challenge } = mockLoginChallenge(params, address, now, expiresAt);
            return {
                address: address.address,
                chainId,
                addressType: address.addressType,
                challenge,
                signature: `mock-sig:${challenge.length.toString(16)}`,
                signatureFormat: mockSignatureFormat(address.addressType),
            };
        });
        const first = proofs[0];
        const { parts } = mockLoginChallenge(params, candidates[0].address, now, expiresAt);
        this.storeSignInGrant(proofs, candidates);
        return {
            ok: true,
            address: first.address,
            chainId: first.chainId,
            challenge: first.challenge,
            challengeParts: parts,
            signature: first.signature,
            signatureFormat: first.signatureFormat,
            addresses: proofs,
        };
    }

    async parallel(
        actions: readonly SignActionParams<unknown>[],
    ): Promise<SignActionResult[]> {
        if (!Array.isArray(actions) || actions.length === 0) {
            throw codedError('INVALID_PARAMS', 'parallel requires a non-empty actions array');
        }
        const blockedOrThrottled = this.maybeBlockedOrThrottled();
        if (blockedOrThrottled) {
            throw codedError(
                blockedOrThrottled.error,
                `MockXChainProvider: ${blockedOrThrottled.error}`,
                blockedOrThrottled,
            );
        }
        const results: SignActionResult[] = [];
        for (const a of actions) results.push(await this.signAction(a));
        return results;
    }

    on<E extends BridgeEvent>(event: E, handler: BridgeEventMap[E]): void {
        let set = this.listeners.get(event);
        if (!set) {
            set = new Set();
            this.listeners.set(event, set);
        }
        set.add(handler as BridgeEventMap[BridgeEvent]);
    }

    off<E extends BridgeEvent>(event: E, handler: BridgeEventMap[E]): void {
        this.listeners
            .get(event)
            ?.delete(handler as BridgeEventMap[BridgeEvent]);
    }

    private emit<E extends BridgeEvent>(
        event: E,
        ...args: Parameters<BridgeEventMap[E]>
    ): void {
        const set = this.listeners.get(event);
        if (!set) return;
        for (const fn of set) {
            (fn as (...a: unknown[]) => void)(...args);
        }
    }

    // The connect grant gates every per-chain read and signing method: a
    // chain outside it is refused with CHAIN_NOT_SUPPORTED.
    private isChainGranted(chainId: ChainId): boolean {
        const chains = this.grantedPermissions?.chains ?? [];
        return chains.length === 0 || chains.includes(chainId);
    }

    private isAccountGranted(accountId: string | null | undefined): boolean {
        if (!this.signInGrant) return true;
        const accounts = this.grantedPermissions?.accounts ?? [];
        return accounts.length === 0
            || (typeof accountId === 'string' && accounts.includes(accountId));
    }

    private isAddressGranted(chainId: ChainId, address: string): boolean {
        if (!this.signInGrant) return true;
        const record = (this.opts.addresses[chainId] ?? [])
            .find((candidate) => candidate.address === address);
        return Boolean(record && this.isAccountGranted(record.accountId));
    }

    private storeSignInGrant(
        proofs: Array<{ chainId: ChainId }>,
        candidates: Array<{ address: Address }>,
    ): void {
        if (this.connected) return;
        this.connected = true;
        this.signInGrant = true;
        this.grantedPermissions = {
            chains: [...new Set(proofs.map((proof) => proof.chainId))],
            accounts: [...new Set(candidates
                .map(({ address }) => address.accountId)
                .filter((id): id is string => typeof id === 'string' && id.length > 0))],
            canSignMessage: false,
            canSignAction: {},
        };
    }

    private assertChainGranted(chainId: ChainId): void {
        if (!this.isChainGranted(chainId)) {
            throw codedError(
                'CHAIN_NOT_SUPPORTED',
                `CHAIN_NOT_SUPPORTED: ${chainId} is outside the connect grant`,
            );
        }
    }

    // Throws NOT_CONNECTED for the methods that return a bare value rather than
    // a result object, so a dApp sees the same coded error the wallet produces.
    private assertConnected(): void {
        if (!this.connected) {
            throw codedError(
                'NOT_CONNECTED',
                'NOT_CONNECTED: MockXChainProvider is not connected',
            );
        }
    }
}
