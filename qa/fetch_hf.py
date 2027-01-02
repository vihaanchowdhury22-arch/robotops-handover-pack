#!/usr/bin/env python3
"""Download the fresh Hugging Face datasets used by qa/hf_loop.py.

Uses only the Python standard library. The six files come from five different
datasets so one loop pass never repeats the same data. Run from the repository root:
    python3 qa/fetch_hf.py
"""
import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "qa" / "hf"
MIN_BYTES = 10000
FILES = [
    ("WarpifyRobotics/robot-delivery-receipts", "benchmark.csv", "https://huggingface.co/datasets/WarpifyRobotics/robot-delivery-receipts/resolve/main/benchmark.csv"),
    ("WarpifyRobotics/warehouse-robot-fleet-availability", "fleet.csv", "https://huggingface.co/datasets/WarpifyRobotics/warehouse-robot-fleet-availability/resolve/main/fleet.csv"),
    ("Lightcap/pudu-robot-operation-logs-bau-capstone-2026", "public_robot_logs_info.parquet", "https://huggingface.co/datasets/Lightcap/pudu-robot-operation-logs-bau-capstone-2026/resolve/main/data/public_robot_logs_info.parquet"),
    ("Lightcap/pudu-robot-operation-logs-bau-capstone-2026", "public_robot_logs_error_test.parquet", "https://huggingface.co/datasets/Lightcap/pudu-robot-operation-logs-bau-capstone-2026/resolve/main/data/public_robot_logs_error_test.parquet"),
    ("elan-latif/published-robot-success-rates", "published_success_rates.csv", "https://huggingface.co/datasets/elan-latif/published-robot-success-rates/resolve/main/results.csv"),
    ("zys1030/sharedautonomy-vla-block-rot-sa-70ep", "shared_autonomy_70ep.parquet", "https://huggingface.co/datasets/zys1030/sharedautonomy-vla-block-rot-sa-70ep/resolve/main/data/chunk-000/file-000.parquet"),
]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    force = "--force" in sys.argv
    for dataset, filename, url in FILES:
        target = OUT / filename
        if target.exists() and target.stat().st_size >= MIN_BYTES and not force:
            print("HAVE  " + filename + " (" + str(target.stat().st_size) + " bytes)  " + dataset)
            continue
        print("GET   " + filename + "  " + dataset)
        tmp = target.with_name(target.name + ".part")
        req = urllib.request.Request(url, headers={"User-Agent": "caranthir-qa/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=120) as response, open(tmp, "wb") as handle:
                expected = response.headers.get("Content-Length")
                written = 0
                while True:
                    chunk = response.read(1 << 16)
                    if not chunk:
                        break
                    handle.write(chunk)
                    written += len(chunk)
            if written < MIN_BYTES or (expected and expected.isdigit() and written != int(expected)):
                raise RuntimeError("Incomplete download for " + filename + ": " + str(written) + " bytes")
            os.replace(tmp, target)
        except Exception:
            if tmp.exists():
                tmp.unlink()
            raise
        print("OK    " + filename + " (" + str(target.stat().st_size) + " bytes)")


if __name__ == "__main__":
    main()
