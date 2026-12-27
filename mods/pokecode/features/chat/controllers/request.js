export function fire(link, op, args) {
  if (!link) return;
  Promise.resolve(link.request(op, args)).catch(() => {});
}
