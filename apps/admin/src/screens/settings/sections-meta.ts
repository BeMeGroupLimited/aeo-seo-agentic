import { Clock01Icon, Globe02Icon, Megaphone01Icon, Notification03Icon, PaintBrush02Icon, Shield01Icon, SourceCodeIcon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@/components/ui/icon";
import type { Tint } from "@/components/ui/tile";

/**
 * The Settings sections, in the order an operator sets a site up. Each owns the profile
 * fields listed, so a field's error can be traced to the section that shows it. The tile
 * colours only tell the sections apart, as in System Settings.
 */
export const SECTIONS = [
	{ id: "site", label: "Site", fields: ["name", "domain", "path", "framework", "hookupLevel"], icon: Globe02Icon, tint: "blue" },
	{ id: "look", label: "Look", fields: ["theme"], icon: PaintBrush02Icon, tint: "pink" },
	{ id: "calls-to-action", label: "Calls to action", fields: ["callsToAction"], icon: Megaphone01Icon, tint: "orange" },
	{ id: "rules", label: "Rules", fields: ["forbiddenClaims", "forbiddenTopics", "allowedOutboundDomains", "gates"], icon: Shield01Icon, tint: "indigo" },
	{ id: "limits", label: "Schedule and limits", fields: ["timeZone", "dailyCap", "monthlyBudgetUsd", "crawlMaxPages"], icon: Clock01Icon, tint: "teal" },
	{ id: "repository", label: "Code repository", fields: ["repo"], icon: SourceCodeIcon, tint: "gray" },
	{ id: "notifications", label: "Notifications", fields: [], icon: Notification03Icon, tint: "green" },
] as const satisfies readonly { id: string; label: string; fields: readonly string[]; icon: IconSvgElement; tint: Tint }[];

export type SectionId = (typeof SECTIONS)[number]["id"];
export const isSectionId = (v: string | undefined): v is SectionId => SECTIONS.some((s) => s.id === v);
