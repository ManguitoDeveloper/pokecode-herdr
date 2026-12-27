import { Inbox } from "./benchmodel.js";

const WAKE_HANDLERS = {
  spawn: (item, cx) => cx.spawn(item.run),
  notify: (_item, cx) => cx.notify(),
  call: (item, cx) => item.run(cx),
  stop: () => {},
};

export class Wake {
  constructor() {
    this.inbox = new Inbox();
  }

  spawn(run) {
    this.inbox.post({ type: "spawn", run });
  }

  notify() {
    this.inbox.post({ type: "notify" });
  }

  call(run) {
    this.inbox.post({ type: "call", run });
  }

  stop() {
    this.inbox.post({ type: "stop" });
  }

  start(cx) {
    const wakeLoop = (task) => this.loop(task);
    wakeLoop.wake = this;
    cx.spawn(wakeLoop);
  }

  handle(item, cx) {
    WAKE_HANDLERS[item.type](item, cx);
  }

  async loop(cx) {
    for (;;) {
      const item = await this.inbox.next();
      if (item.type === "stop") return;
      try {
        this.handle(item, cx);
      } catch (error) {
        console.error(`Wake item failed: ${error?.message ?? error}`);
      }
    }
  }
}
