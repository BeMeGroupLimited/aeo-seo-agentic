/** A command or address shown as code, with Copy (confirms with a check for 1.5 s). */
import { useState } from "react";
import { Icon } from "./Icon.tsx";
import { notify } from "./Toaster.tsx";

export function CopyLine({ text, label }: { text: string; label?: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<span className="copy-line">
			<code className="copy-text">{text}</code>
			<button
				className="btn btn-quiet row-action"
				type="button"
				aria-label={label ?? `Copy ${text}`}
				onClick={async () => {
					try {
						await navigator.clipboard.writeText(text);
						setCopied(true);
						setTimeout(() => setCopied(false), 1500);
					} catch {
						notify("Couldn't copy. Select the text and copy it.");
					}
				}}
			>
				{copied ? <Icon name="check" /> : null}
				{copied ? "Copied" : "Copy"}
			</button>
		</span>
	);
}
