import * as approval from "./approval/index.ts";
import * as checks from "./checks/index.ts";
import * as feedback from "./feedback/index.ts";
import type { JobDefinition } from "./jobs/types.ts";
import * as knowledge from "./knowledge/index.ts";
import * as linking from "./linking/index.ts";
import * as measurement from "./measurement/index.ts";
import * as publishing from "./publishing/index.ts";
import * as research from "./research/index.ts";
import * as sites from "./sites/index.ts";
import * as writing from "./writing/index.ts";

/** Every module's jobs. Add a module here once; add jobs in the module's own `jobs` array. */
export const moduleJobs: readonly JobDefinition[] = [
	...sites.jobs,
	...knowledge.jobs,
	...research.jobs,
	...approval.jobs,
	...writing.jobs,
	...checks.jobs,
	...publishing.jobs,
	...linking.jobs,
	...measurement.jobs,
	...feedback.jobs,
];
