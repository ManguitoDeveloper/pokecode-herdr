import { DEFAULT_HARNESS } from "./harness-id.mjs";
import { readerOf } from "./harnesses/index.mjs";

export function createQuotas({ readers, options, stateFile, publish, deliver, hub }) {
  const sources = new Map(
    [...readers.values()]
      .filter((reader) => reader.id !== DEFAULT_HARNESS && reader.createQuotaSource)
      .map((reader) => [
        reader.id,
        reader.createQuotaSource({
          ...options,
          file: stateFile(`quota-${reader.id}.json`),
          onEntry: (entry) => publish({ ev: "quota", ...entry }),
        }),
      ])
  );

  function follow() {
    for (const [id, source] of sources) {
      const watchers = hub().quotaWatchers(id);
      const page = watchers.some((conn) => conn.quotas.get(id) === true);
      source.watch(watchers.length > 0, { page });
    }
  }

  function watch({ msg, conn }) {
    readerOf(readers, msg.harness);
    follow();
    const entry = msg.on ? sources.get(msg.harness)?.entry() : null;
    if (entry) setImmediate(() => deliver(conn, { ev: "quota", ...entry }));
    return {};
  }

  return {
    follow,
    watch,
    busy: () => [...sources.values()].some((source) => source.busy()),
    stop() {
      for (const source of sources.values()) source.stop();
    },
  };
}
