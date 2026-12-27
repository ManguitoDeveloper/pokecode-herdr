/** @import { PokeCode } from "../pokecode.js" */
import { panes } from "herdr";
import { capable, harnessOf, harnessOfPane } from "../../../shared/lib/harness/harness.js";

/** @import { HarnessCapabilities } from "../../../shared/lib/harness/harness.types.js" */

/**
 * @param {PokeCode} shell
 * @param {string} address
 * @param {keyof HarnessCapabilities} [need]
 */
export function guestAt(shell, address, need = "compose") {
  const held = [...shell.sticky.values()].find((entry) => entry.identity.address === address);
  const id = held?.identity.harness;
  const harness = id
    ? harnessOf(id)
    : harnessOfPane(panes().find((pane) => pane.terminal === address));
  if (harness === null || capable(harness, need)) return null;
  return harness;
}

/**
 * @param {PokeCode} shell
 * @param {string} address
 */
export function unpickable(shell, address) {
  const guest = guestAt(shell, address, "engineChat");
  if (guest === null) return null;
  const listed = shell.link?.state.hello?.modelHarnesses?.includes(guest.id) === true;
  return listed && capable(guest, "modelPicker") ? null : guest;
}

export const guestReason = (guest) => `Type in the ${guest.name} terminal`;
