/**
 * A site's face in the admin: its icon (Settings › Site) when it has one, else its initial on
 * a neutral square. A broken icon falls back to the initial, so a bad URL never shows a hole.
 */
import type { Site } from "@aeo/contracts";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function SiteAvatar({ name, icon, size = 28, round = false, inverted = false, className }: { name: string; icon: string | null | undefined; size?: number; round?: boolean; inverted?: boolean; className?: string }) {
	const [broken, setBroken] = useState<string | null>(null);
	const shape = round ? "rounded-full" : size >= 32 ? "rounded-lg" : "rounded-md";
	if (icon && broken !== icon)
		return (
			<img
				src={icon}
				alt=""
				width={size}
				height={size}
				onError={() => setBroken(icon)}
				className={cn("shrink-0 bg-white object-cover", shape, className)}
				style={{ width: size, height: size }}
			/>
		);
	return (
		<span
			aria-hidden="true"
			className={cn("inline-flex shrink-0 items-center justify-center font-semibold", inverted ? "bg-foreground text-background" : "bg-fill-hover text-foreground", shape, className)}
			style={{ width: size, height: size, fontSize: Math.round(size * 0.43) }}
		>
			{name.charAt(0).toUpperCase()}
		</span>
	);
}

export const siteAvatarProps = (site: Site) => ({ name: site.profile.name, icon: site.profile.icon });
