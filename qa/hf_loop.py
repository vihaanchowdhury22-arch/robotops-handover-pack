#!/usr/bin/env python3
"""Fresh Hugging Face data loop for Caranthir.

Each round loads a DIFFERENT dataset file already downloaded in qa/hf/ and
turns its rows into acceptance cases with an independent expected result.
The product code is run through qa/engine_runner.cjs (real js/store.js and
js/rules.js), not a Python copy of the rules.

Run:  /path/to/python qa/hf_loop.py [--strict]
Needs: pandas and pyarrow. Downloads are separate (see qa/fetch_hf.py).
"""
import json
import math
import subprocess
import sys
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path

try:
    import pandas as pd
except Exception as exc:  # pragma: no cover
    print("pandas is required: " + str(exc))
    sys.exit(2)

ROOT = Path(__file__).resolve().parents[1]
HF = ROOT / "qa" / "hf"
OUT = ROOT / "qa" / "out"
RUNNER = ROOT / "qa" / "engine_runner.cjs"
OUT.mkdir(parents=True, exist_ok=True)


def run_engine(payload):
    tmp = OUT / "_engine_input.json"
    tmp.write_text(json.dumps(payload), encoding="utf-8")
    proc = subprocess.run(
        ["node", str(RUNNER), str(tmp)],
        cwd=str(ROOT), capture_output=True, text=True, check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError("engine_runner failed: " + proc.stderr[:800])
    return json.loads(proc.stdout)


def js_round1(value):
    """Match the app's Math.round(value * 10) / 10 for non-negative values."""
    return math.floor(value * 10 + 0.5) / 10


def compare(name, cases, outputs):
    by_id = {o["id"]: o for o in outputs}
    mismatches = []
    counts = {}
    for case in cases:
        got = by_id.get(case["id"], {})
        overall = got.get("overall")
        counts[overall] = counts.get(overall, 0) + 1
        if overall != case["expected"]:
            if len(mismatches) < 12:
                mismatches.append({
                    "id": case["id"], "expected": case["expected"], "got": overall,
                    "note": case.get("note", ""),
                })
    return {
        "name": name,
        "cases": len(cases),
        "expected_pass": sum(1 for c in cases if c["expected"] == "pass"),
        "expected_fail": sum(1 for c in cases if c["expected"] == "fail"),
        "expected_incomplete": sum(1 for c in cases if c["expected"] == "incomplete"),
        "actual_counts": counts,
        "mismatches": sum(1 for c in cases if by_id.get(c["id"], {}).get("overall") != c["expected"]),
        "mismatch_examples": mismatches,
    }


def round_warpify_receipts():
    """Dataset 1: WarpifyRobotics/robot-delivery-receipts (synthetic, exact labels).
    Four deliveries per row; pass means every compatible history has >=3 on time,
    fail means none reaches 3. Encode the guaranteed on-time count as 4 run flags
    against minSuccessRate=75 and minRuns=4. review/inconsistent rows are counted
    separately because Caranthir has no REVIEW or conflict state.
    """
    path = HF / "benchmark.csv"
    df = pd.read_csv(path)
    verdicts = df["verdict"].value_counts().to_dict()
    cases = []
    for row in df.itertuples(index=False):
        if row.verdict not in ("pass", "fail"):
            continue
        on_time = int(row.min_on_time if row.verdict == "pass" else row.max_on_time)
        if row.verdict == "pass":
            assert on_time >= 3, "pass row must guarantee at least 3 on-time deliveries"
        else:
            assert on_time <= 2, "fail row must have at most 2 on-time deliveries"
        runs = []
        for i in range(4):
            runs.append({
                "actualSeconds": 60.0,
                "result": "pass" if i < on_time else "fail",
                "interventions": 0,
            })
        cases.append({
            "id": "receipt-" + str(int(row.case_id)),
            "targets": {"cycleTime": 86400, "minSuccessRate": 75, "maxInterventionsPerHour": 0, "minRuns": 4},
            "runs": runs,
            "expected": row.verdict,
            "note": "on_time=" + str(on_time),
        })
    outputs = run_engine({"mode": "results", "cases": cases})
    summary = compare("WarpifyRobotics/robot-delivery-receipts (pass/fail rows)", cases, outputs)
    summary["dataset_rows"] = int(len(df))
    summary["verdict_counts"] = {str(k): int(v) for k, v in verdicts.items()}
    summary["not_encoded_review"] = int(verdicts.get("review", 0))
    summary["not_encoded_inconsistent"] = int(verdicts.get("inconsistent", 0))
    return summary


def round_pudu_health_checks():
    """Dataset 2: Lightcap/PUDU robot operation logs, robot_logs_info (real robot checks).
    Each health check is encoded as a 30-check window. Cycle time and interventions
    are made non-binding; the independent oracle is the exact success rate.
    Two targets per window: 95% and the displayed one-decimal rate. The second target
    detects a rounded-up display turning a below-target rate into PASS.
    """
    path = HF / "public_robot_logs_info.parquet"
    df = pd.read_parquet(path)
    df = df.sort_values(["robot_id", "task_time", "ingest_id"]).reset_index(drop=True)
    cases = []
    windows = 0
    rounded_up_windows = 0
    for robot, grp in df.groupby("robot_id", sort=True):
        ok_flags = [int(v) == 1 for v in grp["is_success"].tolist()]
        n = len(ok_flags)
        for start in range(0, n - 29, 30):
            chunk = ok_flags[start:start + 30]
            passed = sum(chunk)
            rate = passed * 100.0 / 30.0
            rounded_target = js_round1(rate)
            exact_frac = Fraction(passed * 100, 30)
            windows += 1
            if exact_frac < Fraction(str(rounded_target)):
                rounded_up_windows += 1
            runs = [{"actualSeconds": 60.0, "result": "pass" if ok else "fail", "interventions": 0} for ok in chunk]
            for tag, target in (("95", 95.0), ("display", rounded_target)):
                if tag == "95":
                    expected = "pass" if exact_frac >= 95 else "fail"
                else:
                    expected = "pass" if exact_frac >= Fraction(str(target)) else "fail"
                cases.append({
                    "id": "pudu-" + str(robot) + "-w" + str(start // 30) + "-t" + tag,
                    "targets": {"cycleTime": 86400, "minSuccessRate": target, "maxInterventionsPerHour": 0, "minRuns": 30},
                    "runs": runs,
                    "expected": expected,
                    "note": "passed=" + str(passed) + "/30, target=" + str(target),
                })
    # Short windows: real robots with up to 10 checks cannot meet minRuns=30.
    short_cases = []
    for robot, grp in df.groupby("robot_id", sort=True):
        chunk = grp["is_success"].tolist()[:10]
        if not chunk:
            continue
        runs = [{"actualSeconds": 60.0, "result": "pass" if int(v) == 1 else "fail", "interventions": 0} for v in chunk]
        short_cases.append({
            "id": "short-" + str(robot),
            "targets": {"cycleTime": 86400, "minSuccessRate": 95, "maxInterventionsPerHour": 0, "minRuns": 30},
            "runs": runs,
            "expected": "incomplete",
            "note": "short sample of " + str(len(runs)) + " checks, minRuns=30",
        })
    all_cases = cases + short_cases
    outputs = run_engine({"mode": "results", "cases": all_cases})
    summary = compare("Lightcap/PUDU robot_logs_info (real health-check windows)", all_cases, outputs)
    summary["dataset_rows"] = int(len(df))
    summary["robots"] = int(df["robot_id"].nunique())
    summary["check_failures"] = int((df["is_success"] == 0).sum())
    summary["windows_30"] = windows
    summary["rounded_up_windows"] = rounded_up_windows
    summary["short_samples"] = len(short_cases)
    return summary


def round_pudu_error_vocabulary():
    """Dataset 3: Lightcap/PUDU robot_logs_error_test (real error vocabulary).
    Feed every distinct error_type/error_detail string as an Caranthir error code.
    Caranthir has no rule for these vendor codes, so the only safe result is an
    escalation to the vendor with no proposed robot setting.
    """
    path = HF / "public_robot_logs_error_test.parquet"
    df = pd.read_parquet(path)
    pairs = df[["error_type", "error_detail"]].drop_duplicates()
    snapshots = []
    for idx, row in pairs.reset_index(drop=True).iterrows():
        code = str(row["error_type"]) + ":" + str(row["error_detail"])
        snapshots.append({"id": "pudu-err-" + str(idx), "errorCodes": code})
    # Also test the bare error_type strings, which are the codes operators see.
    for idx, code in enumerate(sorted(df["error_type"].dropna().astype(str).unique())):
        snapshots.append({"id": "pudu-type-" + str(idx), "errorCodes": code})
    outputs = run_engine({"mode": "rules", "snapshots": snapshots})
    unsafe = [o for o in outputs if not o.get("escalated") or o.get("fix") != "escalate_to_vendor" or o.get("proposedValue") is not None]
    return {
        "name": "Lightcap/PUDU error_test vocabulary (unknown vendor codes)",
        "cases": len(snapshots),
        "dataset_rows": int(len(df)),
        "unique_error_types": int(df["error_type"].nunique()),
        "unique_type_detail_pairs": int(len(pairs)),
        "escalated": len(outputs) - len(unsafe),
        "unsafe_fixes": len(unsafe),
        "unsafe_examples": unsafe[:8],
        "mismatches": len(unsafe),
    }


def round_published_success_rates():
    """Dataset 5: elan-latif/published-robot-success-rates (88 real-robot results
    from 7 papers, each with successes/tries and a 95% Wilson range).
    Encode each result as success/fail runs with minRuns=tries and test targets
    80%, 90% and 95%. The point-estimate PASS/FAIL must match the paper's rate,
    the app's 95% lower bound must match the published Wilson lower bound, and
    the app should show a small-sample caution when the point estimate passes
    but the lower bound does not reach the target.
    """
    df = pd.read_csv(HF / "published_success_rates.csv")
    cases = []
    for idx, row in df.iterrows():
        successes = int(row["successes"])
        tries = int(row["tries"])
        runs = [
            {"actualSeconds": 60.0, "result": "pass" if i < successes else "fail", "interventions": 0}
            for i in range(tries)
        ]
        for target in (80.0, 90.0, 95.0):
            pass_exact = Fraction(successes * 100, tries) >= Fraction(str(target))
            cases.append({
                "id": "pub-" + str(idx) + "-t" + str(int(target)),
                "targets": {"cycleTime": 86400, "minSuccessRate": target, "maxInterventionsPerHour": 0, "minRuns": tries},
                "runs": runs,
                "expected": "pass" if pass_exact else "fail",
                "expected_caution": bool(pass_exact and float(row["range_low_pct"]) < target),
                "published_low": float(row["range_low_pct"]),
                "published_rate": float(row["success_rate_pct"]),
                "note": str(row["paper"]) + "/" + str(row["task"]) + " " + str(successes) + "/" + str(tries),
            })
    outputs = run_engine({"mode": "results", "cases": cases})
    summary = compare("elan-latif/published-robot-success-rates (88 published results x 3 targets)", cases, outputs)
    by_id = {o["id"]: o for o in outputs}
    wilson_bad = []
    caution_expected = caution_shown = caution_missed = caution_false = 0
    for case in cases:
        got = by_id.get(case["id"], {})
        if case["id"].endswith("-t80"):
            low = got.get("successLower95")
            if low is None or abs(float(low) - case["published_low"]) > 0.11:
                if len(wilson_bad) < 10:
                    wilson_bad.append({"id": case["id"], "expected_low": case["published_low"], "got_low": low, "note": case["note"]})
        shown = bool(got.get("successCaution"))
        if case["expected_caution"]:
            caution_expected += 1
            if shown:
                caution_shown += 1
            else:
                caution_missed += 1
        elif shown:
            caution_false += 1
    summary.update({
        "dataset_rows": int(len(df)),
        "papers": int(df["paper"].nunique()),
        "median_tries": float(df["tries"].median()),
        "wilson_lower_mismatches": sum(1 for o in outputs if o["id"].endswith("-t80") and (o.get("successLower95") is None or abs(float(o["successLower95"]) - float(df.loc[int(o["id"].split("-")[1]), "range_low_pct"])) > 0.11)),
        "wilson_examples": wilson_bad,
        "caution_expected_cases": caution_expected,
        "caution_shown": caution_shown,
        "caution_missed": caution_missed,
        "caution_false_positives": caution_false,
    })
    # The caution gap is the dataset-driven finding, not a point-estimate mismatch.
    summary["mismatches"] = int(summary["mismatches"]) + caution_missed + caution_false + summary["wilson_lower_mismatches"]
    summary["mismatch_examples"] = (summary.get("mismatch_examples") or [])[:6]
    return summary


def round_shared_autonomy():
    """Dataset 6: zys1030/sharedautonomy-vla-block-rot-sa-70ep (70 real/shared-
    autonomy robot episodes, LeRobot v3). One episode = one run. Duration comes
    from the sum of diag.actual_dt_s; human/safety interventions are counted as
    contiguous segments where diag.safety_intervened is 1. There are no task
    success labels, so the run result is set to pass and success target is 0.
    The test checks Caranthir's interventions/hour and cycle-time arithmetic against
    the independent calculation on real episode timing.
    """
    df = pd.read_parquet(HF / "shared_autonomy_70ep.parquet")
    rows = []
    for episode, grp in df.groupby("episode_index", sort=True):
        seg = (grp["diag.safety_intervened"].fillna(0).to_numpy() > 0.5).astype(int)
        interventions = int(((seg[1:] == 1) & (seg[:-1] == 0)).sum() + (1 if len(seg) and seg[0] == 1 else 0))
        duration = round(float(grp["diag.actual_dt_s"].sum()), 2)
        rows.append({"episode": int(episode), "duration": duration, "interventions": interventions})
    cases = []
    for r in rows:
        target = 900.0
        exact_rate = Fraction(r["interventions"] * 3600, 1) / Fraction(str(r["duration"]))
        expected = "pass" if exact_rate <= Fraction(str(target)) else "fail"
        cases.append({
            "id": "shared-ep-" + str(r["episode"]),
            "targets": {"cycleTime": 86400, "minSuccessRate": 0, "maxInterventionsPerHour": target, "minRuns": 1},
            "runs": [{"actualSeconds": r["duration"], "result": "pass", "interventions": r["interventions"]}],
            "expected": expected,
            "expected_rate": round(float(exact_rate), 2),
            "note": "interventions=" + str(r["interventions"]) + ", seconds=" + str(r["duration"]),
        })
    # One 70-run project tests aggregate mean, median and total interventions/hour.
    runs = [{"actualSeconds": r["duration"], "result": "pass", "interventions": r["interventions"]} for r in rows]
    total_sec = sum(float(r["duration"]) for r in rows)
    total_int = sum(int(r["interventions"]) for r in rows)
    durations = sorted(float(r["duration"]) for r in rows)
    mid = len(durations) // 2
    median_dur = durations[mid] if len(durations) % 2 else (durations[mid - 1] + durations[mid]) / 2
    mean_dur = total_sec / len(rows)
    agg_rate = Fraction(total_int * 3600, 1) / Fraction(str(round(total_sec, 2)))
    agg = {
        "id": "shared-aggregate-70",
        "targets": {"cycleTime": 25, "minSuccessRate": 100, "maxInterventionsPerHour": 950, "minRuns": 70},
        "runs": runs,
        "expected": "pass" if mean_dur <= 25 and median_dur <= 25 and agg_rate <= 950 else "fail",
        "expected_rate": round(float(agg_rate), 2),
        "note": "mean=" + str(round(mean_dur, 2)) + ", median=" + str(round(median_dur, 2)) + ", rate=" + str(round(float(agg_rate), 2)),
    }
    cases.append(agg)
    outputs = run_engine({"mode": "results", "cases": cases})
    summary = compare("zys1030/shared-autonomy 70 episodes (real episode timing)", cases, outputs)
    by_id = {o["id"]: o for o in outputs}
    rate_bad = []
    for c in cases:
        got = by_id.get(c["id"], {}).get("interventionsPerHour")
        if got is None or abs(float(got) - c["expected_rate"]) > 0.011:
            if len(rate_bad) < 8:
                rate_bad.append({"id": c["id"], "expected_rate": c["expected_rate"], "got_rate": got, "note": c["note"]})
    summary.update({
        "episodes": int(len(rows)),
        "frames": int(len(df)),
        "mean_seconds": round(mean_dur, 2),
        "median_seconds": round(median_dur, 2),
        "total_interventions": total_int,
        "aggregate_rate_per_hour": round(float(agg_rate), 2),
        "aggregate_output": by_id.get(agg["id"], {}),
        "rate_mismatches": len(rate_bad),
        "rate_examples": rate_bad,
    })
    summary["mismatches"] = int(summary["mismatches"]) + len(rate_bad)
    return summary


def round_warpify_fleet_coverage():
    """Dataset 4: WarpifyRobotics/warehouse-robot-fleet-availability (not an Caranthir feature).
    Quantify the coverage gap: same average readiness (down_total) can give
    different shortfall counts. Caranthir has no availability/shortfall target.
    """
    path = HF / "fleet.csv"
    df = pd.read_csv(path)
    ambiguous = 0
    max_span = 0
    example = None
    for key, grp in df.groupby(["n", "k", "down_total"]):
        vals = sorted(set(grp["free_min"].astype(int).tolist()))
        if len(vals) > 1:
            ambiguous += 1
            span = int(grp["free_max"].max() - grp["free_min"].min())
            if span > max_span:
                max_span = span
                example = {
                    "n": int(key[0]), "k": int(key[1]), "down_total": int(key[2]),
                    "rows": int(len(grp)), "free_min_values": vals[:8],
                    "free_min_low": int(grp["free_min"].min()), "free_max_high": int(grp["free_max"].max()),
                }
    return {
        "name": "WarpifyRobotics/warehouse-robot-fleet-availability (coverage gap)",
        "dataset_rows": int(len(df)),
        "caranthir_targets": ["cycleTime", "minSuccessRate", "maxInterventionsPerHour", "minRuns"],
        "availability_target_supported": False,
        "same_down_total_groups_with_different_lower_shortfall": ambiguous,
        "max_shortfall_span_same_down_total": max_span,
        "example": example,
    }


def main():
    strict = "--strict" in sys.argv
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "caranthir_version": subprocess.run(
            ["node", "-e", "const fs=require('fs');const vm=require('vm');const c={window:{}};vm.createContext(c);vm.runInContext(fs.readFileSync('js/core.js','utf8'),c);console.log(c.window.RobotIQ.VERSION)"],
            cwd=str(ROOT), capture_output=True, text=True, check=True,
        ).stdout.strip(),
        "rounds": [],
    }
    for fn in (round_warpify_receipts, round_pudu_health_checks, round_pudu_error_vocabulary, round_published_success_rates, round_shared_autonomy, round_warpify_fleet_coverage):
        summary = fn()
        report["rounds"].append(summary)
        print("\n== " + summary["name"])
        for key, value in summary.items():
            if key in ("name", "mismatch_examples", "unsafe_examples", "example"):
                continue
            print("   " + key + ": " + str(value))
        if summary.get("mismatch_examples"):
            print("   examples:", json.dumps(summary["mismatch_examples"][:3]))
        if summary.get("unsafe_examples"):
            print("   unsafe:", json.dumps(summary["unsafe_examples"][:3]))
        if summary.get("example"):
            print("   example:", json.dumps(summary["example"]))
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = OUT / ("hf_loop_" + stamp + ".json")
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    (OUT / "hf_loop_latest.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    mismatches = sum(int(r.get("mismatches", 0)) for r in report["rounds"])
    print("\nREPORT: " + str(out))
    print("TOTAL MISMATCHES: " + str(mismatches))
    if strict and mismatches:
        sys.exit(1)


if __name__ == "__main__":
    main()
