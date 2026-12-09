# Regtest integration - `tools/regtest/`

Spec reference: `XCHAIN_WALLET_SPEC.md` (platform tree)
§52 (testing) and §49 (offline / degraded mode).

This directory holds helpers for running the wallet against a local
regtest stack - bitcoin / dogecoin / litecoin nodes plus the
`xchain-decoder` / `xchain-indexer` / `xchain-explorer` / `xchain-hub`
backend, all auto-mined by `xchain-regtest-miner` for instant block
confirmations.

The actual stack is **upstream**, not vendored here. It lives at
the `xchain-node` checkout - the platform's CLI
orchestrator. The scripts here are the thin glue that lets the
wallet's smoke / E2E tests target it without re-implementing
docker-compose orchestration.

---

## Why this exists

Several wallet flows can only be exercised end-to-end against a real
indexer:

- Cross-chain LINK threading (§23.5) - needs both chains' indexers
  populated and a real LINK action confirmed on-chain.
- Send + RBF + CPFP (§44) - needs a fee market and a mempool.
- Reachability + offline banner (§49) - needs an actual RPC endpoint
  to flip on and off.
- bridge.signAction → broadcast - needs the encoder + decoder loop.

The wallet's smokes (`test/smoke/`) and unit tests stay out of this
loop - they exercise pure logic. Anything that requires an honest
"signed → broadcast → mined → indexed → read back" round-trip lives
under `test/e2e/` (Playwright) or `test/integration/` (mocha against
a regtest stack).

## Path forward

Today this is **scaffolding only** - `bootstrap.sh` checks that the
upstream stack is reachable; `down.sh` is a thin pointer at the
upstream `xchain-node down` command; tests opt in via
`XCHAIN_REGTEST_BASE_URL` (default `http://localhost`) and skip when
the stack isn't running.

Full E2E provisioning (one-shot `pnpm test:integration` that brings
the stack up, runs every relevant test, tears it down) lands
alongside G163 (E2E Playwright suite against regtest) - pairs with
this row in `SPEC_GAPS.md` (platform tree).

## Inputs

The wallet SDK talks to exactly three service classes: one shared
explorer, one encoder per chain, one shared hub. It does NOT hit the
nodes / decoders / indexers directly - those sit upstream of the
explorer, and the explorer's status endpoint is what surfaces decoder
wiring. These are the endpoints `bootstrap.sh` probes, matching the
bundled regtest descriptors:

| Service | Default URL | What the wallet uses |
|---|---|---|
| `xchain-explorer` | `http://localhost:18080` | Balances / history / orders / decoder-wiring status |
| `xchain-encoder` (BTC) | `http://localhost:3023` | Compose / sign / broadcast |
| `xchain-encoder` (DOGE) | `http://localhost:3123` | Compose / sign / broadcast |
| `xchain-encoder` (LTC) | `http://localhost:3223` | Compose / sign / broadcast |
| `xchain-hub` | `http://localhost:10000` | Hub fetches (G007 / G127) |

Upstream-only (not probed; reached through the explorer): the
bitcoin / dogecoin / litecoin regtest nodes, `xchain-decoder`,
`xchain-indexer`, and the `xchain-regtest-miner` side-car that
auto-mines pending mempool txs.

Wallet configures the three service classes via
`settings.sdkEndpoints[chainId]` - Settings → Network & Endpoints
panel. The bundled regtest descriptors
(`packages/core/src/registry/descriptors/{bitcoin,dogecoin,litecoin}.js`)
already pin these localhost defaults.

### Pointing at the shared regtest stack over SSH

The shared regtest stack runs on the shared regtest host, not on the Mac. The
descriptors use `localhost`, so forward the five ports over SSH before
running any regtest-backed test from the Mac:

```bash
ssh -N \
  -L 18080:localhost:18080 \
  -L 3023:localhost:3023 \
  -L 3123:localhost:3123 \
  -L 3223:localhost:3223 \
  -L 10000:localhost:10000 \
  localhost
```

With the tunnel up, `bash tools/regtest/bootstrap.sh` reports green and
the e2e round-trip targets the live stack. Alternatively run the tests
on the regtest host itself (localhost resolves natively there).

## Scripts

| Script | Purpose | Status |
|---|---|---|
| `bootstrap.sh` | Probe explorer + per-chain encoders + hub; print a readiness report; exit 0 when every service responds AND the explorer's status shows its decoders wired (not just a live socket). | Runnable today; validated against the live the regtest host stack 2026-07-24. |
| `down.sh` | Wrapper around `xchain-node stop` - exists so wallet test runners don't depend on the platform repo's exact stop command. | Scaffolding - runnable today. |
| `wait-ready.sh` | Block until every required service responds within a timeout; used by `pnpm test:integration` to bring the stack up before running tests. | Scaffolding - runnable today. |
| `multiSendRoundtrip.cjs` | PC-52 multi-recipient SEND round-trip: mints regtest XCHAIN, then sends to three recipients in ONE action with unequal amounts, composed through the wallet's own `flows/sendLegs.js`. Asserts per-recipient credits (not just `indexed: valid`), which is what tells "every leg landed" apart from the failure where leg 1 was emitted twice. | Runnable; validated 2026-07-26 (BTC regtest: `SEND\|1\|^1\|7\|…\|3\|…\|1\|…` on the P2SH chunk lane indexed valid, credits 7/3/1, sender debited 11; single-recipient control still OP_RETURN v0). |
| `largeMultiSendProof.mjs` | Large-list proof drive using the wallet's `parseSendCsv`, `planBatches`, disk-backed `jobStore`, and `runJob`. Its interrupt worker exits 75 immediately after the selected batch is stored as signed. A new Node process discovers the plan from the store, resumes with only the store and CSV paths, and reconciles recipients with bulk balance reads. | Runnable on Bitcoin regtest and testnet. |
| `roundtrip.cjs` | Reusable funded-signer round-trip driver (spec §14): funds a fresh key from the node wallet, then runs each action through create -> encode -> sign -> broadcast -> confirm -> read-back via the SDK, against the live indexer. Run after the tunnel is up. | Runnable; validated 2026-07-25 (LIST + max-size FILE index valid; SWEEP leg moves a real balance; CALLBACK leg mints free regtest XCHAIN, ISSUEs a token, sets the ISSUE v4 callback config, distributes, and executes CALLBACK - holder loses the token and gains XCHAIN, owner's supply restored; ORDER leg creates/edits/cancels an order and proves EXPIRATION is a Unix timestamp + cancel is ORDER v1, PC-17). |

The round-trip driver delegates its live action legs to
`roundtrip-core.cjs`, `roundtrip-markets.cjs`, and
`roundtrip-advanced.cjs`. These modules are implementation helpers for the
driver, not separate commands.

| `deployNativeFee.mjs` |: drives a wallet-composed contract DEPLOY that pays the protocol fee with a native-coin output on a chain with no XCHAIN lane, through both `submitWithSigner` branches. | Runnable; validated 2026-07-28 (litecoin-regtest actions 1226-1228, dogecoin-regtest action 953). |
| `watcherLaneNativeFee.mjs` |: drives the WATCHER lane (`buildActionPsbt`, what every form's "Create unsigned transaction" reaches) for a priced ownership sale off Bitcoin, and reads the verdict back off the chain. Three legs: a natively-priced ISSUE, the same sale composed WITHOUT the flag (the broken-form shape, which must be rejected), and the sale composed WITH it. Proves the encoder puts the composed FEE_DESTINATION output into the PSBT it returns and the indexer accepts the action. | Runnable; validated 2026-08-04 (litecoin-regtest: ISSUE action 2189 valid, flagless ORDER 2190 `invalid: insufficient fee (native coin output required)`, flagged ORDER 2191 valid paying 0.03333333 LTC, payment_mode 1). |

All of them exit 0 on success and a non-zero code with a structured
diagnostic on failure. They never start a stack themselves - that
lives in `xchain-node`. The contract is "the wallet expects you to
have run `xchain-node start` first."

## Environment variables

| Var | Purpose | Default |
|---|---|---|
| `XCHAIN_REGTEST_BASE_URL` | Hostname (with optional port) where every regtest service lives. The scripts append the canonical paths. | `http://localhost` |
| `XCHAIN_REGTEST_TIMEOUT_MS` | How long `wait-ready.sh` polls before failing. | `60000` |
| `XCHAIN_REGTEST_PROBE_TIMEOUT_MS` | How long each `bootstrap.sh` probe waits before calling a service down; the explorer probe gets a third more, since it reads a body. Only bites when the base URL black-holes packets (an unreachable host, a dead SSH tunnel) rather than refusing the connection: then it is the whole cost of the run. Shorten it when only the failure path is wanted, as the smoke does. | `3000` |
| `XCHAIN_REGTEST_VERBOSE` | When set, scripts emit one log line per probe. | unset |

## Large multi-send proof

Bring up the SSH tunnel above, then run the proof with a report path under
`tmp/`. The default list has 17,000 unique P2PKH recipients with unequal
integer amounts:

```bash
node tools/regtest/largeMultiSendProof.mjs \
  --network regtest --rows 17000 --chain BTC \
  --interrupt-after 1 --report tmp/large-multisend-regtest.md
```

The first worker writes the CSV and job store, funds and prepares its sender,
then exits with code 75 after the requested batch is durably `signed` and
before that batch broadcasts. The parent accepts only that exit code and starts
a second worker. The second worker is not passed a plan or row count. It lists
the disk store to discover the job and reads the CSV only for final
reconciliation. The report records both worker process IDs, batch and txid
counts, indexing time, each reconciliation failure, and the final PASS line.

Testnet reads the recovery phrase inside each worker from
`~/.xchain-release/k51-test-wallet.seed`; it is never logged or placed in an
argument. Configure the release venue and its SSH funding route in the shell
before running. Funding automation must remain guarded in one remote command
by both the node's testnet-chain response and `validateaddress` success. The
distribution wallet is used only when the sender's confirmed TBTC is below the
job fee estimate. Recipient and sender token balances are reconciled through
`getBalancesBatch`; the drive refuses to fall back to per-address reads.

## Per-test-suite procedure

```bash
# Bring the upstream stack up - once per dev session.
cd path/to/xchain-node
./xchain-node.sh start

# From the wallet repo:
bash tools/regtest/wait-ready.sh
pnpm test:integration                # runs the wallet suite
bash tools/regtest/down.sh           # optional - leave it up between runs
```

Smokes and unit tests do NOT need any of this - they're synthetic.
Run `pnpm test:smoke` / `pnpm test:unit` against an empty regtest.

## Status today

- ✅ Directory + scripts exist and are reachable from `test/e2e/README.md`.
- ✅ `bootstrap.sh` / `wait-ready.sh` / `down.sh` runnable today against the upstream stack.
- ⏸ Full one-command provisioning (`pnpm test:integration` orchestrates everything) pending G163.
- ⏸ CI integration pending G005 (no-CI-during-build-phase memory rule).
