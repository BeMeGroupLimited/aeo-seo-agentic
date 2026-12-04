import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/shell.css";
import "./styles/screens.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { Shell } from "./app/Shell.tsx";
import { Toaster } from "./components/Toaster.tsx";
import { ApiRequestError } from "./lib/api.ts";
import { useSession, useSites } from "./lib/queries.ts";
import { Keywords } from "./routes/Keywords.tsx";
import { Overview } from "./routes/Overview.tsx";
import { SignIn } from "./routes/SignIn.tsx";
import { Styleguide } from "./routes/Styleguide.tsx";
import { useDocumentTitle } from "./lib/title.ts";

const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			retry: (count, err) => !(err instanceof ApiRequestError && err.status > 0 && err.status < 500) && count < 2,
			refetchOnWindowFocus: true,
		},
	},
});

function RequireAuth({ children }: { children: React.ReactNode }) {
	const session = useSession();
	const location = useLocation();
	if (session.isPending) return <div className="boot" aria-busy="true" />;
	if (session.error) {
		const next = encodeURIComponent(location.pathname + location.search);
		return <Navigate to={`/sign-in?next=${next}`} replace />;
	}
	return children;
}

function Home() {
	const sites = useSites();
	useDocumentTitle("Sites");
	if (sites.isPending) return <div className="boot" aria-busy="true" />;
	const first = sites.data?.sites[0];
	if (first) return <Navigate to={`/sites/${first.slug}`} replace />;
	return (
		<main className="center-page">
			<p className="empty-line">{sites.error ? "Couldn't load your sites. Check that the engine is running, then reload." : "No sites yet."}</p>
		</main>
	);
}

function NotFound() {
	useDocumentTitle("Not found");
	return (
		<div className="page">
			<div className="empty">
				<p className="empty-line">
					<strong>This page doesn't exist.</strong>
				</p>
				<a className="btn btn-secondary" href="/">
					Go to your sites
				</a>
			</div>
		</div>
	);
}

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<Toaster>
				<BrowserRouter>
					<Routes>
						<Route path="/sign-in" element={<SignIn />} />
						<Route path="/_styleguide" element={<Styleguide />} />
						<Route
							path="/"
							element={
								<RequireAuth>
									<Home />
								</RequireAuth>
							}
						/>
						<Route
							path="/sites/:slug"
							element={
								<RequireAuth>
									<Shell />
								</RequireAuth>
							}
						>
							<Route index element={<Overview />} />
							<Route path="keywords" element={<Keywords />} />
							<Route path="*" element={<NotFound />} />
						</Route>
						<Route path="*" element={<NotFound />} />
					</Routes>
				</BrowserRouter>
			</Toaster>
		</QueryClientProvider>
	</StrictMode>,
);
