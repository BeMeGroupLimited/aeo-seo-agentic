/** Usage: pnpm --filter engine operator:code <email>. Prints the current TOTP code. Local demos only. */
import { createAuth } from "../auth/index.ts";
import { systemClock } from "../clock.ts";
import { cliContext } from "./env.ts";

if (process.env.NODE_ENV === "production") {
	console.error("operator:code is disabled when NODE_ENV=production");
	process.exit(1);
}
const email = process.argv[2];
if (!email) {
	console.error("usage: operator:code <email>");
	process.exit(2);
}
const { db, envelope } = await cliContext();
console.log(await createAuth({ db, envelope, clock: systemClock }).currentCode(email));
await db.close();
