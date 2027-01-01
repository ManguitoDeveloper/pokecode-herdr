const noop = () => {};

function same(left, right) {
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

/**
 * @param {import("gpui-kit").ViewClass} Class
 * @param {{ onAdd?: (key: string, entity: import("gpui-kit").Entity, props: ConstructorParameters<import("gpui-kit").ViewClass>[0]) => void, onDrop?: (key: string, props: ConstructorParameters<import("gpui-kit").ViewClass>[0]) => void }} [options]
 */
export function createPool(Class, { onAdd = noop, onDrop = noop } = {}) {
  const held = new Map();

  function drop(key, record) {
    record.entity.release();
    held.delete(key);
    onDrop(key, record.props);
  }

  function put(cx, key, next) {
    const record = held.get(key);
    if (record === undefined) {
      const entity = cx.new(Class, next.props);
      held.set(key, { entity, sig: next.sig, props: next.props });
      onAdd(key, entity, next.props);
      return true;
    }
    if (same(record.sig, next.sig)) return false;
    record.entity.set_props(next.props);
    record.sig = next.sig;
    record.props = next.props;
    return false;
  }

  return {
    sync(cx, wanted, failed) {
      let reshaped = false;
      const attempt = (work) => {
        try {
          reshaped = work() || reshaped;
        } catch (error) {
          if (failed === undefined) throw error;
          failed(error);
        }
      };
      for (const [key, record] of [...held]) {
        if (wanted.has(key)) continue;
        attempt(() => {
          drop(key, record);
          return true;
        });
      }
      for (const [key, next] of wanted) attempt(() => put(cx, key, next));
      return reshaped;
    },
    entity: (key) => held.get(key)?.entity ?? null,
    size: () => held.size,
  };
}
