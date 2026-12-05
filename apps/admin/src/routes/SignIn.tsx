/**
 * Sign in: one centred column. Email, the six-digit authenticator code
 * (auto-advance and paste come from Base UI's OTP field), Continue. The
 * one-click dev login shows only when /api/auth/config enables it.
 */
import { OTPField } from "@base-ui/react/otp-field";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { Icon } from "../components/Icon.tsx";
import { api, ApiRequestError } from "../lib/api.ts";
import { keys, useAuthConfig, useSession } from "../lib/queries.ts";
import { useDocumentTitle } from "../lib/title.ts";

type Errors = { email?: string; code?: string; form?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignIn() {
	useDocumentTitle("Sign in");
	const session = useSession();
	const config = useAuthConfig();
	const qc = useQueryClient();
	const navigate = useNavigate();
	const [params] = useSearchParams();
	const next = safeNext(params.get("next"));

	const [email, setEmail] = useState("");
	const [code, setCode] = useState("");
	const [errors, setErrors] = useState<Errors>({});
	const [busy, setBusy] = useState<"login" | "dev" | null>(null);
	const emailRef = useRef<HTMLInputElement>(null);
	const codeRef = useRef<HTMLInputElement>(null);

	if (session.data) return <Navigate to={next} replace />;

	const done = async (operator: { id: string; email: string }) => {
		qc.setQueryData(keys.session, { operator });
		navigate(next, { replace: true });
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
			await done(res.operator);
		} catch (err) {
			setBusy(null);
			if (err instanceof ApiRequestError && err.status === 401) {
				setErrors({ code: "That code doesn't match this email. Enter the current code from your authenticator app." });
				setCode("");
				codeRef.current?.focus();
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
			await done(res.operator);
		} catch {
			setBusy(null);
			setErrors({ form: "Dev sign-in failed. Check that the local API runs with ADMIN_DEV_LOGIN=1." });
		}
	};

	return (
		<main className="signin">
			<form className="signin-column" onSubmit={onSubmit} noValidate>
				<div className="signin-head">
					<span className="app-mark" aria-hidden="true">
						K
					</span>
					<h1 className="signin-title">Sign in to KDI</h1>
				</div>

				<div className="field">
					<label className="field-label" htmlFor="email">
						Email
					</label>
					<input
						ref={emailRef}
						id="email"
						className="input"
						type="email"
						name="email"
						autoComplete="username"
						spellCheck={false}
						placeholder="name@kdi.example"
						value={email}
						onChange={(e) => {
							setEmail(e.target.value);
							if (errors.email) setErrors({ ...errors, email: undefined });
						}}
						aria-invalid={errors.email ? true : undefined}
						aria-describedby={errors.email ? "email-error" : undefined}
						autoFocus={!("ontouchstart" in window)}
					/>
					{errors.email ? (
						<p className="field-error" id="email-error">
							<Icon name="alert" />
							{errors.email}
						</p>
					) : null}
				</div>

				<div className="field">
					<label className="field-label" htmlFor="code">
						Authenticator code
					</label>
					<OTPField.Root
						id="code"
						className="otp"
						length={6}
						value={code}
						onValueChange={(v: string) => {
							setCode(v);
							if (errors.code) setErrors({ ...errors, code: undefined });
						}}
						onValueComplete={(v: string) => {
							if (EMAIL.test(email.trim())) void submit(v);
						}}
						autoComplete="one-time-code"
						data-invalid={errors.code ? "" : undefined}
						aria-describedby={errors.code ? "code-error" : undefined}
					>
						{Array.from({ length: 6 }, (_, i) => (
							<OTPField.Input
								key={i}
								ref={i === 0 ? codeRef : undefined}
								className="otp-slot"
								aria-label={i === 0 ? undefined : `Digit ${i + 1} of 6`}
								aria-invalid={errors.code ? true : undefined}
							/>
						))}
					</OTPField.Root>
					{errors.code ? (
						<p className="field-error" id="code-error">
							<Icon name="alert" />
							{errors.code}
						</p>
					) : null}
				</div>

				<button className="btn btn-primary btn-large btn-block signin-submit" type="submit" disabled={busy !== null}>
					{busy === "login" ? "Signing in…" : "Continue"}
				</button>

				{errors.form ? (
					<p className="field-error" role="alert">
						<Icon name="alert" />
						{errors.form}
					</p>
				) : null}

				{config.data?.devLogin ? (
					<button className="btn btn-quiet btn-block" type="button" onClick={devLogin} disabled={busy !== null}>
						{busy === "dev" ? "Signing in…" : "Continue as dev operator"}
					</button>
				) : null}
			</form>
		</main>
	);
}

/** Only same-app paths; never an absolute or protocol-relative URL. */
function safeNext(raw: string | null): string {
	if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/sign-in")) return "/";
	return raw;
}
