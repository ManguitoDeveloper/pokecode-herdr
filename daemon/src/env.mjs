const LEAD_ENV = "AGENT_SANDBOX_LEAD";
const CLIENT_APP_ENV = "CLAUDE_AGENT_SDK_CLIENT_APP";
export const CLIENT_APP = "pokecode/1";
const PING_SKIP_ENV = "POKECODE_SKIP_PHONE_PING";

export const SCRUBBED_ENV = Object.freeze([
  "HC_TERMINAL_ID",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
]);

const SUBSCRIPTION_SOURCE = "none";
const SUBSCRIPTION_PROVIDER = "firstParty";

export function chatLead(chat) {
  return `chat:${chat}`;
}

export function sessionEnv(chat, { base = process.env, phonePing = true } = {}) {
  const env = {};
  for (const [name, value] of Object.entries(base)) {
    if (typeof value === "string" && !SCRUBBED_ENV.includes(name)) env[name] = value;
  }
  env[LEAD_ENV] = chatLead(chat);
  env[CLIENT_APP_ENV] = CLIENT_APP;
  if (phonePing) delete env[PING_SKIP_ENV];
  else env[PING_SKIP_ENV] = "1";
  return env;
}

function billing(source) {
  return {
    code: "engine",
    kind: "api_key",
    source,
    message: `This chat would bill an API key (${source}) instead of the subscription login, so no turn was sent.`,
  };
}

export function trustNeeded(cwd) {
  return {
    code: "engine",
    kind: "trust_needed",
    cwd,
    message: `${cwd} is not trusted yet, so no chat starts there. Open it once with claude in a terminal, accept the trust prompt, then send again.`,
  };
}

export function checkApiKeySource(source) {
  if (source === SUBSCRIPTION_SOURCE) return null;
  return billing(String(source));
}

export function checkAccount(account) {
  if (!account) return null;
  const { apiKeySource, apiProvider } = account;
  if (apiKeySource !== undefined && apiKeySource !== SUBSCRIPTION_SOURCE)
    return billing(String(apiKeySource));
  if (apiProvider !== undefined && apiProvider !== SUBSCRIPTION_PROVIDER)
    return billing(String(apiProvider));
  return null;
}
