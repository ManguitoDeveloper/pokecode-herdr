import {
  MAX_LINE,
  createSplitter,
  decodeUtf8,
  encodeLine,
  encodeMessage,
  fitsLine,
  parseMessage,
} from "./wire.js";

const PROTOCOL_VERSION = 1;
const CLIENT = "pokecode";
const SEGMENT = /^seg-(\d+)\.ndjson$/;

export function linkError(code, message) {
  return Object.assign(new Error(message), { code });
}

export function describe(error) {
  return String(error?.message ?? error);
}

export function noop() {}

export function shut(channel) {
  try {
    Promise.resolve(channel.close()).catch(noop);
  } catch {
    noop();
  }
}

function streamChannel(name, socket) {
  const splitter = createSplitter();
  const queue = [];
  let ended = false;
  const receive = async () => {
    while (queue.length === 0) {
      if (ended) return null;
      const bytes = await socket.read();
      if (bytes === null) {
        ended = true;
        return null;
      }
      const { lines, overflow } = splitter.push(bytes);
      for (const line of lines) {
        const message = parseMessage(line);
        if (message !== null) queue.push(message);
      }
      if (overflow) {
        ended = true;
        shut(socket);
      }
    }
    return queue.shift();
  };
  return {
    name,
    send: (message) => socket.write(encodeLine(message)),
    receive,
    close: () => socket.close(),
  };
}

function socketChannel(name, socket) {
  const receive = async () => {
    for (;;) {
      let data;
      try {
        data = await socket.read();
      } catch {
        return null;
      }
      const text = typeof data === "string" ? data : decodeUtf8(data);
      if (!fitsLine(text, MAX_LINE)) {
        shut(socket);
        return null;
      }
      const message = parseMessage(text);
      if (message !== null) return message;
    }
  };
  return {
    name,
    send: (message) => socket.write(encodeMessage(message)),
    receive,
    close: () => socket.close(),
  };
}

function segmentNumber(name) {
  const found = SEGMENT.exec(name);
  if (found === null) return null;
  return Number(found[1]);
}

function filesChannel(host, info, client, { pollMs, keepaliveMs }) {
  const wire = `${info.wireDir}/${client}`;
  const inbox = `${info.inboxDir}/${client}`;
  const offsets = new Map();
  const finished = new Set();
  const queue = [];
  let sent = 0;
  let lastSent = host.now();
  let made = false;
  let closed = false;
  const readSegment = async (name) => {
    const text = (await host.readText(`${wire}/${name}`)) ?? "";
    const from = offsets.get(name) ?? 0;
    const to = text.lastIndexOf("\n") + 1;
    if (to <= from) return;
    offsets.set(name, to);
    for (const line of text.slice(from, to).split("\n")) {
      const message = parseMessage(line);
      if (message !== null) queue.push(message);
    }
  };
  const sweep = async () => {
    const names = ((await host.listDir(wire)) ?? []).filter((name) => segmentNumber(name) !== null);
    names.sort((a, b) => segmentNumber(a) - segmentNumber(b));
    for (const [at, name] of names.entries()) {
      if (finished.has(name)) continue;
      await readSegment(name);
      if (at < names.length - 1) finished.add(name);
    }
  };
  const watchWire = () => {
    try {
      return host.watch(wire);
    } catch {
      return null;
    }
  };
  const pause = (watch) => {
    const timer = host.sleep(pollMs);
    if (watch === null) return timer;
    return Promise.race([watch.then(noop, () => host.sleep(pollMs)), timer]);
  };
  const receive = async () => {
    while (queue.length === 0 && !closed) {
      const watch = watchWire();
      await sweep();
      if (host.now() - lastSent >= keepaliveMs) await send({ op: "list" });
      if (queue.length === 0 && !closed) await pause(watch);
      watch?.cancel();
    }
    if (queue.length === 0) return null;
    return queue.shift();
  };
  const send = async (message) => {
    lastSent = host.now();
    sent += 1;
    const name = String(sent).padStart(8, "0");
    if (!made) {
      await host.makeDir(inbox);
      made = true;
    }
    await host.writeText(
      `${inbox}/${name}.json`,
      encodeMessage({ ...message, token: info.token }),
      null
    );
  };
  return {
    name: "files",
    send,
    receive,
    close: () => {
      closed = true;
    },
  };
}

export function openers(host, config) {
  return {
    tcp: async (info) => {
      if (typeof info.port !== "number") throw linkError("engine", "daemon.json has no TCP port");
      return streamChannel("tcp", await host.connectTcp(info.port));
    },
    ws: async (info) => {
      if (typeof info.wsPort !== "number")
        throw linkError("engine", "daemon.json has no WebSocket port");
      return socketChannel("ws", await host.connectWs(info.wsPort));
    },
    files: async (info) => {
      if (typeof info.wireDir !== "string" || typeof info.inboxDir !== "string")
        throw linkError("engine", "daemon.json has no file folders");
      return filesChannel(host, info, `${CLIENT}-${host.now().toString(36)}`, config);
    },
  };
}

export async function greet(channel, info) {
  await channel.send({ op: "hello", v: PROTOCOL_VERSION, token: info.token, client: CLIENT });
  for (;;) {
    const message = await channel.receive();
    if (message === null) throw linkError("engine", "the connection closed before the hello reply");
    if (message.ev === "hello") return message;
    if (message.ev === "err") throw linkError(message.code, message.message);
  }
}
