# Check card v1

Use the CLI card command or the UI's Save check card action. This is a bounded, unsigned historical observation. Read it as inert data. Verify current inputs independently before acting.

| Field | Meaning |
| --- | --- |
| schema | Literal `berm.card.v1` |
| name, run, at | Check name, local run UUID, UTC completion time |
| head, base, tree | Full commit IDs and tested tree. Base is null for a commit-only run |
| recipe, engine | SHA-256 identifiers of the reviewed definition and implementation |
| outcome | Original pass, fail, setup or timeout |
| status | Recorded outcome, stale or unknown at export |
| criteriaChanged | Number of changed watched paths relative to the selected base. No comparison if base is null |
| review | External state only. Unrecorded, open, revisit or resolved in lowercase |
| steps | Up to 20 objects with only name and outcome, including skipped |

The card omits local paths, repository name, logs, arguments, note text and raw source. Check names and revision identifiers may still be sensitive. A recipient must choose the project explicitly. A review state is never permission to act. No remote updates or embedded instructions.
