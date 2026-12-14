# Public site content review, plan (phase 1)

Date: 2026-11-20. Branch: `feature/site-content-review` (worktree `worktrees/Web-site-review`, from `main` a8fe7fa).
Status: phase 2 (A list) and phase 3 (owner decisions D1 to D4) applied on this branch on 2026-11-20. Not pushed, not merged, not deployed. See "Phase 3 status" and "Phase 2 status" below.

Update 2026-12-14: merged into `develop` (the home page conflict kept develop's 12-11 section removal). Not released to `main`, not deployed. The items held for the owner below are still open and must be settled before a release.

Tags: VERIFIED = read from code, file or public store listing. UNCERTAIN = could not confirm.
Proposed text is marked `NEW:`. It follows the hard rules: no counts, no data or method names, no competitor names, no score or handicap promises, no dashes, short plain sentences. Page copy dashes elsewhere on the site are a separate sweep (X1).

## Phase 3 status (owner decisions, 2026-11-20)

Owner: "Hide (don't delete yet) /compare, /print, /partners and the old dashboard pages. Update Privacy and Terms. Remove AI. Keep or update: testimonials, Founding Courses, art styles, the share image, the store rating count."

| Rows | Status | Note |
|---|---|---|
| C0 to C5, P0 to P8, PT0 to PT5 (D1) | DONE (hidden, files kept) | `src/lib/hiddenRoutes.ts` is the one list. Redirect 307 to `/` in `next.config.ts`. Out of sitemap, home links, dashboard menu. In robots disallow. To un-hide: delete the one line. |
| X11 (D1) | DONE (hidden) | All 8 dashboard sub pages plus `/dashboard` itself (the root only redirects to overview). |
| X5 (D1) | DONE | Sitemap filters the hidden list. |
| H6, X0, X0b (D2) | DONE | "AI" removed from pages, seo.ts and legal. The app calls it "Caddie" (Localizable.xcstrings). Test `src/lib/publicCopy.test.ts` blocks "AI" in public copy. No file needs an exception. |
| PV1, PV2, PV3, PV4 (D3) | DONE | Vendor names, website forms, Caddie wording, date 2026-11-20. |
| PV5, PV6, PV7, TM1 (D3) | HELD | Cookies line, ConvertKit, phone and company, print-orders section of the terms. Not verifiable from code. Owner to review. |
| H14 (D4a) | DONE | Verbatim App Store review text (public review feed, checked 2026-11-20). |
| FC6 (D4b) | DONE (kept, trimmed) | The Master Plan has no Founding Courses programme. Section kept. "limited number", "design built free" and "founding pricing on reorders" removed. Owner to confirm. |
| FC4, FT5 (D4c) | DONE | Cards now show "Classic" and "Aerial". The four old looks are no longer shown. Their image files stay on disk (flag). |
| X2 (D4d) | DONE | `public/og-default.png`, 1200 by 630, made by `Scripts/make-og-image.py`. Needs the owner's eye. |
| X4 (D4e) | DONE | Rating count 18, average 5 (Apple lookup, 2026-11-20). |

## Phase 2 status (A list, 2026-11-20)

Commits on `feature/site-content-review`: claims and counts (C1), placeholders (C2), page fixes (C3).
DONE rows follow the plan text unless noted. Not pushed, not merged, not deployed.

| Rows | Status | Note |
|---|---|---|
| H1, H2, H3 | DONE (C1) | Counts and coverage claims removed from home |
| H4, H5 | DONE (C1) | FAQ names removed; /compare link removed from home. The /compare page is untouched (owner). |
| X5 (compare only) | DONE (C1) | `/compare` removed from `sitemap.ts`. `/print` and `/partners` stay (HELD). |
| H7 | DONE (C1) | "free forever" now "Free to download". "AI caddie" kept (HELD). |
| X0, X0b | DONE (C1) | "Lower your score" and "lower your handicap app" removed; "golf rangefinder app" also removed. "AI caddie" kept in the description (HELD). |
| X2 | DONE (C1) | Declared share image size is now the real 657 by 657 of `logo3d.png`. A true 1200 by 630 default is still open (Q8). |
| X4 | SKIPPED | Rating count cannot be verified here. Left at 15 (store showed 18 on 2026-11-20). Owner to confirm. |
| X3 | SKIPPED | App name in structured data not in the A list. |
| G1 | DONE (C3) | Tagline uses a comma |
| B1, B2, B3, B4 | DONE (C2) | `isPlaceholder` moved to `src/lib/book/placeholder.ts`. Shipping FAQ hidden, spec token and caption removed, buy button and developer note hidden while the buy link is unset. Shipping text still needs the owner (Q3). The sticky mobile bar shows the price without a button in that case. |
| B5 | DONE (C2) | Apple Watch item removed. Evidence: tag v3.4.0 has no "Embed Watch Content" build phase and no Watch dependency for the app target. NOTE: current `main` (3.5.0) does embed the Watch app, so restore the item if 3.5.0 ships with it. |
| FC1, FC2 | DONE (C3) | Meta text and score claim fixed |
| FC3 to FC10 | HELD (owner) | Includes "no subscription", art styles, Founding Courses |
| FT1 | DONE (C3) | Minimum 100. Master Plan line 47: "Tour gift run | $20 each, minimum 100". |
| FT2 | DONE (C3) | Scorecard item and meta words removed |
| FT3 | DONE (C3) | "See a sample" link to the old PDF removed. Files stay on disk. The `hole-strategy.jpg` image on the page is still shown (not in the A list). |
| FT4 to FT8 | HELD (owner) | |
| PT1 | DONE (C3) | Course count removed. Rest of `/partners` HELD. |
| SU1 | DONE (C3) | Print steps follow `iOS/Docs/Features/10-print-product.md` ("Playbook detail, Print button", then layout, hole review, "Save PDF"). Not tested in the app. |
| X10 | DONE (C3) | "You are signed in." |
| H6, H8, H9 to H20, B6 to B15, S1 to S7, C0 to C5, P0 to P8, PT0, PT2 to PT5, SU2 to SU5, PV1 to PV7, TM1, TM2, SH1 to SH3, X1, X6 to X8, X11 | HELD (owner) or KEEP | Not in the A list |

## Summary

Items audited: 115. Tier 1 (clearly wrong or dead): 46, of which 15 become moot if the tier 2 page removals (`/compare`, `/print`, `/partners`) are approved. Tier 2 (owner judgment): 30. KEEP (checked, still true): 31. UNCERTAIN (could not judge): 8 rows, plus the list at the end.

Five biggest problems:
1. `/print` sells a product that does not exist: old price list, three covers, bundles, "Order in App", 5 to 7 day delivery, dead "View Details" links. The app has no order flow (`iOS/Docs/Features/10-print-product.md`), and the price list contradicts Master Plan 1.4.
2. `/book` shows owner placeholders to buyers: the shipping and returns answer, "[Paper and cover.]" and a "[Product photo...]" caption. It also lists an Apple Watch item, but the Watch app is in no released build (release one, 3.5.0, ships without it).
3. Home, `/compare` and `seo.ts` carry banned content: a course count and scale claim, a "lower your score" promise, competitor names (3 on `/compare`, 3 in the home link and FAQ), and "AI" naming.
4. `/for-courses`, `/for-tournaments` and `/partners` read like the old business plan: sponsorship and revenue tools, "founding courses", partner tiers with revenue sharing and a "dedicated partner manager", funding models, "minimum 50" (plan says 100), a scorecard the book no longer has, and a 2026 sample PDF with ads, a scorecard and a personal phone number.
5. The privacy policy and terms still list Mixpanel (analytics moved to Zoho Apptics in Aug 2026) and Stripe (orders now go through Shopify), and describe the AI Caddie as powered by Apple Intelligence (the caddie advice is composed by code). Legal text: owner decision, not an agent edit.

## Source of truth used

- Master Plan: `iOS/Docs/Plans/Playbook-Master-Plan.md` (2026-10-24): 1.3 products, 1.4 prices, 1.2 customers, W7, W8, W10, D11, D12, D15.
- App facts: `iOS/Docs/Features/` (10 print, 07 AI, 17 Watch, README status marks); `FeatureGuard.swift`; `IPHONEOS_DEPLOYMENT_TARGET = 18.0`; public App Store listing read 2026-11-20 (version 3.4.0, minimum iOS 18.0, price 0, average 5, 18 ratings).
- Release plan: `iOS/Docs/Plans/` "release one and two" (3.5.0 without the Watch app).
- Memory notes: primary-target-golfer, book-pricing-market, usamtour-scottsdale-offer, global-terrain-direction, analytics-source-apptics, print-book-40-pages, sales-page-short-problem-solution, player-copy-ste100, competitor-strackaline-book, golfapi-licensing-settled, v2-course-data-access-rules.
- Live truth for prices: `src/lib/book/catalog.ts` and `src/lib/book/scottsdale.ts` (checked against 1.4 and the offer note).

## Route list

Public pages (12 content pages plus 3 share-link pages):

| # | Route | File(s) with copy |
|---|---|---|
| 1 | `/` | `src/app/page.tsx`, `src/app/layout.tsx`, `src/lib/seo.ts`, `src/lib/structuredData.ts` |
| 2 | `/get` | `src/app/get/page.tsx`, `get/layout.tsx` |
| 3 | `/book` | `src/app/book/_components/copy.ts` (all copy), `book/_components/*.tsx`, `src/lib/book/catalog.ts`, `book/layout.tsx`, `public/book/*` |
| 4 | `/scottsdale` (noindex, not in sitemap) | `src/app/scottsdale/_components/copy.ts`, `src/lib/book/scottsdale.ts`, `public/scottsdale/*` |
| 5 | `/compare` | `src/app/compare/page.tsx` |
| 6 | `/for-courses` | `src/app/for-courses/page.tsx`, `for-courses/layout.tsx` |
| 7 | `/for-tournaments` | `src/app/for-tournaments/page.tsx`, `for-tournaments/layout.tsx`, `public/images/print/samples/*` |
| 8 | `/print` | `src/app/print/page.tsx`, `print/layout.tsx` |
| 9 | `/partners` | `src/app/partners/page.tsx`, `partners/layout.tsx` |
| 10 | `/support` | `src/app/support/page.tsx` |
| 11 | `/privacy` | `src/content/legal/privacy.md`, `src/lib/legal.ts` |
| 12 | `/terms` | `src/content/legal/terms.md` |
| 13 to 15 | `/public/[id]`, `/protected/[id]`, `/private/[id]` (QR and share-link landing pages) | `src/app/{public,protected,private}/[id]/page.tsx` and `layout.tsx` |

Also public, no page copy: `sitemap.ts`, `robots.ts`, `public/.well-known/apple-app-site-association`. Footers and nav live inside each page file (no shared component). No blog, no MDX, no FAQ file apart from the per-page arrays. No `public/*.html`.

Excluded:
- `/admin/*`: admin group only (internal tools).
- `/local/*` and `/local/api/*`: local Mac flow, not served publicly.
- `/api/*`: form endpoints and tile route, no copy.
- `/login`: sign-in form only. Note X10 below.
- `/dashboard/*`: behind `Authenticator` (`DashboardShell.tsx:50`), `noindex` layout, in robots disallow. Seven "coming soon" pages hold old-plan ideas (food and drink specials, beer cart, tee time deals, merchandise promotions, team members, "$14.99 each"). Anyone can sign up at `/login`, so a new user can open them. See X11.

---

## Page 1: `/` (home)

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| H1 | Course count and scale | `page.tsx:225` "~9,000 US courses" | Course count. Banned. | Data Claims rule; plan keeps scale private | T1 | Remove the item. NEW: "Built for US courses" |
| H2 | Coverage tiers | `page.tsx:274` "~7,000 ... full distance + risk-based strategy. Another ~2,000 ... distance-only" | Two counts and a description of how courses are built | same | T1 | NEW: "Red, amber and green zones show where the trouble is on each hole." |
| H3 | FAQ coverage | `page.tsx:47` "Roughly the top half of US courses by play volume" | Scale claim | same; US-only is current scope (global-terrain-direction) | T1 | NEW: "Golf Playbook covers US courses. Your course is not there? Ask for it in the app." |
| H4 | Competitor names in FAQ | `page.tsx:55-57` | Names Arccos and 18Birdies | Hard rule | T1 | Remove the question, or NEW: "How is Golf Playbook different from other golf apps? Golf Playbook plans the shot before you hit it. It shows where to aim and where to miss." |
| H5 | Competitor names in link | `page.tsx:299` "How we stack up against Arccos, 18Birdies, and Grint" | Three names in link text | Hard rule | T1 | Remove the link (page `/compare` is tier 2, C0) |
| H6 | "AI" naming | `page.tsx:37, 89, 421, 424`; `compare:18,68`; `seo.ts:17,24`; legal (PV7) | "AI caddie" is named 6+ times | Naming rule lists AI | T1 | Flag. NEW (feature line): "Caddie advice on every shot". The in-app and App Store name is "AI Caddie", so the owner decides (see "Could not judge") |
| H7 | "free forever" | `page.tsx:421` | A promise that the planned paid tier breaks | Master Plan 1.3 item 6, W8, D11 | T1 | NEW: "Strategy, GPS and color-coded risk zones. Free to download. Works offline." |
| H8 | "tournament-legal" | `page.tsx:329` | A rules guarantee. `/book` says "our reading of Rule 4.3, not a ruling". The tour decides. | `book/_components/copy.ts:148`, usamtour note (Rule 4.3 only) | T1 | NEW: "Print a pocket yardage book at home." |
| H9 | Hero line | `page.tsx:203` "Amateurs aim at the pin. Pros aim at the safe miss..." | Generic claim, matches the store text. Contains a dash. | App Store description | KEEP | Keep. Fix the dash in X1. |
| H10 | Rating | `page.tsx:231` "5.0 rating, App Store" | True. | Store listing: average 5, 18 ratings | KEEP | Keep |
| H11 | iOS version | `page.tsx:235` "Works on iOS 18+" | True. | Store `minimumOsVersion 18.0`; pbxproj | KEEP | Keep |
| H12 | Risk demo images | `page.tsx:277` TODO(assets); `public/images/risk-*.png` (2026-06-05) | Marked placeholder in code. Labels "Amateur aim". | code TODO | T2 | Replace with current app or book images (`/book/app-hole-map.webp`). Keep slider if owner likes it. |
| H13 | Section heading | `page.tsx:249` "The one thing other golf apps don't show you" | Superiority claim, repeated by `/compare` | not verifiable | T2 | NEW: "Know where to miss." (the four-line poem below it already says this) |
| H14 | Testimonials | `page.tsx:68-85` | Real App Store reviews, but cut and reworded inside quotation marks (checked against the public review feed). Names are reviewer handles. | review feed 2026-11-20 | T2 | Use word-for-word excerpts, or remove the quote marks. Keep the section. |
| H15 | "What we make" cards | `page.tsx:398-478` | Book card describes only the course-branded book ("Choose the hole art", "Sold in your pro shop"). The buyer book on `/book` is not shown. | Master Plan 1.3 items 1 to 3 | T2 | Rewrite. NEW title: "The printed book". NEW body: "A pocket strategy book for one course. It shows where to aim, where to miss and how each green breaks." NEW buttons: "Get a course book" (`/book`), "For your course" (`/for-courses`). |
| H16 | "Unlimited playbooks" | `page.tsx:88, 424` (shown twice with the same list) | Free-tier limits are not decided (W8). Repeated list. | Master Plan W8 item 3 | T2 | Remove "Unlimited playbooks" until W8. Show the list once. |
| H17 | Hero badge | `page.tsx:187` "Now on the App Store" | True, but launch language | store listing | KEEP | Keep. Optional NEW: "Free on the App Store" |
| H18 | For Business strip and footer | `page.tsx:526-550, 567-590` | Links to `/partners` and `/print` | see PT0, P0 | T2 | Drop the two links if those pages go. Keep Courses and Tournaments. |
| H19 | Loop steps | `page.tsx:326-334` Plan, Preview, Print, Play, Record, Review, Share | Matches Features 03 to 06, 10, 11 | Features README marks | KEEP | Keep |
| H20 | FAQ free and offline | `page.tsx:41, 51` | True. "Optional printed strategy guides are paid" true. | Features 10 | KEEP | Keep |

## Page 2: `/get`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| G1 | Tagline typo | `get/page.tsx:54` "Aim for your miss; not a miracle." | Semicolon. Every other page uses a comma. | `page.tsx:195`, store text | T1 | NEW: "Aim for your miss, not a miracle." |
| G2 | Meta description | `get/layout.tsx:8` "no in-app purchase needed" | Implies purchases exist. Contains a dash. | `FeatureGuard.swift` (StoreKit not wired) | T2 | NEW: "Download Golf Playbook free. Plan your round at home and print a pocket yardage book at home." |
| G3 | Android badge | `get/page.tsx:9, 99-113` greyed badge and "Coming soon to Android" | No false availability claim. Play internal testing is targeted for Nov 2026. | Master Plan W10, D4; `PLAY_STORE_URL = null` | KEEP | Keep. Flip the one constant only when Play is public. |
| G4 | App Store link and badge | `seo.ts:11` id 1557162395 | Matches the listing | store lookup | KEEP | Keep |
| G5 | "Plan at home, print at home. Free." | `get/page.tsx:58` | True | Features 10 | KEEP | Keep |

## Page 3: `/book`

Price truth: `catalog.ts:80-90` ($49; 2 books $89; 3 or more $39 each; free shipping from $100) matches Master Plan 1.4 and D12. Banned-term grep over the page copy and its two PDFs found nothing.

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| B1 | Shipping and returns placeholder is visible | `copy.ts:227`; `Faq.tsx` renders every item; the filter at `book/layout.tsx:47-50` only covers structured data | Buyers see "[Owner: Ships from PLACE in N days...]" | code read | T1 | Hide placeholder items in `Faq.tsx` (same rule as `isPlaceholder` on `/scottsdale`). Do not invent the policy. Owner supplies the text (see Q3). |
| B2 | "[Paper and cover.]" visible | `copy.ts:77`, shown by `WhyABook.tsx:36` | Placeholder token in the spec line | code read | T1 | Remove the token. NEW line: "4¼ × 7 in, 40 pages, one spread per hole, nothing on a page smaller than 8 pt." |
| B3 | "[Product photo: ...]" caption visible | `copy.ts:79`, shown by `WhyABook.tsx:19` | Placeholder shown under the cover image | code read | T1 | Remove the caption |
| B4 | Buy link placeholder | `Hero.tsx:52`, `catalog.ts:94` | Shows "[Shopify link...]" if `NEXT_PUBLIC_BOOK_BUY_URL` is unset | code read | T1 if unset | UNCERTAIN: the production value is not visible from this repo. Check the Amplify environment before phase 2 (store goes live 2026-11-20, Master Plan 1.5). |
| B5 | Apple Watch item | `copy.ts:165` "On your wrist ... Apple Watch" | No released build has the Watch app. Release one (3.5.0) ships without it. | release plan (2026-11-17); Features 17 describes develop | T1 | Remove the item. Check the card grid still lays out with 5 items. No replacement text. |
| B6 | Stakes headline | `copy.ts:44-45` "Serious about your scores? ..." | Close to the banned "serious amateur" line. Owner approved on 2026-10-27, so the owner decides. | `copy.ts:43` | T2 | NEW: "A course you have never seen should not cost you three holes to learn." |
| B7 | QR "opens the same plan" | `copy.ts:158` | Leaves out the free sign-in and that the app is iPhone only for now. `/scottsdale` says sign-in is needed. | `scottsdale/copy.ts:107`; `v2-course-data-access-rules`; Android behind iOS | T2 | NEW: "Scan the QR code on the back cover. The same plan opens in the free Golf Playbook app on iPhone. A free sign-in is necessary." |
| B8 | "The only playbook with a companion app" | `copy.ts:156` | Claim about all others. Owner confirmed it on 2026-10-27. Only one competitor page was ever seen. | `copy.ts:154`; competitor-strackaline-book | KEEP | Keep. UNCERTAIN beyond the owner's word. |
| B9 | Update promise | `copy.ts:58-59` "free PDF update of that hole through the QR code" | Owner promise 2026-10-27. No delivery path is in Master Plan (QR opens an app playbook link). | Master Plan W7 | KEEP | Keep, but see Q4 (who builds the update path). |
| B10 | "more top US golf destinations on the way" | `copy.ts:200` | Soft roadmap line. Consistent with the destination list work. | destination-inventory-batch | KEEP | Keep |
| B11 | Rule 4.3 wording | `copy.ts:148, 217` | Hedged ("our reading, not a ruling"). Legal accuracy not judged. | `usamtour-scottsdale-offer` (Rule 4.3, G-11 optional) | KEEP | Keep |
| B12 | Disclaimer | `copy.ts:249` "An independent playbook. Not affiliated..." | Matches the cover rule | print-book-40-pages | KEEP | Keep |
| B13 | Sample PDF | `public/book/sample-tpc-stadium.pdf` (3 pages) | Current | pdftotext: no banned terms | KEEP | Keep |
| B14 | "level" field | `catalog.ts:45, 52` `level: "low handicap"` | Not rendered anywhere (grep), so no claim shows. The target golfer is index 10 to 14. | primary-target-golfer | KEEP | Keep, never render it |
| B15 | Other items | hero, "Why a book", ruler, wind, terrain cards | No banned terms, prices match | grep and read | KEEP | Keep |

## Page 4: `/scottsdale`

Noindex and out of the sitemap (`scottsdale/layout.tsx`). All facts checked against the offer note.

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| S1 | Prices $40, $50, $79 and pickup Saturday Dec 5 | `scottsdale.ts:8-11` | Correct (table price raised to $50 on 2026-11-19) | usamtour-scottsdale-offer; sales-page-short-problem-solution | KEEP | Keep |
| S2 | Pay at pickup, no online pay, money back on the spot | `copy.ts:83-84` | Matches the owner decisions | offer note items 6, 10 | KEEP | Keep |
| S3 | Registration hours and place | `copy.ts:89`, hidden by `Sections.tsx:119` | Hidden placeholder. Buyers see no place or time. | code | T2 | Owner supplies hours and place when the tour confirms (Q5). Then show one line. |
| S4 | Sample PDF "5-page" | `copy.ts:73`, `public/scottsdale/*.pdf` | Correct (5 pages). No banned terms. | pdfinfo, pdftotext | KEEP | Keep |
| S5 | Two app Playbook links and QR images | `scottsdale.ts:22-33` | Sign-in links, match the printed back cover | offer note; scottsdale-prod-playbooks | KEEP | Keep. UNCERTAIN: not opened in a phone test this session. |
| S6 | App block | `copy.ts:101-122` | 3D flyovers, free sign-in, practice rounds: consistent with the app | Features 01 (flyover) | KEEP | Keep |
| S7 | End of event | whole page | Event page. Tour ends 2026-12-07, review 2026-12-20. | offer note item 4 | T2 | Retire or change to "sold out / thank you" after the 12-20 review. Not now. |

## Page 5: `/compare`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| C0 | Whole page | `compare/page.tsx` | Comparison with named competitors, "Nowhere else" tags, unverified cells | hard rules | T2 | Remove the page. List of what removal touches: `sitemap.ts:14`, home link `page.tsx:295-301`, add a redirect `/compare` to `/` in `next.config.ts` for old inbound links. |
| C1 | Competitor names | `compare/page.tsx:16, 18, 22, 24, 44, 133-142` | Arccos, 18Birdies, The Grint in title, description, FAQ and table | hard rule | T1 (moot if removed) | None if removed |
| C2 | Coverage row | `compare/page.tsx:64, 172`; FAQ `:29` "Top ~50%", "top half" | Scale claim. "Growing" tag. | Data Claims | T1 (moot if removed) | None if removed |
| C3 | "Printed Strategy Guides: Soon" | `compare/page.tsx:73, 167` | Wrong. Books are on sale (`/book`). | Master Plan 1.3 | T1 (moot if removed) | None if removed |
| C4 | Competitor cells (yes, no, Paid, "$$$ + sensors") | `compare/page.tsx:64-73, 130-142` | Claims about other products as of 2026, not verified | none | UNCERTAIN | Not judged. Risk if the page stays. |
| C5 | "AI Caddie ... Club Recommendations" row | `compare/page.tsx:18, 68` | AI naming | naming rule | T1 (moot if removed) | None if removed |

## Page 6: `/for-courses`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| FC1 | Meta description | `for-courses/layout.tsx:8` "hole sponsorships, and pro shop revenue tools" | Ad and sponsor model that was dropped | Master Plan 3.1 R10 (ad model rejected); Features 10 (ad panels are a future thesis) | T1 | NEW: "Give golfers at your course a printed strategy book made with your Head Pro. A QR code opens the same plan in the free Golf Playbook app. You set the price." |
| FC2 | Score promise | `for-courses/page.tsx:44` "Smarter rounds, lower scores" | Score promise | hard rule | T1 | NEW: "Where to aim and where to miss on every hole" |
| FC3 | "no fee, no subscription" | `for-courses/page.tsx:41` | Conflicts with the planned paid tier for golfers | Master Plan W8, D11 | T1 | NEW: "A free app that works offline, on every hole" (merge with `:43`) |
| FC4 | Art styles | `for-courses/page.tsx:22, 33-38, 130-154`; images `public/images/print/samples/{waterColor,colorPencil,futuristic,fun3D}.jpeg` | Four art looks are not in the plan. Current books are classic or aerial maps. Labels disagree: line 22 says "futuristic, or 3D", cards say "Neon", "Oil". | Master Plan 1.3; usamtour note (Classic and Aerial) | T2 | Replace with current pages (`/book/hero-map-page.webp`, `hero-green-page.webp`). NEW heading: "Every hole, one spread." Remove the "Choose the hole art" item at `:22`. |
| FC5 | Four steps | `for-courses/page.tsx:26-31, 178` | Plan: visit or call, online draft review, approve, pay 100% by card. Site says "Style" and "print a proof". | Master Plan 1.2 row 1, C3 | T2 | NEW steps: "1 Meet: we talk with your Head Pro. 2 Draft: we make your book and you review it online. 3 Approve: you approve the draft and pay by card. 4 Print: your first run is 100 books." Keep "Steps 1 and 2 are free." |
| FC6 | "Founding Courses" box | `for-courses/page.tsx:229-246` | "limited number", "design built free", "founding pricing on reorders" are not in the plan. A 2,000-course mailing is planned (1.5). | Master Plan D15, 1.5 | T2 | Remove the box. If the owner wants urgency, NEW: "Ask for a sample. We send it by email." |
| FC7 | Extras the plan does not list | `for-courses/page.tsx:42, 51, 52` "Clean by default, or carrying only your promos", "Print-ready QR posters", "Free content updates" | Ad panels, posters and updates: no plan basis | Master Plan 1.3 | T2 | Remove those three items. |
| FC8 | Wholesale terms | `for-courses/page.tsx:223` "100-book minimum", no platform fee | Matches Master Plan 1.4 (minimum 100) | Master Plan 1.4 | KEEP | Keep. No prices shown, good. |
| FC9 | "How the pilot works" | `for-courses/page.tsx:99, 161` | "Pilot" is not a plan term | Master Plan | T2 | NEW: "How it works" |
| FC10 | Hero, What it is, mailbox | `:88-92, 20-24, 258` | Consistent with 1.3. Mailbox `courses@` decoded from `d`. | Master Plan 1.3 | KEEP | Keep. UNCERTAIN: mailbox exists (Q6). |

## Page 7: `/for-tournaments`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| FT1 | "Minimum 50 books" | `for-tournaments/page.tsx:204` | Plan: gift run $20, minimum 100 | Master Plan 1.4 | T1 | NEW: "Pocket size. Minimum 100 books. Usually one per player, plus spares for staff." (owner confirm, Q7) |
| FT2 | "A scorecard worth keeping" | `for-tournaments/page.tsx:24`; meta `layout.tsx:10` "and a scorecard" | Current book has no scorecard | print-book-40-pages ("Removed: scorecard") | T1 | Remove the item and the words "and a scorecard" |
| FT3 | Sample link | `for-tournaments/page.tsx:86` to `SampleYardage.pdf`; also `hole-strategy.jpg` at `:113` | Old sample: a 2026-01-20 Pro-Am at a named course, merchandise page, food ad page, scorecard, old design, personal phone number | PDF read in this review | T1 | Point the link to `/book/sample-tpc-stadium.pdf` and the image to `/book/hero-map-page.webp`. Delete both old files in phase 2. |
| FT4 | Funding block | `for-tournaments/page.tsx:34-38, 183-209` | Plan: tour pays in full before printing. Player-funded was the Scottsdale test. | Master Plan 1.2 row 2 | T2 | NEW: "The tour pays before printing. Sponsor logos can offset the cost." Keep or drop "Player-funded" (owner, Q7). |
| FT5 | Art styles block | `for-tournaments/page.tsx:40-45, 119-143` | Same as FC4 | Master Plan 1.3 | T2 | Remove, or use current pages |
| FT6 | "Competitions don't allow live weather compensation" | `for-tournaments/page.tsx:175-177` | Too broad. Events differ. Matches the app's tournament mode. | Features 07 (tournament restriction); offer note (Rule 4.3 only) | T2 | NEW: "Many events limit live weather tools. The app has a tournament mode that turns them off. The book carries a wind chart and slope notes." |
| FT7 | Branding line | `for-tournaments/page.tsx:25` "Your tournament and course branding" | Scottsdale books carry an independent-playbook disclaimer. Branding option not confirmed. | `scottsdale/copy.ts:125` | UNCERTAIN | Not judged (Q7) |
| FT8 | Hero, steps, mailbox | `:75-78, 29-31, 220` | Consistent | Master Plan 1.2 | KEEP | Keep. UNCERTAIN: `tournaments@` mailbox exists. |

## Page 8: `/print`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| P0 | Whole page | `print/page.tsx` (605 lines) | Sells a mail-order product the app does not have. Master Plan: custom golfer book is a later step (M5, 2027-01-22), $30 or $25 for members. | Features 10 ("press-print path does not exist yet"); Master Plan 1.3, M5 | T2 | Remove the page. Move "print at home" into `/get` and `/support` (already there). Touches: `sitemap.ts:18`, home footer `page.tsx:570`, every page footer that links `/print` (`partners/page.tsx`), terms section 8 (TM1). Add redirect `/print` to `/book`. |
| P1 | Price list | `print/page.tsx:28-61` $24.99, $19.99, $16.99, $14.99 by quantity | Contradicts 1.4 ($30 / $25 member; $20 for courses and tours) | Master Plan 1.4 | T1 | None if removed |
| P2 | "Order in App", "tap Print ... choose quantity and cover", "order your professional printed playbook today" | `print/page.tsx:216-219, 286-287, ~575` | No order flow in the app | Features 10; `FeatureGuard.swift:80` | T1 | If the page stays: NEW: "Print your Playbook at home. Open a playbook, tap Print, choose a layout and save the PDF." |
| P3 | Covers: leather $34.99, waterproof $19.99, canvas $24.99, "View Details" links to `#` | `print/page.tsx:63-103` | Products not in the plan. Dead links. | Master Plan 1.3 | T1 | None if removed |
| P4 | Bundles ($39.99, $74.99, $299.99) | `print/page.tsx:105-127` | Not in the plan | Master Plan 1.4 | T1 | None if removed |
| P5 | Quality list: "100lb cardstock", "Weather-resistant lamination", "Spiral binding", "Satisfaction guaranteed" | `print/page.tsx:129-135` | The book is saddle stitched. Water test not done. | print-book-40-pages; Master Plan W1 item 4 | T1 | None if removed |
| P6 | FAQ: "5 to 7 business days", rush delivery, "fully compliant with USGA rules", "International shipping is coming soon" | `print/page.tsx:137-163` | No fulfilment path. A rules guarantee. A worldwide promise while scope is US only. | global-terrain-direction; Master Plan | T1 | None if removed |
| P7 | "Premium edition coming soon", "Playbook Preview" empty box | `print/page.tsx:370, 231` | Promise and placeholder | code read | T1 | None if removed |
| P8 | Meta | `print/layout.tsx:6-8` "Personal Yardage Books on Demand ... we'll ship" | Promise | Master Plan | T1 | None if removed |

## Page 9: `/partners`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| PT0 | Whole page | `partners/page.tsx` | Old business-plan page. Partner integration is not in the Master Plan (parked list: college teams, management groups). | Master Plan 1.2 | T2 | Remove the page. Touches: `sitemap.ts:19`, home strip `page.tsx:543`, footers (`print/page.tsx`), redirect `/partners` to `/for-courses`. |
| PT1 | Pilot "(5-10 courses)" | `partners/page.tsx:66` | Course count | hard rule | T1 (moot if removed) | None if removed |
| PT2 | "Dedicated partner manager", "Executive sponsorship", "Revenue sharing models", "Joint product development" | `partners/page.tsx:79, 90, 88, 89, 117` | The business is one person. No partner deals exist. | Master Plan 1.10 item 6 | T1 (moot if removed) | None if removed |
| PT3 | Vendor names (Trackman, Foresight, Full Swing, aboutGolf) | `partners/page.tsx:48` | Names named | hard rule spirit | T1 (moot if removed) | None if removed |
| PT4 | "Access to our growing course network" | `partners/page.tsx:98` | Scale claim | Data Claims | T1 (moot if removed) | None if removed |
| PT5 | Mailbox `partners@` | `partners/page.tsx:435` | UNCERTAIN it exists | none | UNCERTAIN | Not judged |

## Page 10: `/support`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| SU1 | "How do I print": "tap the share button, select Print" | `support/page.tsx:157` | The feature doc says Playbook detail has a Print button. Not tested in the app. | Features 10 ("Playbook detail, Print button") | T1 (verify in app first) | NEW: "Open your playbook and tap Print. Choose a layout. Save the PDF." |
| SU2 | "tap the + button, select a golf course" | `support/page.tsx:143` | UNCERTAIN: no "+ button" in the feature doc | Features 02 | UNCERTAIN | Check in the app, then fix wording |
| SU3 | Offline and sync, delete account | `support/page.tsx:150, 164` | Matches Features 12 | Features 12 | KEEP | Keep |
| SU4 | No help for book orders | whole page | Book buyers have no place to look | `/book` FAQ placeholder | T2 | Add one item after Q3 is answered |
| SU5 | Support mailbox | `support/page.tsx:79` and 22 other places | UNCERTAIN it is monitored | none | KEEP | Keep (Q6) |

## Pages 11 and 12: `/privacy`, `/terms` (owner-gated, no agent legal edits)

Changing these needs a new `version` and `effective_date`, a decision on `requires_reacceptance`, and the iOS update manifest (`src/lib/legal.ts`). Privacy is dated 2026-03-01, terms 2026-05-24.

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action |
|---|---|---|---|---|---|---|
| PV1 | Analytics vendor | `privacy.md:97` "Analytics: Mixpanel" | Mixpanel is dead since Aug 2026. Apptics is live since 3.3.0. | analytics-source-apptics | T1 | Owner and counsel: replace the vendor name with Zoho Apptics. Version bump. |
| PV2 | Payment vendor | `privacy.md:59, 94`; `terms.md:93, 120` "Stripe" | The site has no Stripe code. Orders go through Shopify. | grep of `src`; Master Plan C2 | T1 | Owner and counsel: name Shopify for store orders, Apple for in-app. |
| PV3 | "AI Caddie is powered by Apple Intelligence" | `privacy.md:65, 155`; `terms.md:34` | Caddie advice is composed by code. Only the Strategy Planner uses the on-device model (iOS 26+). | Features 07 lines 4 and 304 | T1 | Owner and counsel: correct the disclosure. Also the AI naming flag (H6). |
| PV4 | Website forms not described | `privacy.md` section 2 | `/book` collects email, course, group size. `/scottsdale` collects name and email. Policy lists account data only. | `src/lib/book/forms.ts`; `scottsdale/copy.ts:97` | T2 | Add a "Book requests and pre-orders" line (owner and counsel) |
| PV5 | Website analytics cookies | `privacy.md:172` | The site has no analytics code. The line says analytics cookies exist. | grep of `src` | UNCERTAIN | Not judged (owner knows if a tag lives in the host) |
| PV6 | ConvertKit, AWS SES | `privacy.md:95-96` | Not in site code | grep | UNCERTAIN | Not judged |
| TM1 | Print orders section | `terms.md:35, 89-101` | Says printed playbooks are ordered by app users, pay by Apple Pay or Stripe, ship to US. Returns only if defective. `/scottsdale` promises money back. `/book` returns text is blank. | Master Plan 1.5, 2.2 W2 | T2 | Rewrite after Q3 (returns policy) and when the store is live. |
| TM2 | B2B section | `terms.md:103-110` | Fine | none | KEEP | Keep |
| PV7 | Phone and company | `privacy.md:149, 213-214` 832-533-7573, "Expert Craft Inc., California" | UNCERTAIN: still current | none | UNCERTAIN | Owner confirms. The same number is inside `SampleYardage.pdf` (FT3). |

## Pages 13 to 15: `/public|protected|private/[id]`

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| SH1 | Copy | `[id]/page.tsx` "Shared Playbook ... Open this playbook in the Golf Playbook app" | Fine. App Store button only, no Android claim. | read | KEEP | Keep |
| SH2 | `/public/[id]` is indexable | `public/[id]/layout.tsx` `index: true`; `robots.ts` does not disallow `/public/` | One thin page per id with the same words. `private` and `protected` are noindex. | layouts read | T2 | Set `index: false`. No effect on the app link. |
| SH3 | AASA paths | `public/.well-known/apple-app-site-association` | `/public`, `/protected`, `/private` match the printed QR links | `scottsdale.ts` | KEEP | Keep. The `/playbooks/{id}` link (W7) is not built. |

## Site-wide and metadata

| ID | Item | Where | What is wrong | Evidence | Tier | Proposed action / exact new text |
|---|---|---|---|---|---|---|
| X0 | Default description | `seo.ts:17` | "Lower your score" (promise), "AI caddie", "parents, and coaches" | hard rule | T1 | NEW: "Golf Playbook shows where to aim and where to miss on every hole. Plan before the round, print a pocket yardage book, and play with the same plan on your phone." |
| X0b | Keywords | `seo.ts:24, 31` "AI golf caddie", "lower your handicap app"; "golf rangefinder app" | Score and handicap promise, AI, a product Golf Playbook is not | hard rule | T1 | NEW list: golf strategy app, golf GPS app, golf yardage book app, golf course strategy, pre-round planning, golf shot planner, golf shot dispersion |
| X1 | Dashes in page copy | 44+ lines in the main pages | Em and en dashes in visible copy | style rule | T2 | Replace with commas, periods or colons while editing each page. Not a separate pass. |
| X2 | Open Graph image | `seo.ts:13`, every page layout declares 1200 by 630 | `logo3d.png` is 657 by 657. Previews are cropped or stretched. | `file` output | T1 | Use a real 1200 by 630 file. `public/book/og.jpg` is 1200 by 630 but is book-specific. Owner picks the default (Q8). |
| X3 | App name in structured data | `seo.ts:8` "Golf Playbook: Strategy GPS" | Store name is "Golf Playbook: Strategy & GPS" | store listing | T1 | NEW: "Golf Playbook: Strategy & GPS" |
| X4 | Rating count | `structuredData.ts:57-58` ratingCount and reviewCount "15" | Store shows 18 | store listing 2026-11-20 | T1 | Set both to "18", or drop `aggregateRating` and the comment about staying in sync. |
| X5 | Sitemap | `sitemap.ts` | Lists `/compare`, `/print`, `/partners` (tier 2 removals). `lastModified` is the build time for every page. | read | T2 | Remove the three entries with the pages. Leave the rest. |
| X6 | Unused assets | `public/images/print/samples/{dispersion-feature,logo}.jpg`, `public/appstore/*` | Not referenced by any public page (grep). `merchandise.jpg` and `on-course-offer.jpg` only feed `/dashboard`. | grep | T2 | Delete after the page removals. Keep if the owner wants them for marketing. |
| X7 | Copyright line | every footer `© {year} Golf Playbook` | Year is dynamic. Legal operator is "Expert Craft Inc." | `privacy.md:9` | KEEP | Keep |
| X8 | Twitter handle | `seo.ts:10` @GolfPlaybookApp | UNCERTAIN: account exists | none | UNCERTAIN | Not judged (Q6) |
| X10 | `/login` dev text | `login/page.tsx:89` "Connected to Backend!" shown after sign-in | Developer text on a user page | read | T1 | NEW: "You are signed in." Page is excluded from scope otherwise. |
| X11 | `/dashboard` pages | seven `page.tsx` under `src/app/dashboard/` | "Coming soon" pages for the old course-offers plan, open to anyone who signs up | `DashboardShell.tsx:50` | T2 | Remove the folder and the robots line, or hide the sign-up. Owner call. |

## Could not judge (no new claims made)

1. "AI Caddie" is the real in-app and App Store feature name. The naming rule lists AI. Owner decides: rename in the app too, or keep the name and only drop it from marketing sentences.
2. Competitor cells on `/compare` (C4): needs a check of those products. Moot if the page is removed.
3. `BOOK_FACTS.planningYards` "6,250" (`catalog.ts:129`) against the 2026-11-11 note (about 6,400 sea-level equal; code rule still 6,250).
4. Edition year "2027" (`catalog.ts:125`) on books printed in 2026.
5. "2 books $89" on `/book` against the two-course Scottsdale book at $79 (different products; no conflict seen).
6. Whether the Shopify buy URL is set in production (B4) and whether the mailboxes `courses@`, `tournaments@`, `partners@`, `support@` and the X account are live.
7. ConvertKit, SES and website analytics cookies in the privacy policy (PV5, PV6).
8. Course and TPC names on `/book` need attorney clearance per Master Plan 1.10 item 4 (status unknown; the disclaimer is present).
9. Legal accuracy of the Rule 4.3 wording.
10. The testimonial reviewers' permission to be quoted (public store reviews).

## Questions for the owner (answers unblock phase 2)

1. Approve tier 1 as written? (All are factual or rule fixes.)
2. Tier 2 yes or no, item by item: remove `/print`, `/partners`, `/compare`, `/dashboard`; rewrite home book card (H15); rewrite `/for-courses` steps and drop "Founding Courses" (FC4 to FC7, FC9); rewrite `/for-tournaments` funding and art (FT4 to FT6); B6 stakes line; B7 QR line.
3. `/book` shipping and returns text: place, days, return window. (B1)
4. The free PDF update promise (B9): who delivers it and how?
5. Scottsdale registration hours and place. (S3)
6. Which mailboxes and social accounts are live?
7. Tournament minimum 100 and the funding wording. (FT1, FT4, FT7)
8. Default share image: pick or make a 1200 by 630 file. (X2)
9. AI naming. (see Could not judge 1)
10. Privacy and terms edits: send to counsel, or approve a short owner-written change? (PV1 to PV4, TM1)

## Phase 2 order (after answers)

1. Tier 1 edits on `/book`, home, `seo.ts`, `structuredData.ts`, `/get`, `/for-courses`, `/for-tournaments`, `/support`.
2. Approved tier 2 removals with redirects in `next.config.ts`, sitemap and footer cleanups, asset deletions.
3. Tier 2 rewrites.
4. `npm ci` (never a symlinked `node_modules`), then focused tests for `src/lib/book` and `src/app/book`, `npm run lint`, `npm run build`. Legal files only on the owner's word.
5. No push, merge or deploy without the owner's yes. `amplify_outputs.json` is never touched.
