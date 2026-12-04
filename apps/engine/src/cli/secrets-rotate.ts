/**
 * Usage: pnpm --filter engine secrets:rotate. Re-wraps every site secret with
 * the current master key (the highest version in ENGINE_MASTER_KEYS unless
 * ENGINE_MASTER_KEY_CURRENT is set). Keep old keys configured until this ran.
 */
import { createSecrets } from "../secrets/index.ts";
import { cliContext } from "./env.ts";

const { db, envelope } = await cliContext();
const n = await createSecrets({ db, envelope }).rotateAll();
console.log(`re-wrapped ${n} secret(s) with master key version ${envelope.currentVersion}`);
await db.close();
