/** A calendar date in the site's language, e.g. "4 December 2026". */
export function formatDate(date: Date, language: string): string {
	return new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(date);
}
