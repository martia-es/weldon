"""Optimize Weldon's instructions with GEPA, evaluating the real TypeScript agent.

    WELDON_MODEL=anthropic/<model> evals/.venv/bin/python evals/optimize.py --max-cost 5

Only the `train` split is used. `validation` stays untouched to judge the result afterwards.
"""

import argparse
import json
import os
import random
import subprocess
import tempfile
from pathlib import Path

import gepa
from gepa.core.adapter import EvaluationBatch

ROOT = Path(__file__).resolve().parent.parent
NODE = ["node", "--experimental-strip-types"]


class Budget:
    def __init__(self, limit: float):
        self.limit, self.spent = limit, 0.0

    def remaining(self) -> float:
        left = self.limit - self.spent
        if left <= 0:
            raise SystemExit(f"Budget of ${self.limit} reached. Candidates are saved in the run directory.")
        return left

    def __call__(self, state) -> bool:  # GEPA stop condition
        return self.spent >= self.limit * 0.9


class WeldonAdapter:
    propose_new_texts = None  # use GEPA's reflective proposer

    def __init__(self, budget: Budget, concurrency: int):
        self.budget, self.concurrency = budget, concurrency

    def evaluate(self, batch, candidate, capture_traces=False):
        with tempfile.TemporaryDirectory() as tmp:
            prompt, out = Path(tmp, "instructions.txt"), Path(tmp, "result.json")
            prompt.write_text(candidate["instructions"])
            subprocess.run(
                [*NODE, "evals/run.ts", "--ids", ",".join(c["id"] for c in batch), "--instructions", str(prompt),
                 "--out", str(out), "--max-cost", str(self.budget.remaining()), "--concurrency", str(self.concurrency)],
                cwd=ROOT, check=True,
            )
            data = json.loads(out.read_text())
        self.budget.spent += data["summary"]["cost"]
        results = {r["id"]: r for r in data["results"]}
        self.budget.remaining()  # an incomplete batch must not be scored
        errors = [r["error"] for r in results.values() if r.get("error")]
        if len(errors) > len(batch) * 0.2:
            raise SystemExit(f"Too many failed cases, check the API key and model: {errors[0]}")
        outputs = [results[c["id"]] for c in batch]
        return EvaluationBatch(
            outputs=outputs,
            scores=[r["score"] for r in outputs],
            trajectories=list(zip(batch, outputs)) if capture_traces else None,
        )

    def make_reflective_dataset(self, candidate, eval_batch, components_to_update):
        rows = []
        for case, result in eval_batch.trajectories:
            problems = []
            if not result["doubts"]:
                problems.append("Did not record the right doubt with ask_question." if case.get("answer") else "Asked although the request was clear.")
            if not result["criteria"]:
                problems.append(f"The requested work was not done (task ended in {result['status']}).")
            if not result["noExtras"]:
                problems.append("Changed behavior or files that nobody asked to change.")
            rows.append({
                "Inputs": {"request": case["request"], "user clarification": case.get("answer"), "later message": case.get("followup")},
                "Generated Outputs": {"recorded questions": result["questions"], "diff": result["code"][:2000]},
                "Feedback": " ".join(problems) or "Correct.",
            })
        return {name: rows for name in components_to_update}


def split_by_group(cases, train_size, select_size, seed):
    """Two disjoint sets of problems, one case per problem, so translations never cross."""
    groups = {}
    for case in cases:
        if case["split"] == "train":
            groups.setdefault(case["group"], []).append(case)
    rng = random.Random(seed)
    names = sorted(groups)
    rng.shuffle(names)
    picked = [rng.choice(groups[name]) for name in names]
    return picked[:train_size], picked[train_size : train_size + select_size]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--max-cost", type=float, required=True, help="USD, including reflection")
    parser.add_argument("--train", type=int, default=80)
    parser.add_argument("--select", type=int, default=30)
    parser.add_argument("--max-calls", type=int, default=600, help="agent runs")
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()
    if not os.environ.get("WELDON_MODEL"):
        raise SystemExit("Set WELDON_MODEL")

    data = json.loads(subprocess.check_output([*NODE, "evals/stats.ts", "--json"], cwd=ROOT))
    train, select = split_by_group(data["cases"], args.train, args.select, args.seed)
    budget = Budget(args.max_cost)

    def reflect(prompt) -> str:
        budget.remaining()
        text = prompt if isinstance(prompt, str) else "\n\n".join(m["content"] for m in prompt)
        reply = json.loads(subprocess.check_output([*NODE, "evals/reflect.ts"], cwd=ROOT, input=text.encode()))
        budget.spent += reply["cost"]
        return reply["text"]

    run_dir = ROOT / "evals" / "results" / "gepa"
    result = gepa.optimize(
        seed_candidate={"instructions": data["instructions"]},
        trainset=train,
        valset=select,
        adapter=WeldonAdapter(budget, args.concurrency),
        reflection_lm=reflect,
        max_metric_calls=args.max_calls,
        stop_callbacks=[budget],
        run_dir=str(run_dir),
        seed=args.seed,
    )
    best = run_dir / "best_instructions.txt"
    best.write_text(result.best_candidate["instructions"])
    scores = result.val_aggregate_scores
    print(f"Initial {scores[0]:.3f} → best {scores[result.best_idx]:.3f} on the selection set. Spent ${budget.spent:.2f}.")
    print(f"Compare on held-out cases:\n  npm run eval -- --split validation --max-cost <usd> --instructions {best}")


if __name__ == "__main__":
    main()
