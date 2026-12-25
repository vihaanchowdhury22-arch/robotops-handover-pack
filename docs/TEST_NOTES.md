# RobotOps test notes (25 Dec 2026)

Tested app version 2.1.1, commit 606bab8.

## Smoke test

Headless Chrome, 390x844, local server, service worker blocked, jsPDF 2.5.1 supplied from npm because the CDN was unreachable from the test machine.

| Check | Result |
|---|---|
| Load demo project | Loaded |
| Open all 10 tabs | All opened, no page-width overflow |
| Demo acceptance results | PASS: 3 runs, mean 55.17 s, 100% success, 0 interventions/h |
| Export handover PDF | 11 pages |
| Page and console errors | None |

Not covered: offline mode, the live GitHub Pages site, real devices, manual data entry, backup restore, the simulator demo run.

## Diagnostic rule tests

Save as `rules-check.js` and run `node rules-check.js` from the repo root.

```js
global.window = {};
global.fetch = undefined;
require(require('path').resolve('js/rules.js'));
const R = window.RobotIQ.Rules;
const cases = {
  overspeedAt05: { errorCodes: 'OVERSPEED', speedSetting: 0.5 },
  speedMissing: { errorCodes: 'OVERSPEED' },
  twoFaults: { errorCodes: 'FW-CRASH, OBS-BLOCKED', obstacleBufferCm: 20 },
  alreadyWide: { errorCodes: 'OBS-BLOCKED', obstacleBufferCm: 30 },
  wifiAt58: { errorCodes: 'WIFI-DEAD-ZONE', wifiHandoffThresholdDbm: -58 },
  lowBatteryOverspeed: { errorCodes: 'OVERSPEED', speedSetting: 1.2, batteryPct: 5, chargerState: 'idle' },
  lowBatteryNoState: { batteryPct: 5 },
  negatedCode: { errorCodes: 'NO-OVERSPEED', speedSetting: 1 }
};
for (const [name, snapshot] of Object.entries(cases)) {
  const p = R.evaluate(snapshot);
  console.log(name, '=>', p.ruleId, '|', p.actionText);
}
```

## Bugs to fix

| # | Bug | Fix |
|---|---|---|
| 1 | Firmware crash ignored when an aisle is also blocked | Escalate when more than one fault is present |
| 2 | 5% battery ignored during overspeed | Check low battery first |
| 3 | Fix proposed with no speed recorded | Escalate if speed is missing |
| 4 | `NO-OVERSPEED` counts as `OVERSPEED` | Match whole error codes only |
| 5 | App says "RobotIQ", not "RobotOps" | Check the name, then use one everywhere |
| 6 | Section numbers 03 and 05 repeat | Renumber the tabs |
| 7 | PDF text spills out of the signature box | Make the box taller |

Fix 1 to 4 first: they can give wrong advice.

## Earlier vision experiments

As reported in the project outline. Not re-verified.

| Experiment | Reported result |
|---|---|
| YOLO11 Nano | 26 detections in one test, 13 in the Gradio test; difference unexplained |
| Qwen2.5-VL 3B (12 images) | 12/12 valid outputs, 75% action accuracy, 50% obstacle accuracy |
| Qwen2.5-VL 7B (12 images) | 12/12 valid outputs, HOVER on all 12 |

Run ID: db9d7b5b

## What we learned

- Valid output is not the same as useful output (7B always chose HOVER).
- These vision results do not support robot control, and 12 images is a very small test.
- Compare detection counts only with the same image, model and confidence threshold.
- Commit tests with the code. `.local-tests/` is ignored by git.
- Keep proposed and proven work separate. Drone flight or control is not established.

## Next steps

1. Fix bugs 1 to 4, then 5 to 7.
2. Find the earlier automated tests and commit them.
3. Re-run the vision benchmarks and the drone camera test with a real model.
