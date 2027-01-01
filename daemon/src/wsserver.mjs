import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { LIMITS } from "./protocol.mjs";
import { PENDING_MAX, createSlots } from "./slots.mjs";
import { checkHello, dispatch, errorEvent, frameEvent, withoutToken } from "./segments.mjs";

const LOOPBACK = "127.0.0.1";
const POLICY_CLOSE = 1008;
const NORMAL_CLOSE = 1000;
const MAX_SESSIONS = 32;
const MAX_SOCKETS = 64;
const UPGRADE_REQUIRED = 426;
const FORBIDDEN = 403;
const UNAVAILABLE = 503;
/** @type {(...args: any[]) => any} */
const noop = () => {};

function parseFrame(data, isBinary) {
  if (isBinary) return { problem: { code: "bad_args", message: "binary frames are not accepted" } };
  try {
    return { message: JSON.parse(data.toString()) };
  } catch {
    return { problem: { code: "bad_args", message: "invalid JSON" } };
  }
}

function createRawServer({ helloMs, maxPending, maxConnections }) {
  const sockets = new Map();
  const waiting = createSlots(maxPending);
  const server = createServer((request, response) => {
    response.writeHead(UPGRADE_REQUIRED, { connection: "close" }).end();
  });
  server.maxConnections = maxConnections;

  server.on("connection", (socket) => {
    const leave = waiting.enter(() => socket.destroy());
    const timer = setTimeout(() => socket.destroy(), helloMs);
    const settle = () => {
      clearTimeout(timer);
      leave();
    };
    sockets.set(socket, settle);
    socket.once("close", () => {
      settle();
      sockets.delete(socket);
    });
  });
  server.on("upgrade", (request) => sockets.get(request.socket)?.());

  function close() {
    const closed = new Promise((resolve) => server.close(resolve));
    for (const socket of sockets.keys()) socket.destroy();
    return closed;
  }

  function port() {
    const address = server.address();
    return address !== null && typeof address === "object" ? address.port : 0;
  }

  return { server, close, port };
}

export async function startWebSocketTransport({
  token,
  onConnect,
  onMessage,
  onClose = noop,
  port = 0,
  helloMs = LIMITS.HELLO_MS,
  maxBuffered = 16 * 1024 * 1024,
  maxSessions = MAX_SESSIONS,
  maxPending = PENDING_MAX,
  maxConnections = MAX_SOCKETS,
}) {
  const sessions = new Set();
  const pending = createSlots(maxPending);
  const verifyClient = ({ req }, done) => {
    if (req.headers.origin !== undefined) done(false, FORBIDDEN, "browser origins are not allowed");
    else if (sessions.size >= maxSessions) done(false, UNAVAILABLE, "too many connections");
    else done(true);
  };
  const web = createRawServer({ helloMs, maxPending, maxConnections });
  const server = new WebSocketServer({
    server: web.server,
    maxPayload: LIMITS.LINE_BYTES,
    verifyClient,
  });
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
    web.server.listen(port, LOOPBACK);
  });

  let nextId = 1;

  const reply = (socket, event) => {
    if (socket.readyState === socket.OPEN) socket.send(frameEvent(event));
  };

  const refuse = (socket, problem, request) => {
    reply(socket, errorEvent(problem, request));
    socket.close(POLICY_CLOSE);
  };

  const finish = (session) => {
    if (session.done) return;
    session.done = true;
    clearTimeout(session.timer);
    session.leave();
    sessions.delete(session);
    if (session.client) onClose(session.client);
  };

  const makeClient = (session) => ({
    id: `ws-${nextId++}`,
    transport: "ws",
    send(event) {
      const { socket } = session;
      if (socket.readyState !== socket.OPEN) return false;
      if (socket.bufferedAmount > maxBuffered) {
        socket.terminate();
        return false;
      }
      socket.send(frameEvent(event));
      return true;
    },
    close() {
      session.socket.close(NORMAL_CLOSE);
    },
  });

  const receive = (session, data, isBinary) => {
    const { socket } = session;
    if (socket.readyState !== socket.OPEN) return;
    const parsed = parseFrame(data, isBinary);
    if (session.client) {
      if (parsed.problem) reply(socket, errorEvent(parsed.problem));
      else if (parsed.message?.op === "hello")
        reply(
          socket,
          errorEvent({ code: "bad_args", message: "already connected" }, parsed.message)
        );
      else dispatch(onMessage, session.client, parsed.message);
      return;
    }
    clearTimeout(session.timer);
    const problem = parsed.problem ?? checkHello(parsed.message, token);
    if (problem) {
      refuse(socket, problem, parsed.message);
      return;
    }
    session.leave();
    session.client = makeClient(session);
    dispatch(onConnect, session.client, withoutToken(parsed.message));
  };

  server.on("connection", (socket) => {
    const session = { socket, client: null, done: false, timer: null, leave: noop };
    session.leave = pending.enter(() => {
      socket.terminate();
      finish(session);
    });
    sessions.add(session);
    session.timer = setTimeout(
      () => refuse(socket, { code: "hello_timeout", message: "hello not received in time" }),
      helloMs
    );
    socket.on("message", (data, isBinary) => receive(session, data, isBinary));
    socket.on("error", noop);
    socket.on("close", () => finish(session));
  });

  const close = async () => {
    const open = [...sessions];
    for (const session of open) {
      session.socket.terminate();
      finish(session);
    }
    server.close();
    await web.close();
  };

  return { host: LOOPBACK, port: web.port(), close };
}
