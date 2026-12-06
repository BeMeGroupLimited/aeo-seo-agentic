/**
 * The glyph and tint that mark a kind of thing in lists, the way the owner's reference apps
 * give every row an avatar or channel icon: something to scan by before reading.
 * One map per kind, so a job, template or source looks the same on every screen.
 */
import {
	Award01Icon,
	BookOpen01Icon,
	Book02Icon,
	BubbleChatQuestionIcon,
	ChartHistogramIcon,
	ChartLineData01Icon,
	CheckmarkBadge01Icon,
	Database01Icon,
	GitCompareIcon,
	Globe02Icon,
	LeftToRightListNumberIcon,
	Link04Icon,
	Mail01Icon,
	PencilEdit02Icon,
	QuoteDownIcon,
	RefreshIcon,
	Search01Icon,
	SentIcon,
	SourceCodeIcon,
	ViewOffSlashIcon,
} from "@hugeicons/core-free-icons";
import type { KeywordTemplate } from "@aeo/contracts";
import type { IconSvgElement } from "@/components/ui/icon";
import type { Tint } from "@/components/ui/tile";

export interface Glyph {
	icon: IconSvgElement;
	tint: Tint;
}

const JOBS: Record<string, Glyph> = {
	research: { icon: Search01Icon, tint: "orange" },
	write: { icon: PencilEdit02Icon, tint: "blue" },
	"check-and-publish": { icon: CheckmarkBadge01Icon, tint: "green" },
	release: { icon: SentIcon, tint: "green" },
	unpublish: { icon: ViewOffSlashIcon, tint: "gray" },
	crawl: { icon: Globe02Icon, tint: "teal" },
	"code-read": { icon: SourceCodeIcon, tint: "indigo" },
	"brand-pack": { icon: BookOpen01Icon, tint: "indigo" },
	"knowledge-embed": { icon: Database01Icon, tint: "gray" },
	linking: { icon: Link04Icon, tint: "teal" },
	refresh: { icon: RefreshIcon, tint: "blue" },
	metrics: { icon: ChartLineData01Icon, tint: "teal" },
	citations: { icon: QuoteDownIcon, tint: "pink" },
	digest: { icon: Mail01Icon, tint: "gray" },
};

export const jobGlyph = (job: string): Glyph => JOBS[job] ?? { icon: RefreshIcon, tint: "gray" };

const TEMPLATES: Record<KeywordTemplate, Glyph> = {
	answer: { icon: BubbleChatQuestionIcon, tint: "blue" },
	compare: { icon: GitCompareIcon, tint: "orange" },
	howto: { icon: LeftToRightListNumberIcon, tint: "green" },
	glossary: { icon: Book02Icon, tint: "indigo" },
	best: { icon: Award01Icon, tint: "pink" },
	stats: { icon: ChartHistogramIcon, tint: "teal" },
};

export const templateGlyph = (t: KeywordTemplate | null | undefined): Glyph => (t ? TEMPLATES[t] : { icon: BubbleChatQuestionIcon, tint: "gray" });
