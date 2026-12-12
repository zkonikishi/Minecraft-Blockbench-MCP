// Replace the separate HTTP bridge with direct calls into the original handlers.
import { commands, dispatch } from 'sosadly-commands';
export async function callBlockbench(action, params = {}) {
  if (!Object.hasOwn(commands,action)) throw new Error(`Unknown animation command: ${action}`);
  return dispatch(action, params);
}
