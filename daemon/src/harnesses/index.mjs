import { DEFAULT_HARNESS } from "../harness-id.mjs";
import { OpError } from "../server.mjs";
import { createAntigravityReader } from "./antigravity.mjs";
import { createClaudeReader } from "./claude.mjs";

/**
 * @typedef {{ id: string, type: string, [field: string]: unknown }} TranscriptItem
 * @typedef {{ [field: string]: unknown }} TranscriptLine
 * @typedef {{ ev: "item", item: TranscriptItem }
 *   | { ev: "patch", id: string, fields: Partial<TranscriptItem> }} TranscriptEvent
 * @typedef {object} QuotaSourceOptions
 * @property {Record<string, string>} [env]
 * @property {() => number} [now]
 * @property {(error: Error) => void} [onError]
 * @property {(entry: object) => void} [onEntry]
 * @property {string} [file]
 * @property {string} [cwd]
 * @property {string | null} [claudePath]
 * @property {() => Promise<object>} [getSdk]
 * @property {() => string | null} [accountKey]
 * @property {(info: object) => void} [onAccount]
 * @typedef {object} QuotaSource
 * @property {() => Promise<boolean>} refresh
 * @property {(on: boolean, how?: { page?: boolean }) => void} watch
 * @property {() => boolean} busy
 * @property {() => { failures: number, nextAt: number }} state
 * @property {() => void} stop
 * @property {() => object | null} [entry]
 * @typedef {(options: QuotaSourceOptions) => QuotaSource} QuotaSourceFactory
 * @typedef {Awaited<ReturnType<typeof import("../history.mjs").listSessions>>} SessionList
 */

/**
 * @typedef {object} TranscriptReader
 * @property {string} id
 * @property {() => string[]} roots
 * @property {(real: string, inside: string) => boolean} accepts
 * @property {{ outside: string, name: string }} rejections
 * @property {(path: string, options: { turns?: number, before?: string | null }) => Promise<{ items: TranscriptItem[], more: boolean }>} loadHistory
 * @property {(options: { key?: string, cwd?: string, kind?: string, items?: TranscriptItem[], path?: string, onUnknown?: (kind: string) => void }) => { push: (line: TranscriptLine) => TranscriptEvent[], settle?: () => Promise<TranscriptEvent[]> }} createNormalizer
 * @property {(path: string) => string} [prefer]
 * @property {(line: TranscriptLine | null, previous: boolean | null) => boolean | null} stopState
 * @property {(buffer: Buffer | null) => TranscriptLine | null} [unusable]
 * @property {(options: { cwd: string, project?: string }) => Promise<SessionList>} listSessions
 * @property {() => Promise<object[]>} [listModels]
 * @property {boolean} [catalog]
 * @property {() => void} [stop]
 * @property {(cwd: string) => Promise<{ text: string, at: number }[]>} [readPrompts]
 * @property {QuotaSourceFactory} [createQuotaSource]
 */

/**
 * @param {{ projects?: string, claudeHistory?: string, antigravityBrain?: string, agyPath?: string | null, env?: Record<string, string | undefined>, now?: () => number }} [options]
 * @returns {Map<string, TranscriptReader>}
 */
export function createReaders(options = {}) {
  const { projects, claudeHistory, antigravityBrain, agyPath, env, now } = options;
  const readers = [
    createClaudeReader({ projects, claudeHistory }),
    createAntigravityReader({ brain: antigravityBrain, agyPath, env, now }),
  ];
  return new Map(readers.map((reader) => [reader.id, reader]));
}

/**
 * @param {Map<string, TranscriptReader>} readers
 * @param {string} [id]
 * @returns {TranscriptReader}
 */
export function readerOf(readers, id = DEFAULT_HARNESS) {
  const reader = readers.get(id);
  if (!reader) throw new OpError("bad_args", `unknown harness ${id.slice(0, 80)}`);
  return reader;
}

export const harnessList = (readers) =>
  [...readers.values()].map((reader) => ({
    id: reader.id,
    quota: reader.createQuotaSource !== undefined,
    ...(reader.catalog ? { models: true, chats: true } : {}),
  }));

export function unknownNotice(chat, kind) {
  return {
    ev: "notice",
    level: "debug",
    chat,
    unknownKind: kind,
    text: `Hid an item of an unknown kind: ${kind}`,
  };
}
