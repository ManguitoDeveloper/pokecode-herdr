const READING = Object.freeze({
  title: "Reading your music",
  text: () => "Looking through the music folder…",
});

export const CARDS = Object.freeze({
  idle: READING,
  reading: READING,
  missing: {
    title: "No music folder",
    text: (folder) => `Put your MP3s in ${folder}, then press Refresh songs.`,
  },
  empty: {
    title: "No songs yet",
    text: (folder) => `${folder} has no MP3s. Add some, then press Refresh songs.`,
  },
  denied: {
    title: "Cannot read the music folder",
    text: (folder) =>
      `macOS said "Operation not permitted" for ${folder}. Allow Herdr under System Settings, Privacy & Security, Files and Folders, then press Refresh songs.`,
  },
});

export const BANNERS = Object.freeze({
  playerMissing: "Cannot play sound: the macOS script runner is missing.",
  failures: "Playback stopped after 3 songs in a row would not play. Press play to try again.",
  filterReset: "Your saved filter matched no songs, so it was reset to Play all.",
});

export const MESSAGES = Object.freeze({
  station: "POKEGEAR RADIO",
  onAir: "ON AIR",
  standby: "STANDBY",
  nothing: "Nothing playing",
  nothingHint: "Press Play all, or pick a generation or category",
  playAll: "Play all",
  follow: "Follow the agents",
  followOff: "No songs for Follow in this filter",
  shuffle: "Shuffle",
  on: "ON",
  clear: "Clear",
  generation: "Generation",
  category: "Category",
  show: "Show",
  hide: "Hide",
  play: "Play",
  pause: "Pause",
  previous: "Previous song",
  next: "Next song",
  volumeDown: "Volume down",
  volumeUp: "Volume up",
  volume: (level) => `Volume ${level} of 10`,
  elapsed: (position, length) => `${position} of ${length}`,
  upNext: (title) => `Up next: ${title}`,
  openRadio: "Open the Radio page",
  nowPlaying: "Now playing",
  matches: (count) => `${count} ${count === 1 ? "song matches" : "songs match"}`,
  noMatch: (label) => `No songs match ${label}. Untick one; the current song keeps playing.`,
  tick: Object.freeze({ empty: "off", checked: "on", partial: "some selected" }),
  ticked: (label, state) => `${label}, ${MESSAGES.tick[state]}`,
  toggled: (label, on) => `${label}, ${on ? "on" : "off"}`,
  unavailable: (label) => `${label}, unavailable`,
  folded: (label, open) => `${open ? MESSAGES.hide : MESSAGES.show} ${label}`,
  footer: {
    songs: (count) => `${count} ${count === 1 ? "song" : "songs"}`,
    unsorted: (count) => `${count} unsorted`,
  },
  refresh: "Refresh songs",
  refreshing: "Refreshing songs…",
});
