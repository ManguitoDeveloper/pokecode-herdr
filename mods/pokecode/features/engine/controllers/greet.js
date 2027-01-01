import { hmacSha256Hex } from "../../../shared/utils/sha256.js";
import { linkError } from "./link-channels.js";

const PROTOCOL_VERSION = 1;
const CLIENT = "pokecode";
const LISTENER_PREFIX = "pokecoded-prove:";
const NONCE_WORDS = 4;

export const IMPOSTOR = "impostor";

const word = () =>
  Math.floor(Math.random() * 2 ** 32)
    .toString(16)
    .padStart(8, "0");

const nonceOf = () => Array.from({ length: NONCE_WORDS }, word).join("");

async function reply(channel) {
  const message = await channel.receive();
  if (message === null) throw linkError("engine", "the connection closed before the hello reply");
  return message;
}

async function prove(channel, token) {
  const nonce = nonceOf();
  await channel.send({ op: "prove", nonce });
  const message = await reply(channel);
  if (message.ev === "proof" && message.proof === hmacSha256Hex(token, LISTENER_PREFIX + nonce))
    return;
  throw linkError(IMPOSTOR, "the program on the chat engine's port could not prove what it is");
}

async function hello(channel, info) {
  await channel.send({ op: "hello", v: PROTOCOL_VERSION, token: info.token, client: CLIENT });
  for (;;) {
    const message = await reply(channel);
    if (message.ev === "hello") return message;
    if (message.ev === "err") throw linkError(message.code, message.message);
  }
}

/** @param {{ open: () => Promise<any>, info: any, holder: { channel: any } }} options */
export async function greet({ open, info, holder }) {
  holder.channel = await open();
  if (info.proves) await prove(holder.channel, info.token);
  return hello(holder.channel, info);
}
