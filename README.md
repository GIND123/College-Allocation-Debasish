# RankRound

PG medical counselling cut-off predictor. It covers state counselling (CMR) and the All India Quota (NEET AIR), with:

- a sign-up page that opens the site: name, mobile or email (one-time code), NEET-PG rank (All India Rank) and state
- All India Quota data for every candidate; state counselling data for the candidate's own state only (other states stay locked)
- programme buttons (MD/MS, DNB, diploma) on the predictions and the cut-off table
- a shortlist builder
- plain-language NEET-PG 2026 counselling guides for the All India Quota and each state, with live dates
- a counselling roadmap page per state, in one common layout: stage, dates, the guide section by section, merit list, seat matrix and allotments
- an admin console with traffic analytics, leads, and data uploads

Built-in data is loaded automatically: Odisha 2025 (state counselling and All India Quota, from the original `odisha_1.html`) and Gujarat 2025 and 2024 (state counselling final closing ranks, from ACPPGMEC).

## Run it

Requires Node.js 22.13 or newer. No database server is needed: data lives in a single SQLite file.

```bash
npm install
cp .env.example .env      # then edit ADMIN_PASSWORD
npm start                 # http://localhost:3000
npm test                  # unit and API tests on a throw-away database
```

- Public site: `http://localhost:3000`
- Admin console: `http://localhost:3000/admin`. Use the password set in `ADMIN_PASSWORD`. While you are signed in there, every state's roadmap data opens on the site in the same browser (candidates see only their own state's). `FULL_ACCESS_PHONES` gives named mobile accounts the same access.
- While `AUTH_PROVIDER=mock` (the default), every mobile number and email signs in with code **1234** and nothing is sent.

## What's where

| Path | Purpose |
|---|---|
| `server/index.js` | HTTP routes: public API, admin API, pages |
| `server/auth.js` | Sign-up profile, OTP sign-in (mock, Firebase SMS, email codes), sessions, admin login, rate limits |
| `server/states.js` | The states and UTs offered at sign-up; every dataset is tagged with one |
| `server/analytics.js` | First-party event tracking and the dashboard queries |
| `server/schema.js` | Upload columns, header aliases, validation, allotment → cut-off aggregation |
| `server/db.js` | SQLite schema, settings, first-run seed |
| `server/seed/` | Built-in data: Odisha 2025 from the client's original page, Gujarat 2025 and 2024 from ACPPGMEC's last-rank sheets |
| `server/guides.js` | Serves each counselling guide at `/counselling/<guide>` inside the RankRound frame |
| `guides/` | The counselling guides as the client sent them, `guides.json` (the list, with key dates), and `assets/` (notice scans and PDFs) |
| `public/` | Public app (`index.html`, `js/app.js`), admin console (`admin.html`, `js/admin.js`), and the guide frame (`css/guide.css`, `js/guide.js`) |
| `test/` | `npm test`: unit tests for the guide frame, API tests against a real server |

## Switching on real OTP (Firebase, by Google)

Firebase Authentication phone sign-in sends the SMS and handles reCAPTCHA. Because Google sends from its own sender IDs, there is no Indian DLT registration to do. The server checks each Firebase ID token against Google's public keys, so no service-account file is required.

1. Create a project at console.firebase.google.com. Phone sign-in needs the **Blaze** (pay-as-you-go) plan. Check the Firebase pricing page for current per-SMS rates in India.
2. Go to Authentication → Sign-in method and enable **Phone**, and also **Email/Password** (the first switch only; "Email link" stays off). Passwords are kept there (see *Passwords* below). Under Settings → SMS region policy, allow India.
3. Go to Authentication → Settings → Authorized domains and add **every address the site is served on**: the Render address (for example `rankround-spte.onrender.com`) and any custom domain. Firebase refuses phone sign-in from any other address.
4. Go to Project settings → Your apps, add a **Web app**, and copy its config.
5. Set these on the server and restart:
   ```
   AUTH_PROVIDER=firebase
   FIREBASE_API_KEY=...
   FIREBASE_AUTH_DOMAIN=...
   FIREBASE_PROJECT_ID=...
   FIREBASE_APP_ID=...
   ```

The sign-in screen switches to 6-digit codes automatically. Only `apiKey`, `authDomain`, `projectId` and `appId` from the Firebase config are used; nothing needs to be installed (`npm install firebase` and `firebase-admin` are not needed), because the browser loads the Firebase SDK from Google's CDN and the server verifies tokens itself. Moving to another Firebase project later means changing only these four values: accounts are keyed by mobile number, so nobody loses their account.

Testing on your own machine:
- Firebase often rejects the reCAPTCHA check on `localhost` with `invalid-app-credential`. Open the site at `http://127.0.0.1:3000` instead, and add `127.0.0.1` to Authorized domains.
- To test without paying for SMS, add a number under Authentication → Sign-in method → Phone → Phone numbers for testing. It must be an Indian number (for example `+91 9999999999` with code `123456`), because the site accepts Indian mobiles only.

If sign-up shows *"We couldn't send your code just now (captcha-check-failed)"*, the site's address is almost always missing from Authorized domains. The admin console checks this itself: when Firebase doesn't list the address you're on, a red banner names it. Students are never stuck meanwhile: their sign-up details are kept under **Leads → Didn't verify**, and they're offered the counsellor's WhatsApp.

To use another SMS provider later (MSG91, Twilio Verify and so on), replace the body of `requestOtp` in `server/auth.js` so it sends the code. Nothing else changes.

## Email codes

Candidates can get their one-time code by email instead of SMS. In mock mode this works with code 1234. For real emails the server uses [Brevo](https://www.brevo.com) (free tier: 300 emails a day):

1. Create a Brevo account and verify a sender address (Senders & IPs → Senders).
2. Create an API key (SMTP & API → API keys).
3. Set these on the server and restart:
   ```
   BREVO_API_KEY=...
   EMAIL_FROM=no-reply@your-domain.in
   ```

Without these, and with `AUTH_PROVIDER=firebase`, the sign-up form offers mobile only.

## Sign-up and states

The home page opens with the sign-up form, with a large "Start here" arrow pointing to it from the headline on wide screens (on narrower screens the form comes first). Every candidate gives their name, a mobile number or email, a password, their NEET-PG rank (All India Rank) and their state. The rank is pre-filled into the All India Quota predictor.

The **state CMR** (the rank on the state merit list) is a different number and is not asked at sign-up. Where we hold the state's merit list (Odisha), "Find my CMR" on the predictor, the merit list and the seat matrix looks the candidate up by their NEET-PG rank, or by name, and saves the CMR (and the stream: direct or in-service) to their profile with one click. Elsewhere the candidate types it from the state merit list and saves it. Accounts from before this split had typed their NEET-PG rank into the old "NEET-PG CMR" field; those values moved to the NEET-PG rank, and the state CMR starts empty. The state decides which state counselling data they see: a candidate who chose Karnataka sees only state datasets tagged Karnataka, and gets a "coming soon" page until one is published. All India Quota datasets (tagged "All India", or with a state for older per-state files) are open to every candidate; other states' counselling data stays locked (planned as a premium service). Candidates can change their name, NEET-PG rank, state or state CMR from the account menu (Edit profile).

Accounts created before sign-up asked for a rank and state are asked to complete their profile the next time they open the predictor.

## Passwords

- **Sign up:** details and a password, then a one-time code to the mobile proves the number. The password is saved once the code is right.
- **Sign in:** mobile number and password. No code. Or **sign in with a one-time code** instead (mobile number only).
- **Forgot password:** mobile number and a new password, then a one-time code. Accounts made before passwords existed use this to set one.
- **Keep me logged in** (ticked by default, and remembered on the device): signed in for 30 days. Unticked, the sign-in ends when the browser closes (and after 12 hours at most).

Where passwords live: the free Render plan wipes the server's database on every restart, so passwords for mobile accounts are kept on the student's **Firebase** account, which never resets. Firebase holds passwords against an email address, so each account uses one made from its verified number (`919876543210@phone.rankround.com`); students never see it, and no mail is sent to it. The student's name, NEET-PG rank, state CMR and state are kept on the Firebase account too (display name and profile link), so a returning student's profile comes back after a restart. Email accounts, and every account in local test mode, keep a scrypt hash in the server's database instead.

If Email/Password isn't switched on in Firebase, sign-up and "Forgot password" still sign the student in with their code and say the password couldn't be saved; sign-in with a password sends a one-time code instead and signs the student in with that, keeping the password they typed for when it can be saved.

## Main tabs and the counselling roadmap

The top bar has three tabs for everyone, signed in or not: **Intelligent prediction** (`/predict`), **Counselling guide** (`/counselling`) and **Method**. On a phone they sit at the bottom of the screen. The cut-off table and the shortlist are views inside Intelligent prediction (Predictions · Cut-off table · Shortlist, just under the top bar).

The predictions page opens with the NEET-PG counselling roadmap: the five stages with the current one marked, what happens in it, a link to the student's state guide and the MCC guide, the next dates from their state guide, and a button that downloads all the stages as calendar reminders. Students can hide it; the choice is remembered on their device. The stages come from `"roadmap"` in `guides/guides.json`:

```jsonc
"roadmap": {
  "title": "NEET-PG 2026 counselling roadmap",
  "source": "Where the dates come from",
  "stages": [
    { "name": "Registration", "from": "2026-10-12T00:00:00+05:30", "to": "2026-10-22T10:00:00+05:30",
      "detail": "One or two sentences on what happens in this stage.",
      "events": [{ "what": "Choice locking closes", "when": "22 Oct, 10 am" }] }
  ]
}
```

Stages must be in date order; the stage whose dates include today is shown as the current one.

## Counselling guides

`/counselling` lists every guide with its key dates (open, closing soon, closed), a "closing in the next 3 days" strip and a state search. A signed-in student sees their own state first, and the predictor and cut-off pages link to their state's guide (and to the MCC guide for the All India Quota).

Each guide is a stand-alone HTML file in `guides/`, kept exactly as the client sent it, and served at `/counselling/<slug>`. As it is served, the page gets:

- RankRound's top bar (with the three main tabs), a guide bar (back to all guides, the other guides for the same state, the notice date, the official site) and footer;
- RankRound's fonts and background, card, text and border colours, and the site's light/dark switch. Each guide keeps its own accent and status colours, which often carry meaning;
- page tracking, so guide visits show under Pages in the admin overview;
- the guide's own section links (Key dates, Eligibility…) mark the section being read.

No iframes are involved, so each guide scrolls, searches and jumps between sections the way its author built it.

**To update a guide**, replace its file in `guides/` with the new version. **To add one**, put the file in `guides/` and add an entry to `guides/guides.json`:

```jsonc
{
  "slug": "punjab",                       // the address: /counselling/punjab
  "file": "punjab.html",
  "region": "Punjab",                     // a state name from server/states.js, or "All India"
  "title": "Punjab PG medical counselling 2026",
  "label": "State counselling guide",     // link text; tells guides for the same state apart
  "authority": "BFUHS · State quota",
  "summary": "One line about what the guide covers.",
  "asOf": "2026-10-20",                   // date of the notice it is based on
  "official": "https://bfuhs.ggsmch.org/",
  "dates": [
    { "what": "Online application", "when": "21 Oct, 10 am – 28 Oct, 5 pm", "from": "2026-10-21T10:00:00+05:30", "to": "2026-10-28T17:00:00+05:30" },
    { "what": "Merit list", "when": "30 Oct", "on": "2026-10-30T00:00:00+05:30" },
    { "what": "Round 1", "when": "To be announced", "label": "Awaited" }
  ]
}
```

(The comments above are for explanation only; JSON files can't contain them.) A date step is a window (`from`/`to`; `from` is optional), a single day (`on`), or a fixed status (`label`: `Awaited`, `Published` or `Reference`). Times are Indian Standard Time. An optional `"links"` list (`{ "label", "href", "merit"? }`) adds official pages beside the website button on the roadmap's Registration step; a link with `"merit": true` (Bihar's rank card lookup) also shows on the Merit List step while there is no merit list. The server checks `guides.json` when it starts and refuses to run with a clear message if an entry is wrong, for example a misspelt state or a missing file.

Big files a guide links to (scanned notices, PDFs) belong in `guides/assets/` and are linked as `/counselling/assets/<file>`, rather than embedded in the page.

Guides may leave out the doctype and the `<html>`, `<head>` and `<body>` tags, or be a bare fragment; the frame adds what is missing where a browser would, plus a phone viewport and character set if the guide has none.

## Latest updates and official documents

`/counselling` opens with **Latest updates** (newest first; the student's state is highlighted) and every state card lists its **Official documents**. A guide page links to its state's documents. Both live in `guides/guides.json`:

```jsonc
"documents": [
  { "region": "Gujarat", "title": "Round 1 online choice filling: schedule", "file": "gujarat/round1-choice-filling-schedule.pdf",
    "date": "2026-10-27", "kind": "Schedule", "kb": 306 }      // the file is in guides/assets/
],
"updates": [
  { "region": "Gujarat", "date": "2026-10-28", "text": "Choice filling open until 31 Oct, 10 am.",
    "doc": "gujarat/round1-choice-filling-schedule.pdf" }      // or "link": "/predict"; otherwise it links the state's guide
]
```

The home page's top banner shows `"highlight"` when it is set (`{ "eyebrow", "text", "href", "go" }`, for the newest thing to see, such as the MCC Round 1 result), and otherwise a summary of the guides.

The searchable MCC Round 1 result and the Odisha merit list used to be guide pages of their own; they now live on the roadmap pages, behind sign-in (the old addresses redirect there).

## Counselling roadmap pages

Each state's counselling lives in one place. A link to a guide (`/counselling/odisha`) opens it on its roadmap page, in the Registration tab; `/counselling/<slug>?original` still shows the page exactly as the client wrote it. Seat and merit-list tools without sections (Kerala, Uttarakhand, …) open as they are. Odisha's provisional seat explorer and the All India DNB, deemed and central-quota explorers have been replaced by the seat matrices on the roadmap pages, and their old addresses redirect there.

`/roadmap/<region>` is one page per region (`all-india`, `odisha`, `tamil-nadu`, …; `/roadmap` opens the candidate's own state), all in the same layout:

- **Important dates** down the side: the region's guide dates in date order, each with its status; closed ones fold away behind "View all dates".
- **The six stages** (Registration, Merit List, Round 1, Round 2, Round 3, Stray Vacancy), each Completed, Current stage or Upcoming, from `"progress"` in `guides/guides.json`. The stepper is also the menu: each step opens that stage (`/roadmap/odisha/merit-list`, `/roadmap/odisha/round-1/allotment`), and the stage shown is highlighted.
- **Registration**: the region's guides section by section. Every guide is split at its `<h2>` headings (`server/sections.js`) and each section is cleaned down to plain content (paragraphs, lists, tables, emphasis, links out) so all guides read in RankRound's own type. "At a glance" shows a card per section; the original page stays one click away.
- **Merit List** and each **round** (choice filling with the seat matrix, allotment, joining): a filterable table with the programme tabs (MD/MS, DNB, diploma), filters, search and an Excel (CSV) download, or "available soon" with the official PDFs. Each dropdown offers only what the other filters leave.
- **Predictions on the seat matrix**: for a candidate's own state, each seat of this year's matrix is graded for their state CMR against last year's closing rank for the same college, course, stream and category (or, where that category had no seat, the same seat's unreserved closing rank, a stricter yardstick), with "Only seats in reach, best chances first".

Guides, stages and dates are public. The data needs an account: All India data for every candidate, a state's data for candidates registered for that state; a candidate from another state sees a locked card (the server refuses with 403). For the client's own review, every state's data opens for the admin (signed in at `/admin`, in the same browser; the admin console links to it) and for the mobile accounts listed in `FULL_ACCESS_PHONES`; the roadmap then says "Review access".

```jsonc
"progress": { "Odisha": { "stage": "Round 1", "note": "Choice locking 1–3 Nov…", "asOf": "2026-11-01" } },
"data": [
  // kind: merit | seats | allotment; seats and allotments name their round; the file is in server/region-data/
  { "id": "seat-matrix-round-1", "region": "Odisha", "kind": "seats", "round": "Round 1", "title": "Revised provisional seat matrix (MD/MS)",
    "date": "2026-10-31", "doc": "odisha/round1-revised-seat-matrix.pdf", "file": "odisha/seat-matrix-round1.json" }
]
```

The data files are JSON in `server/region-data/` (not served as static files):

- **merit**: `{ "lists": [{ "label", "programme", "type", "rejected"?, "rows": [{ "name", "roll", "app", "cat", "sub", "score", "weight", "wpct", "total", "air", "ranks": { "UR": 1, … }, "rl", "note", "tags", "reason" }] }] }`. `ranks.UR` is the state rank (the CMR); `rl` is the rank as printed when it isn't a plain number (Tamil Nadu's addenda insert ranks such as "1980A"); `note` is the candidate type; `tags` are eligibility notes (CMC 20%, minority, NRI, PwD …). A list of candidates turned away is `"type": "Rejected"` or has `"rejected": true`, with a `reason` per row. Fields a state doesn't publish are left out. When a list has no NEET-PG ranks, give its `data` entry `"byName": true` and "Find my CMR" searches by name. A list without names (Kerala publishes application numbers only) shows a Candidate column and is searched by application or roll number. `"scoreOutOf"` (default 800) heads the score column.
- **seats**: `{ "rows": [{ "college", "type", "course", "programme", "stream", "quota", "category", "seats", "fee"? }] }`. `fee` (rupees, as the state publishes it) adds a Fee column.
- **allotment**: MCC's compact form, `{ "format": "mcc", "inst", "full", "state", "quota", "course", "cat", "cand", "type", "status"?, "move"?, "rows": [[rank, inst, state, quota, course, cat, cand, type, status?, move?]] }` (`status`, from Round 2 on: Fresh allotment, Freeze or Float; `move`, for a Float: Upgraded or Retained); or a state's, `{ "format": "state", "rankLabel": "UP merit rank", "rows": [{ "rank", "air", "list", "college", "type", "course", "programme", "quota", "category", "cand", "note", "pref", "prefs", "fee" }] }` (`rank` is the place on the state merit list, `rl` the rank as printed when it isn't a plain number; `cand` the candidate's own category; `pref` / `prefs` the choice allotted and the number of choices filled; `fee` the course fee printed against the seat, which adds a Course fee column). An optional `"vacant": [{ "college", "type", "course", "programme", "quota", "category", "stream", "seats" }]` lists the seats left vacant after the round, shown folded under the allotment.

The All India Round 1 seat matrix combines the client's three MCC files: 9,201 DNB seats at NBEMS hospitals (diploma flagged), 7,537 deemed university seats and 707 central-university internal quota seats (17,445 in all; the 50% All India Quota seats at government colleges are not in them).

Built so far: Odisha's provisional merit list (28 Oct; 1,216 direct, 312 in-service, 185 PMN diploma and 34 rejected, extracted from the PDF's tables and checked row by row), Odisha's revised Round 1 seat matrix (31 Oct, No. 65; every cell checked against the printed category split and totals: 193 + 39 management direct, 193 + 38 management in-service) and the MCC Round 1 result (28,584 allotments).

From the client's 3 Nov folder, each checked against the totals printed in the source:

- **Chhattisgarh**: provisional merit list (30 Oct; 874), the Round 1 seat roster from the application notice (21 Oct; GMC Rajnandgaon revised 22 Oct): 453 state quota and NRI seats, private colleges split into institutional and open seats, and the Round 1 allotment (31 Oct; 278, each matched to the merit list and no seat over-allotted).
- **Tamil Nadu**: Government quota (7,969), Management quota (3,644) and DNB/2-year diploma (71) rank lists with every addendum applied, and the CMC 20%/50%, minority, NRI and PwD eligibility lists as tags (a later list wins over the 26 Oct not-eligible lists); the Round 1 seat matrix (tentative vacancy of 31 Oct: 1,824 government quota and 512 management seats, every row checked against its GQ, MQ and overall totals; CMC 50% = 127 as in the summary), the 62 PwD seats and 32 DNB/diploma seats; and the PwD allotment (12). Tamil Nadu prints no NEET-PG ranks; the service incentive is a percentage of the NEET mark, which reproduces the mark on the MQ list for every candidate on both.
- **Uttar Pradesh**: state merit lists (26 Oct; 6,084 MD/MS and diploma, 96 DNB), the seat matrix (approved 23–24 Oct; 1,095 government and 2,866 private MD/MS and diploma seats, 164 DNB and diploma; read without the red watermark, whose digits otherwise leak into cells) and the Round 1 allotment (2 Nov, from the Excel files; 2,904, ranks matched to the merit lists by roll number). "BS" and "SS" seats are OBC and SC in-service seats (every holder is an in-service candidate).
- **Uttarakhand**: the updated merit list (1,021) and NRI merit list (13), the seat matrix (304 state quota seats by roster, 168 all-India open and 16 NRI seats in private colleges) and the complete allotment broadsheet (3 Nov; 315 allotted, with the choice allotted and the number filled).

From the client's 4 Nov folder:

- **Odisha**: the Round 1 common allotment (4 Nov): 197 direct and 164 in-service MD/MS candidates and 13 in-service DNB, each matched to the merit list by application number, and the 107 seats left vacant. Allotted plus vacant equals the revised MD/MS seat matrix (463) in every college, course, stream and quota. The allotment prints the CMR of the revised merit list of 30 Oct, which differs from the 28 Oct list we hold for 138 candidates; one is printed "A116".
- **Kerala**: the state merit list (29 Oct; 5,665, plus the 20 on the second list who did not qualify) with each candidate's place on the 15 category-wise lists (every category rank checked against the candidate's NEET rank), the seat matrix (1,173: 442 state quota seats in government colleges and RCC, 469 + 28 merit seats in self-financing colleges, 211 + 23 minority and NRI seats, matching the printed totals) and the first phase allotment (2 Nov; 1,082, each matched to the merit list, no seat over-allotted). In-service quota seats are not in the category-wise matrix (the service quota sheet is published as a document).
- **Maharashtra**: the final provisional state merit list (2 Nov; 7,242, with category merit numbers, NRI numbers, OMS candidates and in-service marks) and the in-service list for the 20% quota (65, score with incentive marks); the CAP Round 1 seat matrix (2 Nov; 1,581 government MD/MS seats in 31 colleges, as in the summary, including PwD and orphan seats and 316 in-service seats; 14 diploma seats; 1,164 private and minority college seats: state quota by category, management, NRI and institutional all-India seats; the 20 unaided colleges add up to the printed 891).
- **Karnataka**: the KEA Round 1 provisional seat matrix (30 Oct; 4,724 PG medical seats, Kalyana Karnataka seats shown separately, 44 DNB and 30 DNB diploma in-service seats, 94 St John's seats; every grand total matches), with KEA's provisional fee for the seat's quota beside each seat.

From the client's 5 Nov folder:

- **Maharashtra**: the CAP Round 1 provisional selection list (5 Nov; 6,885 candidates listed, 2,112 allotted: state quota by category, in-service, PwD, orphan and earmarked seats, minority, management (institute quota), institutional all-India and NRI seats). College and subject codes are matched to the seat matrix's names; no college and course is allotted more seats than the seat matrix has.
- **Karnataka**: the KEA provisional Round 1 allotment (5 Nov; 3,272 MD/MS, with the course fee printed against each). KEA's SC codes S1–S4 are SCA, SCB, SCC and SCC (20%): the only order in which no seat is over-allotted. 94 fees differ from the 30 Oct fee structure (KEA's later fee orders for 11 colleges, such as Basaveshwara and Sri Madhusudan Sai); the allotment shows them as printed. The seat matrix's course names that came out of the PDF broken ("Hospital Administrati on") are tidied, and its three diplomas filed under Diploma.
- **Kerala**: the 15 post-MBBS DNB and 2 diploma seats for in-service candidates (DME, DHS and IMS service quotas) from the prospectus approved on 19 Oct, added to the seat matrix (1,190).
- **Madhya Pradesh**: the revised merit list (27 Oct, after the High Court order of 26 Oct; 4,777, ranks 1 to 4,777 without a gap), the Round 1 seat charts (23 Oct; 728 government seats for direct and 30% in-service candidates with PwD seats, matching the printed grand totals of all four charts; 1,413 private seats, institutional, non-institutional, in-service and NRI, matching each college's printed total; 2 DNB and 26 diploma seats in district hospitals) and the Round 1 allotment (29 Oct; 1,110 of 3,972 candidates, none over the seat charts). Admission is withheld by the High Court's interim order of 2 Nov.
- **Tamil Nadu**: the Round 1 allotment (5 Nov): Government quota 1,409, Management quota 468 (CMC 50%, minority, NRI and management seats) and DNB / diploma 11, each matched to the rank lists by application number (one addendum candidate, 898A, is printed with rank 0), with the PwD allotment of 30 Oct. The Government quota list does not print the seat's community. Four colleges the seat matrix spelt two ways are merged.

From the client's 6 Nov folder (with its subfolders):

- **Gujarat**: the provisional merit lists (27 Oct; general 6,095 with category and university merit numbers, ranks 1 to 5,970 without a gap plus 125 fractional PwD ranks such as 256.5; in-service OPEN, SEBC and SC lists; NRI 39; PwD 13), the Round 1 tentative vacant seats (27 Oct; 2,675 by quota and category, matching the printed summary by quota and programme) with the 13 in-service NBEMS DNB seats from the scanned sheet, and the Round 1 merit-wise allotment (31 Oct; 2,329, read by word position as the PDFs have no ruling lines). College codes come from the institute-wise list, and names, quotas ("Government (GQ)") and categories (OPEN, SEBC, EWS, SC, ST) follow the 2025 data built into the site, so 97% of the 2026 seats are graded against a 2025 closing rank (an unreserved seat falls back to Gujarat's OPEN seat).
- **Rajasthan**: the revised provisional merit list (28 Oct; 3,165), the Round 1 seat matrix (990 state quota seats in government, RUHS-CMS and society colleges and 1,444 private seats, matching both printed totals; 139 post-MBBS diploma and DNB seats for in-service candidates; not split by category) and the Round 1 allotment (2 Nov; 1,366, every candidate at the same rank as on the merit list).
- **Himachal Pradesh**: the prospectus only (seat distribution and merit list still to come).

From the client's 23 Nov folder (each checked against the printed totals):

- **Bihar**: the revised Round 1 seat matrix (1,148: 386 state quota MD/MS seats in government colleges by category with women's seats, 5 + 5 diploma open and remote-area seats, 41 post-MBBS DNB and 63 NBEMS diploma seats for in-service doctors, 648 private seats split into state, Muslim or Sikh minority and NRI) and the Round 1 allotment (6 Nov; 765, every seat inside the matrix), which also gives Bihar its 2026 Round 1 cut-offs. RCG is the 3% for reserved-category girls and DQ the 5% disabled quota. The rank card page only looks up one candidate, so Bihar has no merit list here; it is linked instead.
- **Chhattisgarh** Round 2: the provisional merit list (793, no names printed), the clear vacancy (460) and the provisional allotment (22 Nov; 175 fresh, 40 upgraded with the Round 1 seat they leave, 84 who keep their Round 1 seat, filled in from the Round 1 allotment by AIR).
- **Jharkhand** Round 2: the final state merit list (20 Nov; 346) and the vacant seat matrix (66 state quota and 2 in-service DNB seats of 155).
- **West Bengal** Round 2: the seat matrix (1,026) and the list of 2,282 candidates eligible for choice filling. That PDF's text layer is scrambled, so it is read by OCR (`ocr_grid.py`); ranks rise without a break and the serial numbers match, and names are left out.
- **Tamil Nadu**: the Round 2 virtual vacancy (731 seats that may fall vacant).

From the client's 25 and 27 Nov folders:

- **Odisha** Round 2: the revised merit list after new registration (23 Nov; 1,279 direct, 324 in-service, 126 DNB, 190 diploma). The PDF is page images, so it is read by OCR (`ocr_grid.py`). CMR runs 1..N in every list; candidates also on the Round 1 list are matched by NEET roll, and their AIR, score, application number and name come from that text PDF (OCR misread 10 AIRs and 29 scores, which those replace). The 76 new registrants keep their OCR'd AIR, checked to rise with their rank, and get no name.
- The Round 2 seats (431): 272 vacant after Round 1 (virtual vacancies, printed 0, are left out), and the 159 newly added seats, typed in from a scanned matrix and checked against all its row and column totals.
- The final Round 1 admissions (24 Nov; 209), and the Round 2 allotment (27 Nov; 361: 264 fresh, 97 upgraded). It is linked to the Round 2 list by CMR (DNB seats use the in-service CMR); 350 also match by application number and the 11 new registrants by name.

From the client's 29 Nov folder, Round 2 allotments checked against each state's Round 1 allotment:

- **Bihar** (28 Nov; 578): 187 fresh, 127 upgraded, 264 keep their Round 1 seat. Every kept seat is the Round 1 seat, and every upgrade has one to leave. The Round 2 vacant seats are 647, matching the printed total.
- **Jharkhand** (26 Nov; 57): 44 fresh, 13 moved up. Every CML rank matches the Round 2 merit list.
- **West Bengal** (26 Nov; 982): 392 fresh, 174 upgraded, 416 keeping their Round 1 seat, every one equal to it. Courses are matched to the Round 2 matrix's codes; four held only from Round 1 use Round 1's.
- **Punjab** (27 Nov, revised; 350): Round 2 took fresh registrations, so its merit numbers are new. Candidates are linked to the Round 1 list by registration id, and their roll numbers all match. "Allotted" is the Round 2 seat and "Shifted" the seat left behind; that seat is the Round 1 seat for 105 of the 111 movers. The PDF breaks words anywhere, so courses are matched by their letters against the vacancy list's names.

**Telangana** (29 Nov), from the KNRUHS admission notifications (the client sent only the site's link). KNRUHS runs two quotas in "phases" (shown as rounds), all ranked by NEET AIR:

- Government (competent authority) quota: final merit list (3,611, plus 9 added by court order), the Phase 1 seat matrix (1,908; it matches each file's own per-course "net group" totals), the Phase 1 allotment (1,350), the Phase 2 vacancies (761) and the Phase 2 allotment (1,518: 1,038 kept, 243 upgraded, 237 fresh). The 69 who left are the official not-reported list.
- Management quota: final merit list (1,612), seat matrix (977), Phase 1 allotment (461), Phase 2 vacancies (742) and revised Phase 2 allotment (513: 295 kept, 78 upgraded, 140 fresh; the 88 who left match the not-reported list).
- Phase 2 rows are linked to Phase 1 by NEET roll number. Allotment files keep neither names nor roll numbers.

**Haryana** (29 Nov, the client's 27.11 folder; dmer.haryana.gov.in refuses connections and the counselling portal is a login app):

- Round 1 seat matrix: 757, matching the printed total and every row's total.
- Round 1 allotment: 544. Two rows print only "College", the end of the name; they are Maharaja Agrasen Medical College, the only college whose name ends that way, and its seats confirm it.
- Round 2 vacant seats: 509.
- Round 2 allotment: 306 seats that changed hands, 276 fresh and 30 upgraded. It lists only changes, and every upgrade's printed Round 1 seat matches the Round 1 list. Where Round 2 allotted more than the vacancy list shows (22 groups), each is a seat freed during the round itself.
- Category codes: IS = in-service (HCMS), IP = institutional preference, ESM FF = ex-servicemen and freedom fighters, SC = other SC (OSC), SCD = deprived SC. There is a guide, `guides/haryana.html`. No merit list is published.

**1 Dec: the client's 30.11 folder and the backlog of the 25.11 and 28.11 folders.** Each list is checked against its printed totals and against Round 1. Scripts are in the scratchpad (`dec1/`).

- **All India Round 3 seat matrix:** clear vacancies (10,382), newly added seats (11; 2 of them not in the clear list) and virtual vacancies (21,095), each seat marked by `source`. The guide and dates follow MCC's 16 Nov schedule and the Round 3 registration extension.
- **Tamil Nadu Round 2 (24 Nov, 2,045):** the "allotted from" seat is checked against Round 1. New government colleges are read from the course and college text.
- **Karnataka Round 2 (3,532):** the Round 1 builder is reused; added colleges are named from KEA's fee list of 21 Nov.
- **Maharashtra:** CAP Round 2 selection list (1,995), whose remarks (No Change / Ret. / No Pref) mean the Round 1 seat was kept, and the Round 2 seat matrix (1,880, as printed; the orphan cell reads "1OP").
- **Rajasthan Round 2 (1,414):** state merit ranks moved between rounds, so candidates are matched on the All India rank.
- **Gujarat Round 2 (2,490):** "Adm Round" 01 means the Round 1 seat was kept. The 75 Round 1 cancellations are marked in the Round 1 list, so the rank trail shows them.
- **Kerala second phase (1,093):** in-service quota codes HQ, MQ and IQ were added.
- **Andhra Phase II (2,429):** the allotment codes are split on " - ", with an optional PH or MRC tag.
- **Himachal Round 2:** merit list (826) and allocation (164). Candidates are linked to Round 1 by application number.
- **Uttarakhand Round 2:** merit list (956), NRI list, and the broadsheet (280), whose official remark decides each move.
- **MP Round 2 schedule:** a scan, read by eye.
- **Karnataka in-service lists:** Kannada scans, kept as documents.
- **Guides:** Tamil Nadu, Maharashtra, Kerala, Himachal, MP and Uttarakhand each got a "Where … stands" section in place of the closed application deadline.

**4 Dec: the client's 03.12 folder.**

- **Bihar:** BCECEB withdrew its Round 2 result of 28 Nov for a technical error and republished it on 30 Nov (580). The site now uses the revised result (`REV_PGMAC26_ALT_R2.pdf`, from bceceboard.bihar.gov.in), whose allotted-category column moved after the branch. The old PDF stays listed, marked as withdrawn.
- **Odisha:** admitted list after Rounds 1 and 2 (335). All 220 Round 2 admissions match the Round 2 allotment.
- **Round 3 and Round 2 seat lists:** Haryana's Round 3 vacancies (307; the reader repairs course cells cut in print), Rajasthan's Round 3 matrix (1,591, matching the printed totals) and MP's Round 2 vacancies (1,931; every row adds up to its printed remaining seats).
- **Puducherry (new):** the applicants list (1,250), the Round 1 allotment (278) and the admitted lists (111). These are read from the page text, because the table reader drops every other row.
- **Schedules and notices:** Round 3 or mop-up schedules for Andhra, Himachal, Jharkhand, Rajasthan and Uttarakhand, Telangana's free-exit extension and Karnataka's cancellation penalties, in the dates, guides and news.

Allotment analysis keeps separately numbered merit lists apart: a Direct / In-service tab (Odisha numbers its in-service list from 1) and, for UP, an MD/MS / DNB merit list tab. `streamOf()` in `public/js/app.js` decides which a row belongs to.

A state with documents but no guide yet (Punjab) still gets a card. The server refuses to start if a document's file is missing or an update points to a document that isn't listed.

## Seat matrix of India (`/seats`)

A section of its own in the top bar ("Seat matrix"), for signed-in candidates: every PG broad speciality seat NMC has approved (MD, MS and diploma; the 6 Nov 2026 matrix, 68,305 seats in 738 institutions across 33 states and UTs). Filters (programme, state/UT, Government/Private/Deemed, course, search) drive the totals, a split of seats by college type, a chart of seats by state (stacked by college type; within one state it lists the institutions; clicking a state filters to it), a chart of the courses with the most seats, and the table with an Excel (CSV) download. Charts have hover and keyboard tooltips; the three college-type colours are a validated palette with light and dark steps (`--sm-1` to `--sm-3`).

The data is `server/region-data/all-india/nmc-seat-matrix-2026.json` (colleges, courses and `[college, course, seats, diploma]` rows), built from NMC's PDF; old state spellings (Orissa, Pondicherry, Chhatisgarh …) are merged into the site's names. When NMC republishes the matrix, rebuild the file and update the date in it.

`/healthz` answers `ok` without touching the database or analytics, for an uptime monitor. rankround.com runs on a paid Render instance (Starter, Singapore) with a persistent disk at `/var/data`, which doesn't sleep, so no keep-awake ping is needed. On Render's free plan the site sleeps after 15 idle minutes and its database starts empty after each restart; there, a monitor opening `/healthz` every 10 minutes keeps it awake.

## Coverage map (home page)

The home page has a map of India with every state and union territory. States with a counselling guide are marked, and states that also have predictor data are marked more strongly. Hovering over a state (or tapping it on a phone, or focusing it with the keyboard) shows its name and the PG seats we hold figures for, broken down by source. Clicking a marked state opens its counselling roadmap.

The seat figures come from `"seats"` in `guides/guides.json`:

```jsonc
"seats": {
  "kinds": { "mdms": "MD/MS (state guide)", "dnb": "DNB (Round 1 matrix)", "deemed": "Deemed universities", "central": "Central institutes" },
  "states": {
    "Bihar": { "mdms": 1034, "dnb": 177, "note": "386 government (state quota) + 648 private" }
  }
}
```

Each number is taken from a guide: the MD/MS total a state guide prints, and each state's seats in the DNB, deemed university and central institute seat matrices. When a guide or matrix is updated, update the matching numbers here. A state appears marked on the map as soon as it has a guide; no map change is needed.

The boundaries in `public/data/india-map.json` are built from [DataMeet's India state boundaries](https://github.com/datameet/maps) (CC BY 4.0), which follow the Survey of India outline. The credit is shown under the map.

## Adding data without a developer

Go to Admin → Datasets → **Upload data**. CSV and Excel files are accepted, and a template can be downloaded from the upload dialog. There are two file layouts:

- **Cut-off summary:** one row per college × speciality × category, with opening and closing ranks.
- **Allotment list:** one row per admitted candidate, straight from the counselling result. The server groups these into seats and works out the opening rank, closing rank, seat count and rounds.

Each upload is validated, and you see a preview before anything is saved. Messy headers ("Institute", "State Merit Rank", "Quota", …) and stream spellings ("in service", "IS") are recognised automatically.

Every dataset is tagged with a state when it is uploaded. A published dataset is shown to candidates who chose that state, newest year first. The state can be changed later under the dataset's details. Individual rows can be corrected in the row editor.

State counselling lists don't say who runs a college, so the predictor's **Govt / private** filter for them comes from a list of the private colleges in the built-in data (`PRIVATE_COLLEGE` in `public/js/app.js`; add new private colleges there). When a saved filter doesn't exist in another dataset (a branch spelled differently in 2025 and 2026), it is cleared rather than leaving an empty table.

State cut-off files can carry an optional **Quota** column (for example Government, University, Management, NRI, In-service, as in Gujarat). It becomes a filter in the predictor. If a state publishes only the last admitted rank, put the same number in CMR opening and closing and leave **Seats** blank: the site then shows "last admitted" and "not published" rather than inventing a range, and grades a rank by how far inside that closing rank it is (see Method).

All India files can carry the same optional **Quota** column (MCC's All India, Self-Financed Merit Seat, DNB Quota, NRI, university quotas…); it becomes a filter too.

**MCC 2026 Round 1** is built in: `server/seed/mcc-aiq-2026-r1.json` holds MCC's Round 1 result (MD/MS, DNB and NBEMS diploma; 28,584 allotments) rolled up by college, course, category and quota, as one national All India dataset with each seat's college state (a filter on the predictor). Institute names are shortened from MCC's "name, address" text; the college type comes from the quota, and for DNB hospitals is inferred from the name. **Round 2** (result of 20 Nov) is `server/seed/mcc-aiq-2026-r2.json` in the same form: the 29,292 Round 2 allotments (fresh allotments, upgrades and retained Round 1 seats), as its own dataset. The roadmap file `server/region-data/all-india/allotment-round2.json` holds the 31,082 seats held after Round 2 in the client's three categories: Fresh allotment (11,057), Freeze (1,790 Round 1 seats kept by candidates who reported and did not opt for an upgrade) and Float (18,235 who opted for one: 9,650 upgraded, 8,585 kept their seat). Round 3 goes in the same way.

**Rank trail** (`/journey`, formerly the rank journey and the rank track) joins every allotment list on the NEET-PG All India Rank, and adds the state merit lists each rank is on: a rank on a state's merit list is eligible for its counselling, as every rank is for All India. Lists without an AIR (Tamil Nadu's) and lists of rejected candidates are left out; only ranks and state names are sent, never names.

**Allotment analysis** (`/analysis`) reads the roadmap allotment files (MCC and every state) and rolls each list up by college and course, course, or college, with the first and last rank allotted in each row and for the whole selection; for a state list that also prints NEET AIR it can rank by either. It is the one place for allotment lists: the roadmap's Allotment step opens it on that list, and "Each seat" shows the full list with rank search. First ranks are shown in green, last ranks in red, and there is an Institution filter.

**Stipend & bond** (`/bonds`) has an India map shaded by bond penalty, bond period or year-1 stipend; clicking a state shows its row. **Seat matrix** (`/seats`) opens with a 100-seat waffle by college type and fact tiles that follow the filters. **Method & sources** is a tab under Prediction, not in the main nav.

The built-in files in `server/seed/` load once into each database, so Render's free tier, which starts with an empty database after every restart, always has them. Datasets uploaded through the admin console don't survive such a restart: use a persistent disk (see Deploying), or ask for the file to be added to `server/seed/`.

## Analytics

All analytics are first-party; there are no third-party scripts. The browser posts small events to `/api/events`. Bots are filtered out, and days are bucketed in IST.

The dashboard shows:
- visitors and page views
- sign-ups and the sign-in funnel
- predictions run, and which ranks were searched
- speciality and college interest
- traffic sources, devices and pages

**Leads** lists everyone who verified a mobile or email, with their state, NEET-PG rank, state CMR, last search, shortlist and activity timeline, and exports to CSV. The **Didn't verify** tab lists students who filled in the sign-up form and asked for a code but never got in, with what went wrong (code not entered, SMS limit reached, site address not authorised in Firebase, …), so a counsellor can still follow up. A student moves to Signed up as soon as they verify. The overview also shows sign-ups by state and by contact type (mobile or email).

## Deploying

- Set `NODE_ENV=production`. This enables `Secure` cookies, which need HTTPS.
- Set a long random `ADMIN_PASSWORD`.
- Set `AUTH_PROVIDER=firebase` before going live. The server logs a warning while mock mode is on in production.
- Point `DB_PATH` at a **persistent disk**. On Render, Railway or Fly, attach a volume, otherwise data is lost on redeploy. Back up that one file.
- Behind a reverse proxy, set `TRUST_PROXY=1` so rate limits see real client IPs.
- Add the site's address to Firebase's Authorized domains (see above). The admin console warns when it is missing.
- JavaScript and CSS are served with `Cache-Control: no-cache`, so every visitor gets the newly deployed version on their next page load. Unchanged files cost a quick 304.
