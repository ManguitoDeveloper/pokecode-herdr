export function createWindowCues(cue) {
  let known = {};

  return {
    seed(states) {
      known = { ...states };
    },
    track(states) {
      for (const id of Object.keys(states)) {
        const open = states[id] === true;
        const was = known[id] ?? open;
        known[id] = open;
        if (open !== was) cue(open ? "windowOpen" : "windowClose");
      }
    },
    opened() {
      cue("windowOpen");
    },
  };
}
