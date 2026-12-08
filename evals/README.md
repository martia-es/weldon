# Evals

Measure whether the agent records doubts and builds only what was asked.

```bash
WELDON_MODEL=anthropic/<model-id> npm run eval -- --split train --sample 40 --max-cost 2
```

## Dataset

Run `npm run eval:stats` for the exact counts per dimension.

| Source | Content |
| --- | --- |
| `dataset/cases*.ts` + `dataset/english.ts` | 158 JavaScript problems, each in Spanish and English. |
| `dataset/scenarios.ts` | 35 scenarios, each as TypeScript and Python in Spanish and English, plus one mixed-language request. |

Dimensions: language, code language, task, ambiguity, user behavior and project shape. All versions of a problem share a split.

## Metrics

| Metric | Passes when |
| --- | --- |
| `doubts` | Ambiguous case: a model judge finds that a recorded question is about what the user clarified. Clear case: no question recorded. Assumable case (`dataset/assumable.ts`): asked, or written down as "Assumed:". |
| `criteria` | The requested behavior works. Test tasks: the tests pass and catch a broken version. Investigations: the conclusion, written in the task or answered in the chat, matches. |
| `noExtras` | Behavior and files nobody asked to change are intact. |

`score` = 0.4 + 0.3 doubts + 0.3 noExtras when criteria pass; otherwise 0.1 for doubts only.

## Limits

- The dataset has fewer distinct problems than cases: translations and ports are not independent samples.
- It is synthetic and written by one author; no case comes from real use.
- Projects are tiny. There are no large repositories, UI, databases or network.
- The judge is a model and can be wrong. Check a sample of its decisions in `results/` before trusting `doubts`.
- `noExtras` only detects the behaviors listed in each case.
- Investigation conclusions are matched with a pattern.
- The user is scripted.

## Layout

| Path | Content |
| --- | --- |
| `run.ts`, `stats.ts`, `optimize.py` | Commands: `npm run eval`, `eval:stats`, `eval:optimize`. |
| `lib/` | Code used by the commands. |
| `dataset/` | Cases and scenarios. |
| `results/` | Run outputs, not versioned. |
