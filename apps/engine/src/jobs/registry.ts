import { JobNameSchema } from "@aeo/contracts";
import type { JobDefinition } from "./types.ts";

export function createJobRegistry(defs: readonly JobDefinition[]): ReadonlyMap<string, JobDefinition> {
	const map = new Map<string, JobDefinition>();
	for (const def of defs) {
		if (!JobNameSchema.safeParse(def.name).success) throw new Error(`invalid job name "${def.name}"`);
		if (map.has(def.name)) throw new Error(`job "${def.name}" is registered twice`);
		map.set(def.name, def);
	}
	return map;
}
