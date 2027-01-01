export function fire(link, op, args) {
  if (!link) return Promise.resolve(false);
  return Promise.resolve(link.request(op, args)).then(
    () => true,
    () => false
  );
}
