/**
 * Buttons, macOS-sized: 8px corners, 13px medium labels.
 * - primary: the one filled action on a screen (ink).
 * - secondary: other actions (white, hairline edge, the faintest shadow, like a macOS push button).
 * - plain: quiet inline actions, no edge until hovered.
 * - destructive: removes something (red label).
 * Press feedback lands on pointer-down (scale 0.96 over 150ms); disabled never scales.
 * `buttonClass` styles links the same way.
 */
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon, type IconSvgElement } from "./icon.tsx";

export type ButtonVariant = "primary" | "secondary" | "plain" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

const base =
	"relative inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium outline-none transition-[background-color,color,scale,opacity] duration-150 ease-out enabled:active:scale-[0.96] [&[href]]:active:scale-[0.96] disabled:opacity-40 aria-disabled:opacity-40";

const variants: Record<ButtonVariant, string> = {
	primary: "bg-primary text-primary-foreground shadow-control hover:bg-primary-hover active:bg-primary-pressed",
	secondary: "border border-border bg-card text-foreground shadow-control hover:bg-fill",
	plain: "text-foreground hover:bg-fill",
	destructive: "border border-border bg-card text-danger shadow-control hover:bg-danger-fill",
};

const sizes: Record<ButtonSize, string> = {
	sm: "h-7 px-2.5 text-callout pointer-coarse:h-10",
	md: "h-8 px-3 text-callout pointer-coarse:h-11",
	lg: "h-9 px-4 text-body pointer-coarse:h-11",
};

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", className?: string) {
	return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: ButtonVariant;
	size?: ButtonSize;
	icon?: IconSvgElement;
	/** Shows a spinner in place of the icon and blocks repeat presses. */
	busy?: boolean;
	children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
	{ variant = "secondary", size = "md", icon, busy, className, children, disabled, type = "button", ...props },
	ref,
) {
	return (
		<button ref={ref} type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={buttonClass(variant, size, className)} {...props}>
			{busy ? <Spinner /> : icon ? <Icon icon={icon} size={16} strokeWidth={1.75} className="-ms-0.5" /> : null}
			{children}
		</button>
	);
});

/** A round icon-only button (toolbar, dismiss). Needs `label`, which names the action. */
export const IconButton = forwardRef<HTMLButtonElement, Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { icon: IconSvgElement; label: string; tone?: "plain" | "filled" }>(
	function IconButton({ icon, label, tone = "plain", className, type = "button", ...props }, ref) {
		return (
			<button
				ref={ref}
				type={type}
				aria-label={label}
				title={label}
				className={cn(
					"inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 ease-out hover:bg-fill hover:text-foreground enabled:active:scale-[0.96] disabled:opacity-40 pointer-coarse:size-11",
					tone === "filled" && "border border-border bg-card text-foreground shadow-control hover:bg-fill",
					className,
				)}
				{...props}
			>
				<Icon icon={icon} size={16} />
			</button>
		);
	},
);

/** The iOS activity indicator: 8 spokes fading round. Linear, because it loops. */
export function Spinner({ className, label }: { className?: string; label?: string }) {
	return (
		<span role={label ? "status" : undefined} aria-label={label} className={cn("relative inline-block size-4 shrink-0", className)}>
			{Array.from({ length: 8 }, (_, i) => (
				<span
					key={i}
					aria-hidden="true"
					className="absolute left-[46%] top-0 h-[30%] w-[9%] origin-[50%_166%] rounded-full bg-current"
					style={{ transform: `rotate(${i * 45}deg)`, animation: "spinner-fade 0.8s linear infinite", animationDelay: `${-0.8 + i * 0.1}s` }}
				/>
			))}
		</span>
	);
}
