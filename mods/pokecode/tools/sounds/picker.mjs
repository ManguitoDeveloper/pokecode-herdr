import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SOUND_EVENTS } from "../../shared/constants/sound-events.constants.js";

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, "../../assets/sounds/manifest.json"), "utf8"));

const SECTIONS = [
  [
    "Helper agents",
    [
      [
        "agentStart",
        "Helper starts",
        "A helper agent (builder, reviewer, explorer…) is sent out.",
        "Throwing the ball: the helper is sent out.",
        "",
      ],
      [
        "agentDone",
        "Helper returns",
        "A helper finishes and reports back.",
        "Back into the ball.",
        "",
      ],
      [
        "agentFail",
        "Helper fails",
        "A helper stops with an error or is cancelled.",
        "The faint sound: clearly bad, not loud.",
        "",
      ],
      [
        "allDone",
        "Whole team done",
        "The last running helper finishes.",
        "The badge fanfare for the big finish.",
        "",
      ],
    ],
  ],
  [
    "Checks",
    [
      [
        "gatePass",
        "Checks pass",
        "Tests, lint or review come back green.",
        "Level up: progress.",
        "",
      ],
      [
        "gateFail",
        "Checks fail",
        "A test run or review comes back red.",
        'The "can\'t do that" buzzer.',
        "",
      ],
      ["commit", "Commit made", "A git commit lands.", "Key item: something worth keeping.", ""],
    ],
  ],
  [
    "Chat",
    [
      [
        "sessionStart",
        "Chat opens",
        "A new Claude chat starts in a tab.",
        "Turning on the PC.",
        "",
      ],
      ["sessionEnd", "Chat closes", "A Claude chat ends.", "Turning off the PC.", ""],
      [
        "send",
        "Message sent",
        "You send a message.",
        'The menu "confirm" click.',
        "Off by default: plays on every message.",
      ],
      [
        "compact",
        "Memory squeezed",
        "The chat compacts its history to keep going.",
        "The save-game jingle.",
        "",
      ],
    ],
  ],
  [
    "Field",
    [
      [
        "tabSwitch",
        "Map change",
        "You switch tabs and the field changes.",
        "Walking through a door.",
        "Off by default: plays on every switch.",
      ],
      [
        "menuOpen",
        "Menu opens",
        "A PokeCode menu or card opens.",
        "The start-menu sound.",
        "Off by default.",
      ],
      ["menuClose", "Menu closes", "A PokeCode menu or card closes.", "", "Off by default."],
      [
        "windowOpen",
        "Window opens",
        "A PokeCode window opens: the chat, the bench, a dialog.",
        "The soft menu-open blip.",
        "",
      ],
      [
        "windowClose",
        "Window closes",
        "A PokeCode window closes.",
        "The soft menu-close blip.",
        "",
      ],
    ],
  ],
];

const LEFT_TO_HERDR = ["blocked", "done"];

const sounds = Object.keys(manifest.files).map((key) => key.split("/"));

const events = SECTIONS.map(([title, rows]) => [
  title,
  rows.map(([id, name, when, why, flag]) => {
    const entry = SOUND_EVENTS[id];
    const [kind, file] = entry.on ? entry.file.split("/") : [null, null];
    return [id, name, when, kind, file, why, flag];
  }),
]);

const ids = events.flatMap(([, rows]) => rows.map((row) => row[0])).sort();
const offered = Object.keys(SOUND_EVENTS)
  .filter((id) => !LEFT_TO_HERDR.includes(id))
  .sort();
if (JSON.stringify(ids) !== JSON.stringify(offered)) {
  throw new Error("picker events differ from SOUND_EVENTS");
}

const html = readFileSync(join(here, "picker.template.html"), "utf8")
  .replace("__COUNT__", String(sounds.length))
  .replace("__SOUNDS__", () => JSON.stringify(sounds))
  .replace("__EVENTS__", () => JSON.stringify(events));

writeFileSync(join(process.argv[2] ?? here, "picker.html"), html);
