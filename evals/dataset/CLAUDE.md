# evals/dataset/

The cases: each one is a small project plus a request.

- `cases.ts`: entry point (`CASES`), the `EvalCase` format and how cases are combined.
- `cases-base.ts`: the first JavaScript cases.
- `cases-extra.ts`, `cases-variety.ts`: more JavaScript cases.
- `english.ts`: English versions of the JavaScript requests.
- `scenarios.ts`: language-neutral scenarios, expanded to TypeScript and Python.
- `assumable.ts`: problems where writing down an assumption is as good as asking.

All versions of a problem must share a split (`train` or `validation`).
