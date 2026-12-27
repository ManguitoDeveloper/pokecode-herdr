const RUNNER_BY_VIA = {
  herdr: (step, { run }) => run(step.name, step.args),
  link: (step, { props }) =>
    Promise.resolve(props.link?.request(step.op, step.args)).catch(() => null),
  page: (step, { props }) => props.onPage?.(step.ref),
  chat: (step, { props }) => props.onShowChat?.(step.tab),
  rename: (step, { props }) => props.onRename?.(step.chat, step.title),
};

/**
 * @param {{ via: string }} step
 * @param {{ run: (name: string, args?: object) => unknown, props: any }} env
 */
export function runStep(step, env) {
  RUNNER_BY_VIA[step.via]?.(step, env);
}
