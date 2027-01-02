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
    ("zys1030/sharedautonomy-vla-block-r¶»§q«^