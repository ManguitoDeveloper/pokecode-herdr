import { holding, mark } from "./marks.mjs";
import { isRecord, readPayload } from "./payload.mjs";
import { engineRecord } from "./state.mjs";

const REQ = 1;
const INPUT_BYTES = 262144;
const ASKING_TOOLS = ["AskUserQuestion", "ExitPlanMode"];

const place = () => {
  const terminal = process.env.HC_TERMINAL_ID ?? "";
  return /^[A-Za-z0-9_.:-]{1,80}$/.test(terminal) ? { pane: terminal } : {};
};

const holdOf = (payload) => ({
  op: "hold",
  req: REQ,
  event: payload.hook_event_name,
  tool: payload.tool_name,
  session: payload.session_id,
  ...place(),
  input: payload.tool_input,
});

async function hold(payload) {
  if (typeof payload.tool_name !== "string" || !isRecord(payload.tool_input)) return;
  const engine = engineRecord();
  if (!engine) return;
  const [{ exchange }, { printable }] = await Promise.all([
    import("./link.mjs"),
    import("./answer.mjs"),
  ]);
  const found = await exchange(engine, holdOf(payload), () => mark(payload.session_id));
  if (!found?.held || found.reply.outcome !== "answered") return;
  if (printable(found.reply.output, payload))
    process.stdout.write(JSON.stringify(found.reply.output));
}

async function withdraw(session, call = {}) {
  if (!holding(session)) return;
  const engine = engineRecord();
  if (!engine) return;
  const { exchange } = await import("./link.mjs");
  await exchange(engine, { op: "withdraw", req: REQ, session, ...call });
}

const ran = ({ session_id: session, tool_name: tool, tool_input: input }) => {
  if (typeof tool !== "string" || !isRecord(input)) return undefined;
  if (Buffer.byteLength(JSON.stringify(input)) > INPUT_BYTES) return undefined;
  return withdraw(session, { tool, input });
};

const RUN_BY_EVENT = {
  PreToolUse: (payload) => (ASKING_TOOLS.includes(payload.tool_name) ? hold(payload) : undefined),
  PermissionRequest: (payload) =>
    ASKING_TOOLS.includes(payload.tool_name) ? undefined : hold(payload),
  PostToolUse: ran,
  PostToolUseFailure: ran,
  Stop: ({ session_id: session }) => withdraw(session),
};

export async function run() {
  const payload = await readPayload();
  const event = payload?.hook_event_name;
  if (Object.hasOwn(RUN_BY_EVENT, event)) await RUN_BY_EVENT[event](payload);
}
