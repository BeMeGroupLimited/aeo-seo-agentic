/** Usage: pnpm --filter engine operator:create <email>. Prints the otpauth URI to add to an authenticator app. */
import { createAuth } from "../auth/index.ts";
import { systemClock } from "../clock.ts";
import { cliContext } from "./env.ts";

const email = process.argv[2];
if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) {
	console.error("usage: operator:create <email>");
	process.exit(2);
}
const { db, envelope } = await cliContext();
const auth = createAuth({ db, envelope, clock: systemClock });
const { otpauthUri } = await auth.createOperator(email);
console.log(`operator ${email.toLowerCase()} ready. Add this to an authenticator app (or render it as a QR code):`);
console.log(otpauthUri);
await db.close();
