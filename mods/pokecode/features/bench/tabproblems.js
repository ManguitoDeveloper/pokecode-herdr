import { absolutePath } from "./benchmodel.js";
import { isLintable } from "./problems.js";

export class TabProblems {
  constructor({ service, store, runtime, ping }) {
    this.serviceOf = service;
    this.store = store;
    this.runtime = runtime;
    this.ping = ping;
    this.active = false;
    this.off = null;
  }

  want(wanted) {
    if (wanted) {
      this.start();
      return;
    }
    this.stop();
  }

  start() {
    if (this.active) return;
    this.active = true;
    const service = this.serviceOf();
    service.bind(this.runtime);
    this.off = service.subscribe(() => this.ping());
    service.sync(this.store.repos());
    service.follow(this);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    const service = this.serviceOf();
    this.off?.();
    this.off = null;
    service.unfollow(this);
    service.unbind(this.runtime);
  }

  sync() {
    if (!this.active) return;
    this.serviceOf().sync(this.store.repos());
  }

  countsFor(request) {
    if (!this.active || request.kind !== "code") return null;
    const path = absolutePath(request, this.store.repos());
    if (path === null || !isLintable(path)) return null;
    return this.serviceOf().countFor(path);
  }
}
