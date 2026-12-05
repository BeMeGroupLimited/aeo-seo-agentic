/**
 * Menus (Base UI underneath: keyboard, typeahead, focus return). A solid popover that
 * grows from its trigger; rows highlight in grey as the pointer or arrow keys move.
 */
import { Menu as M } from "@base-ui/react/menu";
import type { ReactNode } from "react";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Icon, type IconSvgElement } from "./icon.tsx";

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

const popup =
	"min-w-52 max-w-[min(22rem,calc(100vw-2rem))] origin-[var(--transform-origin)] rounded-popover bg-elevated p-1 shadow-popover outline-none transition-[opacity,scale] duration-150 ease-out data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.96] data-[starting-style]:opacity-0";

export function MenuPopup({ children, side = "bottom", align = "start", className }: { children: ReactNode; side?: "top" | "bottom" | "left" | "right"; align?: "start" | "center" | "end"; className?: string }) {
	return (
		<M.Portal>
			<M.Positioner side={side} align={align} sideOffset={6} className="z-[60]">
				<M.Popup className={cn(popup, className)}>{children}</M.Popup>
			</M.Positioner>
		</M.Portal>
	);
}

const item =
	"flex min-h-8 w-full cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1 text-start text-callout text-foreground outline-none data-[highlighted]:bg-fill data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 pointer-coarse:min-h-11";

export function MenuItem({ children, onClick, icon, detail, tone, disabled }: { children: ReactNode; onClick?: () => void; icon?: IconSvgElement; detail?: ReactNode; tone?: "danger"; disabled?: boolean }) {
	return (
		<M.Item className={cn(item, tone === "danger" && "text-danger")} onClick={onClick} disabled={disabled}>
			{icon ? <Icon icon={icon} size={15} className={tone === "danger" ? "text-danger" : "text-muted-foreground"} /> : null}
			<span className="min-w-0 flex-1">
				<span className="block truncate">{children}</span>
				{detail ? <span className="block text-footnote text-muted-foreground">{detail}</span> : null}
			</span>
		</M.Item>
	);
}

export const MenuRadioGroup = M.RadioGroup;

export function MenuRadioItem({ value, children, detail, onClick }: { value: string; children: ReactNode; detail?: ReactNode; onClick?: () => void }) {
	return (
		<M.RadioItem value={value} className={item} onClick={onClick} closeOnClick>
			<span className="flex w-4 shrink-0 justify-center">
				<M.RadioItemIndicator keepMounted={false}>
					<Icon icon={Tick02Icon} size={15} strokeWidth={2} className="text-foreground" />
				</M.RadioItemIndicator>
			</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate">{children}</span>
				{detail ? <span className="block truncate text-footnote text-muted-foreground">{detail}</span> : null}
			</span>
		</M.RadioItem>
	);
}

export function MenuLabel({ children }: { children: ReactNode }) {
	return <div className="px-2 pb-1 pt-1.5 text-footnote font-medium text-muted-foreground">{children}</div>;
}

export function MenuSeparator() {
	return <M.Separator className="-mx-1 my-1 h-px bg-separator" />;
}
