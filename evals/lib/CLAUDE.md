# evals/lib/

Code used by the commands in `evals/`; not run by hand.

- `runner.ts`: builds the temporary project, plays the scripted user and scores one case. Used by `run.ts` and the tests.
- `reflect.ts`: model call used by `optimize.py` to propose new instructions.
