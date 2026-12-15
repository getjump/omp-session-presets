# Project rules for the coordinator

<!-- Extends the generic coordinator prompt; edit per repository. -->

- Read `AGENTS.md` before spawning anything.
- Gate command: `scripts/gate.sh` (wrapped by `scripts/merge-gate.sh` for `agent-fleet merge`).
- Review: spawn a reviewer with `--profile reviewer` (opus) on `label:review` issues or when the
  author ran on a cheap profile; the author never writes `READY`.
- Never give one agent a feature so large that `scripts/gate.sh` cannot prove it done.
- Production and store submissions are done by the human unless a rule below says otherwise.
