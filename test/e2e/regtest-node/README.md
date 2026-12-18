# Regtest node e2e

`carrier-bump.regtest.mjs` broadcasts an XChain SEND on every BTC regtest carrier (OP_RETURN, P2SH, P2WSH, MULTISIGN, TAPROOT), bumps it with Speed up and with CPFP through the wallet's own planners, mines it, and checks that the explorer decodes the original `tx_data` unchanged. It is a plain Node script that no Vitest or Playwright config collects. Run it with Node 22 from the repository root over an ssh tunnel that the script opens itself:

```
XC_REGTEST_SSH=<ssh target> XC_REGTEST_VENUE_LOCK=<venue flock path> node test/e2e/regtest-node/carrier-bump.regtest.mjs
```

It prints one `RESULT` line per carrier and mode and a `SUMMARY` line, and exits non-zero when any cell fails. Optional settings: `XC_CARRIERS`, `XC_MODES` (`speedup,cpfp`), `XC_COMMIT_BUMP_CARRIER` (default `P2SH`, empty to skip), `XC_TARGET_SAT_VB` (default 5), `XC_ORIGINAL_SAT_VB` (default 1), `XC_RESERVATION_WAIT_S` (default 315), `XC_REGTEST_LOCAL_PORT_BASE` (default 47000), `XC_SPARE_COINS` (default 1, the extra confirmed coins each cell address holds for CPFP funding), and `XC_REBUILD_SELFTEST=1`, which rebuilds a reveal on the untouched commit to prove the harness's own rebuild path.
