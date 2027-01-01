export class EngineError extends Error {
  constructor(code, message, reason, details) {
    super(message);
    this.name = "EngineError";
    this.code = code;
    this.reason = reason;
    this.details = details;
  }
}
