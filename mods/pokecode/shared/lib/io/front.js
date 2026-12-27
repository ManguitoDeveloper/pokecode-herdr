import { window } from "herdr";

export function windowActive() {
  return window()?.active !== false;
}
