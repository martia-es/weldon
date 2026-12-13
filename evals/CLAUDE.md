# evals/

Measures whether the agent records doubts and builds only what was asked. Metrics and limits: `README.md`.

The root holds what you run; folders hold what is used behind it.

- `run.ts`: runs cases against the real model (`npm run eval`). Costs money; `--max-cost` is mandatory.
- `stats.ts`: dataset coverage (`npm run eval:stats`), free. `--json` feeds the optimizer.
- `validate.ts`: checks the dataset without a model (`npm run eval:validate`), free. Original code must fail `required`, the solution must pass everything.
- `analyze.ts`: reads saved runs (`npm run eval:analyze -- run.jsonl [other.jsonl]`), free. Failures by kind of case, cost, differences between runs, and a sample of judge decisions to label by hand.
- `optimize.py`: improves the agent's instructions with GEPA (`npm run eval:optimize`). Costs money; uses only the `train` split. Dependencies: `requirements.txt`, installed in `.venv`.
- `lib/`, `dataset/`, `results/`: each has its own `CLAUDE.md`.

Tests for this folder are in `../test/evals.test.ts`.
