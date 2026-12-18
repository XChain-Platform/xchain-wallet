# Regtest node e2e

`carrier-bump.regtest.mjs` broadcasts an XChain SEND on every BTC regtest carrier (OP_RETURN, P2SH, P2WSH, MULTISIGN, TAPROOT), bumps it with Speed up and with CPFP through the wallet's own planners, mines it, and checks that the explorer decodes the original `tx_data` unchanged. It is a plain Node script that no Vitest or Playwright config collects. Run it with Node 22 from the repository root over an ssh tunnel that the script opens itself:

```
XC_REGTEST_SSH=<ssh target> XC_REGTEST_VENUE_LOCK=<venue flock path> node test/e2e/regtest-node/carrier-bump.regtest.mjs
```

It prints one `RESULT` line per carrier and mode and a `SUMMARY` line, and exits non-zero when any cell fails. `path=` names how each cell was bumped: `replacement`, `cpfp-fallback` (Speed up refused the replacement and used a child), or `cpfp`. A cell that takes another path than expected fails, because both paths confirm and decode alike. At the default rates a P2SH reveal falls back and every other Speed up is a replacement.

The `speedup-funded` cells fund the reveal with `XC_FUNDED_REVEAL_SATS` more and require a replacement on P2SH, P2WSH and TAPROOT. P2SH and TAPROOT ask through the encoder's `dust` option and P2WSH through an output to the sender. The P2SH and P2WSH cells aim at twice the target rate, so the target sets their fee. An encoder that pays `dust` into a TAPROOT reveal's fee starts that cell above the target rate, so it proves the relay increment instead. The `speedup-commit` cells replace the commit and rebuild the reveal on it.

Optional settings: `XC_CARRIERS`, `XC_MODES` (`speedup,cpfp`), `XC_COMMIT_BUMP_CARRIER` (default `P2SH,P2WSH,TAPROOT`, empty to skip), `XC_FUNDED_REVEAL_CARRIERS` (default `P2SH,P2WSH,TAPROOT`, empty to skip), `XC_FUNDED_REVEAL_SATS` (default 3000), `XC_TARGET_SAT_VB` (default 5), `XC_ORIGINAL_SAT_VB` (default 1), `XC_RESERVATION_WAIT_S` (default 315), `XC_REGTEST_LOCAL_PORT_BASE` (default 47000), `XC_SPARE_COINS` (default 1, the extra confirmed coins each cell address holds for CPFP funding), and `XC_REBUILD_SELFTEST=1`, which rebuilds a reveal on the untouched commit to prove the harness's own rebuild path.
