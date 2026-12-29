// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// An in-memory coin node, encoder and explorer for large multi-send suites. The
// node keeps a real outpoint set: a second spend of an outpoint is refused with
// the node's own wording, a resent transaction is answered as already known,
// and only an accepted carrier counts as a delivered slice. Every encoder call
// is logged with its time, and the encoder's own per-window limit can be set.

const P2SH_SCRIPT = `a914${'11'.repeat(20)}87`;

function nodeRefusal(reason) {
    return Object.assign(new Error(`Encoder RPC error: ${reason}`), {
        code: 'ENCODER_RPC_ERROR',
        details: { rpcError: { message: reason } },
    });
}

export function encoderRateLimited(method, seconds) {
    return Object.assign(
        new Error(`Encoder returned HTTP 429 for method ${method}; retry after ${seconds} seconds`),
        { name: 'SDKRateLimitedError', code: 'RATE_LIMITED', service: 'encoder', retryAfterSeconds: seconds },
    );
}

function explorerNotFound(txid, type) {
    return Object.assign(
        new Error(`Explorer returned HTTP 404 for /transaction/${txid}/${type}`),
        { code: 'EXPLORER_HTTP_404', status: 404 },
    );
}

const key = (txid, vout) => `${txid}:${vout}`;

let latestPsbts = new Map();

/** Reads the inputs of a transaction signed on the chain created last. */
export function parseFakeRawTx(txHex) {
    const spec = latestPsbts.get(String(txHex).replace(/^signed:/, ''));
    if (!spec) throw new Error('unknown transaction bytes');
    return { inputs: spec.inputs.map(({ txid, vout }) => ({ prevTxHash: txid, prevTxIndex: vout })) };
}

/**
 * @param {object} options
 * @param {{ address: string }} options.source
 * @param {number} [options.sourceValue]
 * @param {(action: string) => 'P2SH'|'OP_RETURN'|'ENVELOPE'} [options.laneOf]
 * @param {number} [options.encoderLimit]  requests the encoder admits per window
 * @param {number} [options.encoderWindowMs]
 * @param {boolean} [options.autoMine]  mine the mempool whenever inclusion is asked
 * @param {boolean} [options.txStatus]  answer get_tx_status, as encoders from v0.28 do
 */
export function createFakeUtxoChain({
    source,
    sourceValue = 10_000_000,
    laneOf = () => 'OP_RETURN',
    encoderLimit = Infinity,
    encoderWindowMs = 60_000,
    autoMine = true,
    txStatus = true,
} = {}) {
    const psbts = new Map();
    latestPsbts = psbts;
    const txs = new Map();
    const outputs = new Map();
    const spentBy = new Map();
    const requests = [];
    const refusedByLimit = [];
    const deliveries = [];
    const accepted = [];
    let height = 100;
    let psbtCount = 0;
    let windowStart = 0;
    let windowCount = 0;
    const hooks = { beforeRequest: null, afterRequest: null };

    outputs.set(key('source-utxo', 0), {
        txid: 'source-utxo', vout: 0, value: sourceValue, address: source.address,
    });
    txs.set('source-utxo', {
        txid: 'source-utxo', role: 'source', inputs: [], outputs: [{}], block: 100,
    });

    function addPsbt(spec) {
        psbtCount += 1;
        const id = `psbt-${psbtCount}`;
        psbts.set(id, spec);
        return id;
    }

    function unspentFor(address) {
        return [...outputs.values()].filter((output) => (
            output.address === address && !spentBy.has(key(output.txid, output.vout))
        ));
    }

    function mineAll() {
        let mined = false;
        for (const tx of txs.values()) {
            if (tx.block === null) {
                if (!mined) height += 1;
                mined = true;
                tx.block = height;
            }
        }
    }

    // The node forgets a transaction: mempool eviction, or a reorg that drops a
    // mined one and then loses it from the mempool. Its inputs are free again.
    function evict(txid) {
        const tx = txs.get(txid);
        if (!tx) return false;
        for (const input of tx.inputs) spentBy.delete(key(input.txid, input.vout));
        tx.outputs.forEach((_output, vout) => outputs.delete(key(txid, vout)));
        txs.delete(txid);
        return true;
    }

    // Another transaction, not the job's, spends an outpoint in the mempool.
    let foreignCount = 0;
    function spendElsewhere(point) {
        foreignCount += 1;
        const txid = `tx-foreign-${foreignCount}`;
        spentBy.set(key(point.txid, point.vout), txid);
        txs.set(txid, {
            txid, role: 'foreign', inputs: [{ txid: point.txid, vout: point.vout }], outputs: [], block: null,
        });
        return txid;
    }

    // The encoder's get_tx_status answer: mempool, chain, or unknown once the
    // node holds it in neither.
    function statusOf(txid) {
        const tx = txs.get(txid);
        if (!tx) return { status: 'unknown' };
        return { status: tx.block === null ? 'mempool' : 'chain' };
    }

    function anyUnspent(txid) {
        const tx = txs.get(txid);
        return tx.outputs.some((_output, vout) => !spentBy.has(key(txid, vout)));
    }

    async function request(method, args, run) {
        const now = Date.now();
        if (now - windowStart >= encoderWindowMs) {
            windowStart = now;
            windowCount = 0;
        }
        windowCount += 1;
        const entry = { method, at: now };
        requests.push(entry);
        if (windowCount > encoderLimit) {
            const seconds = Math.max(1, Math.ceil((windowStart + encoderWindowMs - now) / 1000));
            entry.refused = true;
            entry.retryAfterSeconds = seconds;
            refusedByLimit.push(entry);
            throw encoderRateLimited(method, seconds);
        }
        if (hooks.beforeRequest) await hooks.beforeRequest(method, args);
        const value = await run();
        if (hooks.afterRequest) await hooks.afterRequest(method, args, value);
        return value;
    }

    // The encoder sorts candidates value-descending and stops once outputs plus
    // fee are covered.
    function buildFunding(params) {
        const paid = params.customOutputs.reduce((sum, output) => sum + output.value, 0);
        const candidates = unspentFor(params.sourceAddress ?? source.address)
            .sort((a, b) => b.value - a.value);
        const inputs = [];
        let total = 0;
        for (const candidate of candidates) {
            if (total >= paid + 500) break;
            inputs.push(candidate);
            total += candidate.value;
        }
        const built = params.customOutputs.map((output, vout) => ({
            ...output, vout, scriptPubKey: `funding-script-${vout}`,
        }));
        const change = { address: source.address, value: total - paid - 500, vout: built.length };
        const id = addPsbt({
            role: 'funding',
            inputs: inputs.map((output) => ({ txid: output.txid, vout: output.vout })),
            outputs: [...built, change],
        });
        return { psbt: id, outputs: built };
    }

    function buildCarrier(params) {
        const funding = params.utxos[0];
        const lane = laneOf(params.data);
        const change = { address: source.address, value: funding.value - 800, scriptType: 'p2pkh' };
        if (lane === 'P2SH') {
            const id = addPsbt({
                role: 'commit',
                action: params.data,
                inputs: [{ txid: funding.txid, vout: funding.vout }],
                outputs: [
                    { address: null, value: 546, scriptType: 'p2sh', scriptPubKeyHex: P2SH_SCRIPT },
                    change,
                ],
            });
            return { psbt: id, encoding: 'P2SH', carrierScripts: [`carrier-${id}`] };
        }
        // Answer an envelope build with its commit and its reveal together.
        if (lane === 'ENVELOPE') {
            const id = addPsbt({
                role: 'commit',
                action: params.data,
                inputs: [{ txid: funding.txid, vout: funding.vout }],
                outputs: [{ address: null, value: 546, scriptType: 'p2tr' }, change],
            });
            const revealPsbt = addPsbt({
                role: 'reveal',
                action: params.data,
                inputs: [{ txid: `tx-${id}`, vout: 0 }],
                outputs: [{ address: source.address, value: 300, scriptType: 'p2pkh' }],
            });
            return { psbt: id, revealPsbt, encoding: 'TAPROOT', envelope: { commitVout: 0 } };
        }
        const id = addPsbt({
            role: 'carrier',
            action: params.data,
            inputs: [{ txid: funding.txid, vout: funding.vout }],
            outputs: [{ address: null, value: 0, scriptType: 'nulldata' }, change],
        });
        return { psbt: id, encoding: 'OP_RETURN' };
    }

    function buildReveal(params) {
        const commit = txs.get(params.p2shHash);
        const inputs = commit.outputs
            .map((output, vout) => ({ output, vout }))
            .filter(({ output }) => output.scriptType === 'p2sh')
            .map(({ vout }) => ({ txid: params.p2shHash, vout }));
        const id = addPsbt({
            role: 'reveal',
            action: params.data,
            inputs,
            outputs: [{ address: source.address, value: 300, scriptType: 'p2pkh' }],
        });
        return { psbt: id };
    }

    function broadcast(txHex) {
        const id = String(txHex).replace(/^signed:/, '');
        const spec = psbts.get(id);
        if (!spec) throw nodeRefusal('TX decode failed');
        const txid = `tx-${id}`;
        const known = txs.get(txid);
        if (known) {
            if (known.block === null) throw nodeRefusal('txn-already-in-mempool');
            if (anyUnspent(txid)) throw nodeRefusal('Transaction outputs already in utxo set');
            throw nodeRefusal('bad-txns-inputs-missingorspent');
        }
        for (const input of spec.inputs) {
            const point = key(input.txid, input.vout);
            if (!outputs.has(point) || spentBy.has(point)) {
                throw nodeRefusal('bad-txns-inputs-missingorspent');
            }
        }
        for (const input of spec.inputs) spentBy.set(key(input.txid, input.vout), txid);
        spec.outputs.forEach((output, vout) => {
            outputs.set(key(txid, vout), { ...output, txid, vout });
        });
        txs.set(txid, { ...spec, txid, hex: txHex, block: null });
        accepted.push({ txid, role: spec.role, action: spec.action ?? null });
        if (spec.role === 'carrier' || spec.role === 'reveal') deliveries.push(spec.action);
        return { txid };
    }

    const encoder = {
        // Like the SDK client, a build with no hand-picked inputs reads the
        // source UTXOs first, which the encoder counts as a second request.
        createTx: async (params) => {
            if (params.utxos === undefined && params.sourceAddress) {
                await request('get_utxos', [params.sourceAddress], async () => null);
            }
            return request('create_tx', [params], async () => (
                params.customOutputs ? buildFunding(params) : buildCarrier(params)
            ));
        },
        spendP2sh: (params) => request('spend_p2sh', [params], async () => buildReveal(params)),
        broadcastTx: (txHex) => request('broadcast_tx', [txHex], async () => broadcast(txHex)),
        getTxBlock: (txid) => request('get_tx_block', [txid], async () => {
            if (autoMine) mineAll();
            const tx = txs.get(txid);
            return tx && tx.block !== null ? { block_height: tx.block } : null;
        }),
        getUTXOs: (address) => request('get_utxos', [address], async () => ({
            utxos: unspentFor(address).map(({ txid, vout, value }) => ({ txid, vout, value })),
        })),
        getFeeTiers: () => request('estimate_fee', [], async () => ({ high: { rate: 2 } })),
        // The SDK client's generic call, for methods it has no wrapper for.
        rpc: (method, params) => request(method, [params], async () => {
            if (method === 'get_tx_status' && txStatus) return statusOf(params?.txid);
            throw nodeRefusal('Method not found');
        }),
    };

    const explorerCalls = [];
    const sdk = {
        encoder,
        wallet: {
            decomposePsbt(psbt) {
                const spec = psbts.get(psbt);
                if (!spec) throw new Error(`unknown psbt ${psbt}`);
                return {
                    inputs: spec.inputs.map((input) => ({ prevTxHash: input.txid, prevTxIndex: input.vout })),
                    outputs: spec.outputs,
                };
            },
        },
        decoder: {},
        config: { network: 'dogecoin' },
        // The explorer route takes `tx_hash` or `tx_index` as the type and indexes
        // only mined transactions that carry an action.
        async getTransaction(txid, type) {
            explorerCalls.push({ txid, type });
            if (type !== 'tx_hash' && type !== 'tx_index') throw explorerNotFound(txid, String(type));
            const tx = txs.get(txid);
            if (!tx || tx.block === null || !(tx.role === 'carrier' || tx.role === 'reveal')) {
                throw explorerNotFound(txid, type);
            }
            return {
                tx_hash: txid, block_index: tx.block, actions: [{ action_index: 1, status: 'valid' }],
            };
        },
        // The indexer records every leg of the carrier's SEND valid.
        async getAction(actionIndex) {
            return { action_index: actionIndex, action: 'SEND', status: 'valid' };
        },
        async getUTXOs(address) {
            return this.encoder.getUTXOs(address);
        },
    };

    const signer = {
        kind: 'software',
        signed: [],
        async signPsbt({ psbtHex }) {
            this.signed.push(psbtHex);
            return { txHex: `signed:${psbtHex}`, txid: `tx-${psbtHex}` };
        },
    };

    return {
        sdk,
        encoder,
        signer,
        hooks,
        requests,
        refusedByLimit,
        deliveries,
        accepted,
        explorerCalls,
        psbts,
        mineAll,
        evict,
        spendElsewhere,
        txs,
        roleOfPsbt: (id) => psbts.get(id)?.role ?? null,
        actionOfPsbt: (id) => psbts.get(id)?.action ?? null,
    };
}

/** The most requests any `windowMs` span of the log holds. */
export function peakRequestsPerWindow(requests, windowMs = 60_000, weightOf = () => 1) {
    let peak = 0;
    let start = 0;
    let inWindow = 0;
    for (let end = 0; end < requests.length; end += 1) {
        inWindow += weightOf(requests[end]);
        while (requests[end].at - requests[start].at >= windowMs) {
            inWindow -= weightOf(requests[start]);
            start += 1;
        }
        peak = Math.max(peak, inWindow);
    }
    return peak;
}
