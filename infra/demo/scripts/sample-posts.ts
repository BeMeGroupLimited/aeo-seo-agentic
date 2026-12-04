// Sample posts for the demo: one per template for BeMe, plus one for site B.
// Every BeMe statement comes from bemeapp.ai's public pages (home, pricing,
// FAQ), read on 4 December 2026; nothing is invented. Posts whose figures can
// change (prices, homepage figures) or whose order is an editorial choice are
// marked [SAMPLE] in the title. The shape is apps/site/CONTENT_MODEL.md.

type Block = Record<string, unknown>;

let keySeq = 0;
const key = () => `k${(keySeq++).toString(36)}`;

/**
 * A Portable Text text block. Inline links use [label](href); **bold** marks
 * strong text. Enough markup for sample content, nothing more.
 */
function text(source: string, extra: Block = {}): Block {
	const markDefs: Block[] = [];
	const children: Block[] = [];
	const pattern = /\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g;
	let last = 0;
	for (const match of source.matchAll(pattern)) {
		if (match.index > last) children.push({ _type: "span", _key: key(), text: source.slice(last, match.index), marks: [] });
		if (match[1]) {
			const markKey = key();
			markDefs.push({ _type: "link", _key: markKey, href: match[2] });
			children.push({ _type: "span", _key: key(), text: match[1], marks: [markKey] });
		} else {
			children.push({ _type: "span", _key: key(), text: match[3], marks: ["strong"] });
		}
		last = match.index + match[0].length;
	}
	if (last < source.length) children.push({ _type: "span", _key: key(), text: source.slice(last), marks: [] });
	return { _type: "block", _key: key(), style: "normal", markDefs, children, ...extra };
}

const p = (source: string) => text(source);
const h2 = (source: string) => text(source, { style: "h2" });
const bullet = (source: string) => text(source, { listItem: "bullet", level: 1 });
const custom = (type: string, fields: Block): Block => ({ _type: type, _key: key(), ...fields });

const FAQ_URL = "https://bemeapp.ai/faq";
const HOME_URL = "https://bemeapp.ai/";
const PRICING_URL = "https://bemeapp.ai/#pricing";
const SOURCES = {
	faq: { title: "Frequently asked questions", url: FAQ_URL, publisher: "BeMe" },
	pricing: { title: "Pricing", url: PRICING_URL, publisher: "BeMe" },
	home: { title: "BeMe: Your digital twin", url: HOME_URL, publisher: "BeMe" },
};

export interface SamplePost {
	slug: string;
	data: Record<string, unknown>;
}

export const BEME_POSTS: SamplePost[] = [
	{
		slug: "what-are-beme-credits",
		data: {
			title: "What are BeMe credits?",
			template: "answer",
			answer:
				"Credits are your BeMe's reply budget: one credit pays for one reply your BeMe sends to a fan, not one dollar. Each paid plan includes a monthly allowance and you can top up anytime. When your balance reaches zero, your BeMe pauses replies until your subscription renews or you upgrade.",
			body: [
				h2("How credits are used"),
				p(
					"Each time your BeMe answers a fan, it uses 1 credit. Fan messages that arrive while your balance is zero are not lost: they still arrive, they just don't get a reply until you have credits again.",
				),
				custom("callout", {
					tone: "takeaway",
					points: [
						"1 credit = 1 reply your BeMe sends to a fan, not $1.",
						"At zero credits your BeMe pauses replies; fan messages still arrive.",
						"Invoices are in the Stripe billing portal, and monthly credit grants are on the Billing page.",
					],
				}),
				h2("How many credits each plan includes"),
				custom("dataTable", {
					caption: "Credits and commission by plan, from the BeMe pricing page",
					columns: ["Plan", "Credits", "Commission on sales"],
					rowHeaders: true,
					rows: [
						["Free", "600 when you join", "10%"],
						["Basic", "3,000 a month", "5%"],
						["Starter", "9,000 a month", "5%"],
						["Pro", "20,000 a month", "5%"],
					],
				}),
				p("To see prices and the other differences side by side, read [BeMe plans compared](/blog/beme-plans-compared)."),
			],
			faq: [
				{
					question: "What happens when I run out of credits?",
					answer:
						"Your BeMe pauses replies when your balance hits zero. Fan messages still arrive; they just don't get a reply until your subscription renews or you upgrade your plan.",
				},
				{
					question: "Can I get a receipt?",
					answer:
						"Yes. Your subscription invoices are available in the Stripe billing portal via Manage billing, and your monthly credit grants are listed on the Billing page.",
				},
				{ question: "Is a credit the same as a dollar?", answer: "No. 1 credit equals 1 reply your BeMe sends to a fan, not $1." },
			],
			sources: [SOURCES.faq, SOURCES.pricing],
			cta: "signup",
			json_ld_types: ["FAQPage"],
		},
	},
	{
		slug: "how-to-connect-telegram-to-beme",
		data: {
			title: "How to connect Telegram to BeMe",
			template: "howto",
			answer:
				"To connect Telegram, open Settings in your BeMe dashboard, go to Profile and scroll to Telegram. Pick your country code, enter the phone number your fans message, tap Send code, then enter the code Telegram sends inside the Telegram app. If your account has a cloud password, enter it next.",
			body: [
				p(
					"Your BeMe replies to fans through your Telegram account, so fans see messages from your real account. Connecting Telegram is required to go live.",
				),
				h2("Connect Telegram step by step"),
				custom("steps", {
					items: [
						{ name: "Open your profile settings", text: "In your BeMe dashboard, open Settings, then Profile, and scroll to Telegram." },
						{
							name: "Enter your phone number",
							text: "Pick your country code and enter the number of the Telegram account your fans message. It can differ from the number you signed up with: your Telegram number is separate from your BeMe email.",
						},
						{
							name: "Send the login code",
							text: "Tap Send code. Telegram sends the code inside the Telegram app, not by text message, so look for a message from “Telegram” in your chats.",
						},
						{ name: "Enter the code", text: "Type the code into BeMe. If it hasn't arrived, tap Resend after the 60 second cooldown." },
						{
							name: "Enter your cloud password if asked",
							text: "If your Telegram account has two-step verification, enter your Telegram cloud password on the next screen. It's your Telegram password, not your BeMe password.",
						},
					],
				}),
				h2("Is connecting Telegram secure?"),
				p(
					"Your session is stored encrypted and BeMe never sees your Telegram password. Your BeMe only replies in chats your account already has and never messages people first. You can end the session anytime from Telegram: Settings, Devices, then terminate the BeMe session.",
				),
				custom("cta", { ctaId: "help" }),
			],
			faq: [
				{
					question: "I didn't get my login code.",
					answer:
						"Telegram sends the code inside the Telegram app, not by text message. Check your Telegram chats for a message from “Telegram”. If it's still missing, tap Resend after the 60 second cooldown.",
				},
				{ question: "Can I use a different number than the one I signed up with?", answer: "Yes. Your Telegram number is separate from your BeMe email." },
				{
					question: "Why do I need to connect Telegram?",
					answer: "Your BeMe replies to fans through your Telegram account, so fans see messages from your real account. Connecting Telegram is required to go live.",
				},
			],
			sources: [SOURCES.faq],
			cta: "signup",
		},
	},
	{
		slug: "beme-plans-compared",
		data: {
			title: "[SAMPLE] BeMe plans compared: Free, Basic, Starter and Pro",
			template: "compare",
			answer:
				"BeMe has a Free plan and paid plans. Free costs $0 a month, includes 600 credits when you join and takes 10% commission on sales. Basic ($99 a month, 3,000 credits) and Starter ($259 a month, 9,000 credits) take 5%. Starter adds up to 5 subcreators, and Pro has 20,000 credits a month.",
			body: [
				custom("comparison", {
					caption: "BeMe plans at their regular monthly prices",
					items: ["Free", "Basic", "Starter", "Pro"],
					rows: [
						{ feature: "Price", values: ["$0", "$99 a month", "$259 a month", "On the pricing page"] },
						{ feature: "Credits", values: ["600 when you join", "3,000 a month", "9,000 a month", "20,000 a month"] },
						{ feature: "Commission on sales", values: ["10%", "5%", "5%", "5%"] },
						{ feature: "Subcreators", values: ["Not listed", "None", "Up to 5", "Not listed"] },
						{ feature: "Top-ups", values: ["Any time", "Any time", "Any time", "Lowest top-up rate"] },
					],
					verdict:
						"The paid plans halve the commission to 5% and add a monthly credit allowance. Starter is the first plan that includes subcreators.",
				}),
				custom("callout", {
					tone: "note",
					text: "Prices were read from bemeapp.ai on 4 December 2026, during a Cyber Week offer of 60% off selected plans. Check the pricing page for current prices.",
				}),
				h2("What a credit buys"),
				p("On every plan, 1 credit is 1 reply your BeMe sends to a fan, not $1. Read [What are BeMe credits?](/blog/what-are-beme-credits) for how credits run out and top up."),
			],
			faq: [
				{ question: "Can I switch plans later?", answer: "Yes. You can switch tiers or top up anytime." },
				{ question: "Is there a charge to start?", answer: "No. There is no charge to start, and you can cancel anytime." },
			],
			sources: [SOURCES.pricing],
			cta: "signup",
		},
	},
	{
		slug: "what-is-a-persona-name",
		data: {
			title: "What is a persona name in BeMe?",
			template: "glossary",
			answer:
				"A persona name is the name your BeMe calls itself in DMs. Most creators use their stage or creator name. You choose it in the first onboarding step, before connecting Google Drive, the tone interview, your boundaries and your pricing, and your answers save as you go.",
			body: [
				custom("definition", {
					term: "Persona name",
					text: "The name your BeMe uses for itself in DMs with your fans. Most creators use their stage or creator name.",
				}),
				h2("Where you set it"),
				p("Onboarding walks you through a few short steps, and each answer saves as you go:"),
				bullet("Persona name"),
				bullet("Connect Google Drive"),
				bullet("A quick tone interview"),
				bullet("Your boundaries"),
				bullet("Your pricing"),
				h2("Related: going live"),
				p(
					"Going live publishes your BeMe so it starts replying to fans. You go live at the end of onboarding, once Telegram is connected. See [How to connect Telegram to BeMe](/blog/how-to-connect-telegram-to-beme).",
				),
			],
			faq: [
				{
					question: "I closed the tab during setup. Did I lose my progress?",
					answer: "No. Your answers save as you go. Open onboarding again to pick up where you left off.",
				},
				{
					question: "How do I test my BeMe before fans see it?",
					answer:
						"Use My BeMe in your dashboard. It's a private sandbox chat that uses your live settings, so you can check the tone and that your boundaries hold before going live.",
				},
			],
			sources: [SOURCES.faq],
			cta: "signup",
		},
	},
	{
		slug: "get-your-beme-ready-to-go-live",
		data: {
			title: "[SAMPLE] The best ways to get your BeMe ready to go live",
			template: "best",
			answer:
				"The best way to get your BeMe ready is to set your boundaries, then test it in My BeMe, the private sandbox chat in your dashboard. Then connect Telegram, which going live requires, and your Google Drive folder. Start identity verification early: you need it before your first payout.",
			body: [
				custom("rankedList", {
					title: "Five things to do before going live",
					items: [
						{
							name: "Set your boundaries",
							bestFor: "keeping your BeMe on-brand",
							text: "Block topics your BeMe should never discuss and choose how it responds when conversations go off-track. It never makes promises you haven't approved.",
						},
						{
							name: "Test it in My BeMe",
							bestFor: "checking tone before fans see it",
							text: "My BeMe in your dashboard is a private sandbox chat that uses your live settings. Use it to check the tone and that your boundaries hold.",
						},
						{
							name: "Connect Telegram",
							bestFor: "going live",
							url: "/blog/how-to-connect-telegram-to-beme",
							text: "Your BeMe replies through your Telegram account, and connecting Telegram is required to go live.",
						},
						{
							name: "Connect your Google Drive folder",
							bestFor: "selling content from day one",
							text: "Grant read-only access and pick the one folder you want indexed. BeMe indexes and tags your content and lets you bundle items into packs your BeMe sells to fans.",
						},
						{
							name: "Verify your identity early",
							bestFor: "getting paid without waiting",
							text: "Identity verification is only needed before your first payout, but the final review takes 1 to 2 business days. BeMe uses Sumsub: you upload a government ID and take a quick selfie.",
						},
					],
				}),
			],
			faq: [
				{
					question: "What does going live mean?",
					answer:
						"Going live publishes your BeMe so it starts replying to fans. You go live at the end of onboarding, once Telegram is connected. Identity verification is only needed before you can request a payout.",
				},
				{
					question: "How long does profile review take?",
					answer: "Usually 1 to 2 business days. You'll get a notification in the bell icon when your profile is published or if changes are requested.",
				},
			],
			sources: [SOURCES.faq, SOURCES.home],
			cta: "signup",
		},
	},
	{
		slug: "beme-by-the-numbers",
		data: {
			title: "[SAMPLE] BeMe by the numbers",
			template: "stats",
			answer:
				"BeMe states on its homepage that it has more than 2,400 active creators, a 4.8 out of 5 star rating and $2.3M earned this year. Referrals pay 7% on creators you invite and 3% on the creators they invite. Payouts usually reach your bank within 3 to 5 business days.",
			body: [
				custom("callout", {
					tone: "note",
					text: "These figures are BeMe's own statements on bemeapp.ai, read on 4 December 2026. They have not been independently checked.",
				}),
				h2("Creators and ratings"),
				custom("stat", { value: "2,400+", label: "Active creators, as stated on the BeMe homepage", source: { title: "BeMe homepage", url: HOME_URL }, asOf: "2026-12-04" }),
				custom("stat", { value: "4.8 / 5", label: "Star rating, as stated on the BeMe homepage", source: { title: "BeMe homepage", url: HOME_URL }, asOf: "2026-12-04" }),
				custom("stat", { value: "$2.3M", label: "Earned this year, as stated on the BeMe homepage", source: { title: "BeMe homepage", url: HOME_URL }, asOf: "2026-12-04" }),
				h2("Fees, referrals and payouts"),
				custom("stat", { value: "5%", label: "Commission on sales on every paid plan (10% on Free)", source: { title: "BeMe pricing", url: PRICING_URL } }),
				custom("stat", { value: "7% and 3%", label: "Referral share on creators you invite, and on the creators they invite", source: { title: "BeMe FAQ: Referrals", url: FAQ_URL } }),
				custom("stat", { value: "3 to 5 days", label: "Business days for a payout to reach your bank once approved", source: { title: "BeMe FAQ: Payouts", url: FAQ_URL } }),
			],
			faq: [
				{ question: "How much do I earn from referrals?", answer: "Layer 1 is 7% and Layer 2 is 3%. This applies to fan content sales." },
				{
					question: "How long do payouts take?",
					answer: "Once approved, bank transfers usually arrive within 3 to 5 business days, depending on your country and bank.",
				},
			],
			sources: [SOURCES.home, SOURCES.pricing, SOURCES.faq],
			cta: "signup",
		},
	},
];

export const SITE_B_POSTS: SamplePost[] = [
	{
		slug: "about-this-sample-site",
		data: {
			title: "[SAMPLE] About this sample site",
			template: "answer",
			answer:
				"This sample post shows site B's look. It is served by the same site image as BeMe's blog, with its own database, its own client domain and its own site profile. Only the profile differs: colours, fonts, logo, header, footer and the call to action.",
			body: [
				h2("What changes per site"),
				p("Everything client-specific is site profile data, never code. The engine provisions each site container with its profile."),
			],
			faq: [{ question: "Does a new site need a new build?", answer: "No. One image serves every site; the site profile is read at runtime." }],
			cta: "trial",
		},
	},
];
