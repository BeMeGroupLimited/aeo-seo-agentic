/**
 * The four knowledge sources in trust order (human > code > crawl > agent), each with the
 * colour and glyph it wears everywhere on these screens, so a chunk's origin reads at a
 * glance. Agent learnings are grey: they are kept, but never used as evidence.
 */
import type { KnowledgeSource } from "@aeo/contracts";
import { Brain02Icon, CodeIcon, Globe02Icon, LeftToRightListBulletIcon, UserEdit01Icon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@/components/ui/icon";
import type { Tint } from "@/components/ui/tile";

export type Filter = "all" | KnowledgeSource;

export const SOURCE_META: Record<Filter, { label: string; icon: IconSvgElement; tint: Tint; text: string }> = {
	all: { label: "All", icon: LeftToRightListBulletIcon, tint: "indigo", text: "text-tint-indigo" },
	human: { label: "Human", icon: UserEdit01Icon, tint: "orange", text: "text-tint-orange" },
	code: { label: "Code", icon: CodeIcon, tint: "teal", text: "text-tint-teal" },
	crawl: { label: "Website", icon: Globe02Icon, tint: "blue", text: "text-tint-blue" },
	agent: { label: "Agent", icon: Brain02Icon, tint: "gray", text: "text-tint-gray" },
};

export const FILTERS: Filter[] = ["all", "human", "code", "crawl", "agent"];
export const isFilter = (v: unknown): v is Filter => typeof v === "string" && (FILTERS as string[]).includes(v);
