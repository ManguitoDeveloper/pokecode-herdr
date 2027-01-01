const MAX_BYTES = 8 * 1024 * 1024;
const READ_MS = 2000;
const SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readAll = (stream) =>
  new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    const done = (text) => {
      clearTimeout(timer);
      stream.destroy();
      resolve(text);
    };
    const timer = setTimeout(() => done(null), READ_MS);
    stream.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BYTES) return done(null);
      chunks.push(chunk);
    });
    stream.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", () => done(null));
  });

export async function readPayload() {
  const text = await readAll(process.stdin);
  if (text === null) return null;
  const payload = JSON.parse(text);
  if (!isRecord(payload) || !SESSION.test(payload.session_id)) return null;
  return payload;
}
