## /book — the course book sales page

Landing page for the printed per-course strategy book (launch collection: top US golf destinations;
purchases go through a Shopify link). Mobile first, its own palette and type (Barlow / Barlow
Condensed via `next/font`, `book-*` tokens in `globals.css`), no shared site header.

```
src/lib/book/
  catalog.ts   OWNER-EDITED: launch courses (tee, level, optional per-course buyUrl/price); the buy
               URL from NEXT_PUBLIC_BOOK_BUY_URL (a .example placeholder until set); BOOK_PRICING
               (single "$49", env override NEXT_PUBLIC_BOOK_PRICE; packs enabled: "$89" for two and
               "$39 each" from three; free shipping from "$100"; no
               public group price, no discount-code field); book facts (edition year, pages, size, smallest type)
  forms.ts     pure validation for the course-request form (unit-tested)
  delivery.ts  the provider seam behind BOOK_FORMS_DELIVERY: "log" (default outside production;
               writes the submission to the server log), "appsync" (default in production: one email
               per submission to support@playbook.golf through the Backend `submitForm` mutation as
               a guest, see submitForm.ts) or unconfigured (an unknown value; 503). The variable is
               only an override: the live site needs no hosting setting.
  submitForm.ts  maps a submission to the mutation's arguments and calls it (aws-amplify, guest/identity pool).
               A pre-order also carries `confirmSig` when BOOK_CONFIRM_SECRET is set (see confirmSig.ts).
  confirmSig.ts  SERVER ONLY. HMAC-SHA256 (hex) of `scottsdale-preorder\n<email>\n<receivedAt>` keyed by the
               server-only env var BOOK_CONFIRM_SECRET (never NEXT_PUBLIC; amplify.yml writes it to the
               git-ignored .env.production so the runtime can read it). The Backend mailer checks it
               before emailing the golfer a confirmation. receivedAt is set by the server in
               handleFormPost, never by the browser. Without the secret the site still works: the order
               is sent unsigned and reaches support, the golfer just gets no confirmation. The log
               provider never prints the signature. Only the pre-order is signed, not the course request.
  preorder.ts, scottsdale.ts  the /scottsdale pre-order validation (name + email only) and the event
               facts (prices, pickup day, the two app Playbook links, sign-in links only)
src/app/book/
  layout.tsx          fonts, metadata, OG image, JSON-LD (FAQ entries with owner placeholders excluded)
  page.tsx            section order: Header · Hero (course selector, buy, price, packs line, hole-13 spread) ·
                      Stakes · Results (three plain sentences + the play-later paragraph) · WhyABook (empathy,
                      three bullets, specs line, cover) · WhyThisBook · CompanionApp · SampleSection (public PDF link) ·
                      Faq · FinalCta (price, packs line, buy) · RequestBand (the "Don't see your course?" form) · Footer ·
                      StickyBuyBar (phones)
  _components/copy.ts ALL page copy, in page order (source: Marketing/Shopify/book-how-it-works-2026-10-27.md;
                      structure per Marketing/Shopify/book-page-review-2026-10-27.md;
                      wording per Marketing/Shopify/book-page-storybrand-2026-10-27.md)
  _images.ts          generated manifest of public/book/*.webp (hole 13 = book pages 28–29, how-to = page 2);
                      app-hole-map.webp is cropped from iOS/Docs/Plans/Book-Look-In-App-2026-10-27/app/app-hole-map.png;
                      competition.webp is the green page's legend strip from crops-2026-10-27/green-contours.png
src/app/scottsdale/   the TPC Scottsdale event page for US Am Tour players (noindex, not in the sitemap):
                      sample PDF (public/scottsdale/), prices, pickup, pre-order form, two app Playbook link
                      slots (placeholders until the owner pastes the /protected links in src/lib/book/scottsdale.ts)
src/app/api/book/
  preorder/route.ts   POST {name, email, website?} → 200 | 400 fields | 413 | 503 (no other data is accepted)
  request/route.ts    POST {email, course, groupSize?, website?} → 200 | 400 fields | 413 | 503 unconfigured;
                      `website` is the honeypot;
                      `groupSize` (1–999) serves tournaments and groups (the FAQ and the request band point there)
```

Rules the page keeps: never name a data source or method, no competitor names, no score promises,
no course counts; the app has one section (the companion-app band after the why-this-book grid; "the only" appears there once, in the eyebrow, owner-confirmed 2026-10-27). Eyebrow labels appear only on the three feature rows and the app band; the hero eyebrow is the collection and edition. The sample PDF is the public file
public/book/sample-tpc-stadium.pdf (owner approved 2026-10-27); no email capture at the top of the
page. Images are regenerated from the book PDF and
`Marketing/Shopify/crops-2026-10-27` (cwebp, q82), never edited by hand.

