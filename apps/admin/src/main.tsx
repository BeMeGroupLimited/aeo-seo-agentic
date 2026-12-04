import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/shell.css";
import "./styles/screens.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { Shell } from "./app/Shell.tsx";
import { Toaster } from "./components/Toaster.tsx";
import { ApiRequestError } from "./lib/api.ts";
import { useSession, useSites } from "./lib/queries.ts";

// Each screen is its own chunk, loaded on first visit.
const SignIn = lazy(() => import("./routes/SignIn.tsx").then((m) => ({ default: m.SignIn })));
const Styleguide = lazy(() => import("./routes/Styleguide.tsx").then((m) => ({ default: m.Styleguide })));
const Overview = lazy(() => import("./routes/Overview.tsx").then((m) => ({ default: m.Overview })));
const Keywords = lazy(() => import("./routes/Keywords.tsx").then((m) => ({ default: m.Keywords })));
const Posts = lazy(() => import("./routes/Posts.tsx").then((m) => ({ default: m.Posts })));
const PostPage = lazy(() => import("./routes/PostPage.tsx").then((m) => ({ default: m.PostPage })));
const Knowledge = lazy(() => import("./routes/Knowledge.tsx").then((m) => ({ default: m.Knowledge })));
const BrandPackPage = lazy(() => import("./routes/BrandPack.tsx").then((m) => ({ default: m.BrandPackPage })));
const Activity = lazy(() => import("./routes/Activity.tsx").then((m) => ({ default: m.Activity })));
const Settings = lazy(() => import("./routes/Settings.tsx").then((m) => ({ default: m.Settings })));
const Sites = lazy(() => import("./routes/Sites.tsx").then((m) => ({ default: m.Sites })));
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
	// The site worked on last, else the first one.
	const last = localStorage.getItem("kdi.lastSite");
	const first = sites.data?.sites.find((s) => s.slug === last) ?? sites.data?.sites[0];
	if (first) return <Navigate to={`/sites/${first.slug}`} replace />;
	if (sites.error)
		return (
			<main className="center-page">
				<p className="empty-line">Couldn't load your sites. Check that the engine is running, then reload.</p>
			</main>
		);
	return <Navigate to="/sites" replace />;
}

/** Inside the shell, a screen loading its chunk keeps the sidebar and shows an empty page. */
function Page({ children }: { children: React.ReactNode }) {
	return <Suspense fallback={<div className="page" aria-busy="true" />}>{children}</Suspense>;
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
					<Suspense fallback={<div className="boot" aria-busy="true" />}>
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
							path="/sites"
							element={
								<RequireAuth>
									<Shell />
								</RequireAuth>
							}
						>
							<Route index element={<Page><Sites /></Page>} />
						</Route>
						<Route
							path="/sites/:slug"
							element={
								<RequireAuth>
									<Shell />
								</RequireAuth>
							}
						>
							<Route index element={<Page><Overview /></Page>} />
							<Route path="keywords" element={<Page><Keywords /></Page>} />
							<Route path="posts" element={<Page><Posts /></Page>} />
							<Route path="posts/:postId" element={<Page><PostPage /></Page>} />
							<Route path="knowledge" element={<Page><Knowledge /></Page>} />
							<Route path="knowledge/brand-pack" element={<Page><BrandPackPage /></Page>} />
							<Route path="activity" element={<Page><Activity /></Page>} />
							<Route path="settings" element={<Page><Settings /></Page>} />
							<Route path="settings/:section" element={<Page><Settings /></Page>} />
							<Route path="*" element={<NotFound />} />
						</Route>
						<Route path="*" element={<NotFound />} />
					</Routes>
					</Suspense>
				</BrowserRouter>
			</Toaster>
		</QueryClientProvider>
	</StrictMode>,
);
