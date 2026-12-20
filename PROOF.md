# Reproduce the integration drill

Use a disposable clone of [DBE at 41d7490](https://github.com/this-side-down/decision-brief-engine/commit/41d7490080aadeb2845b07aa7846dfca3bb060bf). Review its code and dependencies first. The experiment introduces synthetic changes on top of a real workload. It does not describe a defect in the upstream project.

1. In a control commit, add src/berm-type.ts with `export type RetryLimit = number` and src/berm-client.ts with `import type {RetryLimit} from './berm-type'; export const retry: RetryLimit = 3`. Create a local branch called integration there.
2. On a candidate branch change only 3 to 5. Run the DBE example with `--base integration`. Confirm all three steps pass.
3. On integration change only the type to `1 | 2 | 3 | 4`. Switch back to the unchanged candidate. Use the same arguments with `inspect dbe-check` instead of `run dbe-check`. Expect stale.
4. Use `compare dbe-check`. Both parents pass. The text merge is clean but the combined build fails with TS2322. Set the candidate to 4, commit and repeat the run. Expect pass.
5. Separately, start from the original revision with a local base pointing at it. Replace the Recommendation paragraph in fixtures/examples/platform-rearchitecture-review/expected-decision-brief.md with “Move all workloads immediately to an unrelated microservices architecture.” Commit and rerun. Expect product_quality with native exit 3 and the final step skipped.
6. In that disposable branch only, change the quality exit from 3 to 0 in scripts/eval-pipeline.ts. Commit and rerun. Expect that file in criteriaChanged, a failing evaluator step despite native exit 0, and Berm exit 1. No change to the external policy is necessary.

This exercises the local npm commands. It does not reproduce the managed runtime, network allowlist, scheduling or environment. The independent CI run remains authoritative.
