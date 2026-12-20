# Berm

**Catch integration failures before you push.** Run a named check against a local prediction of the merge. Come back later and see whether the result still applies.

Berm works with Git, Node and an optional local MCP client. No sign-in, model, telemetry or dependency install is needed for the demo. MIT licensed.

## Try it in 90 seconds

Use Node 22.13+ and Git 2.38+ with `git merge-tree --write-tree`. From a clean extract or clone, run:

```sh
node berm.mjs demo
```

Open the private loopback link printed in the terminal. Keep the process running while you use it.

1. Both branches pass. One adds a fourth retry, the other tightens the budget. The predicted merge takes 26 seconds against a strict 20-second limit.
2. Open **Inspect earlier run** to see where that same candidate passed against a different base.
3. Select **Try a repair**. Test 2, 4, 6 and 7 seconds. Only the temporary inputs pass. No branch changed.
4. **Record concern** keeps the unresolved question separate from execution. Use **Save check card** to transfer a compact observation without review text or logs.

The CLI also works alone. Use `node berm.mjs compare`, `node berm.mjs try 2 4 6 7` and `node berm.mjs inspect`. Compare deliberately returns 1 in this example. Run `node --test test/*.test.mjs` for the offline suite.

## Bring an existing project

Choose a clean, trusted Git checkout with a package.json and a modern npm lockfile. Run from the Berm directory. Review the policy before enabling it.

```sh
node berm.mjs run lock-sync --repo ../app --config examples/lock.json --base origin/main
node berm.mjs ui --repo ../app --config examples/lock.json --base origin/main
```

The lock check reads only two blobs and compares direct declarations. It does not validate transitive resolution. For multiple named checks see [checks.json](examples/checks.json). Use `list` to discover checks, `run NAME` to run one and `compare NAME` to test both parents and the prediction. The UI has a check selector. Compare exits with the prediction verdict.

Omit the base to check HEAD. In CI, check out the actual integration revision and invoke the same reviewed policy from a trusted separate installation. See [ci.sh](examples/ci.sh). Keep branch protection and acceptance in CI. A local result cannot establish what a forge checked.

### A real workload

[The DBE example](examples/dbe-check.json) declares three steps from the [public workload](https://github.com/this-side-down/decision-brief-engine/blob/41d7490080aadeb2845b07aa7846dfca3bb060bf/.chainguard/ci.yaml). Use a reviewed checkout of that revision. This path needs npm and tar, runs source code and installation hooks on your host, and may contact external services.

```sh
node berm.mjs run dbe-check --repo ../decision-brief-engine --config examples/dbe-check.json
```

Berm validates the selected Mock fixture and the quality verdict in the JSON. Changing the evaluator to return zero while still reporting a quality failure must leave the check red. A changed watched file calls for review. A rewritten evaluator can still lie. See [the reproduction guide](PROOF.md).

### Return after an interruption

Use the same repo, policy, base and, if set, `--state DIR` on every command. Refresh the remote tracking ref yourself. Berm never fetches.

- `inspect NAME` compares current inputs to the last recorded run. It reports what changed without executing a test.
- `concern NAME "Reason"` records an open question. `resolve NAME "Reason"` explicitly records an answer to the current question. A subsequent run or changed input resurfaces the answer for review. Notes are local plaintext. CLI text may also be stored in shell history.
- `card NAME` prints a portable [check card](CARD.md). Review the file before sharing. Status describes export time. A successful export has no bearing on check success.
- `mcp` exposes only `berm_list`, `berm_run` and `berm_inspect` over stdio. **Connect agent** produces the configuration for this local session. Only name selection is accepted. Tool results can include diagnostics and may enter your model provider's context. No note text or resolution tools are exposed.

## Trust and removal

For trusted projects only. Keep reviewed policy, tests and state outside the checkout. The default state is .berm-local in the launch directory. Checks require committed inputs and complete local history. Git can add merge objects. Dirty checkouts and conflicts stop verification. A prediction uses local Git semantics. Remote refs may be stale.

- Blob tests run with Node file-read permissions in a temporary directory. The trusted module can still use the network. Limit of 100 simple input paths, 64 KiB per blob, 15 seconds and 64 KiB per output stream.
- Workspace checks require explicit opt-in. A temporary Git archive is checked against regular blobs. Symlinks and submodules are unsupported. Node and npm steps execute directly on the host with limited inherited environment variables. No OS sandbox, egress control, credential isolation or CPU quota. Never run untrusted branches. Output is bounded per step. Timeout is per process and cannot guarantee termination of descendants.
- Evidence is unsigned, local and editable. Inputs and runtime identifiers aid comparison without proving environmental equivalence. History displays the latest 60 runs. Older files remain until removed. Keep the loopback link private.
- Check exits are 0 for pass, 1 for failure and 2 for unavailable evidence, setup or timeout. Inspect also uses 3 for stale evidence. A step's native exit is recorded separately.

Stop the process, remove the client entry and delete the dedicated state folder to uninstall. No global hooks or accounts. Another unrelated tool uses the command name `berm`. Use `node berm.mjs` or the `berm-checks` executable if you have it installed. No npm release is required.

## Contributing

Bring a minimal synthetic example with an expected verdict and a nearby passing control. Include a test for stale or missing evidence. Exclude real run directories, credentials and proprietary source. [MIT](LICENSE).
