import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import net from "node:net";

const CLIENT = "pokecode-ask";
const ANSWER_MS = 2000;
const WAIT_MS = 585_000;
const PENDING_CHARS = 8 * 1024 * 1024;

const proves = (proof, token, nonce) => {
  const expected = createHmac("sha256", token).update(`pokecoded-prove:${nonce}`).digest("hex");
  if (typeof proof !== "string" || proof.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(proof), Buffer.from(expected));
};

export function exchange({ port, token }, request, onProved = () => {}) {
  return new Promise((resolve) => {
    const nonce = randomBytes(16).toString("hex");
    const socket = net.connect({ host: "127.0.0.1", port });
    let buffer = "";
    let proved = false;
    let greeted = false;
    let held = false;
    const done = (result) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    let timer = setTimeout(() => done(null), ANSWER_MS);
    const write = (message) => socket.write(`${JSON.stringify(message)}\n`);

    const check = (event) => {
      if (event.ev !== "proof" || !proves(event.proof, token, nonce)) return done(null);
      proved = true;
      write({ op: "hello", v: 1, token, client: CLIENT });
    };

    const greet = (event) => {
      if (event.ev === "err") return done(null);
      if (event.ev !== "hello") return;
      greeted = true;
      onProved();
      write(request);
    };

    const follow = (event) => {
      if (event.req !== request.req) return;
      if (event.ev === "ok") return done({ reply: event, held });
      if (event.ev === "err") return done(null);
      if (event.ev !== "held" || held) return;
      held = true;
      clearTimeout(timer);
      timer = setTimeout(() => done(null), WAIT_MS);
    };

    const take = (line) => {
      try {
        const event = JSON.parse(line);
        if (greeted) return follow(event);
        if (proved) return greet(event);
        check(event);
      } catch {
        done(null);
      }
    };

    socket.setEncoding("utf8");
    socket.on("connect", () => write({ op: "prove", nonce }));
    socket.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > PENDING_CHARS) return done(null);
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (!socket.destroyed) take(line);
    });
    socket.on("error", () => done(null));
    socket.on("close", () => done(null));
  });
}
