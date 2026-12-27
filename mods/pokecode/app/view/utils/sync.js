export function watchPlan({ watching, onFloor }) {
  return { arm: !watching, reload: !watching || onFloor > 0 };
}

export function createRuns() {
  return { latest: 0, seen: null };
}

export function startRun(runs) {
  runs.latest += 1;
  return runs.latest;
}

export function superseded(runs, run) {
  return run !== runs.latest;
}
