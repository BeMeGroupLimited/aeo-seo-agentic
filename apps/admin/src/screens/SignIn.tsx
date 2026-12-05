/**
 * Sign in: the first thing an operator sees, so it is calm and complete. A centred white
 * card on the sidebar's faint grey (the page itself on a phone): the lock glyph says "secure sign-in",
 * then email, the six-digit authenticator code in two groups of three like Apple's own
 * two-factor prompt, and Continue. Filling the last digit signs in, as on iOS.
 * One entrance (GSAP), played once: the card settles, then its parts follow in reading
 * order. Under reduced motion it only fades. The dev login shows only when the API
 * enables it.
 */
import { OTPField } from "@base-ui/react/otp-field";
import { useGSAP } from "@gsap/react";
import { Alert02Icon, SquareLock02Icon } from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import gsap from "gsap";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass, TextField } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { api, ApiRequestError } from "@/lib/api";
import { keys, useAuthConfig, useSession } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";
import { cn } from "@/lib/utils";

gsap.registerPlugin(useGSAP);

const route = getRouteApi("/sign-in");
type Errors = { email?: string; code?: string; form?: string };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignIn() {
	useDocumentTitle("Sign in");
	const session = useSession();
	const next = safeNext(route.useSearch().next);
	if (session.data) return <AlreadySignedIn next={next} />;
	return <SignInForm next={next} />;
}

/** Already signed in: go where the link pointed (`next` keeps its query string, so navigate by href). */
function AlreadySignedIn({ next }: { next: string }) {
	const navigate = useNavigate();
	useEffect(() => {
		void navigate({ href: next, replace: true });
	}, [navigate, next]);
	return <main className="min-h-dvh" aria-busy="true" />;
}

function SignInForm({ next }: { next: string }) {
	const config = useAuthConfig();
	const qc = useQueryClient();
	const navigate = useNavigate();
	const [email, setEmail] = useState("");
	const [code, setCode] = useState("");
	const [errors, setErrors] = useState<Errors>({});
	const [busy, setBusy] = useState<"login" | "dev" | null>(null);
	const emailRef = useRef<HTMLInputElement>(null);
	const codeRef = useRef<HTMLInputElement>(null);
	const scope = useRef<HTMLElement>(null);
	const codeRow = useRef<HTMLDivElement>(null);
	const { contextSafe } = useGSAP({ scope });
	/** A wrong code shakes the boxes once, as iOS does for a wrong passcode. Skipped under reduced motion. */
	const shake = contextSafe(() => {
		if (!codeRow.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		gsap.fromTo(codeRow.current, { x: 0 }, { keyframes: { x: [-10, 9, -6, 4, -2, 0] }, duration: 0.42, ease: "power2.out", clearProps: "transform" });
	});

	useGSAP(
		() => {
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				gsap.timeline({ defaults: { ease: "power3.out" } })
					.from("[data-card]", { y: 16, scale: 0.985, opacity: 0, duration: 0.5 })
					.from("[data-enter]", { y: 12, opacity: 0, filter: "blur(4px)", duration: 0.3, stagger: 0.1, clearProps: "filter,transform" }, "-=0.3");
			});
			mm.add("(prefers-reduced-motion: reduce)", () => {
				gsap.from("[data-card]", { opacity: 0, duration: 0.2 });
			});
		},
		{ scope },
	);

	const done = (operator: { id: string; email: string }) => {
		qc.setQueryData(keys.session, { operator });
		void navigate({ href: next, replace: true });
	};

	const submit = async (codeValue = code) => {
		const e: Errors = {};
		if (!EMAIL.test(email.trim())) e.email = "Enter your work email, like name@kdi.example.";
		if (!/^\d{6}$/.test(codeValue)) e.code = "Enter all six digits from your authenticator app.";
		setErrors(e);
		if (e.email) return emailRef.current?.focus();
		if (e.code) return codeRef.current?.focus();
		setBusy("login");
		try {
			const res = await api.login({ email: email.trim(), code: codeValue });
			done(res.operator);
		} catch (err) {
			setBusy(null);
			if (err instanceof ApiRequestError && err.status === 401) {
				setErrors({ code: "That code doesn't match this email. Enter the current code from your authenticator app." });
				setCode("");
				codeRef.current?.focus();
				shake();
			} else if (err instanceof ApiRequestError && err.status === 429) {
				setErrors({ form: "Too many attempts. Wait a minute, then try again." });
			} else {
				setErrors({ form: "The engine is not answering. Check that it's running, then try again." });
			}
		}
	};

	const onSubmit = (ev: FormEvent) => {
		ev.preventDefault();
		void submit();
	};

	const devLogin = async () => {
		setBusy("dev");
		try {
			const res = await api.devLogin();
			done(res.operator);
		} catch {
			setBusy(null);
			setErrors({ form: "Dev sign-in failed. Check that the local API runs with ADMIN_DEV_LOGIN=1." });
		}
	};

	return (
		<main ref={scope} className="grid min-h-dvh place-items-center bg-background px-5 py-10 sm:bg-sidebar sm:py-16">
		<div data-card className="w-full max-w-[22.5rem] sm:rounded-xl sm:border sm:border-border sm:bg-card sm:px-8 sm:pb-7 sm:pt-8 sm:shadow-[0_8px_32px_-12px_rgb(0_0_0/0.12)]">
				<form onSubmit={onSubmit} noValidate className="flex flex-col">
					<div data-enter className="flex justify-center">
					<span aria-hidden="true" className="inline-flex size-10 items-center justify-center rounded-[10px] border border-border bg-card text-foreground shadow-control">
					<Icon icon={SquareLock02Icon} size={20} strokeWidth={1.75} />
					</span>
					</div>
					<h1 data-enter className="mt-4 text-center font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.02em] text-foreground">
					Sign in to KDI
					</h1>
					<p data-enter className="mx-auto mt-1.5 max-w-[32ch] text-center text-body text-muted-foreground">
						Use your work email and the code from your authenticator app.
					</p>

					<div data-enter className="mt-6">
						<TextField
							ref={emailRef}
							id="email"
							label="Email"
							type="email"
							name="email"
							autoComplete="username"
							autoCapitalize="off"
							spellCheck={false}
							placeholder="name@kdi.example"
							value={email}
							onChange={(e) => {
								setEmail(e.target.value);
								if (errors.email) setErrors({ ...errors, email: undefined });
							}}
							error={errors.email}
							autoFocus={typeof window !== "undefined" && !("ontouchstart" in window)}
						/>
					</div>

					<div data-enter ref={codeRow} className="mt-4">
					<label htmlFor="code" className="mb-1.5 block text-callout font-medium text-foreground">
							Verification code
						</label>
						<OTPField.Root
							id="code"
							length={6}
							value={code}
							inputMode="numeric"
							autoComplete="one-time-code"
							onValueChange={(v: string) => {
								setCode(v);
								if (errors.code) setErrors({ ...errors, code: undefined });
							}}
							onValueComplete={(v: string) => {
								if (EMAIL.test(email.trim())) void submit(v);
							}}
							aria-describedby={errors.code ? "code-error" : undefined}
							className="flex items-center justify-between gap-1.5"
						>
							{Array.from({ length: 6 }, (_, i) => (
								<Fragment key={i}>
									{i === 3 ? <span aria-hidden="true" className="h-px w-2.5 shrink-0 bg-field-border" /> : null}
									<OTPField.Input
										ref={i === 0 ? codeRef : undefined}
										aria-label={i === 0 ? undefined : `Digit ${i + 1} of 6`}
										aria-invalid={errors.code ? true : undefined}
										className={cn(fieldClass, "h-11 min-w-0 flex-1 px-0 text-center text-[1.125rem] font-medium tabular caret-foreground sm:h-10")}
									/>
								</Fragment>
							))}
						</OTPField.Root>
						{errors.code ? (
							<p id="code-error" className="mt-1.5 text-footnote text-danger">
								{errors.code}
							</p>
						) : null}
					</div>

					{errors.form ? (
						<p role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-[color-mix(in_srgb,var(--danger)_22%,transparent)] bg-danger-fill px-3 py-2 text-callout text-foreground">
						<Icon icon={Alert02Icon} size={16} strokeWidth={2} className="mt-px shrink-0 text-danger" />
							{errors.form}
						</p>
					) : null}

					<div data-enter className="mt-6 flex flex-col gap-2">
					<Button variant="primary" size="lg" type="submit" busy={busy === "login"} disabled={busy !== null} className="w-full">
							{busy === "login" ? "Signing in" : "Continue"}
						</Button>
						{config.data?.devLogin ? (
							<Button variant="secondary" size="lg" onClick={devLogin} busy={busy === "dev"} disabled={busy !== null} className="w-full">
								{busy === "dev" ? "Signing in" : "Continue as dev operator"}
							</Button>
						) : null}
					</div>
				</form>
			</div>
		</main>
	);
}

/** Only same-app paths; never an absolute or protocol-relative URL. */
function safeNext(raw: string | undefined): string {
	if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/sign-in")) return "/";
	return raw;
}
