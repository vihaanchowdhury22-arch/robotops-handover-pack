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


def compare(name, cases¶»§q«^