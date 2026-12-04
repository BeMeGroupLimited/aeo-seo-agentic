/** Prints a new master key. Add it to ENGINE_MASTER_KEYS under the next version number. Never commit it. */
import { generateMasterKey } from "../secrets/envelope.ts";

console.log(generateMasterKey());
