import { useEffect } from "react";

/** A unique document title per screen ("Keywords · BeMe · KDI"). */
export function useDocumentTitle(...parts: (string | undefined)[]) {
	const title = [...parts.filter(Boolean), "KDI"].join(" · ");
	useEffect(() => {
		document.title = title;
	}, [title]);
}
