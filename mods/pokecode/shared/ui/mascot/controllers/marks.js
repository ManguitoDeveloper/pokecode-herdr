import { createPool } from "../../../utils/retained-pool.js";
import { MascotMark } from "../components/mark.js";
import { mascotClock } from "./clock.js";

export function createMarkPool(host) {
  return createPool(MascotMark, {
    onAdd: (_key, entity, props) => mascotClock.attach(props.clockKey, () => host.notify(entity)),
    onDrop: (_key, props) => mascotClock.detach(props.clockKey),
  });
}
