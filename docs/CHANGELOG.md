# PRSFlo — Changelog (developer-facing)

**Audience: whoever maintains this codebase next — including future Claude sessions and any developer Eli hands this to.** Staff-facing release notes live in `public/sop.html` → `VERSIONS`; they are deliberately non-technical and are NOT a substitute for this file.

## How this file differs from the other docs

Four docs, four questions. Keeping them separate is the point — a single document that tried to answer all four would answer none of them well.

| Doc | Answers | Organised by |
|---|---|---|
| `docs/ONBOARDING.md` | "I'm new — what is this, how do I run it, what will bite me?" | Read once, front to back |
| `CLAUDE.md` | "What are the rules I must not break?" | Topic (locked conventions, architecture rules) |
| `docs/CHANGELOG.md` (this file) | "What changed in version X, and what should I watch out for?" | **Version** |
| `docs/PROJECT_LOG.md` | "Why is it like this? What did we try and reject?" | **Session**, chronological |
| `docs/TODO.md` | "What's still owed?" | One standing list, dated lines |
| `docs/PRSFlow-Tech-Stack.md` | "Where does X live? What is Y for?" | Subsystem |
| `public/sop.html` → `VERSIONS` | "What changed for me, the person using it?" | Version, plain English |

**Convention:** newest first. Every entry records **migrations** (because those are run by hand and are the most common source of a broken deploy), **watch-outs** (the thing that will bite the next person), and **files touched** where it aids navigation. Detail lives here; narrative and rejected alternatives live in PROJECT_LOG.

---

## v1.70.1 — The phone ADD form only; existing phone work orders go back to the read-only top — Dec 30, 2026

**Why.** Three messages from Eli after v1.70.0. "can we reorder the top of the WO so it matches the desktop? thinking client name should be top. then its status, and then client section and then the rest. and lets remove invoice, po, food budget, rentals and session notes." Then, when Claude applied that to every phone work order: "ah i just meant to change the input form for adding not the phone WO all together." Then, when Claude kept v1.70.0's editable form on existing ones: "ah i guess i dont want to change anything other than this input form."

**What.** `components/calendar/WorkOrderPopup.tsx`.
- **`phoneAdd = officePhone && isDraft()`**: a booking being added from a phone and not saved yet. It is the ONLY case that gets the editable top on a phone.
- **Adding (phoneAdd):** the sheet's title is the client name, filling in as the client is picked ("New booking" until then), WO number on the small line. Order: session status → client panel → session type → booking notes. Hidden: Invoice # / PO #, food budget, Rentals, Session notes.
- **Every other phone work order: as before Dec 30.** The read-only Session Info card on top; the editable session top hidden. **This takes back the main change of v1.70.0**, which was live for about half an hour.
- **Kept from v1.70.0, for every phone work order:** the day card's status buttons on their own line (the spill), and the cover over the strip above the sheet.

**Migrations.** None.

**Watch-outs.**
- **The add form lasts until the first save.** `isDraft()` reads a ref (`savedOnceRef`); the layout flips to the read-only top on the render the save causes.
- **Hidden, not removed.** The pieces hidden while adding stay mounted (`display: none`), so the first save writes whatever they held (normally nothing).
- **`officePhone` still exists** but only feeds `phoneAdd` and a few style branches that cannot be reached unless adding. Do not read it as "the office sees the form on a phone".
- **To change a client or status on an existing booking from a phone is not possible again,** as before today. Only a computer, or the add.
- Runners are untouched. Blocks (Tour / Tech / Open Hours) keep their own top.

**Files.** `components/calendar/WorkOrderPopup.tsx` · `lib/testBatches.ts` · `public/sop.html`

---

## v1.70.0 — The office gets the full work order form on a phone; the status spill and the strip above the sheet — Dec 30, 2026

**Why.** Eli, with a phone screenshot of a booking just added from the phone (WO-1795): "the add to calendar function we created for phone. its not really useful. we need to be able to have the full create form i think. even tho we probably wont be doing this all from a phone, it should just mirror. also look at the WO layout there are some bugs that exist on all WOs on phone the status spills."

**What.** All in `components/calendar/WorkOrderPopup.tsx`.
- **`officePhone = isMobile && !runner`.** On a phone the office now sees the session top that desktop has: session status, session type, the client panel (with lead search), Invoice # / PO #, food budget, booking notes. It was mounted but `display: none` on every phone; the phone showed the runner's read-only Session Info card instead. That card is now runner-only. The two-column grid inside the top is one column on a phone; the booking-notes box is shorter there.
- **Day card header (card view):** Confirmed / Tentative / Cancelled and Review ✓ moved off the room's line onto their own line under it.
- **A 52px cover above the phone sheet** so the page underneath never shows through.

**Migrations.** None.

**Watch-outs.**
- **Why the add was "not useful":** v1.62.0 added + Add on the phone, but the form it opened had no client, no status and no session type to fill in. The add itself was fine.
- **The office lost the read-only summary card on a phone** (client, artist, engineer, date, time, studio, billing in one glance). Desktop never had it; "it should just mirror." Date, time and room are on the day cards; client is in the client panel. If owners who only look at the phone miss the glance view, it can come back above the form.
- **Nothing about saving changed.** The fields were always mounted, so validation, dirty tracking and the save payload are what they were.
- **The status spill was a no-wrap row of four things that cannot shrink** (room, Review ✓, the three-way status, Edit). On a 390px phone it was wider than the card; Cancelled ran off the edge and Edit was pushed out of view. Do not put the status back on that line.
- **The strip:** the sheet starts at `top: 52` to clear the phone bar (z 99999, above modals on purpose). With the page scrolled the bar is not at the top, so the strip showed page content. The cover is inside the sheet's layer, so the real bar still wins when present. When the bar is absent the strip is blank, not reclaimed.
- **Not seen on a phone.** The session top's narrow layout was built for a narrow desktop window, not 390px. Expect a second pass on spacing.
- **Still on the phone and not touched:** the Rentals table is wider than the screen and scrolls sideways (its fourth column is cut in Eli's screenshot).

**Files.** `components/calendar/WorkOrderPopup.tsx` · `lib/testBatches.ts` · `public/sop.html`

---

## v1.69.0 — Billing search finds a payment by its memo, card digits or amount — Dec 30, 2026

**Why.** Lori's note, passed on by Eli: "it could be helpful to search by Zelle number/card memo digits all from the payment memos or money amounts on app like in QB."

**What.**
- **`lib/billing.ts`**: the hub's `payment_rows` read now also takes `payment_type, memo, last_four`. `InvoiceRow.payments` carries them (search only; totals still come from `computeWoTotals`). `searchRows` also matches a payment's memo, last four or amount, and the invoice's own total. New `paymentHit` / `paymentHitLabel`.
- **`app/(main)/billing/page.tsx`**: a searched row that matched on a payment shows why, right after the client name: `Zelle $1,250.00 · memo 8842`.
- **`PaymentRow` type** now lists `memo` and `last_four`.

**Migrations.** None. Both columns and both boxes already existed.

**Watch-outs.**
- **The `PaymentRow` type was out of date** and left `memo` / `last_four` out. Claude read it, told Eli there was no memo field and proposed a new column; Eli: "we have ref memo box tho right?" He was right. The work order screen has its own local row type. Read the screen, not only the shared type.
- **Amount matching:** `$1,250`, `1250` and `1250.00` are one search. No cents typed = whole dollars (1250 finds 1250.00 and 1250.50). Cents typed = to the cent. A payment's amount is what was taken, card fee included, which is what a bank line shows.
- **A number also still matches WO, invoice and PO numbers,** so a short number returns a mixed list. The chip says which rows matched on a payment.
- **Only as good as what was typed.** Old payments with an empty memo are findable by amount only.
- **The hub loads every payment's memo now.** One more text column on a read that was already made; no new request.
- **Billing invoices paid by Mark paid have no payment rows,** so nothing here finds those by cheque number. Only COD and typed payments.

**Files.** `lib/billing.ts` · `app/(main)/billing/page.tsx` · `lib/supabase.ts` · `lib/testBatches.ts` · `public/sop.html`

---

## v1.68.0 — Hiring › Staff: add, remove, freeze, new PIN, from the app — Dec 30, 2026

**Why.** Elise left. Eli: "need to remove Elise from the app shes left the company. id like to be able to do this in the app. a list of active employees and the ability to remove access, terminate access etc. maybe there are some analytics we could have here?" Then: "build everything we need to add and remove, change pins, freeze etc. and would be good to see those analytics on this same page." Until now a login was made with `scripts/set-pins.mjs` in a terminal and removed by hand in SQL.

**What.**
- **`/hiring` has two tabs in the title for an owner: Hiring | Staff** (the Daily Ops pattern, `?tab=staff`). A manager sees the page exactly as before. The old page body is now `HiringCases`; the default export is the tab wrapper.
- **`components/hiring/StaffView.tsx`** (new): four tiles (Active logins, Frozen, Not opened in 7+ days, Memos unread; the last three filter the list), search, Staff / Former switch, + Add person, and one row per person with role, last opened, WOs submitted in 30 days, memos unread and a login tag (Active / Frozen / No PIN / Removed). A row opens the person: role, the facts, New PIN, Freeze / Unfreeze, Remove access, or Restore access for a former person. Every act asks once. A PIN is shown once in its own window.
- **`app/api/staff/route.ts`** (new): one POST, `{ action }` = list, add, new_pin, freeze, unfreeze, remove, restore, set_role. Owner only (`requireOwner`). Refuses acting on yourself (except your own New PIN) and refuses to remove, freeze or re-role the last owner.
- **`lib/server/staffAccess.ts`** (new): what each act does to `user_profiles`, `staff_pins` and the auth account; `loadStaff` builds the list and the numbers in one read.
- **`hooks/useUserProfile.ts`**: a removed or frozen person is signed out on the next page load.
- **`UserProfile.frozen_at`** added to the type.

**Migrations.** `20261230130000_staff_access.sql`, by hand, BEFORE the push. Read-back 1 / 2 / 0. Adds `user_profiles.frozen_at`; replaces `verify_staff_pin` (same return columns) so a removed or frozen person's PIN is refused; adds `set_staff_pin(profile, pin, password)`, service role only. **Without it:** the Staff tab fails to load (the list reads `frozen_at`), and nothing else changes.

**Watch-outs.**
- **`verify_staff_pin` never looked at `deleted_at` before this.** A soft-deleted profile with its `staff_pins` row left behind could still sign in. Kovan (Oct 29) and Elise (Dec 30, by SQL) had the row deleted, so neither was exposed; anyone soft-deleted another way was.
- **Remove = `deleted_at` + PIN row deleted + auth banned and its password scrambled. Freeze = `frozen_at` + auth banned, PIN row kept.** Restore always deals a new PIN; unfreeze gives the old one back.
- **A session open at the moment of removal lives until its token runs out (up to an hour).** The ban stops a new one; the hook closes the page on its next load. `get_my_role()` was NOT changed, so RLS still answers that token until it expires. Tightening it (`and deleted_at is null and frozen_at is null`) would close that hour; left alone because the live definition could not be read from here and a mistake in it locks everyone out.
- **PINs are hashed in Postgres** (`crypt(pin, gen_salt('bf', 8))`), not with bcryptjs: bcryptjs is a dev dependency and its `$2b$` hashes are the ones `crypt()` no-matched on Aug 20. `set_staff_pin` returns false when someone else holds the PIN and the route deals another.
- **WOs · 30 days matches `studio_time_rows.submitted_by_name` to the person's display name.** Rename someone and their earlier nights stop counting. Office "submitted for the runner" rows are not counted.
- **Display names are not editable here** on purpose: `lib/tasks.ts` matches on `Sam`, and the count above matches on names.
- **`scripts/set-pins.mjs` still works** and still hashes with bcryptjs (`$2a$` forced). Bare, it still rotates everyone.
- **Nothing records who removed or froze whom.** Only the dates on the profile.

**Files.** `app/(main)/hiring/page.tsx` · `components/hiring/StaffView.tsx` · `app/api/staff/route.ts` · `lib/server/staffAccess.ts` · `hooks/useUserProfile.ts` · `lib/supabase.ts` · `supabase/migrations/20261230130000_staff_access.sql` · `lib/testBatches.ts` · `public/sop.html`

---

## v1.67.0 — The people window on New campaign: see, search, add for this send or for good — Dec 30, 2026

**Why.** Eli, after starting the December nudge to 67 people: "id like to have a window pop up to scroll through and check emails as well as add them, with option to add to segment or just this one time." Rulings: added for good stays on the list from then on, the nudge included ("itll just stay on any segment, dec is no diff"); the window can add an address that is not a contact ("we can add new ones"). Mock `docs/design-refs/campaign-people-options.html`, option A ("A please").

**What.**
- **New table `contact_list_adds`** (migration `20261230120000_contact_list_adds.sql`): one row = one address on one list by hand. `list_key` is one of the nine list keys, or `contact` for a new address that is on no list by hand. Owner-only select / insert / delete; realtime.
- **`lib/contacts.ts`**: `buildContacts` takes `adds`. `Contact` gains `addedTo` (lists added to for good) and `handOnly` (known only because it was typed in). Each of `CONTACT_LISTS` now has `rule` (the worked-out rule) and `is` (`rule` OR added by hand). Everything that already called `is` (Contacts counts, `audienceOf`, the send route) picks the hand-adds up with no change. A typed name ranks below every other name source.
- **`lib/server/campaigns.ts` `loadContacts`** reads the same table, so the server's list still equals the page's.
- **`components/crm/CampaignPeopleWindow.tsx`** (new): one search box; On this send / Not on this send / New address; each row says why the person is on; Add asks This send only or On <list> for good (one button per picked list); Take off is this send only, except for someone on the list only by a for-good add, where it also offers Off <list> for good. Rendered on `<body>`.
- **`CampaignsView`**: the small "Add or take off one person" box and its chips are replaced by one button, See and edit the N people.
- **`app/(main)/texting/page.tsx`**: loads `contact_list_adds`, channel `texting-contact-list-adds`.
- **`/api/cron/nudge-reminder`** counts with the list's `is`, so for-good adds are in the reminder's number.

**Migrations.** `20261230120000_contact_list_adds.sql`, by hand, BEFORE the push. Read-back 1 / 3 / 1. **Without it every campaign send fails** (the server read of the new table throws) and the Contacts page shows a "Loading people added by hand failed" toast.

**Watch-outs.**
- **A new address is always saved**, even for "this send only" (as `contact`). From then on it is under Everyone and Never booked. The app has to know an address before the server will mail it.
- **A for-good add never beats a block.** Unsubscribed, bounced and spam-marked addresses stay off every send and cannot be added.
- **Taking a hand-only person off their last list keeps a `contact` row**, so the address does not vanish from Contacts.
- The window shows the first 400 of a long list; search narrows it.
- Not built: taking someone who is on a list BY RULE off it for good. Unsubscribe and the account itself are the tools for that.

**Checked.** tsc 0, selftest PASS. `buildContacts` / `audienceOf` with hand-adds: 10 sample checks pass (by-hand membership, name ranking, a new address, a bad address ignored, a bounced add still blocked). **The window has NOT been seen in a browser and the SQL has not run.**

**Files.** `supabase/migrations/20261230120000_contact_list_adds.sql`, `lib/contacts.ts`, `lib/server/campaigns.ts`, `components/crm/CampaignPeopleWindow.tsx`, `components/crm/CampaignsView.tsx`, `app/(main)/texting/page.tsx`, `app/api/cron/nudge-reminder/route.ts`, `docs/design-refs/campaign-people-options.html`.

---

## v1.66.2 — Campaign card picture fills the card and scrolls — Dec 30, 2026

**Why.** Eli, on v1.66.1 live (the email sat small in the middle with a margin either side): "I would like it to fill. so maybe we make the campaign pic scrollable? and show at least 1/2?"

**What.** `components/crm/CampaignsView.tsx`, `Thumb` only. The email is scaled to the card's width again, the window is square (so it shows the top 600px of a 600px-wide email, about half of a flyer), and the window scrolls to the end of the email. The card's height now follows its width (picture + a 112px strip) instead of a fixed 352px.

**Watch-outs.**
- **The thumbnail iframe is now `sandbox="allow-same-origin"`, not `sandbox=""`.** Needed so the page can read the email's height once on load; without it the scroll cannot know where the email ends. Scripts still cannot run (no `allow-scripts`, and the server strips them). **Never add `allow-scripts` to it:** the two together would let an uploaded email act as the signed-in owner. The builder preview keeps `sandbox=""`.
- The height is measured while the frame is 1px tall, once per email. A taller frame reports its own height.
- With the mouse over a picture, the wheel scrolls the picture first, then the wall.
- Cards in one row are the same size; card height is no longer a fixed number.

**Checked.** tsc 0, selftest PASS. The measure-and-scale approach was run in headless Chrome with a sample 1,094px flyer at 290 and 370px card widths: fills the width, 55% showing in both. Not seen on the live page by Claude.

---

## v1.66.1 — Campaign cards show most of the email, not its top strip — Dec 30, 2026

**Why.** Eli, after seeing v1.66.0 live: "im ok with the overall size of the card being slightly smaller so that we can see at least 75% of the campaign." v1.66.0 scaled the email to the card's width and showed its top 150px, which on a flyer is only the top of the picture.

**What.** `components/crm/CampaignsView.tsx`, `Thumb` only. The email is now fitted by height: the top 840px of it (`EMAIL_SHOWN`), 600 wide, shrunk into a 240px window (`THUMB_H`) and centred, with the email's own off-white either side. Cards are narrower (280px minimum, was 300) and taller (352px, was 292). The ResizeObserver is gone; the scale is fixed. Number labels are a touch smaller and spread across the card.

**Watch-outs.**
- **It is a fixed window, not a true fit.** The sandbox stops the page measuring the email. A flyer with a tall picture runs about 1,100px, so 840 shows three quarters or more; an unusually long uploaded email shows less than 75%. Raise `EMAIL_SHOWN` if that happens (the picture gets smaller).
- The card got narrower but taller. Showing more of the email needs the height.

**Checked.** tsc 0, selftest PASS. A sample tall flyer and a wide one were drawn in headless Chrome at 270 and 340px card widths: the tall one shows the whole picture and the start of the text; the wide one shows the whole email. Not seen on the live page by Claude.

---

## v1.66.0 — Campaigns tab: a card per campaign, with a picture of the email — Dec 30, 2026

**Why.** Eli, looking at the Campaigns tab: "maybe we work on this screen. the campaigns have a thumbnail or something?" Three layouts mocked (`docs/design-refs/campaign-archive-options.html`): rows with a picture, cards, list and preview. "I like B. but i notice one card has the metrics and the others dont ... i like the metrics at the bottom." Redrawn with numbers on every card: "yup i like it!"

**What.** `components/crm/CampaignsView.tsx` only.
- The table of past campaigns is replaced by a wall of cards (fixed 292px tall, the wall scrolls). Each card: the top of the stored email drawn small, subject, date · list · people, then Delivered / Opened / Clicked / Bounced / Unsub along the bottom.
- New `Thumb`: a `sandbox=""` iframe of `email_campaigns.html`, 600px wide, scaled to the card with a ResizeObserver. Nothing in it can run or be clicked.
- The email HTML is read in a second query, once per campaign (`htmlAsked` ref), so a realtime tick does not re-download it.
- A scheduled campaign: outlined card, "Goes <time>" and Cancel (two taps) on the picture, dashes for numbers. Finish sending / Finish cancelling / Cancelled sit in the same place.
- Heading reads "Campaigns", not "Past campaigns".
- Tapping a card opens the people, as tapping a row did.

**Migrations.** None.

**Watch-outs.**
- **The scheduled chip is dark, not amber as in the mock.** Amber (`--c-st-warm`) is reserved for warm leads and tentative sessions.
- **Up to 60 small iframes on one page.** Fine at a few campaigns a month; `loading="lazy"` is set. If the tab ever feels slow, store a real thumbnail image at build time.
- **A failed picture read is silent** (the card shows a blank top) and is retried on the next load. The numbers do not depend on it.
- Old plain-text sends have no stored email: blank top.
- The Went-to table columns (`ACOLS`) are gone; the people table inside a campaign is unchanged.

**Checked.** tsc 0, selftest PASS. The scaling was checked in headless Chrome with a sample flyer at three card widths. The page itself has NOT been seen in a browser by Claude.

**Files.** `components/crm/CampaignsView.tsx`, `docs/design-refs/campaign-archive-options.html`.

---

## v1.65.1 — Campaigns after the first real send: the ad line, and the flyer greeting — Dec 29, 2026

**Why.** Eli ran the first real send (flyer, test, one person, unsubscribe) on Dec 29 and it worked. Two things came out of it. He asked "i want to make sure that we are completely legal in california": the FTC's CAN-SPAM checklist asks a commercial email to say it is an ad, and nothing in ours did. And the flyer text box showed "Hi [First Name]," as grey example text that vanished on typing: "it should retain the first part with the name yeah?"

**What.**
- `lib/campaignEmail.ts`: new `AD_NOTICE`, one line in the footer above the postal address on every campaign email (upload and flyer). The Unsubscribe link is unchanged (Eli: "you can leave unsubscribe button alone").
- `components/crm/CampaignsView.tsx`: the flyer text box starts with `GREETING` ("Hi [First Name]," and a blank line) as real text, and resets to it on a new campaign. Build refuses a flyer whose text is only the greeting.
- Flyer order (picture, headline, text, button) left as is: Eli, "leave the order for now."

**Migrations.** None.

**Watch-outs.**
- **A draft built before this push keeps its old footer.** Rebuild it (Build the email) to pick up the ad line.
- **Resend click tracking rewrites every link, the Unsubscribe link included,** to go through `links.paramountrecording.com` (CNAME to `links2.resend-dns.com`, added by Pixelgate Dec 29, verified 2:10 PM). If that record is ever removed, every link in every campaign breaks. The `List-Unsubscribe` header does not pass through it. Not yet checked: whether Resend can leave one link untracked.
- **Tracking is on for the whole domain,** so the app's other mail from info@paramountrecording.com (memos, inquiry alerts) is tracked too.
- **Resend Forge:** the dashboard offers to move the domain. Forge does not support open and click tracking yet; leave it until it does.
- **US law only.** Canada and Europe generally want permission first. Nothing in the app separates overseas contacts.

**Checked.** tsc 0, selftest PASS. Not seen in a browser by Claude. Proven by Eli on Dec 29 against v1.65.0: flyer build, test email, send to one, tracked link, unsubscribe page and button. Not yet run: Upload HTML, schedule, cancel, the nudge cron, a send over 100.

**Files.** `lib/campaignEmail.ts`, `components/crm/CampaignsView.tsx`.

---

## v1.65.0 — Campaigns: upload or flyer, test, send, unsubscribe, results, and the monthly nudge — Dec 28, 2026

**Why.** Eli: "ok lets keep going and finish this build." Stages 2 to 4 of the campaigns rework (mock `docs/design-refs/campaigns-options.html`). Until now a campaign was plain text, to a list the browser built from leads only, with no unsubscribe link, no test and one row of sent / failed.

**What.**
- **New campaign** (`components/crm/CampaignsView.tsx`), three boxes: who · the email · test, then send. The email is an uploaded `.html` file with its pictures, or a **flyer** (one picture, a headline, a few lines, a button). The real send unlocks only when the email is built, every picture resolves, it is under 100 KB, and a test has been sent; changing the email locks it again; then it takes two taps.
- **The server builds the email and the list.** `/api/campaigns/draft` stores pictures in the public `campaign-assets` bucket, points the HTML at them, strips scripts, adds the postal address + unsubscribe footer, saves a draft. `/api/campaigns/test` mails it to the signed-in owner. `/api/campaigns/send` works out who is on the list with `lib/contacts.ts`, refuses if that count differs from the one confirmed on the page (409), queues one `email_campaign_recipients` row per person and mails them through Resend's batch endpoint. It answers with how many remain and the page calls again; a closed tab leaves the rest queued and **Finish sending** in the archive resumes.
- **Unsubscribe**: `/api/unsubscribe?r=<recipient id>`, public. GET shows one button; POST does it (the button, or a mail app's one-tap via the `List-Unsubscribe` headers). Writes `email_suppressions`. `lib/contacts.ts` now takes those rows and leaves a suppressed address out of every list, with the reason on `Contact.blocked`.
- **Results**: `/api/resend-webhook` (signature checked, `lib/server/resendWebhook.ts`) stamps delivered / opened / clicked / bounced / complained on the recipient row; a bounce or complaint also suppresses the address. The archive shows six numbers per campaign (`email_campaign_stats` view) and the people behind each.
- **The monthly nudge**: `/api/cron/nudge-reminder` emails Eli on the 1st with the size of the Reached out last month list; the same reminder sits at the top of Campaigns until he sends or skips. It mails no client by itself.
- Contacts gets **Email this list**. `/api/send-campaign` is a 410 stub and `CampaignsPanel` is unmounted.
- **More than one list, and hand-picked people** (Eli, Dec 29: "should be able to build custom list or select multiple from the ones we have"). Who is any number of the nine lists (their union), plus people added by hand, minus people taken off. `lib/contacts.ts` `audienceOf()` is the one rule, used by the page and by the send route; the audience is stored on the campaign (`audience` jsonb).
- **Send later** ("a scheduler would be dope"). With a time picked, every email is handed to Resend at once carrying `scheduled_at`; Resend holds them. Recipient rows read `scheduled` until Resend reports them sent. `/api/campaigns/cancel` pulls a scheduled campaign back, one email at a time, resumable (**Finish cancelling**). Unsubscribing, bouncing or complaining also pulls back anything scheduled to that address.

**Migrations.** Two, in this order, **both before the push.** `20261228150000_campaigns_send.sql`: seven columns on `email_campaigns`, tables `email_campaign_recipients` and `email_suppressions`, view `email_campaign_stats`, public bucket `campaign-assets`, realtime. Read-back `7 / 2 / 1 / 1`. Then `20261229120000_campaign_audience_schedule.sql`: `audience` and `scheduled_for` on `email_campaigns`, and the view regrown with `scheduled` and `cancelled` at the end. Read-back `2 / 13`.

**Both ran Dec 29** (read-back 9 / 2 / 13 / 1, and `menu_prefs` 1 / 3), after three failed tries: the Supabase editor's RLS pop-up broke any box with a bare CREATE TABLE. The files now wrap CREATE TABLE in a DO block; see CLAUDE.md.

**Setup that is not code (Eli).**
- Vercel env `NEXT_PUBLIC_APP_URL` = the live address. Unsubscribe links are built from it.
- In Resend: a webhook to `<live address>/api/resend-webhook` for delivered, opened, clicked, bounced, complained and failed; its signing secret into Vercel as `RESEND_WEBHOOK_SECRET`; open and click tracking turned on for the sending domain. Without these, sending works and the results read 0.
- Check the Resend plan's daily and monthly allowance before a list of 2,000.

**Watch-outs.**
- **NOT RUN END TO END.** The device shell cannot reach Supabase or Resend and cannot run a Next build. What was run: the email assembly, picture rewriting, footer, flyer, text twin, signature check and suppression logic, against sample input (36 checks); tsc; selftest. The routes, the SQL and the page have not executed once. **First real use: build a flyer, send the test, then send to a list of one or two (make a lead with your own second address) before anything larger.**
- **Nobody twice.** A person leaves the queue only after Resend answers for their batch, and each batch carries an `Idempotency-Key` of campaign + first queued id. Do not change how a batch is cut without thinking about that key.
- **Out of quota is not failure.** A 429 or 5xx stops the run and leaves people queued (the page says how many); only a 4xx about the batch itself marks them failed.
- **A scheduled send is frozen at the moment it is scheduled.** The people are whoever was on the lists then; someone who inquires afterwards is not added. That is deliberate: the number confirmed is the number that goes.
- **The app never wakes up to send.** Scheduling rides on Resend's `scheduled_at` (30 days at most; the page allows 10 minutes to 29 days). The app's own crons are daily, so there is no timer here to break. A scheduled campaign's status stays `scheduled` in the database for good; the page treats one past its time as sent.
- **Cancelling is slow for a big list** (one call per email) and **a half-finished cancel still sends the rest.** The archive says how many are still going out and offers Finish cancelling. A cancelled email cannot be re-scheduled; send a new campaign.
- `list_key` is `nudge` whenever the nudge list is part of the audience (the monthly reminder looks for it), the list's own key for one plain list, otherwise `custom`. A cancelled nudge does not count as done.
- **GET never unsubscribes.** Mail scanners open every link. Keep the mutation on POST.
- The webhook follows Svix's manual scheme by hand (no `svix` / `resend` package). The body must be read as raw text before parsing or every signature fails.
- Pictures: JPG / PNG / GIF / WebP, 2 MB each, 20 at most, 4 MB a request (Vercel's body limit). A flyer picture is shrunk to 1,200px in the browser first. SVG is refused: Gmail does not show it.
- `campaign-assets` is public on purpose. Never put anything else in it.
- The postal address in the footer is `STUDIO_POSTAL` in `lib/campaignEmail.ts`. **Eli to confirm it is the right mailing address.**
- Opens are rough (Apple Mail loads pictures unasked). A tap on Unsubscribe is not counted as a click.
- Only the `owner` role can use any of it. The reminder cron checks the Los Angeles date itself and does nothing off the 1st.
- `leads.email_opt_out` / `clients.email_opt_out` are still honoured but nothing sets them now; `email_suppressions` is the live list. The Nov 16 opt-in question (business registration) is settled as opt-out, the CAN-SPAM model.

**Files.** `components/crm/CampaignsView.tsx` · `components/crm/ContactsView.tsx` · `app/(main)/texting/page.tsx` · `lib/campaignEmail.ts` · `lib/contacts.ts` · `lib/server/campaigns.ts` · `lib/server/resendWebhook.ts` · `app/api/campaigns/{draft,test,send,cancel}/route.ts` · `app/api/unsubscribe/route.ts` · `app/api/resend-webhook/route.ts` · `app/api/cron/nudge-reminder/route.ts` · `app/api/send-campaign/route.ts` · `vercel.json` · `.env.local.example` · the two migrations.

---

## v1.64.2 — HOTFIX: invoice reads go in batches (the nightly readable backup was failing) — Dec 29, 2026

**Why.** Eli: "the backups are failing" (GitHub, Daily Backup). The JSON backup step was green. The second step, the readable Google Sheet, was red: `Readable backup failed: fetchInvoices returned nothing but work_orders has 511 rows`.

**Cause (inferred, not seen).** `fetchInvoices` (lib/billing.ts) read the line items for every work order with `.in('work_order_id', ids)`. supabase-js writes every id into the request address; 36 characters each, so at around 430 to 440 work orders the address passes roughly 16 KB and the server refuses it. The read errors, `fetchInvoices` returns `[]`, and the backup's own guard stops the run. Nothing in this code had changed since Nov 17; the business grew into it. The exact server error was never seen because the script threw before printing it, and the device shell cannot reach Supabase. The next run's log will confirm or name something else.

**What.**
- `inBatches()` in lib/billing.ts: the four line-item reads (`studio_time_rows`, `rental_rows`, `payment_rows`, `wo_expenses`) and the AP `clients` read go 100 ids at a time, in parallel, and are joined. Same columns, same results.
- `wo_expenses` errors are now checked with the other three. A failed food read used to pass silently and bill short.
- scripts/readable-backup.ts: the "returned nothing" error now prints the recorded read failures, so the log says why.

**Migrations.** None.

**Watch-outs.**
- **The billing hub runs the same function.** If the cause is right, the hub was at or over the same limit; ask billing whether the hub showed "Loading invoices failed" in the last few days.
- Batches of 100 also keep each answer under PostgREST's default 1,000-row cap, which truncates WITHOUT an error. Not verified whether this project's cap was ever raised or ever bit; worth a check of `studio_time_rows` count against what the hub loads.
- Other `.in(…, allIds)` reads elsewhere in the app can hit the same wall as tables grow. Not audited.
- **Committed alone** (`lib/billing.ts`, `scripts/readable-backup.ts`) because another chat's campaigns work (v1.65.0, two unrun migrations) was uncommitted in the tree. This entry and the PROJECT_LOG / TODO lines ride along with that work's commit. No `sop.html` note: nothing staff-facing changed.
- Not fixed: the workflow's Node 20 deprecation warning on `actions/checkout@v4` / `setup-node@v4`. A warning, not the failure.

---

## v1.64.1 — The Campaigns tab reads bigger — Dec 28, 2026

**Why.** Eli, with a screenshot of the Campaigns tab: "same thing here as landing page. everything so small."

**What.** The page no longer shrinks itself to 90%. `CampaignsPanel` text sizes: labels 9 → 11px, chips 10 → 13px on a wash (the picked one is solid ink), section titles 13 → 17px, inputs 12 → 14px, the recipient count 30 → 36px, Preview list is a real button, the send button is taller, history rows 12 → 14px. The "[First Name]" line under the body moved into the page's "?".

**Migrations.** None.

**Watch-outs.**
- **What the panel does is unchanged.** Still plain text, no unsubscribe link, no test send, list built from leads only. It is still due to be replaced (TODO, stage 2); this was a ten-minute readability pass, not the rework.
- **The /texting page lost its `zoom: 0.9` frame**, inherited from when its views were CRM tabs. Contacts and Campaigns now draw at full size, about 11% bigger than v1.64.0 with no other change. The CRM page (`/crm`) still has its zoom.

**Files.** `components/crm/CampaignsPanel.tsx` · `app/(main)/texting/page.tsx`.

---

## v1.64.0 — The menu has no drop-downs; each person picks their main pages — Dec 28, 2026

**Why.** Eli: "im really not liking the nav bar everything is condensed at the top and you have to drop down everything i think i want to move back to the main stuff not having drop down its just there." He picked option A of `docs/design-refs/rail-flat-options.html` ("i like A and how you have it"), then: "is there a way to build into the app settings a way to change what stays and whats hidden?" This reverses the Ramp rework of Oct 12 (five click-to-open groups).

**What.**
- `components/layout/Rail.tsx`: the groups are gone. `PAGES` is one flat list; pages with `main: true` are plain rows, always there, with a gap where the cluster changes. Everything else is behind one **More** row, in a panel that opens beside the rail (inline in the phone drawer). The page you are on is outlined on every row. A count on a page inside More shows on the More row.
- **Settings → Edit menu**: every page the person can see, one tap each to keep it in the menu or send it to More. Dashboard and Calendar are locked in. It will not pin past `MAX_MAIN` (14 rows). Reset puts the default back.
- `hooks/useMenuPrefs.ts` + table `menu_prefs`: one row per person holding only their CHANGES from the default (`pinned`, `unpinned`), so a page added to the default later reaches everyone. Own row only.
- Default main pages: Dashboard, Calendar, Leads & clients, Contacts, Billing, Daily Ops, Shift Notes, Memos, Nadine's (each person sees only the ones their role allows).
- Billing SOP chapter 01 copy updated (Billing opens the hub; Petty Cash, SRS and AP Protocols are under More) and the guide rebuilt.

**Migrations.** `20261228120000_menu_prefs.sql` — **run before the push.** New table, three own-row policies, grants, realtime. Read-back expects `table_ready = 1`, `policies = 3`.

**Watch-outs.**
- **Not seen in a browser.** tsc and selftest pass; the layout was measured in the mock only. Check the More panel's position and the phone drawer first.
- **Who can see a page did not change.** `filterItems()` is untouched; `menu_prefs` only moves a page between the rail and More. A saved key for a page the person cannot see is ignored.
- If the migration has not run, the menu shows the default, Edit menu's counter reads "not loaded", and a tap gives the red NOT saved toast. The failed read is logged once per page load in Admin → Errors.
- For everyone but the owners, the CRM row used to read "CRM"; it reads "Leads & clients" now.
- The rail must still never scroll. `MAX_MAIN` is the guard; raise it only after measuring. All 22 pages flat measured about 800px against a 728px window.
- `.c-rail-group` / `.c-rail-kid` CSS is left in place, unused.
- **The Billing SOP's picture of the rail is older still** (it predates the Oct 12 groups). The words were fixed; the picture is part of the redraw pass already on the TODO.
- The panel closes on any click outside it. The buttons that open it call `stopPropagation`, the same way `Hint` does; remove that and it opens and shuts in one click.

**Files.** `components/layout/Rail.tsx` · `hooks/useMenuPrefs.ts` · `styles/globals.css` · `supabase/migrations/20261228120000_menu_prefs.sql` · `docs/sop-build/content.py` · `public/billing-sop.html` · `docs/design-refs/rail-flat-options.html`.

---

## v1.63.2 — The page is called Contacts; no count beside the tab — Dec 28, 2026

**Why.** Eli's screenshot of v1.63.1 showed "Contacts & campaigns" running out of the rail's outline. Then: "dont think we need a little 53 beside the word contacts. and id just change the tab to Contacts and drop the campaign."

**What.** The list reads bigger (Eli, same hour: "the next page thing in bottom right is very small and tucked away. can we work on the text size of the list as well as scanning"): 44px rows, names 13.5px in full ink, a wash band on every other row, and the pager is a full-width foot with the range on the left and two real buttons. The no-email and Back buttons sit on a wash so they read as buttons. The rail item, the page title and the Back-to label all read `Contacts`. The Contacts view tab no longer carries the no-email count; the button inside the view ("53 clients with no email") is the only place it shows. The page's "?" no longer mentions a tab number.

**Migrations.** None.

**Watch-outs.**
- The page still has two views, Contacts and Campaigns. Only the name changed.
- The rail is 176px wide and has room for about 18 characters on a child row.

**Files.** `components/crm/ContactsView.tsx` · `components/layout/Rail.tsx` · `app/(main)/texting/page.tsx` · `lib/navMemory.ts`.

---

## v1.63.1 — The Texting view is removed; the page opens on Contacts — Dec 28, 2026

**Why.** Eli, on first opening v1.63.0: "it default opens up to texting. so we can ditch that page all together."

**What.** `/texting` has two views now, Contacts and Campaigns, and opens on Contacts. The rail item, the page title and the nav-memory label read **Contacts & campaigns**.

**Migrations.** None.

**Watch-outs.**
- **Only the view is gone.** `components/crm/TextingListView.tsx` is still in the repo, unmounted. The registration form still asks the text-me question; `clients.sms_opt_in` and `sms_consent_log` still record it. Remount the component to bring the list back.
- **A STOP taken by phone has nowhere to be recorded** while the view is unmounted (its Opt out button was the only place). Nothing sends texts, so nothing is at risk today; put it back before texting is built.
- The route is still `/texting`. Renaming it would break saved links and the nav memory for no gain.

**Files.** `app/(main)/texting/page.tsx` · `components/layout/Rail.tsx` · `lib/navMemory.ts`.

---

## v1.63.0 — Contacts: nine lists that fill themselves, and clients with no email — Dec 28, 2026

**Why.** Eli: "i want to make this much more clear as far as my growing lists of people." / "for large email blasts, just having the email is the most important thing." / "having my staff 'fix' accounts is proving to never happen." Campaigns read `leads` only, grouped people by free-typed tags, and left Did Not Book people off. Stage 1 of 4 of the campaigns rework (mock `docs/design-refs/campaigns-options.html`).

**What.**
- `lib/contacts.ts` (new, pure): `buildContacts()` turns clients, client_contacts, leads and bookings into one `Contact` per email, plus `MissingClient[]` (accounts with no email on the account or any contact). `CONTACT_LISTS` is the nine lists: Everyone, All clients, Active, Lapsed, Labels, COD clients, Filming and events, Never booked, Reached out last month.
- `components/crm/ContactsView.tsx` (new): nine fixed-size cards, a paged table, and the missing-email list with an inline box and Save. An email found on the client's own booking or inquiry is offered in the box.
- `app/(main)/texting/page.tsx`: third view, Contacts, between Texting and Campaigns. The page owns the reads (all paged past 1,000 rows, all through `dbResult`) and two new channels, `texting-client-contacts` and `texting-bookings` (the bookings re-read is debounced 1.5s). Clients ride `useClientsVersion`. The page title now has a "?" per view. Switching view clears the search.
- `components/crm/CampaignsPanel.tsx`: no longer drops `status = 'dead'` when no status chip is ticked. DNB is Did Not Book.
- `components/ui/Hint.tsx`: a "?" within 300px of the top of the window opens its tip downward.
- CLAUDE.md: the no-sentences rule.

**Migrations.** None. Nothing is stored; contacts are derived on read.

**Watch-outs.**
- **Not run against live data.** The list logic was run against sample rows only (17 checks). Compare the Everyone card with 2,125 and the tab number with 46 (Dec 28 counts) on first open.
- **Sending is unchanged.** The old Campaigns tab is still the only sender: plain text, no unsubscribe link, no test send, list built from leads only, recipients posted by the browser. It now includes Did Not Book people by default. Do not send a large blast from it; stage 2 replaces it.
- A field holding two addresses ("a@x.com, b@x.com") yields two contacts. An address that fails the pattern is skipped, not repaired.
- One person with two different emails is two rows. Nothing merges people by name or phone.
- `Contact.active` counts booking cards with status confirmed / lockout / tenant only, matched by `bookings.client_id`. Old-calendar imports have no client_id and never count.
- The missing-email Save writes `clients.email` straight from the browser, so it relies on the existing clients UPDATE policy for the owner.
- The send route must build its list with `buildContacts` on the server when stage 2 lands. That is why the file has no Supabase or React in it; keep it that way.

**Files.** `lib/contacts.ts` · `components/crm/ContactsView.tsx` · `app/(main)/texting/page.tsx` · `components/crm/CampaignsPanel.tsx` · `components/ui/Hint.tsx` · `CLAUDE.md` · `docs/design-refs/campaigns-options.html`.

---

## v1.62.1 — Eli's dashboard statement drops the staff duty-miss lines — Dec 22, 2026

**Why.** Eli, with a screenshot of three red "Fernando missed…" lines: "i want to remove the notifications i get for the staff at the top of my page, the flo box thats always red, its just not useful. probably need to think about how effective these things are for my staff since they're not using them. for instance the valley checks has now been moved to another staff member and its less structured."

**What.** `FloBullet` gains `duty?: boolean`, set on the four red duty pushes in `composeBriefing` (backlog, blown sticky date, missed yesterday ×2). On the dashboard, `hideDutyMisses = isEli && effectiveView === 'eli'` filters them out of `alertsAll`, and the synopsis is re-counted from what is left instead of using `briefing.synopsis` (which counts the duty lines).

**Migrations.** None.

**Watch-outs.**
- **Only Eli's own view.** View-as a seat still shows that seat its misses; the manager and billing dashboards are unchanged; Full briefing still carries the whole duty record; the duties themselves, My Day and Daily Ops are untouched.
- Data alarms (`anomaly`) and the COD-balance line are NOT duty lines and still show red for Eli.
- The 8:50 AI briefing and the Full briefing window were not changed and can still mention a miss.
- The underlying question (are the duties worth keeping, valley checks have moved to someone else) is open on the TODO. Nothing about the duty list was changed.

**Files.** `lib/myday.ts` · `app/(main)/page.tsx`.

---

## v1.62.0 — Add a booking from the phone; a hold only exists once it is saved — Dec 21, 2026

**Why.** Eli: "want to be able to add bookings to the cal on the phone." The only way in was a double-click on the desktop grid; the phone's Day list had no add. Then, on the mock: "id make the hold only happen on confirmation. same with the regular desktop." and "if we click to add a calendar event on phone or desktop and then hit cancel, no hold. holds only exist once you hit save. that prevents accidental holds."

**What.**
- **+ Add on each room of the phone's Day list** (`DayView`, mobile only, hidden for techs). Calls the existing `openNew(location, room, day)`.
- **Unsaved new bookings are drafts** (phone and desktop, every create path through `createBookingAndOpenWO`: calendar add, double-click, dashboard empty room, Start Booking). The calendar page remembers the id it just created (`woDraftId`) and passes `newDraft` to `WorkOrderPopup`. Until the first successful save:
  - Cancel, the X, and "Don't book" call `discardDraft()`, which removes the session through `remove_hold(whole)`.
  - A click-away on desktop removes it if untouched, or asks ("This booking isn't saved yet": Save booking / Don't book / Keep editing) if anything was entered or a client is on it. Before this, a click-away on an untouched new session SAVED it.
  - Any save (Save, save-in-place for PDF / Complete, a block save) sets `savedOnceRef` and it is an ordinary session from then on.

**Migrations.** None.

**Watch-outs.**
- **The row still exists while the form is open.** The work order writes to the database in ~50 places as you go (`woIdRef.current`), so true create-on-save would be a rewrite. The empty hold is visible on the calendar and TV walls for as long as the form is open, then goes. Eli was told.
- **Every discarded draft is logged under the billing hub's Removed holds.** `lib/deleteSession.ts` forbids a client-side delete on `work_orders` / `bookings`, so the draft goes out through `remove_hold` like any hold. This is Claude's call to stay inside that rule with no SQL; if the log gets noisy the fix is a `draft` flag on the work order plus a `discard_draft()` RPC that skips the archive, which needs Eli's ruling because it bends "nothing is deleted without being kept".
- **A killed tab leaves the draft behind** as an empty hold, as before.
- **WO numbers skip** when a draft is discarded (the sequence is not rewound).
- **If `remove_hold` refuses** (a payment was added before cancelling, or the role may not remove holds), the form says so and the session becomes an ordinary hold; the next Close is a normal close. Never for runner mode or a view-only tech.
- Start Booking from a lead and then Cancel now leaves NO session and the lead stays where it was.
- Not run against live data (the device shell cannot reach Supabase). `tsc` clean. Test batch `dec-21-2026-phone-add`.

**Files.** `app/(main)/calendar/page.tsx` (`woDraftId`, `canAdd`, `DayView` + Add) · `components/calendar/WorkOrderPopup.tsx` (`newDraft`, `savedOnceRef`, `isDraft`, `discardDraft`, `handleCloseButton`, `handleCancel`, the close dialog) · `docs/design-refs/phone-add-booking-options.html` · `public/sop.html` · `lib/testBatches.ts`.

---

## v1.61.0 — CRM booking notes follow a session started on the calendar — Dec 21, 2026

**Why.** Eli: "i want to make sure that our booking notes on the CRM make it to the booking notes on the calendar event. sometimes people are not converting leads, they are just moving to the calendar and starting an event." Start Booking from a lead already carried the notes. A session started on the calendar never looked for an open lead: `writeCalendarLead` wrote a second, blank "from calendar" Booked line and the original lead stayed open with the notes on it.

**What.** When a client is picked on a session that has no lead behind it, the work order looks for that client's open leads (Uncontacted / Hot / Warm / Cold, `work_order_id` null).

- **One lead, clearly this booking:** its `notes` are copied into Booking Notes (underneath anything already typed), a green "From CRM lead · Dec 18" tag shows beside the label, and the save books THAT lead instead of writing a new one.
- **More than one, or one that is not clearly this booking:** a one-tap list (`LeadPickModal`), each row showing the date asked for, room, length, rate, who took it, last contact and a line of notes. The lead asking for the day being booked is first and marked. "None of these" = a new booking, today's behaviour.
- **Lead with no client account yet:** the client search also lists these ("Leads · no account yet"). Picking one opens the existing new-client card pre-filled from the lead and pulls the notes. Saving the card writes `leads.client_id` and `clients.source_lead_id`.
- Client rows in the search wear an "Open lead · for Dec 23" chip.
- On save the pulled lead gets `work_order_id` whatever its heat, plus one `lead_activity` line (type `system`).

**Migrations.** None. `work_orders.lead_id` and `leads.work_order_id` exist since `20260918120000_wo_lead_link.sql`.

**Watch-outs.**
- **Copy once, no sync.** Eli ruled a live link "not important". After the pull the two notes boxes are separate.
- **`isClearMatch` (lib/leadPull.ts) is Claude's rule, not Eli's.** A lone lead is pulled silently only if it asks for a day on the session, or it was created / last contacted within `FRESH_LEAD_DAYS` (30), and its artist does not contradict the session's. Otherwise the list shows even for one lead. This is so a single Cold lead from months ago is never flipped to Booked without anyone seeing it. Awaiting Eli's ruling (TODO).
- **The lookup fires only from a client pick in the open work order** (`handleClientChange`), never on load, so opening an old work order pulls nothing. Off when `leadId` (Start Booking) or `wo.lead_id` is set, and in runner mode.
- **Changing or clearing the client lets the lead go** and takes the pulled notes back out only if the box still holds exactly what the pull left there.
- **Known gap:** a lead that has no `client_id` but belongs to someone who does have an account is only found if staff pick the lead row, not the client row. The new-client card's "Looks like…" check then lands it on the existing client.
- **`lead_id` is still not in the WO save payload.** The link is written by `handleClose`'s own lead block, as before.
- The pick list has no click-away. A stray backdrop tap must not answer "None of these", which writes a second CRM line.
- Not tested against live data. The device shell cannot reach Supabase. `tsc` clean; the pure helpers were checked with 13 assertions and the list was server-rendered once. Test batch `dec-21-2026-lead-pull`.

**Files.** `lib/leadPull.ts` (new) · `components/calendar/LeadPickModal.tsx` (new) · `components/calendar/WorkOrderPopup.tsx` (`pulledLead`, `leadPick`, `applyLeadPull`, `dropLeadPull`, `lookupLeadsFor`, `handleClientChange`, `handleClose`) · `components/shared/ClientPanel.tsx` (`leadSearch`, `onLeadPick`, `pickLead`, `tieLeadToClient`) · `docs/design-refs/calendar-lead-notes-options.html` · `public/sop.html` · `lib/testBatches.ts`.

---

## v1.60.0 — Nadine's is a calendar room and has a TV wall — Dec 16, 2026

**Why.** Eli: "i need to make a cal for nadines. just like our other tv displays. also need it on the cal (we have it on the dashboard)." Nadine's was a display-only card on the dashboard since the §14 ruling ("no data model for it"). The data model it needed was one entry in the room list.

**What.** `"Nadine's"` is Paramount's sixth room in `STUDIO_LOCATIONS`. Everything that reads that list picks it up: a row on the calendar under Paramount, the 7-day peek, every room picker on the work order, the Studio dropdown, Room rates in Admin, and a wall display.

- `lib/studios.ts`: the room. `scripts/diagnose-wo.mjs`: its mirrored copy of the list.
- `lib/displayRooms.ts`: slugs are now letters, digits and hyphens only, so the wall is **`prs-nadines`** (no apostrophe; the WordPress plugin refuses anything else). New `title` on a display room; the wall header prints it. Nadine's wall says NADINE'S, not PARAMOUNT NADINE'S (Claude's call). Every other wall's header is unchanged.
- `app/(main)/page.tsx`: the dashboard's Nadine's card lost `bookable: false` — clicking it empty opens a new booking like any room.
- The shared probe (`/display/probe`) lists `prs-nadines` on its own, because it loops `DISPLAY_ROOMS`.

**TV address:** `http://paramountrecordingla.com/prsflow-display/prs-nadines`. No change to the WordPress plugin or the Vercel firewall — the slug passes the plugin's check and the firewall rule is on the `/display` path.

**Migrations:** none. **Watch-outs.** (1) A booking at Nadine's is a normal booking: it gets a work order, an invoice number, lands in the billing hub, and shows to Paramount runners and in Paramount's daily ops, because its `location` is Paramount. Tour / Tech / Open Hours blocks still make no work order. If Nadine's should have its own event type or stay out of the runner hub, that is the next build. (2) There is no `room_rates` row for Nadine's, so a new day reads "no rate on file" until a rate is typed on the card or added in Admin → Room rates. (3) It has no `room_locks` row and no mic list; neither page shows it. (4) The work order PDF prints the room as "PRS Nadine's" in a 62pt column sized for "TRS North" — not checked on paper. (5) Financials groups it under Paramount as its own room.

**Files:** `lib/studios.ts` · `lib/displayRooms.ts` · `app/display/[room]/route.ts` · `app/(main)/page.tsx` · `scripts/diagnose-wo.mjs` · `lib/testBatches.ts` · `public/sop.html`.

---

## v1.59.1 — Nadine's design tracker: the in-app agreement is removed — Dec 8, 2026

**Why.** Eli, a day after v1.59.0 went live: "this create a designer thing is too much. i just want the tracker we built and then just a pdf contract for her." The sign-in-Setup / she-agrees-on-first-visit flow was more ceremony than two people furnishing a room need.

**What.** The agreement is gone from the app. Her link opens straight onto the tracker. Setup is two boxes: the deal's numbers and her link. The contract is a PDF signed outside the app.

- `app/api/design/route.ts`: no `agree` action, no agreement check before the other actions, GET returns the tracker directly.
- `app/design/[token]/page.tsx`: the `not_ready` and `agreement` states and the first-visit screen are gone.
- `DesignSection.tsx`: the Agreement panel, the read-and-sign pop-up and the `design_agreements` load are gone. `DesignTrackerView.tsx`: the Agreement word under the list is gone.
- **Deleted:** `lib/designAgreement.ts`, `components/nadines/DesignAgreement.tsx`.

**Migrations:** none. **Watch-outs.** The `design_agreements` table and the four `client_*` columns on `design_settings` are still in the database and still in migration `20261207120000`; nothing reads or writes them. Left in place on purpose (dropping a table is not worth a hand-run migration, and any test signature in it is harmless). **With no agree screen, the link is the only gate: whoever has it is in.** The hours cap and "only the office changes a status" are still enforced by the route. The v1.59.0 entry below describes the agreement flow as built; it no longer exists.

**Files:** `app/api/design/route.ts` · `app/design/[token]/page.tsx` · `components/nadines/DesignSection.tsx` · `components/nadines/DesignTrackerView.tsx` · `lib/testBatches.ts` · `public/sop.html`.

---

## v1.59.0 — Nadine's design tracker, shared with the designer by link — Dec 7, 2026 (NOT YET RUN AGAINST THE DATABASE)

**Why.** Eli hired a design consultant for the Nadine's fit-out: $5,000 flat for her first 25 hours, $150 an hour after that in blocks he approves first, and a $20,000-$25,000 furnishings budget that he buys from (she specifies, he approves and pays). Eli: "would be great to have an interactive shareable section of the app for her and I to inventory, and keep track of everything."

**What.** The design list is now what `/nadines` opens on. Three boxes (budget against approved spend, hours, fee to date), **big room tabs** (All, Entrance, Lobby, Main room, South mezz, North mezz, Green room, Bathrooms, Misc — `DESIGN_AREAS`), each with what it adds up to, and the item table for that room: Approve / Decline on the row, then a status to track it. Under the list: Add item, Hours (its own small page), and three quiet words (Activity, Agreement, Setup). The designer sees the same screen at `/design/<token>` with fewer controls.

- **It took four mocks; this is the one Eli picked.** v1 had this table and the boxes plus view tabs (Items / Hours / Log / Agreement / Setup) and a row of status filter pills; he sent screenshots of both rows and of the Nadine's page tabs with "ditch these". v2 grouped by stage ("dont like the different bins for each step"). v3 made each room a section with options and selections ("na dont like this. we were closer before. keep the first one"). **Do not bring back view tabs, filter pills, stage bins or room sections without asking him.**
- **Status is a dropdown on the row** for the office (Eli: "status should be dropdown"); the Approve / Decline buttons of v1 are gone. The designer's side shows the word only. **An item holds up to six links**, one per line in the form, shown on the row ("need place for links for each item"). They are stored newline-separated in the one `design_items.link` column; read them only through `linksOf()`, which also drops anything that is not http(s).
- **Nadine's is its own row on the rail** (was a child of Operations), still Eli-only through `filterItems()`.
- **The old `/nadines` tab row is gone.** Spec, The Room, Open Items and Plates are unchanged and reachable from a "Venue info" line at the bottom of the page. Nothing was deleted.
- An item is six fields (item, room, qty, price each, link, note); the office also sets status and paid. `vendor` / `category` / `eta` / `order_ref` are still columns and a save passes them through untouched.

- **She has a link, not a login.** `/design/<token>` is a public route outside `(main)`. It reads and writes through `/api/design` (service role), which checks the token against `design_settings.share_token` on every call and touches the five `design_*` tables only. Eli turns the link on, replaces it or turns it off in Design → Setup.
- **What the link may do is decided in the route, not the page:** add an item (lands Proposed), edit it while Proposed (after that only its note), withdraw a Proposed item, log hours up to the approved total, remove an hours line within 24 hours. It cannot approve, change a status, enter what was paid, approve hours or change the deal's numbers.
- **The hours log refuses the hour that would cross the approved line** (25 included + approved blocks) when it comes through the link. The office side is not capped (Eli can enter anything) but the box turns red past the line.
- One screen, two doors: `components/nadines/DesignTrackerView.tsx` owns no data; `DesignSection.tsx` (office, Supabase + realtime) and `app/design/[token]/page.tsx` (designer, fetch) feed it. Sums and input checks are in `lib/designTracker.ts`, imported by both sides and by the route.

- **The agreement is signed in the app** (Eli: "just make it a regular text agreement that she agrees to in the app when she logs in first"). `lib/designAgreement.ts` writes the consulting agreement as plain text from the Setup numbers and the client's details. Eli reads and signs it in Setup; the exact text is saved in `design_agreements.body` with its SHA-256. The first time she opens her link she is shown that saved text and nothing else; she enters her legal name, mailing address, phone and email, ticks the box, types her name, **I agree**. Her row saves the same text plus her details, the time, IP and browser. The route refuses every other action until then. Both sides can read and download it under **Agreement**.

**Migrations:** `20261207120000_design_tracker.sql` — six tables (`design_settings`, `design_items`, `design_hours`, `design_hour_blocks`, `design_log`, `design_agreements`), RLS owner/manager, realtime. **Run before the push**; read-back expects `tables_ready = 6`, `settings_rows = 1`. Safe to re-run over the earlier five-table draft.

**Watch-outs.**
- **Do not give the designer page the anon Supabase client.** It polls `/api/design` every 10 seconds on purpose. Without a login RLS returns nothing; with a login she could read every table whose policy is "any signed-in user" (fourteen migrations have one). The polling is the price of the wall.
- **Anyone holding the link can open it.** It is 48 random hex characters and is never listed, but it is a bearer link, like a registration link. "New link" kills the old one at once.
- **RLS on the design tables is owner/manager; the Nadine's page body is still Eli-only by email.** The page gate is not the data boundary. A manager with the anon key can read these tables, including the fee numbers.
- **Rows are never deleted.** Removing an item or an hours line stamps `deleted_at`; the log and the approved blocks have no update or delete policy at all.
- **Numerics come back from PostgREST as strings.** Everything goes through `normItem` / `normHour` / `normBlock` / `normTerms`. Add a numeric column and it needs adding there.
- **`Checked<T>` in `lib/designTracker.ts` is a flat shape, not a union**, because `strict` is off and a union does not narrow on `!c.ok`.
- Withdraw and edit-while-Proposed carry `status = 'proposed'` in the WHERE, so an approval that lands between her read and her write wins.
- **Not verified end to end.** Checked: `tsc`, selftest, 22 assertions on the sums and input checks, and the screen drawn in a browser harness with mock data (both themes, phone width, heaviest and empty). NOT checked: anything that touches the database (the migration, RLS, realtime, the route).
- **The saved text is the agreement, not `lib/designAgreement.ts`.** That file only writes the text at the moment Eli signs. Editing it, or the Setup numbers, afterwards changes nothing either side agreed to. **Bump `AGREEMENT_VERSION` when the wording changes** so both are asked again; her link then shows "not ready" until Eli re-signs.
- After she has agreed, Setup hides the sign button on purpose. Changing the numbers after that moves the tracker's sums away from the signed text; nothing stops it and nothing warns.
- `design_agreements` has no update or delete policy, and the office insert policy allows `party = 'client'` only. Her row is written by the route alone. One designer row per version (unique index).
- She agrees to a fingerprint: the page sends the SHA-256 of the text it showed, and the route refuses if Eli re-signed in between. The page does not poll while she is reading.
- **A link is not proof of who clicked.** The record is her typed name, the details she entered, time, IP and browser, plus the fact that the link was sent to her. Send it to her own phone or email. Not reviewed by a lawyer.

**Files:** `supabase/migrations/20261207120000_design_tracker.sql` · `lib/designTracker.ts` · `lib/designAgreement.ts` · `components/nadines/DesignAgreement.tsx` · `app/api/design/route.ts` · `app/design/[token]/page.tsx` · `app/design/[token]/layout.tsx` · `components/nadines/DesignTrackerView.tsx` · `components/nadines/DesignSection.tsx` · `app/(main)/nadines/page.tsx` · `components/layout/Rail.tsx`.

---

## v1.58.6 — A rental quantity can be a fraction — Nov 23, 2026

**Why.** Lori: "I entered this line item as .5 so the charge comes to the 435 pictured but after saving it gets rid of the quantity value but keeps the other outputs." `WorkOrderPopup` saved rental qty with `parseInt` — `0.5` → `0` → `null` — while the charge (already derived on screen from 0.5 × rate) saved fine. The row looked right until reopened.

- `components/calendar/WorkOrderPopup.tsx`: qty parsed with `parseFloat` (digits and a dot only), same as `calcRentalCharge` already did for the maths.

**Migrations:** `20261123120000_rental_qty_numeric.sql` — `rental_rows.qty` integer → numeric. **Run before the push**: with the column still integer the atomic save would refuse a `0.5`. **Files:** `components/calendar/WorkOrderPopup.tsx`.

## v1.58.5 — Room lock: Lock now is one click — Nov 19, 2026

**What.** Eli: "lets make the lock room button one click. no warning popup." The "Lock … ?" confirm on `/rooms` is removed; Lock now locks at once. Page only, no migration. **Watch-out.** A mis-tap now locks a room with no question asked. It is undone with one click on Unlock, and both are in the log.

---

## v1.58.4 — Room lock: the lock screen is look B, with the logo — Nov 19, 2026

**What.** Eli picked look B of `docs/design-refs/room-lock-screen-options.html` ("B is great lets run it"): logo on a light panel on the left, message on black on the right. Wording: "SESSION PAUSED / Your booked time is up. / To keep working, see the front desk to add time. Overtime is paid before the room reopens. / Your session is still open. Nothing has been lost." Agent only (`main.swift` `buildLockContent`, `LogoView`); `build.sh` ships `fonts/ArchivoBlack-Regular.ttf` (SIL Open Font License, `fonts/OFL.txt`) and an optional `logo.png`.

**Watch-outs.** The logo drawn is Claude's REDRAW of the wave lockup. Put the real file at `scripts/room-lock/logo.png` (dark on clear) and rebuild to replace it. "Still open", not "saved" — the lock saves nothing in Pro Tools. The labels are deliberately not selectable (a selectable label would take the keyboard from the blind PIN). The warning banner still has its old wording. Not compiled or run by Claude; rooms need a rebuild + reinstall.

---

## v1.58.3 — Room lock agent: builds for Intel Macs too; the installer checks it started — Nov 19, 2026

**Why.** First install, on an Intel Mac Pro: "Installed and running", no green dot. The program was built Apple-chip-only and never started; the database side answered correctly when called by hand. **What.** `build.sh` builds arm64 + x86_64 and joins them (`lipo`). `install.command` waits 5s and checks the process; if it is not running it prints the Mac type, macOS version, the log and launchd's last exit instead of claiming success. **Watch-out.** Needs macOS 10.15 Catalina or newer (Intel) / 11 or newer (Apple chip). The first test Mac was a 2013 "trashcan" Mac Pro — Intel, tops out at macOS 12 — so a pass there does not prove behaviour on the rooms' Mac Studios. Existing folders must be rebuilt. Also: every set-up card now has a small **Setup** link that reopens the setup line (it used to vanish once the room had checked in).

---

## v1.58.2 — Room lock page: Encore and Track hidden, everything on one screen — Nov 19, 2026

**What.** Eli: "dont need track or encore on the room lock admin page. we dont operate those now. maybe make it hideable ... all rooms sized so you can see them without scrolling." `HIDDEN_BY_DEFAULT = ['Encore','Track']` in `app/(main)/rooms/page.tsx`; a line under the cards says they are hidden and has Show them / Hide (remembered per browser, `localStorage` key `prsflo.rooms.showAll`). Cards 206 → 184 tall, PIN bar one line, log 220 → 132. No migration; the four rooms keep their rows.

**Watch-outs.** A hidden studio is shown anyway while any room in it is locked or in its warning. When Encore or Track reopen, remove them from `HIDDEN_BY_DEFAULT`. "One screen" is for an office computer; a phone still scrolls.

---

## v1.58.1 — Room lock: the warning banner can be clicked away — Nov 19, 2026

**What.** Eli: "the banner warning should be click out able" and "maybe another 15 minute warning." A click on the banner closes it; it returns at 15 minutes left and at 5, each closable. The banner is now a non-activating panel so the click does not take the keyboard from Pro Tools. **Agent only** (`scripts/room-lock/main.swift`) — no migration, no page change. **A room only gets this after its folder is rebuilt and reinstalled.** Still never compiled or run.

---

## v1.58.0 — Room lock: lock / unlock a room's Mac from the office — Nov 19, 2026

**Why.** COD clients running unpaid overtime at 3am (Eli). Round one: screen lock only, manual, one test room (Paramount · Studio A).

**What.** `/rooms` (Admin → Room lock; owner/manager): a fixed-size card per room with 30-min warning / Lock now / Unlock, the staff PIN panel (show, change), and a log. A Mac agent per room polls the database every 3s and shows a countdown banner (warning) or a full lock screen (locked). The staff PIN clears a lock at the room; it is typed blind — there is no PIN box on the lock screen, by ruling.

**Migration — run BEFORE the push:** `20261119150000_room_locks.sql`. Tables `room_locks` (11 rooms seeded), `room_lock_settings` (one row, random starting PIN), `room_lock_log`. Functions `room_lock_set`, `room_lock_set_pin` (owner/manager), `room_lock_poll`, `room_lock_pin_unlock` (callable without a login, but only with the room's key). Ends with `rooms_ready = 11`.

**Watch-outs.**
- **The Mac agent has never been compiled or run.** Treat the first build as the test.
- The warning banner closes on a click (non-activating panel, so Pro Tools keeps the keyboard) and returns at 15 and at 5 minutes left. Changing `main.swift` means rebuilding and reinstalling on each room.
- Nothing writes these tables directly — there are no insert/update policies on purpose. Add an act by adding to the functions.
- `room_locks.agent_key` is a secret per room. It is visible to owners/managers (the Set-up dialog prints it). The built folder on the Desktop holds it; it is written outside the repo so it cannot be committed.
- `testEscape: true` is baked into every built `config.json` (Control+Option+Command+U clears a lock). Set false before a room is trusted.
- The Mac's mute is the system output mute. Hardware monitoring, the console, the aux cord and a client's laptop ignore it.
- A room card says "Not set up" until its Mac has checked in once (`agent_seen_at`), "offline" after 90s of silence.
- A warning that has run out is treated as locked by the page and the Mac even before the database row flips (the flip happens on the Mac's next check-in).
- The agent's Mac build needs Apple's command-line developer tools (`xcode-select --install`).

**Files.** `app/(main)/rooms/page.tsx` · `scripts/room-lock/main.swift` · `scripts/room-lock/build.sh` · `components/layout/Rail.tsx` · `lib/navMemory.ts` · `supabase/migrations/20261119150000_room_locks.sql` · mock `docs/design-refs/room-lock-options.html`.

---

## v1.57.0 — Calendar ↔ CRM: holds are Hot leads, confirms flip them to Booked — Nov 17, 2026

**Why.** A staff member noticed calendar bookings "also" appear in the CRM and Eli asked whether that was logic or a person. It was logic (v1.37, Sep 18) — but only for *confirmed* sessions. Eli: "a gap we have is last minute sessions that are a client calling and confirming on the spot, go straight to the cal... it does miss the record as an inquiry. when a session gets added to the cal it goes on the CRM based on its status. tentative = hot lead, confirmed = booked, and the CRM auto-switches to booked once we change it on cal."

**The linked string.** One lead per work order, linked both ways (`leads.work_order_id` ↔ `work_orders.lead_id`); the lead's status now **follows the calendar** on every office save:

| Calendar | Lead |
|---|---|
| Hold (tentative days only), client on file, no lead | **Hot** lead written, source Calendar, normal follow-up cadence |
| Any day confirmed / lockout | **Booked** (`keep_hot_until` cleared) |
| Cancelled | **Dead** if it was Booked; **Cold** if it was still a hold |
| Booked session slips back to a hold | stays Booked — un-booking is a human call |

Applies whether the lead came first (Start Booking from the CRM) or the session did. **Behaviour change:** a CRM-started booking saved as a *tentative* used to be marked Booked on first save; it now stays Hot until a day is confirmed.

- `components/calendar/WorkOrderPopup.tsx`: `writeCalendarLead(id, 'booked' | 'hot')`; the post-save CRM block rewritten around `linkedLead = leadId ?? wo.lead_id`. **The client stop now covers holds** (Eli: "force staff to input correctly" — a hold without a client can't write a lead). Tour / Tech / Open Hrs never stop.
- `app/(main)/crm/page.tsx`: a lead that already has a hold on the calendar (`work_order_id` + not Booked) shows **Open Hold** instead of Start Booking and routes to that day — a second Start Booking would double it.

**Migrations:** none. **Watch-out.** Holds now require a client on file before Save — the two-letter client search in the panel. Deleting a work order (not cancelling) still leaves its lead where it was.

**Files:** `components/calendar/WorkOrderPopup.tsx`, `app/(main)/crm/page.tsx`.

## v1.56.1 — A bounced COD invoice goes back to Needs review — Nov 17, 2026

**Why.** Eli: a sent-back invoice on a COD work order (Jibril / Lil Surf) "was kept under the paid tab instead of populating" — the COD hub opens on Balance due + Needs review, so a row the owner had bounced sat in Paid where nobody looks by default.

- `lib/billing.ts` `deriveBucket`: new `rejected` arg. COD + step 2 + a standing rejection → `review`. Billing rows were already in In progress; unchanged.
- `nextAction`: the "owner already looked, no button" guard now covers a COD row in `review` as well as `paid`, so the bounce still stays out of the approval queue. Badge still reads **Not approved**; the flag still carries the note; dropping the corrected invoice clears the rejection and the row goes back to Paid → Approve, as before.

**Migrations:** none. **Files:** `lib/billing.ts`.

## v1.56.0 — Business registration — Nov 16, 2026

**Why.** Eli: "i have a registration form on my platform for new clients. it's mostly geared toward COD individuals, but i need one focused for businesses and indie labels. what's important is to gain contact info for reps for payment, admin personnel and the most important acknowledging our terms and conditions and email/text campaign opt in." After the mock: "combine admin/billing person into one. theres never two." Registration page keeps its own skin for now ("old ui but info is good").

**What.** A second form behind the same `/register/<token>` link. The **token decides which form opens** (`registration_tokens.kind`). "Send Reg" / "Send registration link" now open a small Individual · COD / Business picker first (`RegKindModal`); the copy / email / text panel after it is unchanged. Billing leads, which previously had no reg button at all, now get one (defaults to Business).

- `app/register/[token]/BusinessForm.tsx` (new): company (name, kind, website, address) → **one** billing & admin contact (name, email, phone, optional "invoices should go to") → *PO required? yes / no / sometimes* → *send invoices by email / portal / both* → A&R contact(s), "+ Add another" up to 4 → T&Cs signed **for the company** (agree + "I am authorised" + printed name + title) → email opt-in + SMS opt-in for the signer, each its own unticked box. No photo ID, no Instagram, no "how heard". Own conflict screen (billing email already on a client → Use & Link / Create anyway) and success screen.
- `app/register/[token]/ui.tsx` (new): Header / SectionLabel / Input / TermsScroller etc. moved out of `page.tsx` so both forms share them; `Segmented` and `CheckRow` added. `page.tsx` reads `kind` from the GET and hands business tokens to `BusinessForm`.
- `app/api/register/route.ts`: GET returns `kind`; POST action **`submit_business`** (`submitBusiness()`): creates a `label` client (or updates it when the token was minted from an existing label's profile), inserts `client_contacts` (billing → `contact_type 'admin'`, role `Billing / AP`; A&R → `'anr'`, role = their title), creates an **`ap_profiles` row named after the company** carrying the PO / send-method / invoices-to answers and links it via `clients.ap_profile_id` — so the invoice's AP card reads them from day one. If a procedure with that name already exists it links instead of clobbering. Opt-ins only ever turn ON; SMS writes `sms_consent_log` exactly as the individual form does.
- `components/shared/RegKindModal.tsx` (new). Wired in `app/(main)/crm/page.tsx` (Send Reg + Resend) and `components/clients/ClientProfile.tsx` (Registration section now shows for labels too).
- `components/shared/RegViewModal.tsx` + `app/register/view/[clientId]/page.tsx`: a label's Registration Record / print view shows company, contacts, invoicing answers, signer + title, email opt-in — no ID block.
- `lib/terms.ts`: `EMAIL_CONSENT_TEXT`. `lib/supabase.ts`: `Client` gains `email_opt_in/_at`, `business_kind`, `website`, `terms_signer_title`.

**Migrations:** `20261116120000_business_registration.sql` — `registration_tokens.kind` (default `individual`, so every link already sent keeps working), `clients.email_opt_in/_at`, `business_kind`, `website`, `terms_signer_title`. Run before the push.

**Watch-outs.** The signer's printed name goes in `clients.signature_url` (same column the individual form uses) with the title in `terms_signer_title`. The billing contact's email/phone double as the label's own `email`/`phone` (that is what "Billing email / phone" on a label profile shows). Email opt-in is a new positive flag beside the older `email_opt_out` suppression — campaign lists should honour both. `ap_profiles.name` is unique: the company name is the key.

**Files:** `app/register/[token]/{page,BusinessForm,ui}.tsx`, `app/api/register/route.ts`, `app/register/view/[clientId]/page.tsx`, `app/(main)/crm/page.tsx`, `components/clients/ClientProfile.tsx`, `components/shared/{RegKindModal,RegViewModal}.tsx`, `lib/{terms,supabase}.ts`, `supabase/migrations/20261116120000_business_registration.sql`, `docs/design-refs/business-registration-options.html`.

## v1.55.2 — Package-window queue cards: status moves up, money has the foot — Nov 13, 2026

**Why.** Eli: "some ui issue here" — since v1.52.2 the card foot carries Total + Due and the status word no longer fit beside them. Cards 156 → 176 wide, 66 → 72 tall; status sits top-right next to the card number; the foot is money only. (Entry backfilled Nov 16 — it shipped without one.)

**Migrations:** none. **Files:** `app/(main)/billing/page.tsx`.

## v1.55.1 — The All-Stars pill is visible again — Nov 12, 2026

**Why.** Eli: "can't see allstars." On All Leads, the ★ All-Stars pill had no background fill (every other pill carries a status colour), so it rendered as `.c-pill`'s dark chip-ink text on the dark panel at 55% opacity.

- `app/(main)/crm/page.tsx`: off = ink on `--c-wash2` at 80%; on = ink pill with bg text, like a pressed tab. Clients tab unaffected (its All-Stars is a normal tab).

**Migrations:** none. **Files:** `app/(main)/crm/page.tsx`.

## v1.55.0 — "PO requested" mark on Awaiting PO rows — Nov 12, 2026

**Why.** Lori (via Eli): a way to tell the invoices she has already sent out to the label to request a PO from the ones just approved and not yet chased. "Not a rule, just a manual indication."

- Migration `20261112150000_wo_po_requested.sql`: `work_orders.po_requested_at timestamptz`, `po_requested_by text`.
- Awaiting PO rows (billing pipeline) carry a chip in the flag cell: grey **Request PO** until tapped; then **PO requested · LB · Nov 12** (lit cold); tap again to undo. `setPoRequested` in `lib/billing.ts`. `recordPoNumber` clears it — the PO landing ends the chase. Untouched rows stay plain, so they stand out.
- Nothing reads the mark: no sort, no count, no Flo line. It is the office's own note to itself on the row.

**Migrations:** the one above (run before the push — the hub's select names the columns). **Files:** `lib/billing.ts`, `app/(main)/billing/page.tsx`, `styles/globals.css`, the migration.

## v1.54.1 — Reopened = In progress; reopen takes the invoice off; adding a day reopens — Nov 12, 2026

**Why.** Lori, WO-1510: completed after three days, invoiced and ready to go; the session extended; she reopened it to add a day; the hub kept reading **Needs invoice**. Eli: "it should be in progress … when we reopen, any invoice attached is now irrelevant and should be removed automatically."

- **`lib/billing.ts`:** a reopened, not-completed row reads **step 0** (Needs review / In progress) whatever its billing state, as long as it has not been Sent. Replaces the v1.45.4 rule that dropped it to step 1 — "Needs invoice" was the wrong word for "the session isn't over." Derived, nothing written.
- **`WorkOrderPopup.detachOnReopen`:** Reopen now removes the attached invoice (file stays in storage; the row loses it), clears the approval, rejection and billing state, and says so in the toast. Guarded in the database: never past Sent/Paid — the filter refuses those and the toast says to use Pull it back. Re-completing lands at Needs invoice the ordinary way.
- **Adding a day to a completed WO reopens it** (`confirmAddDay`, office only, confirm first): same stamp, same detach as the Reopen button. That is exactly the 1510 path.
- Hub chip reads "Reopened · <who>" and adds "· recheck the invoice" only when a doc is still on the row (older reopens).
- Discussed, parked: money changes without a reopen (completed WOs are fully editable; the "Changed since invoiced" flag covers them). Eli's idea — any change to the bill on a completed WO reopens it on Save, with a confirm — is on the TODO as an idea, not a plan.

**Migrations:** none. **Files:** `lib/billing.ts`, `components/calendar/WorkOrderPopup.tsx`, `app/(main)/billing/page.tsx`.

## v1.54.0 — TV walls: one shared probe per building; proxy never parks on a 5xx — Nov 11, 2026

> **Correction (Nov 18).** The diagnosis below was wrong about the cause and the path. The panels do not use `scripts/display-proxy.mjs` — there is no display machine in the buildings; they go through the `prsflow-display` WordPress plugin (`wordpress/prsflow-display-proxy.php`) on paramountrecordingla.com. The outage was that site's `nav-forge` plugin fatal-erroring (host error log). The probe route and `lib/displayHash.ts` are real and stay; the shared poll + 5xx retry still need to be ported into the PHP plugin (TODO, Nov 18).

**Why.** Every wall went to "503 Service Unavailable" at 5:26 PM; `/display/*` returned Vercel's "This request was blocked · 403" in a browser while the app itself was fine — Vercel's abuse protection on a path that eleven panels polled every 15s (~63k calls/day; the Oct 6 TODO). The proxy also passed the error page straight to the panels, which never retry on their own, so the walls stayed stuck after the block lifted.

- **`app/display/probe/route.ts`** — every room's wall hash in one JSON call (two queries, all rooms; split per room in memory). `lib/displayHash.ts` now holds the column lists, the window maths and the hash so the per-room page and the probe compute identical bytes (or a wall would reload forever). The room route imports from it; no behaviour change there.
- **`scripts/display-proxy.mjs`** — fetches `/display/probe` every `PROBE_MS` (10s), answers each panel's `?probe=1` from memory. Vercel sees one call per building per 10s instead of one per panel per 15s (four buildings ≈ 35k/day → well under the trip point, and the real number is the page loads, which only happen on change). Page HTML is never cached. Stale (>60s without a good probe): a panel gets its last known hash, so an outage does not make every wall reload every 15s; unknown → 'unavailable' → one reload into the Reconnecting notice. A 5xx from upstream now shows the auto-refreshing Reconnecting notice instead of the raw error.
- Rejected: Supabase realtime on the panels (Android 4.4 WebView, no TLS to Supabase either — the same wall that forced the proxy). Rejected: per-building probes — one small page for all rooms is simpler and a panel can move buildings.

**Not code:** the Vercel Firewall needs a **bypass rule for `/display/*`** (Project → Firewall → Rules). The probe change stops the walls from tripping it again; it does not lift a block already in place. **Restart the proxy on every building's machine** after the push — the walls keep working on the old script until then (they just keep forwarding probes). **Migrations:** none. **Files:** `app/display/probe/route.ts`, `lib/displayHash.ts`, `app/display/[room]/route.ts`, `scripts/display-proxy.mjs`.

## v1.53.3 — Financials: the owner check runs once, not 55,000 times — Nov 11, 2026

**Why.** Eli: "the financials are not working" — "Loading revenue history failed: canceling statement due to statement timeout."

- **Cause.** `financial_history` (~55k rows) is behind `using (get_my_role() = 'owner')`. Postgres evaluates the policy per row and `get_my_role()` is a SECURITY DEFINER lookup that is not inlined, so one Financials load did 55k profile lookups and crossed Supabase's 8s statement timeout. The archive was smaller when the policy was written (Aug 20).
- **Migration `20261111170000_financial_history_policy_once.sql`:** same policy, written `using ((select public.get_my_role()) = 'owner')` — evaluated once per statement as an InitPlan. No code change.
- Rejected: making the rollup RPCs SECURITY DEFINER with an in-function owner check — the Aug 20 reasoning (the aggregate is exactly as sensitive as the rows) still holds; the policy stays the gate.

**Migrations:** the one above (run by hand). **Watch-out:** every other policy that calls `get_my_role()` has the same per-row shape; they guard small tables today. If any table approaches tens of thousands of rows (shift notes, activity, duties log), wrap its policy the same way first. **Files:** the migration.

## v1.53.2 — Save merges what others changed first — Nov 11, 2026

**Why.** Lori's note (via Eli): "Tristan's submitted times on mgmt WOs don't show up on my computer … if mgmt updates client actual times on their computer it looks like it is not updated on my end." The work order's live feed (Aug 16) merges remote changes field by field — but a desktop tab's realtime socket can drop quietly (Chrome throttling; missed events are never replayed), so a long-open WO goes stale with no sign. Worse: its Save wrote every field back, stale ones included, over the other person's work. No check at save time that the database had moved.

- `handleClose(close, afterMerge)`: before validation, office saves call `refreshFromDb()` (the same per-field merge the live feed uses — your edited fields win, everything else is the database's). If anything moved, a warm line says so at the top of the work order ("Someone else changed this work order since you opened it (2:04 PM). Their changes were merged in before saving — your own edits were kept."), the merged render is awaited (`presaveResolveRef`, 400ms fallback), and the save re-enters via `handleCloseRef` so it builds its payloads from the merged state.
- `refreshFromDb` now returns `{ changed, at }`: rows compared on the human-edited fields as strings by id (`canon`), the header on `updated_at` against the last seen. A whole-row compare would have called every save "changed" (the baseline is sometimes set from local state).
- Runners are exempt (their save path is the phone's; the office owns structure).
- Rejected: a hard conflict dialog ("someone changed this — reload?"). The merge already knows which fields are yours; a dialog would make Lori re-do work the app can do.

**Migrations:** none. **Watch-out:** the merge is per field, so two people editing the SAME field still lose one of them (last save wins) — the notice shows, but it does not say which field. **Files:** `components/calendar/WorkOrderPopup.tsx`.

## v1.53.1 — Approval box sizes to its rows — Nov 11, 2026

**Why.** Eli: "approval box is not auto sizing. staying too big." The strip was a fixed 286px (Oct 12 fixed-box rule; Oct 26 "five rows tall"), set when a row was one line. v1.52.2's Total / Balance due pair made rows ~64px, so two rows left a block of air and five would not have fit.

- The box is now as tall as its rows, capped at five (`maxHeight: APPROVAL_ROW_H * 5 + 6` on the list; a sixth scrolls inside); Show all lifts the cap. The pills and the list below move up with it — the Oct 12 reason for fixing the height (the box pushing the pills around as rows came and went) is accepted as the lesser evil now that a row is two lines.

**Migrations:** none. **Files:** `app/(main)/billing/page.tsx`.

## v1.53.0 — Notes is a button on the billing row — Nov 11, 2026

**Why.** Eli: "the far right little pencil and the orange dot doesn't work for me. since we have room I want there to be a notes button to the left of flags. grey if no notes and lit up if notes. hover to see notes preview, click to open and write." Mock `docs/design-refs/row-notes-button-options.html`; ruling: A.

- `NotesButton` in `components/billing/CollectNotes.tsx`: its own 72px column between Client & session and Flag (header says Notes). Grey outline "Notes" when empty; lit ink pill "Notes · N" when not. Desktop hover (220ms) → card with the newest three (initials · time · body), "and N more", "Click to open and write"; fetched on first hover, cached, dropped when the live count changes. Click → the existing `CollectNotesModal`. Touch devices: no hover card (`@media (hover: none)`), tap opens the pop-up.
- The ✎ + orange dot leave the ⋯ cell; last column 48 → 34px. All six `.c-brow` grid variants gained the column.
- The Sept 24 ruling (the row carries no note text) holds: the preview is a hover card, one step off the row.

**Migrations:** none. **Watch-out:** `public/billing-sop.html` still draws the ✎ + dot in its hub screens (`.scr-cod .c-bnoteg`) — redraw with the SOP pass already on the TODO. **Files:** `components/billing/CollectNotes.tsx`, `app/(main)/billing/page.tsx`, `styles/globals.css`, the mock.

## v1.52.2 — Approval rows show Total and Balance due — Nov 11, 2026

**Why.** Eli, looking at three rows in "Ready for your approval": "two have been paid and have a 0 balance, one has a small balance, but on the line you see the total amount … we need to see the balance on these lines, not the total. or both … base your decisions on enterprise accounting software." Mock `docs/design-refs/approval-amount-options.html` (A: total + status subline; B: balance as the big number; C: Amount · Paid · Balance columns). Ruling: "how about even simpler. total and balance due."

- `TotalAndBalance` in `app/(main)/billing/page.tsx`: two labelled figures on every approval row, always — **TOTAL** and **BALANCE DUE**. Balance reads hot when anything is owed, **green $0.00** when paid (14:48 — a dim $0.00 read as nothing). The drift ⚠ stays on the total. The package window's queue cards get the compact pair (mono, "Due").
- Rejected A's "no subline on an unsent label invoice" rule — Eli wanted no rules: both numbers, every row. Rejected B (a paid COD reads as a big $0.00 in a queue of unfinished things) and C (a header row in a strip that is one loose line per invoice).

**Migrations:** none. **Files:** `app/(main)/billing/page.tsx`, `docs/design-refs/approval-amount-options.html`.

## v1.52.1 — A day can hold several rooms/times, each its own row — Nov 11, 2026

**Why.** Eli, right after v1.52.0: "a card can hold multiple rooms, correct? … 2 4-hour sessions in one day in one room … accurately without having to have one entry on the card that spans the whole time." The v1.52.0 rule (one row per WO + date + room) would have refused exactly that.

- **Index widened** to `(work_order_id, date, studio, coalesce(from_time,''))` — migration file `20261111140000` rewritten in place (Eli ran the swap at 14:30; the narrower index is dropped by it). A split shift has two starts → allowed. The race duplicate is identical → still refused. The card's **Duplicate row** pill keys on room + start to match.
- **Day sheet:** each room block has **× delete row** (two-step "Delete row?", `deleteStRow`, office only, hidden on the last room — that is "delete day" on the card). **+ Add room / time** beside + Add engineer adds a row to this day in the same room with **blank times** (`addStRows` gained `blankTimes`; copying the first row's start would be an identical row).
- **Desktop day card:** with several room rows (and no blanket), one line per row — room · times · hours · rate — instead of the first row standing in for all. Single-row card unchanged.
- Rejected: a per-row × on the card face itself — the card's editing surface is the day sheet (Sept 1 precedent), and the sheet is one tap away.

**Migrations:** the rewritten `20261111140000` (already run). **Watch-out:** `confirmAddDay` (+ Add studio time) still skips a date the room already has — the in-sheet button is the route for a second row on the same day. **Files:** `components/calendar/WorkOrderPopup.tsx`, the migration.

## v1.52.0 — No duplicate day rows: the database refuses them, the card shows them, Delete day is findable — Nov 11, 2026

**Why.** WO #35040 (Doechii, Ameraycan B, Nov 9–11) showed a tentative Wednesday card on the displays and Eli's phone but not his computer, and the work order showed three clean days. SQL: Nov 10 and Nov 11 each had TWO `studio_time_rows`, both copies created in the same second (2026-11-10 07:26 UTC); a save the next afternoon then projected the un-statused Nov 11 copy as its own one-day tentative card. The desktop grid merges a WO's cards in one room into one bar, so it hid the stray; phone and displays draw cards raw. Eli: "we shouldn't have anything built that hides things like this" and "there was no way to delete a day."

- **Cause.** Three read-then-insert paths in `WorkOrderPopup.initWO` / the date-range effect ("which dates exist → insert the missing ones") with no database rule. Two clients opening the WO together both insert. The day-rate-only dedup from v1.48.1 deleted copies silently on open; hourly WOs got neither cleanup nor warning.
- **Migration `20261111140000_studio_time_rows_no_duplicate_days.sql`:** partial unique index `(work_order_id, date, studio) where studio <> '' and date is not null`. Staff lines (studio '') are exempt. The losing insert now fails with 23505; all three paths already reload from the database right after, so the winner's rows show up for both clients. The index refuses to build while doubles exist — **sweep first** (box in the chat / TODO).
- **The silent dedup is gone** (initWO day-rate step 2). Nothing is deleted on open any more.
- **Day card:** a second row for the same date + room wears a red **Duplicate row** pill with its own ×. Visible, never tidied away.
- **Delete day** reads "× delete day" in red beside ✎ edit (was a 13px × beside it). Same two-step "Delete day?" confirm, same `deleteDayRows`.
- Rejected: an upsert with `ignoreDuplicates` — PostgREST cannot target a partial unique index's predicate, so the insert-and-tolerate-23505 shape is the one that works. Rejected: keeping the dedup "just for day-rate" — a delete nobody asked for is the thing being removed.

**Migrations:** the one above, AFTER the sweep. **Watch-out:** if the sweep ever finds a legitimate same-room-same-day pair (a split shift entered as two rows), say so before running the index — those would need the second row to carry a different room or be merged. `lib/seedStudioTimeRows.ts` already skips existing dates, so + Seed is unaffected. **Files:** `components/calendar/WorkOrderPopup.tsx`, the migration.

## v1.51.1 — Deleted WOs is a tab beside Removed holds — Nov 9, 2026

**Why.** Eli asked where deleted work orders were (⋯ at the top right → Deleted work orders), then: "deleted WOs should be beside removed holds." A parked pile next to a parked pile; one place for everything that was taken away.

- Billing Hub bin strip: a **Deleted WOs** tab after Removed holds, with the count of not-yet-recovered entries. Same three roles (owner / manager / billing). `parked: null | 'holds' | 'deleted'` replaces the `holdsView` boolean; the invoice list hides (not unmounts) under either, as before.
- `components/billing/DeletedLog.tsx`: new `DeletedPanel` — the modal's list drawn inline as a `.c-panel`, same Recover → "Put it back" confirm. `DeletedLogModal` stays exported but is no longer mounted anywhere (the SOP walkthrough still draws it — see TODO).
- The ⋯ menu loses "Deleted work orders" (blank work order stays). Delete-confirm and toast text now point at the tab. `lib/testBatches.ts` v143-hub-log step updated.
- The page loads both piles in one `loadHolds` (two reads, `Promise.all`) on the one `deleted_work_orders` channel; the modal's `deletedVersion` bump is gone with the modal.

**Migrations:** none. **Watch-out:** `public/billing-sop.html` walkthrough and the v1.43.2 line in `public/sop.html` still describe the ⋯ route. **Files:** `app/(main)/billing/page.tsx`, `components/billing/{DeletedLog,RemovedHolds}.tsx`, `lib/testBatches.ts`.

## v1.51.0 — Nav memory: pages remember where you were, return pill, open in new window, calendar peek — Nov 9, 2026

**Why.** Staff, via Eli: "Say you're in the billing hub and you need to look at the calendar real quick … when you come back it just defaults to the front page and it doesn't stick to where you are." Cause: the hub's view and bins (and the calendar's week, the CRM's view) lived in React state — leave the page, it's gone. Mock: `docs/design-refs/nav-memory-options.html`. Eli: "yes lets do a-d".

- **A · Addresses.** `lib/navMemory.ts` — `useAddress()` writes a page's position into its query with `history.replaceState` (no navigation, no re-render) and remembers it per device under the page's path. Billing: `?v=billing|cod|tenants|financials`, `?tab=` on Billing, `?bins=a,b` on COD. Calendar: `?cv=day|studio|grid`, `?d=YYYY-MM-DD`, `?loc=`. CRM: `?t=leads|clients|registrations`, `?cv=<view>`. Default state leaves a clean address. One-shot deep links (`?newBooking=`, `?lead=`, `?clientId=`) are never remembered and are left alone while present.
- **Rail.** Every link points at the remembered address for its page, not the bare path (`hrefFor`, read after mount so server and client agree). The phone bar's CRM / Calendar shortcuts too. A link that carries its own query (tech's `/daily-ops?tab=flags`) is left as-is.
- **B · Return pill.** `components/layout/ReturnPill.tsx`, mounted once in `app/(main)/layout.tsx`. "← Back to Billing hub · Needs review" when you arrived from another page; one level deep, never a trail; ✕ dismisses; ↗ opens the previous page in a new window. It also keeps the one-hop history (sessionStorage) that makes it work.
- **D · Open in a new window.** `components/layout/LinkMenu.tsx` wraps every rail row: ↗ on hover (desktop, `@media (hover: hover)`), right-click menu (Open · Open in new window · Copy link), long-press 550ms on touch → same menu. The ↗ is a sibling of the link, never nested in it.
- **C · Calendar peek.** `components/calendar/CalendarPeek.tsx` — ▤ Calendar button in the Billing Hub and CRM page tops slides this week over the page (read-only, one `bookings` read per week shown, no realtime channel). Drawn like the grid view (Eli, 14:23: "same style as the grid view"): `.c-calloc` location bands, one zebra row per room, seven day columns with the grid's tick lines, today tinted, and the calendar's own chips (`.c-ev` + `sessionFillClass`, Archivo name, mono time) spanning the days they run; overlapping sessions in a room stack and the row grows. The grid's look, not its code — no spine bars, no zoom. ‹ Today ›, Open calendar, ↗, ✕; tap a day or session → `/calendar?cv=day&d=…` with the pill pointing back.
- Rejected: in-app browser-style tabs (pages would stay mounted together — one-realtime-channel-per-table-per-page, iPad memory; the browser has tabs, D points at them). Rejected: a breadcrumb trail (the rail is the trail).

**Migrations:** none. Nothing in the database — localStorage (per-device address memory) and sessionStorage (one hop). **Watch-outs:** the calendar's position params are `cv`/`d`, not `view`/`date`, because `?date=` already belongs to the new-booking deep link. CRM's view and selected lead still persist in sessionStorage as before; the address wins when it says something. **Files:** `lib/navMemory.ts`, `components/layout/{ReturnPill,LinkMenu}.tsx`, `components/calendar/CalendarPeek.tsx`, `components/layout/Rail.tsx`, `app/(main)/layout.tsx`, `app/(main)/{billing,calendar,crm}/page.tsx`, `styles/globals.css`, `docs/design-refs/nav-memory-options.html`.

## v1.50.2 — Owners other than Eli no longer see staff misses in the briefing — Nov 9, 2026

**Why.** Eli, Nov 9, from his phone: the red "Fernando missed valley checks" / "Lori Beth missed the follow-up list" lines and the orange review line were showing to Adam and Mike. "They only use the phone to look at the cal, or stop in. I don't want them dealing with staff and I don't want them to see staff failures."

- `app/(main)/page.tsx`: new `ownerLite = isOwnerHere && !isEli`. For them the statement drops `alertLines` (duty misses, anomalies, COD-balance line), the `reviewLine`, the neutral `calmLine`, and the "N things need you today" synopsis. In its place a coda of their own: "N work orders waiting on your approval." or "Nothing needs you today." The "We landed …" line stays.
- Full briefing window: `isOwnerRole` is now `isEli` only, so a non-Eli owner sees the shared part and nothing else — no "Across the seats", no "What each seat was told".
- Unchanged: the money tiles (COD out, WOs need review), approvals strip, calendar. The staff-miss lines still go to Eli, the manager and billing as before.

**Migrations:** none. **Watch-out:** the 8:50 AI briefing's `shared` section is what the other owners now read in full — if the cron ever writes a staff miss into `shared` rather than a seat slice, they will see it. **Files:** `app/(main)/page.tsx`.

## v1.50.1 — $0 COD work orders with an invoice reach the approval bin — Nov 6, 2026

**Why.** Eli, Nov 5: three COD rows (WO-1294, WO-1214, WO-1079) read Needs approval but never showed in "Ready for your approval" and could not be approved from the package window either. All three have a $0 total.

- `deriveBucket` (COD branch) sent a step-2 COD row to Paid only when `grand > 0`; a $0 total went to Needs review. `billingStage` has no total gate, so the badge said Needs approval; `nextAction` only hands out Approve from the Paid bin, so the strip, the package window and the Rail count all skipped it. Gate dropped: an invoice on a COD row means Paid, whatever the total. Eli: "every COD, even a zero balance COD, needs to be reviewed … once we approve it, it's marked paid and it's done." A $0 COD with NO invoice still goes to Needs review (nothing entered is not a balance).
- Rejected: fixing the badge instead (Needs review until charges are entered). A COD the office completed and invoiced is the owner's to look at even when it is a comp.

**Migrations:** none. **Watch-out:** `row.total > 0 ? … : '—'` still renders a dash for the amount on these rows — by design; if $0 is wrong on them, that is a missing-charges problem on the work order, not this fix. **Files:** `lib/billing.ts`.

## v1.50.0 — Blanket days: OT by the hour; no per-room math on screen; multi-room card header — Nov 5, 2026

**Why.** Eli, WO-1469 Wed Nov 4 ($15k/day blanket, 7a–12a, 7a–7p covered, OT $1,500/hr): "I know that we worked it out to where it's allocated per room based on the rate of those rooms. But I think that's really confusing … for our financial analytics, yes, we need that, but I don't think that needs to be facing for my staff. It just needs to be super simple, 15K for the day … If they go overtime, you just put in the overtime and it calculates it just like a regular single day." Plus "some ui issues on multi room cards. spacing issue." Mock: `docs/design-refs/blanket-ot-options.html` ("yup its good").

- **OT by the hour** (`lib/woBundles.bundleOt`): a blanket carries **OT rate**, **covered hours** (blank = 12) and an optional **OT-hours override**. Auto hours = longest booked span among the day's rooms − covered (booked, not "actually here" — the house rule). Amount = hours × rate. Allocation, the readout and the save all use it; `ot_amount` is WRITTEN from it on save so billing/PDF/allocation-on-load keep reading one number. A blanket with no OT rate keeps its old typed dollar OT (shown as "typed", replaced once a rate is set). → all days carries rate + covered + OT rate, not a typed override. Tested: 17h booked, 12 covered, $1,500 → 5h, $7,500; override 3h → $4,500; covers 10 → 7h, $10,500.
- **Staff never see the split**: the blanket line in ✎ Edit (table view and day sheet) is Rate/day · Covers __h · OT $__/hr · __h = $__. Removed: rack total, "% off rack", per-room shares, the "shares $X ✓" check. The allocation itself is unchanged and still feeds Financials, room numbers and SRS.
- **Day card (desktop)**: 3+ rooms get their own wrapping line with the date under it ("Wed, Nov 4 · Blanket — all 5 rooms") — five rooms used to run past the 340px column into the status buttons and cut the date to "Wed, N". Blanket rate reads "$15,000/day covers 12h"; an amber **OT 5h × $1,500 = $7,500** line under the times; the right panel's OT line shows the blanket's OT (bundled rows carry ot_hours 0, so it was hidden though the total included it). Phone card unchanged.

**Migrations:** `20261105120000_wo_rate_bundles_ot_rate.sql` (ot_rate, covered_hours, ot_hours_override — run BEFORE the push: the save RPC writes these columns). **Watch-out:** the Seed panel's blanket path still writes typed `ot_amount` only. **Files:** `lib/woBundles.ts`, `components/calendar/WorkOrderPopup.tsx`.

---

## v1.49.1 — Runner notes: the note box can't swallow the screen — Nov 4, 2026

**Why.** Elie couldn't submit his closing notes ("wasn't able to close out of the text box … or scroll up or down"). Screenshot: the composer's rich-text box grows with every line and had no cap, so a long closing note made it taller than the phone. Send, 📷 and the task chip were pushed below the bottom edge, and the notes room is a fixed-height screen where only the feed scrolls — no way to send, close, or scroll. (He'd also attached photos; those upload full size with no timeout — background upload is parked in TODO.)

- The editor caps at ~a third of the screen in the room (`32dvh`; 240px inline) and scrolls inside; the buttons always stay reachable.
- Tapping the feed blurs the editor (puts the keyboard away).

**Migrations:** none. **Files:** `components/runner/RunnerNotesChannel.tsx`.

---

## v1.49.0 — Readable backup v2: sections, bins, today first — Nov 3, 2026

**Why.** Eli, after the first good runs: "we need the backup billing section to also show the invoice number … would be great to have bins in billing for each category … for cal, excel sheet too hard to read … overall very hard to read. i know its just reference, but my team is young."

**What.** Every tab is now SECTIONS: a coloured band with a plain-English title + count, then a short table. No filters (they slice across sections); only the header row freezes (a frozen first column eats a phone screen). 11pt type, fewer columns.
- **Start here** (was Read Me): Updated time on top, one line per tab, a phone tip.
- **Calendar**: lockouts/tenants listed ONCE in a band at the top with their date range (a month lockout used to fill every day); then **Today**, Tomorrow, each day as a band ("TUESDAY, NOVEMBER 3 · 3 sessions"); the past 30 days below a divider, most recent first. Columns: Time · Studio ("Paramount – Studio A") · Client · Artist · Staff ("Eng: Tom · Asst: Sierra") · Status · WO # · Notes. Cancelled is crossed out.
- **Billing → two tabs, Labels and COD**, in the hub's own bins (`tabsFor(pipeline)` order, + Closed) and the hub's own in-bin order (`sortBucket`). Band shows count, $ owed, and what the bin means. Per-bin totals. **Invoice # is column 2**, beside WO # (it was column 11 of 14).
- **Leads**: bins by status, Hot → Not contacted → Warm → Leasing → Cold → Booked → Did not book.
- **Tenants**: This month / Last month / Next month bands with $ not paid and late count.

**Rejected:** a tab per billing bin (11 tabs — unusable on a phone); a room-by-day calendar grid (11 room columns don't fit a phone). Mock: `docs/design-refs/readable-backup-v2-sample.xlsx` (sample data, rendered and checked).

**Migrations:** none. **Files:** `scripts/readable-backup.ts`.

---

## v1.48.3 — Readable backup: folder goes inside the JSON folder when its parent is hidden — Oct 30, 2026

**Why.** Second live run: data loaded (leads 625, calendar 365, billing 223, tenants 24), then `Could not find the parent of the JSON backup folder`. The service account is shared on the JSON folder only; Drive omits `parents` for a folder you were shared into.

**Fix.** Fall back to creating "PRSFlo – Readable Backup" INSIDE the JSON folder. Sharing that subfolder with staff exposes only it (Drive access is inherited down, never up). Read Me "Where" line reworded. **Still untested live:** the Sheets upload/convert and, from the second night, `files.update` replacing "Latest" in place.

**Migrations:** none. **Files:** `scripts/readable-backup.ts`.

---

## v1.48.2 — Readable backup: first live run fixed — Oct 29, 2026

**Why.** The first nightly run failed: `Loading leads: column leads.updated_at does not exist`. The script's column list was built from `lib/supabase.ts`'s `Lead` type, which lists `updated_at` — the table never got it.

**Fix.** Leads and bookings read with `select('*')`, so a type that drifts from the schema can't break the backup again (a missing column prints blank). "Closed leads touched in 90 days" now means created or last contacted in 90 days. **Watch-out:** the `Lead` type's `updated_at` is still wrong — anything else that selects it by name will fail the same way. Staff-facing: nothing (no VERSIONS entry).

**Migrations:** none. **Files:** `scripts/readable-backup.ts`.

---

## v1.48.1 — Opening a day-rate work order no longer deletes staff lines and second rooms — Oct 29, 2026

**Why.** Lori (WO-1113): "Rob is still not being saved … once you exit and go back in it removes him from first day."

**Cause.** `initWO`'s day-rate reconciliation (runs on EVERY open when the booking is day-rate) de-duplicated `studio_time_rows` by **date alone**, keeping the earliest row per date and DELETING the rest from the database. A day legitimately has more than one row — a separate staff line (`studio ''`) and/or a second room — so every open silently deleted them. WO-1113's booking is day-rate (its rows carried `rate_daily 3750`), so Rob's staff line on day 1 was deleted each time it was reopened.

**Fix.** Dedup keys on **date + room** (`toStudioLetter`), and rows with no room (staff lines) are skipped entirely. "Missing dates" coverage now counts any row on a date.

**Watch-outs.** Rows already deleted are GONE from the live DB — they exist only in the nightly JSON backups. Any day-rate WO with a second room on the same day or a separate staff line, opened since this code shipped, may have lost them. A check query is in the Oct 29 chat / TODO.

**Migrations:** none. **Files:** `components/calendar/WorkOrderPopup.tsx`.

---

## v1.48.0 — The 3% card fee follows the payment, not the client — Oct 28, 2026

**Why.** Eli (WO-1432): "did we make a rule where there's never a 3% added to billing invoices? … the 3% fee needs to be available for all payments. its a payment thing, not client type. billing is 99% ACH and wire so thats why we may have built this." No such ruling exists — the fee was SCOPED to COD when it was built (2026-08-26, migration `20260826160000`: "3% card surcharge on COD work orders"), because labels pay by ACH/wire.

**What.** Four `isCodWo &&` gates removed in `WorkOrderPopup.tsx`: `collectCard`, `collectAmountFor`, `withCardFee`, `payRowWarning`. A Credit/Debit payment on ANY work order now gets the 3% on top (still waivable per payment, same as COD). The Collect box on a billing WO now shows the card line too, and its first line reads "ACH · wire · check — invoiced, nothing to collect at the desk".

**Already right, untouched:** `computeWoTotals` adds Σ `fee_amount` on any WO; the invoice PDF prints "Card fees (3%)" whenever present; the hub/My Day loaders select `fee_amount`.

**Watch-outs.** Old billing card payments keep the $0 fee they were saved with — loading never re-derives a fee (`withCardFee` runs only on method pick / amount blur / the warning's fix tap). Retyping the amount on such a row WILL add the 3%; waive it on the row if that payment shouldn't carry one.

**Migrations:** none (the column comment on `payment_rows.fee_amount` still says "COD + Credit/Debit only" — stale wording, harmless). **Files:** `components/calendar/WorkOrderPopup.tsx`.

---

## v1.47.9 — Day → Hour toggle keeps the hours (WO-1113 showed $0) — Oct 28, 2026

**Why.** Eli: WO-1113 (Invoke recording), first two days $375/hr 9a–1p showed $0 for the day. The rows (SQL in chat) were `row_rate_type 'hour'`, `rate 375`, `rate_daily 3750`, **`total_hours NULL`, `charge NULL`**; the third day, whose times had been retyped, had 4 / 1500.

**Cause.** `toggleRowRateType` Day → Hour derived `hrs` for the charge but never wrote `total_hours` — a day row carries NULL there. The next hourly recompute (`updateStRow` on a rate edit, or `normalizeStRow` on load) priced NULL × rate = null → $0.

**Fix (forward-only).** The toggle writes `total_hours: hrs`. `updateStRow`'s hourly branch fills a NULL `total_hours` from the clocks before pricing, so any edit repairs an already-broken row. **Not** done on load (`normalizeStRow`): opening a work order must never rewrite money, and some of these rows may sit on sent invoices.

**Repair for existing rows:** retype a time on the day and save. A query for other affected rows is in TODO.

**Migrations:** none. **Files:** `components/calendar/WorkOrderPopup.tsx`.

---

## v1.47.8 — Readable backup: a nightly Google Sheet staff can open when the app is down — Oct 28, 2026

**Why.** Eli: "one more [backup] … not just backed up as code or database, something that's safe if Vercel or Supabase goes down or GitHub goes down … leads, calendar and all of the billing hub, backed up to an easy-to-read spreadsheet that anybody at my staff could read, every day." The JSON dump is a restore copy nobody can read; this is the read copy.

**What.** `scripts/readable-backup.ts`, a second step in `.github/workflows/daily-backup.yml` (`if: always()`, after the JSON backup). Writes a native Google Sheet to **"PRSFlo – Readable Backup"**, a folder it creates as a SIBLING of the JSON folder in the same Shared Drive (so staff can be shared on it without seeing the raw dumps / ID scans). Two files: **"PRSFlo Backup – Latest"** (replaced in place every night — same file id, bookmarks and sharing survive) and **"PRSFlo Backup – YYYY-MM-DD"** (trashed after 90 days). Tabs: Read Me (pulled time + row counts), Leads (open + booked/dead touched in 90 days), Calendar (−30 / +60 days, one row per room per day), Billing (not paid/closed + paid/closed in 90 days, with a SUM row), Tenants (last/this/next rent period).

**Same numbers as the app — by construction.** Billing rows are `fetchInvoices()` + `billingStage()` from `lib/billing.ts`; tenant status is `periodFor` / `leaseActiveIn` / `isRentPartial` / `isRentLate` from `lib/tenants.ts`. Nothing re-derives money. If the sheet ever disagrees with the hub, fix `lib/`, not the script.

**How it runs.** `npm run backup:readable` bundles the script with esbuild (resolves the `@/` imports, `--packages=external`) into `scripts/.build/` (gitignored), then runs it. The workflow passes the **service-role key as `NEXT_PUBLIC_SUPABASE_ANON_KEY`** because `lib/supabase.ts` builds its client from that name at import; with the real anon key RLS hands the loaders nothing. Uploads as .xlsx with Drive conversion (`files.create` with the Sheets mimeType; `files.update` with media to replace) — no Sheets API, no new Google setup, the existing service account.

**Rejected:** a Vercel cron + Resend email (Eli wants a Drive folder he controls access on); Apps Script in Eli's own Drive (the existing service account + Shared Drive already works and is already monitored by the Actions run); two files split by audience (Eli: "I'll be able to determine access" — one file, folder-level sharing); a separate Invoices tab (an invoice is a stage of a work order — it would duplicate Billing's rows); writing totals as sheet formulas over row cells (Balance is the hub's figure, not Total−Paid — the two differ once discounts/card fees exist).

**Watch-outs.**
- **lib/ loaders swallow read errors** (`dbResult` → `[]`). The script intercepts `/api/log-error` and fails the run on any, and separately fails if `fetchInvoices()` is empty while `work_orders` isn't. Tested both against a mock PostgREST. Don't remove either.
- `TZ=America/Los_Angeles` is set in the step and at the top of the script — `getLocalToday()` and the late/partial rules use local time and the runner is UTC.
- The workflow file changed → the push needs a PAT with the `workflow` scope (June 26 lesson).
- New dev deps `exceljs`, `esbuild`. `npm install` on the Mac once after pulling, or `tsc` there can't find `exceljs`.
- Runs on Node 24 in CI, so `@supabase/supabase-js` is fine here (the June 26 "never supabase-js" rule was a Node 20 WebSocket problem).

**Migrations:** none. **Files:** `scripts/readable-backup.ts` (new), `.github/workflows/daily-backup.yml`, `package.json`, `package-lock.json`, `.gitignore`.

---

## v1.47.7 — The billing duty card is named for the seat, not whoever has the role — Oct 27, 2026

**Why.** Eli: the briefing read "Lynair missed ADP runner timecards…", "Lynair missed 6 duties yesterday" — those are Lori's billing duties. It started when HR (Lynair) was given the billing ROLE for access: `fetchStaffGrid` named the card after the first profile with the role. A role is permissions; the duty card belongs to the position.

`nameFor` now picks the one profile whose `position_title` names the seat (/billing/i, /manager/i); else the only holder of the role; else the seat's own label ("Billing") — never a guess. The grid and the briefing both read it. **Needs** Lori's `user_profiles.position_title` to say Billing (SQL in the chat) — until then the card says "Billing", which is right, just not personal.

**Migrations:** none (one data UPDATE given in chat). **Files:** `lib/myday.ts`.

---

## v1.47.6 — Lakers: picking a suggested name in Offered adds the full name — Oct 27, 2026

**Why.** Eli: typing "will" in Offered and clicking "Will Cramer · Atlantic" added just "will". `onPick` deferred to `addOffered` with a setTimeout, but `addOffered` read `offerIn` from the render it was created in — the typed text, not the picked name. `addOffered` now takes the picked name and updates `passed` from the latest state. **Migrations:** none. **Files:** `app/(main)/lakers/page.tsx`.

---

## v1.47.5 — Hub approval list back (5, Show all); billing can edit tenants — Oct 26, 2026

**Approval strip, reverted.** v1.47.4 replaced the hub's "Ready for your approval" list with cards; Eli: "i wanted to only change the billing approval pop up … for the billing page that lists them in that little window, lets keep that. but expand it to 5 … a button to expand to all. but default is 5." The original rows (with their Approve buttons) are back, fixed at five rows tall; **Show all N** opens it to the whole queue (**Show 5** folds it). The queue cards stay only across the top of the approval window. `startApproving` removed.

**Tenants: billing can edit leases** (Eli: "lets have lori and studio manager able to do this"). Billing joins owner + manager: ✎ on the Tenants tab — rent amount, due date, add a tenant. Delete stays owner-only (button hidden for others; RLS already owner-only). Studio manager = role `manager`, which already had it.

**Migrations:** `20261026120000_leases_billing_edit.sql` (leases insert/update policies + billing). **Files:** `app/(main)/billing/page.tsx`, `components/billing/TenantsView.tsx`.

---

## v1.47.4 — Approval queue cards; the hub shows every session's amount — Oct 26, 2026

**Why.** Eli: (1) the approval strip "only shows 2, it seems small while the list is actually big"; (2) "i want a small nav at the top [of the approval pop-up] where i can see whats next and previous in the pipeline"; (3) "the billing hub line items dont always show the amount of the session … i do need to be able to quick scan and see amounts of every session." Mock: `docs/design-refs/approval-queue-options.html` (round 2 — "not a fan of the small bubbles, but maybe make them small cards").

- **Approval strip** (owners, hub): same fixed 146px, but it leads with the pile — "Ready for your approval · 9 · $58,214" — a meta line (returned-and-fixed, changed since invoiced ⚠, awaiting PO), the first four as small carved **queue cards** (+N for the rest) and **Start approving →**. The strip's one-click Approve buttons are gone: approving happens in the window, with the package on screen.
- **Queue bar in the package window**: when an owner opens an approval, the queue is snapshotted as a **sitting** (hub state). Cards across the top — client, artist, amount, place in line; the open one lifted and outlined; decided ones dim with APPROVED / RETURNED and stay put; CHANGED ⚠ / FIXED / COD on the card. ‹ Prev / Next ›, `n of N`, `n left`; ← → keys (not while typing). Jumping goes through the window's unsaved-WO guard (`leave`). Approve / Return still advances to the next undecided card, in the sitting's order, plus anything that joined the queue since. Phone: just ‹ n of N ›. Sitting clears on close.
- **Amount column** (was "Balance"): always the session **total**; when only part is owed, "$X due" sits under it (hot on a COD balance-due row); settled rows dim. Sort by Amount sorts by total. A paid COD row no longer reads "—".

**Migrations:** none. **Files:** `app/(main)/billing/page.tsx` (QueueCard, QueueBar, strip, sitting, amount cell), `lib/billing.ts` (sort), `styles/globals.css` (`.c-qcard`, `.c-qrail`).

---

## v1.47.3 — Food-budget receipts: any photo or PDF works; Replace / Remove — Oct 26, 2026

**Why.** Lori: a $159.27 receipt showed as a broken image — "tried different ways of reuploading and changing format to jpg" — and "would be helpful to have a function where receipt can be deleted or changed out easily … instead of having to delete the whole line each time." Receipts were uploaded exactly as picked. An iPhone HEIC (or a renamed one — the extension changes nothing inside) renders nowhere but Safari, and pdf-lib silently skipped it in the WO package. Tested on Lori's own photo: brand `heic`, Chrome can't decode it natively.

- **`lib/receiptFile.ts` (new) normalises before upload.** Any image → JPEG, longest side ≤ 2000px (HEIC detected by its bytes, converted with `heic2any`, loaded only when needed; Safari decodes HEIC itself). A PDF stays a PDF. Uploads set `contentType`. An unreadable file says so in a toast instead of uploading junk.
- **Receipt viewer: Replace / Remove** (and "Open in new tab" for PDFs). Remove clears the receipt; the expense line stays. The file picker now also accepts PDF / HEIC.
- **Thumbnails:** PDFs show a "PDF" tile; a file the browser can't draw (old HEIC uploads) shows a red **!** — tap it → Replace.
- **WO package:** PDF receipts are merged in as real pages (captioned) instead of skipped (`lib/woPdf.ts`, `app/api/wo-package/route.ts`).

**Existing broken receipts** stay broken until replaced — open the line's red **!** → Replace → pick the same file.

**New dependency:** `heic2any` (pure JS, lazy-loaded). **Migrations:** none. **Files:** `lib/receiptFile.ts`, `components/calendar/WorkOrderPopup.tsx`, `lib/woPdf.ts`, `app/api/wo-package/route.ts`, `package.json`.

---

## v1.47.2 — Follow-up window is 30–110 days — Oct 23, 2026

**Why.** Eli: "this list is so redundant … from 30 days ago to 110 days ago. this way it'll remove the leads that we are actively booking in the pipeline." The 0–90 window put every fresh uncontacted/hot/warm lead in both Needs Action and Follow-up (the v1.47.0 watch-out).

1. `isFollowUpLead`: `FOLLOW_UP_MIN_DAYS = 30 ≤ age ≤ FOLLOW_UP_MAX_DAYS = 110` (by `created_at`), replacing `age ≤ 90`. Booked / leasing / has a work order still excluded. Box header reads "leads 30–110 days old". The tab badge uses the same function, so it follows.
2. Guide step and test batch say 30–110.

**Watch-outs.** Age is from `created_at`, not last contact — a 35-day-old lead still being actively worked will show on both lists. A lead rated at intake waits up to 30 days before it appears; the rating is kept.

**Migration:** none. **Files:** `components/crm/FollowUpList.tsx` · `public/sop.html` · `lib/testBatches.ts` · docs

---

## v1.47.1 — Follow-up gets its own tab — Oct 23, 2026

**Why.** Eli, minutes after v1.47.0: "below needs action isnt going to work. itll never get seen. probably just need its own tab." Stacked under Needs Action it sat below the fold of a list people only scroll until it's empty.

1. `CrmView` gains `'follow-up'`; the Leads sub-nav reads Needs Action · **Follow-up** · All Leads · Analytics. `FollowUpList` renders in the 60% list column with the lead panel on the right, like the other two lists.
2. Tab badge = leads on the list with no follow-up since Monday — the week's to-do, falling to zero as rows are ticked.
3. Needs Action is back to a single box.

**Note.** This reverses round 1's pick of C over A. The reason C won ("so its visible for them") is now carried by the tab badge instead.

**Migration:** none. **Files:** `app/(main)/crm/page.tsx` · `public/sop.html` · `lib/testBatches.ts` · docs

---

## v1.47.0 — Follow-up list on Needs Action: 1–3 rating, weekly tick, follow-up pop-up with history — Oct 23, 2026

**Why.** The owner wanted "a list of people that didn't book but that i think are potentials that we hit up once a week. say last 90 days" — separate from the active pipeline. Two mock rounds (`docs/design-refs/follow-up-list-options.html`); Eli picked C (a box on the Needs Action view, "so its visible for them") and colour C1.

1. **`leads.follow_rating`** (smallint 1–3, NULL = unranked). One manual rating, size and seriousness together. Set on the new-lead form ("How good is this lead?", optional), the lead profile (beside Returning; the word "Rating" is red while unset), or in the list. Tap the lit number again to clear it.
2. **Follow-up box** (`components/crm/FollowUpList.tsx`) stacked under Needs Action in the left column of the Needs Action view; two fixed halves, each scrolls inside. On it: leads created in the last 90 days that didn't book (status not `booked`/`leasing`, no `work_order_id`) — cold and DNB included. Groups Unranked (red heading) → 3 → 2 → 1; inside a group returning first (`client_id` set and not `first_time`), then longest since last follow-up. Status colour as a left-edge bar (C1). Last follow-up date on the right, red at 7+ days or never.
3. **The tick opens a pop-up**: How (Call / Text / Email, required — with the → Dial / Text / Mail link), optional one-line note, Save. Writes `lead_activity` type **`followup`**, note `"XX - Follow-up · Text - note"`, so it shows in the lead's Activity. The pop-up lists the lead's whole activity history (all types, newest first, with the year). Ticked since Monday 00:00 local = done this week (greyed); resets by itself. Header counts "N of M this week".
4. A follow-up does **not** touch `last_contact`, `keep_hot_until`, `needs_contact` or status — the list is separate from the pipeline timers by design.

**Rejected.** A 0–100 score (owner's first idea): size data isn't reliably entered, and a number nobody can explain gets ignored. A bare tick with no note: six people work the list, the next one needs to know what was said. Option A (own tab) and B (flat table): the list has to be in front of the office daily.

**Migration:** `20261023120000_lead_follow_rating.sql` — column + range check + partial index on `lead_activity (lead_id, created_at desc) where type='followup'`. The closing select must show `rating_column = 1` and `type_checks = 0`; a non-zero `type_checks` means a CHECK on `lead_activity.type` will reject `'followup'` rows.

**Watch-outs.**
- Deviation from the mock: the real view keeps the lead panel on the right, so Follow-up stacks *under* Needs Action instead of beside it.
- Uncontacted/hot/warm leads under 90 days also appear on the list (as mocked), so a fresh lead can sit in both boxes. Watch whether that confuses anyone.
- "Returning" here is the cheap test (`client_id && !first_time`), not the bookings count the lead profile's Returning link uses.
- The followups map reads the newest 5,000 `followup` rows, same ceiling as the touches map.

**Files:** `components/crm/FollowUpList.tsx` (new) · `app/(main)/crm/page.tsx` · `lib/supabase.ts` · `supabase/migrations/20261023120000_lead_follow_rating.sql` · `public/sop.html` · `docs/design-refs/follow-up-list-options.html`

---

## v1.46.3 — Ask Flo on a phone: chips wrap, bigger ask bar, green Ask; closest-step answers — Oct 22, 2026

**Why.** Eli's first phone screenshot (runner surface): the chapter chip ran off the right edge and the whole sheet scrolled sideways; the ask bar was too small; "ask should be green." And Flo refused "an item on my checklist is wrong" although the runner guide covers that situation ("Could not finish something? Submit anyway, say what in Raise a flag"). No migration.

1. **Chip labels are short** (`build-ask-corpus.mjs`): "Runner guide · Tonight's times", not the corpus's long guide title. Chips wrap (`white-space: normal`), the thread is `overflow-x: hidden`, question bubbles use `overflow-wrap: anywhere`, the phone sheet is pinned to `100vw`.
2. **Phone sizes**: 16px input text (no iOS zoom on focus), 44px tall bar and button, 15px thread text, 11.5px footnote, safe-area padding under the footnote.
3. **Ask is green**: `--c-st-booked` with chip ink. A named exception to Law 3 (colour is status only), the same shape as the ribbon: sea green is Flo's colour on the brand mark, and this is Flo's one button. Nothing else may borrow it.
4. **Closest step beats a refusal** (prompt rule 1): when the guides cover the situation without the exact wording, Flo gives that step and says it is the closest the guide has; it refuses only when nothing applies.
5. **No more "Ask Eli"** (Eli: *"i want to avoid the ask eli"*). A refusal now ends "Ask a manager." for the office and "Ask the office." for runners. The guide gets fixed from the log, not from Eli's inbox.
6. **The sheet's head is phone-sized**: 28px ribbon, 20px "Flo", bigger ✕, safe-area padding at the top; the bubble is 52px on a phone.

**Privacy, asked and confirmed:** a thread exists only on the device while the sheet is open; `ask_log` is owner-read only. Nobody sees anyone else's questions.

**Files:** `components/ask/AskFlo.tsx` · `app/api/ask/route.ts` · `scripts/build-ask-corpus.mjs` · `lib/server/askCorpus.generated.ts`

---

## v1.46.2 — Ask Flo for runners — Oct 22, 2026

**Why.** Eli, right after the office version went live: *"we should do this with the runner manual too on the runner version on the phone."* No migration.

1. **The bubble on the runner app** (`components/ask/AskFlo.tsx` gains `surface="runner"`, mounted in `app/runner/layout.tsx`). Shows on **the runner landing and the studio hub only** (`/runner`, `/runner/<studio>`): the checklist, stock, petty cash and work order pages all carry a fixed Save / Submit bar across the bottom, and a bubble over Submit is worse than no bubble. Sits above the safe area. Any signed-in role may use it there (a manager testing on a phone included).
2. **Runners get the Runner guide only** (`app/api/ask/route.ts`: `role === 'runner'` → `ASK_CORPUS_RUNNER`, a runner-voiced prompt, and citations restricted to `runner:*` sections). Not the Billing SOP, not the main guide, not the release notes — money, approvals and the owner's queue are not a runner's job, and a runner asking about them is told "that is the office's side — ask them." One to three sentences. The office keeps the full corpus. Two prompt caches now (office ~40k tokens, runner ~6.5k).
3. **The runner guide mentions it** (`docs/sop-build/content_runner.py`, chapter 01, one step after App guide; guide rebuilt, 173 steps). Step-4 rule applied to itself.

**Watch-outs.** `runner` is a shared-login-era role name but PINs are per person now, so the log's `asked_by` is a real runner. `test.py` not run (no Playwright on the Mac) and this one DID add a step — run it before the next runner-guide change. The route's rate limit is per user, so the old shared runner login, if anyone still uses it, shares 20/hour.

**Files:** `components/ask/AskFlo.tsx` · `app/api/ask/route.ts` · `app/runner/layout.tsx` · `scripts/build-ask-corpus.mjs` · `lib/server/askCorpus.generated.ts` · `docs/sop-build/content_runner.py` · `public/runner-sop.html`

---

## v1.46.1 — Billing SOP caught up with the week — Oct 22, 2026

**Why.** Eli: *"a wrap up that makes sure the working guide is up to date."* The first run of the new step-4 rule: everything shipped Oct 19–22 that changed what the office DOES is now in the Billing SOP's step copy, not just in the release notes. No code, no migration.

**Steps changed** (`docs/sop-build/content.py` → `public/billing-sop.html` rebuilt, corpus rebuilt): Complete WO saves everything first including payments, and pressing it on a completed work order reopens it to In progress with the Reopened tag (v1.45.2 / v1.45.4); the day-card chip reads **Review ✓** / **✓ Reviewed** everywhere "Mark reviewed" was named, with the glossary noting the old name (v1.45.1); the hub flag step names **Reopened · recheck the invoice** beside the other flags (v1.45.1); each saved payment line shows its recorded date (v1.45.2); Your list: the full list, tap a long duty to read it, + Add for your own recurring items (v1.45.1); the Flo step points at the Ask Flo bubble (v1.46.0). Still 198 steps, 24 screens.

**Not changed, on purpose:** Lakers (owners only, not a billing flow); shift-note photos (manager's page — the Manager SOP is not written yet, TODO Oct 7); the runner guide (nothing runner-facing changed this week).

**Not run:** `docs/sop-build/test.py` needs Playwright on the Mac and it isn't installed there; no step count or screen changed, so the layout test was skipped. Run it before the next guide change that adds a step.

**Files:** `docs/sop-build/content.py` · `public/billing-sop.html` · `lib/server/askCorpus.generated.ts`

---

## v1.46.0 — Ask Flo: the help bubble (session 1 of 2) — Oct 22, 2026

**Why.** Eli: *"the AI chat bot that lives in the bottom right corner on the desktop app for admin where they can ask questions… based on all the logic and rules we've created."* Scoped in `docs/ASK-FLO-BRIEF.md`; mock A (dock sheet) of `docs/design-refs/ask-flo-options.html` picked. This is "how to operate the app" only — live data is a later, separate decision.

1. **The bubble** (`components/ask/AskFlo.tsx`, mounted in `app/(main)/layout.tsx`). 44px ribbon button bottom-right on every admin page (owner / manager / billing / asst_manager; the route gates again). Opens a 360×480 sheet in the Flo ring; phone = full-screen. Thread lives in component state (leave the page, it's gone). Esc closes. Answer chips open the guide at the chapter (`/sop/billing#<ch>`, `/runner/sop#<ch>`, `/sop`).
2. **The route** (`app/api/ask/route.ts`, POST). Bearer-token gate like `/api/wo-package`; 20 questions/user/hour (in-memory). Haiku 4.5, `max_tokens` 600, temperature 0, last three exchanges carried for follow-ups. The corpus is a cached system block (`cache_control: ephemeral`), so a question costs the question and the answer. **The three rules are in the prompt AND enforced:** only citation tags that exist in `ASK_CITES` become chips; the route reads no table but `user_profiles` (gate) and writes only `ask_log`.
3. **The corpus** (`scripts/build-ask-corpus.mjs` → `lib/server/askCorpus.generated.ts`, committed). Built from the same sources the guides are rendered from: `docs/sop-build/content.py` (Billing SOP), `content_runner.py` (Runner guide), `public/sop.html` STATUS_DATA + CRM / Clients / Petty step arrays, and `VERSIONS` with the `dev` arrays stripped. ~159k chars / ~40k tokens, 90 citable sections. **Excluded on purpose:** CLAUDE.md, CHANGELOG, PROJECT_LOG, the design spec. `selftest.mjs` warns when a source is newer than the generated file.
4. **The log**: `ask_log` (asked_by, role, question, answer, cited[], answered, latency_ms, error). Service-role insert only; owner select. The Admin → Ask log page is session 2.

**Migrations:** `20261022120000_ask_log.sql`. Run before the push (the route inserts on every question; a failed log never fails an answer, but there'd be no record).

**Not verified against the model.** `.env.local` carries no `ANTHROPIC_API_KEY` (Vercel only), so the prompt has not been run once. The first live question is the first test; the 30-question check (20 it must answer with the right chapter, 10 it must refuse) is session 2, and the prompt will change from it.

**Watch-outs.** The rate map is per-function-instance (cold starts reset it) — a courtesy cap, not a control. Citations are chapter-level because the guides' `location.hash` opens a chapter, not a step. The bubble sits over the bottom-right of the billing hub; if it covers a row's ⋯ in practice, nudge it (brief says 12px left or hide under a modal — not done yet). Rebuild the corpus after editing any of the four sources, or the bubble answers from an older guide than staff can read.

**Files:** `components/ask/AskFlo.tsx` · `app/api/ask/route.ts` · `scripts/build-ask-corpus.mjs` · `lib/server/askCorpus.generated.ts` · `app/(main)/layout.tsx` · `scripts/selftest.mjs` · `supabase/migrations/20261022120000_ask_log.sql` · `docs/ASK-FLO-BRIEF.md` · `docs/design-refs/ask-flo-options.html`

---

## v1.45.4 — HOTFIX: the In progress rule applies only to stamped reopens — Oct 21, 2026

**Why.** v1.45.2 sent any work order with `status !== 'completed'` at Needs approval / Approved to In progress, on the belief that attaching an invoice before Complete was rare. It is the normal billing path: on deploy a large number of invoiced, sent and COD-paid rows dropped to In progress and read "Needs invoice" (Eli: *"a million WOs… kicked back"*). **Nothing was written** — the step is derived — so this change puts every row back where it was.

**Fix.** `lib/billing.ts`: the rule now requires `w.reopened_at` (written only by Reopen in `WorkOrderPopup.handleComplete`, cleared by Complete). Historical rows have no stamp and never move; a work order someone presses Reopen on from now on drops to In progress with the Reopened chip until completed again. No migration.

**Lesson, recorded so it isn't repeated:** "invoice attached before Complete" is how billing works here, not an edge case. Any future rule on `work_orders.status` must be checked against the live distribution of statuses first.

**Files:** `lib/billing.ts`

---

## v1.45.3 — The dashboard greets you as you; the day arrows stop re-loading every lead — Oct 21, 2026

**Why.** Lori: *"Lynair's name appears on my dashboard instead of mine, and now it's showing that I'm Fernando."* Eli: *"the phone app takes a long time to load the dashboard… the arrows on the cal… up to 10 seconds."* Both found in `app/(main)/page.tsx`. No migration.

1. **Greeting + Your List name the viewer.** `viewedName` / `listWho` resolved a manager or billing viewer to *the first `user_profiles` row with that role* (`fetchStaffGrid` → `nameFor`), written when each role had one person. Lynair's profile was `billing` for a week → Lori was greeted as Lynair. Now a staff viewer is always themselves; the role→name lookup serves Eli's peek tabs only (Eli viewing as Fernando still reads Fernando).
2. **Leads and the day's bookings are separate effects.** They shared one effect keyed on `calDate`, so every arrow click (and every booking change) re-ran `fetchAllLeads()`: `select('*')`, five sequential 1,000-row pages, ~4,200 leads. Leads now load on `leadsVersion` only; the arrows load the day.
3. **The lead fetch is narrow.** Six columns (`needsActionCounts` reads exactly those) and `status not in (booked, dead, leasing)` — those statuses can never count. Same page loop, far fewer rows.

**Not changed, flagged:** Lori's "Your List" shows every non-private task in the company because billing (and manager) see all by RLS and the tile deliberately adds no client-side filter (CLAUDE.md, paired-roles rule). Eli to say whether the tile should narrow to assigned-to-me / by-me.

**Watch-outs.** The pipeline count is unchanged in value (the dropped statuses never counted); if the CRM page ever disagrees, check the status list here first. `Lead[]` state now holds partial rows — nothing else on the dashboard reads a lead.

**Files:** `app/(main)/page.tsx`

---

## v1.45.2 — Complete saves the payment; an open work order is In progress; photos on shift notes; two small reads — Oct 21, 2026

**Why.** Lori's second batch of app notes, same day. One was a real data-loss bug.

1. **Complete WO now saves payment and rental rows** (`WorkOrderPopup.handleComplete` → `isDirtyAll()`). Complete saved first only when `isDirty()` said so, and that check never covered the payment or rental tables (they keep their own snapshots). A COD work order whose only change was the payment just taken read as clean, so Complete skipped the save and the payment was lost. Lori: *"completed WO for cod and noticed it didn't save until I redid it but pressed save."*
2. **An open work order never sits at Needs approval or Approved** (`lib/billing.ts`, the step derivation). Eli: *"a reopened WO should be in progress."* Reopen set the WO to OPEN but only pulled it out of billing from Needs invoice; with an invoice on file the row stayed at step 2 looking finished. Now: `status !== 'completed'` and step 2 or 3 → step 1, derived like drift and "the client extended", never applied once sent. The v1.45.1 Reopened chip rides into In progress. **Side effect, accepted at the time:** an invoice attached before Complete also reads In progress. **WRONG — reverted in v1.45.4 the same afternoon:** that is the normal path, and the rule emptied Needs approval / Approved / COD paid on deploy. The rule is now keyed on the Reopened stamp.
3. **Photos on manager shift notes** (`app/(main)/shift-notes/page.tsx`, `lib/myday.ts`). "+ Photo" under the two boxes (multi-select), thumbnails with ×, saved on the post and shown in the log at 84px with the lightbox link. They ride on the DRAFT (`myday_note_drafts.photo_paths`), so a photo added mid-shift survives leaving the page, same as the text. A post may be photos only. Private bucket `checklist-photos/shift-notes/`, `uploadNotePhoto()`, `SignedImage` on read.
4. **Each saved payment row shows the date it was recorded** (`payment_rows.recorded_at`, read-only, small mono after the memo). Lori: *"add payment date on WO payment memo lines."*
5. **Dashboard task lines from a work order or runner flag carry their source** (`app/(main)/page.tsx` → `taskLine`): "No show · PRS A · Artist / Client" instead of just "No show". The Flags page already had the second line; the tile didn't.

**Migrations:** `20261021130000_note_post_photos.sql` — `photo_paths text[]` on `myday_note_posts` and `myday_note_drafts`. Run BEFORE the push (the note select names the column). Also still pending from v1.45.1: `20261021120000_wo_reopened_stamp.sql`.

**Watch-outs.** The In progress rule moves existing rows: anything at Needs approval whose work order is not completed drops to In progress on deploy. The payment date is `recorded_at` from the insert; editing a row's amount later does not change it (that is the point). `isDirtyAll()` is Complete's test only; the Close button keeps `isDirty()` because a clean Close saves those tables anyway.

**Looked at, not changed:** #1 Review submits in the office's name and un-review keeps it — both earlier rulings (Sep 23, Oct 6); Eli: skip. #2 someone else's name on Lori's dashboard — shared browser or a PIN collision; test is sign out + log in. #3 Molly Santana TBD / removed day — needs the WO number. #5 runner's actual times not showing on Lori's computer — live-merge exists and reads correctly; needs a reproduction (does reopen show them?).

**Files:** `components/calendar/WorkOrderPopup.tsx` · `lib/billing.ts` · `app/(main)/shift-notes/page.tsx` · `lib/myday.ts` · `app/(main)/page.tsx` · `supabase/migrations/20261021130000_note_post_photos.sql`

---

## v1.45.1 — Duties you can read; the review chip fits; "Reopened" in the billing hub — Oct 21, 2026

**Why.** Three staff app notes Eli brought in (a fourth, the No show button, was looked at and left alone: it never prints and is marked internal; a fifth, a monthly LADWP/BWP duty, needs no code — Your List → recurring → add, monthly, which an owner adding makes the Billing seat's). Mock: `docs/design-refs/duties-and-review-chip-options.html`.

1. **Duties: tap to open** (`components/dashboard/YourListModal.tsx`). A duty row is one line and ellipsised with nowhere to read it. Tapping the TEXT opens that row to the full label; tapping again folds it. Checkbox and × unchanged. Eli picked A (tap) over B (two lines always). The dashboard tile keeps its tap-to-toggle-done and gains a hover `title` with the whole label instead — the pop-up is where you read.
2. **The day card's review chip says "Review ✓"** until it's done, "✓ Reviewed" after (`WorkOrderPopup.dayReviewPill`, small variant only). The money column is a fixed 120px (Oct 13: never widen it); "MARK REVIEWED" at that tracking is ~150px and overflowed 30px left onto the status pills even on its own line (Eli's screenshot). The sheet's big footer button keeps "Mark reviewed ✓".
3. **"Reopened · recheck the invoice" chip in the billing hub** (`app/(main)/billing/page.tsx`, the flag column). Reopen on the work order sets it back to OPEN but only pulls it out of billing from Needs invoice; with an invoice already on file the row stayed at Needs approval looking like every other row. Now `handleComplete` stamps `work_orders.reopened_at` + `reopened_by_name` on reopen and clears both on Complete; the hub shows the chip (with the name) while the stamp is set and the work order is open. **Written, not derived** — "open + invoice on file" can't tell a reopen from an invoice attached before Complete, which is a legal path; there is exactly one reopen path, so one writer.

**Migrations:** `20261021120000_wo_reopened_stamp.sql` — two nullable columns on `work_orders`. Run BEFORE the push: `handleComplete` writes them on every Complete / Reopen and the update fails without them.

**Watch-outs.** The chip only appears for reopens that happen after this ships (no stamp on history). The flag column shows ONE chip per row, in order: never-submitted → not approved → reopened → drift → …; a reopened row that is also drifting shows Reopened (the more actionable one).

**Files:** `components/dashboard/YourListModal.tsx` · `app/(main)/page.tsx` · `components/calendar/WorkOrderPopup.tsx` · `lib/billing.ts` · `app/(main)/billing/page.tsx` · `supabase/migrations/20261021120000_wo_reopened_stamp.sql` · `docs/design-refs/duties-and-review-chip-options.html`

---

## v1.45.0 — Lakers: the game sheet; Claimed / Transferred — Oct 19, 2026

**Why.** Eli: *"all i need is basic game info at the top header. then a place to put who i offered to and a place to put who i gave them too. very simple."* And on the app at large: *"this app across the board has a lot of bubbles in rounded sections. It's starting to kind of annoy me… I'd like you to give me some mocks of something that we could do to make things more readable and be able to potentially apply site-wide."* Mock: `docs/design-refs/lakers-game-popup-options.html` (A Sheet · B Prose · C Ledger). Eli picked **A**, no strike-through, and renamed the ticks.

1. **The game pop-up is a SHEET** (`app/(main)/lakers/page.tsx` → `GameModal`). Label column on the left (92px), the fact on the right. The header (weekday · date · time in mono, opponent in Archivo, arena · season · "tomorrow / played") is read-only text — tap it to open the date/time/opponent inputs; a new game opens with them already showing. Rows: **Went to** (one field; the company rides along from a client match in muted ink and can be typed over) · **Offered** (a list, one name per line, × to remove, no strike, no chips — every name here is someone it was offered to) · **Claimed** (two dots: Claimed / Transferred, green = on) · **Note**. Nine wells became zero.
2. **A field is text at rest.** `NameField` and the plain inputs have no well; the `--c-wash2` fill appears on focus and leaves on blur. This is the rule the sheet tests for site-wide use: *a fill means pressable or openable; information sits on the surface and type does the grouping.*
3. **Names autofill from client profiles** (`lib/lakers.ts` → `searchNames`): the same search as the work order's client box — clients by name/first/last, A&R contacts by first/last, artist names on either — merged under past ticket recipients, which rank first with "N this season · M all". Enter / click picks; a name that matches nothing is kept as typed ("Use … as typed · no client made"). **Nothing here ever creates a client.** Both Went to and Offered use it.
4. **Mine / Theirs → Claimed / Transferred** on the row ticks and in the sheet. Columns stay `claimed_mine` / `claimed_theirs`.
5. **Realtime** (`supabase.channel('lakers-page')` on `lakers_games`): the page loaded once and never subscribed, against the house rule. Any change reloads the season and the season list.
6. **A name left in the Offered box is saved** — Save folds it in so nobody loses one for not pressing Enter. Comma-splitting on add is gone (it's what broke "Haiko (sixbill, sosocamo)" into two).
7. **The 26–27 schedule file is now on record.** `20261012120000_lakers_2627_schedule.sql` (40 home games + 3 preseason from the team's printable PDF) landed inside the Oct 13 rail-rework commit with no changelog line; TODO still said "paste the schedule when it drops". Cup knockout games aren't scheduled yet — add with + Game.

**Migrations:** `20261019120000_lakers_eli_and_passed_fix.sql` — (a) `get_my_email()` (SECURITY DEFINER, like `get_my_role()`) and the `lakers_games` policy becomes `owner OR eli@paramountrecording.com`, matching the page gate: if Eli's profile role isn't `owner` the page loaded empty with no error; (b) repairs the one seed row split on a comma. The Oct 1 seed file is corrected too (harmless: it's `on conflict do nothing`). Also confirm `20261012120000_lakers_2627_schedule.sql` has run — if 26–27 shows games, it has.

**Watch-outs.**
- `searchNames` fetches every `client_contacts` / `clients` row with a non-empty `artists[]` on each keystroke (debounced 160ms) — the same cost `ClientPanel` already pays. If the roster ever gets big, cache it per modal open.
- The row list shows Offered names as one muted ellipsised line (`·`-joined); the sheet is where you read them all.
- The dropdown is `position: absolute` inside the modal; the modal has no `overflow: hidden`, so it can hang below the card edge — fine on desktop, check on the tablet.
- `confirm()` is still a native dialog on Delete (unchanged).

**Files:** `app/(main)/lakers/page.tsx` · `lib/lakers.ts` · `supabase/migrations/20261019120000_lakers_eli_and_passed_fix.sql` · `supabase/migrations/20261001150000_lakers_games.sql` (seed row) · `docs/design-refs/lakers-game-popup-options.html`

---

## v1.44.3 — Money totals are rounded to the cent — Oct 16, 2026

**Why.** WO-1368 sat in **Balance due** showing a $0.00 balance. Paid 810 + 278.10 + 278.10 sums to 1366.1999999999998 in floating point against a 1366.20 total; the balance was 2e-13 — displayed as $0.00, but `deriveBucket` tests `balance > 0`. Any WO with card payments split across rows could do this. Eli: "round that always so this doesnt happen."

`computeWoTotals` now returns every figure rounded to the cent (new exported `cents()`), and `balance` is derived from the rounded grand and paid. One choke point, so the hub buckets, WO screen and PDF all agree. Settled WOs read exactly 0.

**Migrations:** none. **Files:** `lib/woTotals.ts`.

---

## v1.44.2 — Tenant rooms show tenant aqua on the dashboard — Oct 14, 2026

**Why.** Eli: *"we changed the color of the tenants (MBA and Camper) to the lighter blue. its just not showing lighter blue on the dashboard."* The calendar and WO already used `--c-st-tenant` (`#2ee8fd`); the Noir dashboard's room grid did not. No migration.

1. **`roomFill()` (`app/(main)/page.tsx`) returns `n-tenant` for `status='tenant'`** — it used to lump tenant in with confirmed/lockout as `n-on` (booked green).
2. **New `.n-home .n-rc.n-tenant` / `.n-rs.n-tenant` rules** (`styles/globals.css`) paint `var(--c-st-tenant)` with the same dark chip ink as the other fills.

**Watch-outs.** The dashboard reads the SAME `--c-st-tenant` token as the calendar, so a future tenant colour change is one line in `:root`. Don't add an `--n-tenant` copy inside `.n-home` — that's how the two drifted.

**Files.** `app/(main)/page.tsx`, `styles/globals.css`.

## v1.44.1 — Removing the last staffer now clears the calendar card — Oct 13, 2026

**Why.** WO-1326 (Katie Vinten): the calendar, the TV display and the dashboard all showed **SL** (Sam Lorimore) as 2nd on Oct 12, but the work order had no assistant — and the Oct 13 card said "N/A". Eli: *"there was no assistant for the session and the WO shows no assistant assigned but the calendar shows SL."* No migration.

1. **`buildBookingProjection` → `staffFor` always writes `engineer_name` and `assistant_name` (name or null)** (`components/calendar/WorkOrderPopup.tsx`). It used to omit both keys when neither role had a name, "so a save never wipes existing card initials" — a guard from before staff lived only on the Studio Time rows. With that rule, removing the LAST staffer could never reach the card: whatever the card was seeded with (Sam, Oct 6) stayed forever. A segment only exists because dated rows do, so an empty staff set is a real "nobody", not "unknown".
2. **Scope checked live:** of 67 session cards from Oct 1 on that carry staff, only WO-1326's two were stale. They correct themselves the next time WO-1326 is saved.

**Watch-outs.** CLAUDE.md's WO rule was updated (it described the omit). Legacy WO-level `wo.engineer` / `wo.second_engineer` are still the fallback, so an old work order whose staff lived only on the WO top still writes those names.

**Files.** `components/calendar/WorkOrderPopup.tsx`, `CLAUDE.md`.

## v1.44.0 — All-Stars: star your top players — Oct 13, 2026

**Why.** Eli: *"the owner just wants to be able to star people as top players."* A clickable star on lead and client profiles, plus an All-Stars filter. Any admin can toggle it (owner / manager / billing / asst_manager); runners and tech never see the CRM.

**Migration (run by hand):** `supabase/migrations/20261013120000_all_stars.sql` — adds `leads.all_star` + `clients.all_star` (boolean, NOT NULL default false) and three triggers. **Until it runs, the star renders but every toggle fails with a red "NOT saved" toast** (the column doesn't exist).

1. **One star per person — enforced in the DATABASE, not the UI.** Triggers keep a client and all its leads in step: star/unstar a client → all its leads follow; star/unstar a linked lead → its client (and the client's other leads) follow; linking a lead to a starred client stars the lead; linking a starred lead to a client stars the client. Unlinked leads are starred on their own. Every write path (CRM, clients page, lead→client conversion, scripts) obeys it with no screen code. Loop guard: `pg_trigger_depth() > 1` on the lead triggers; `is distinct from` makes every propagation a no-op once values agree. All three functions are `security definer` so a billing/asst-manager toggle can update the linked rows whatever their row policies.
2. **`components/shared/AllStar.tsx`** (new) — `AllStarToggle` (☆/★ button beside a profile's name), `AllStarMark` (small ★ in list rows), `canToggleAllStar(role)`. Read-only viewers see a ★ on starred people and nothing on the rest.
3. **CRM leads** (`app/(main)/crm/page.tsx`): toggle at the head of the lead profile's hero row (writes the lead's own row via `save('all_star', …)`); ★ in both lead lists; **★ All-Stars** pill first in the All Leads filter row — when on, the list is every starred lead regardless of status and the status pills step aside (tapping a status pill leaves All-Stars and shows that status alone). Persisted in sessionStorage `crm_al_star`.
4. **Clients** (`components/clients/ClientProfile.tsx`, `ClientList.tsx`): toggle beside the client name (optimistic, rolls back on a failed write); **★ All-Stars** tab after All; ★ in list rows.
5. Types: `all_star?: boolean` on `Lead` and `Client` (`lib/supabase.ts`).

**Watch-outs.** Never sync the star client-side (e.g. updating the client after starring a lead) — the triggers already do it, and a second writer would race them. Colour: the star is deliberately monochrome (`--c-fg`); amber/red are lead temperature and must not be borrowed.

**Files.** `supabase/migrations/20261013120000_all_stars.sql`, `components/shared/AllStar.tsx`, `app/(main)/crm/page.tsx`, `components/clients/ClientProfile.tsx`, `components/clients/ClientList.tsx`, `lib/supabase.ts`.

## v1.43.11 — Office review settles a day, same as a runner submission — Oct 13, 2026

**Why.** WO-1326 (Katie Vinten, COD) was invoiced at noon but read *In progress* with no Invoiced badge. Its final day (Oct 13, today) was a **no-show**: Lori marked it, reviewed/locked it, and attached the invoice — but a no-show day never gets a runner submission, so the billing math kept the work order "still running" until midnight, and the Sep 28 extension rule demoted the invoiced row back to step 1. Eli: *"a runner submittal and office submittal is the same thing ya know?"* — he needs to close out any open work order whenever, across all scenarios. No migration.

1. **A day the office marked Reviewed (`admin_locked`) now counts as settled even with no runner submission** (`lib/billing.ts`, the per-day loop in `fetchInvoices`). `settled = submitted || approved || any row admin_locked`. `daysSubmitted`, `stillRunning`, `arrived` and `reviewedThru` all inherit it, so the stage badge, the bucket and the extension demotion follow without a second change. Covers: a same-day no-show on the final day, and billing closing out a session (e.g. ends 3 PM) before the runner submits.
2. **The unsubmitted-days alarm is deliberately unchanged** — `unsubmittedDaysOf` still flags a past day no runner turned in. The office closing a day is not the runner having submitted it; that accountability signal stays separate.
3. **Day card: the Reviewed chip no longer lands on the status pills** (`components/calendar/WorkOrderPopup.tsx`, desktop day card's right column). The chip shared one line with `✎ edit` and `×` inside the card's fixed 120px column; the line overflowed leftward and the chip sat on top of CONFIRMED / TENTATIVE / CANCELLED (WO-1326, Oct 13). The chip now takes its own line under edit/×, still top right.

**Watch-outs.** `daysSubmitted` now means "days settled", not literally "days a runner submitted" — the name was kept to avoid touching `app/(main)/billing/page.tsx`'s two-tone In-progress chip. `unreviewedSubmitted` still keys on real submissions only, so an office-locked day can never read as "needs review". The day card's right column is fixed at 120px: never put a third item back on the edit/× line.

4. **Client-facing favicon** (`app/inquiry/icon.png`, Next per-segment icon): the public `/inquiry` page shows the chocolate-chip cookie from paramountrecording.com; the internal app keeps the green ribbon (`app/layout.tsx` icons unchanged from before a brief same-day black/white experiment). `public/favicon-*-v2.png` are unreferenced orphans from that experiment — the Cowork mount cannot delete files; safe to remove locally.

**Files.** `lib/billing.ts`, `components/calendar/WorkOrderPopup.tsx`, `app/inquiry/icon.png`, `app/layout.tsx`.

## v1.43.10 — Runner guide, walkthrough edition; day arrows on the dashboard — Oct 12, 2026

**Why.** Eli on the runner guide: *"this one needs to be SOOOOO idiot proof. short copy, exact walkthrough and explanation of 'why' we do things."* And on the dashboard: *"i want that dashboard cal to have the little arrows to click between days. very helpful from the dashboard."* No migration.

1. **The Runner App Guide is rebuilt** (`public/runner-sop.html`, served at `/runner/sop`). It replaces the August text guide, which had drifted from the app. 14 chapters, 172 steps, 13 drawn PHONE screens. One step = one thing to tap, type or check; every step that asks for an action carries a **Why** line (taken from the code's own comments and Eli's rulings). Chapters: Start here · Your studio page · The work order · Tonight's times · COD: take the payment · Submit. Every night. · Opening · Closing · Petty cash · Stock · Notes · Memos · Missed a punch · The rules.
2. **The SOP build system makes more than one guide** (`docs/sop-build/`). `build.py [billing|runner] [out]`; a guide is one content module (`content.py`, `content_runner.py`) with an optional `META` (title, where its screens live, layout). New in the engine: a per-step **why** (`w`), and a **phone layout** (`body.sop-phone`): on a computer the drawn phone stands on the left with the step panel beside it; on a phone the drawing is full width and the step panel is pinned to the bottom with Next under the thumb. `test.py [file] [width] [height]` now knows the three panel positions. Steps may be tuples (Billing) or `S(keys, title, body, why, state)` dicts (Runner). The Billing SOP was rebuilt from the same sources: same 198 steps, same words.
3. **Day arrows on the dashboard's sessions module** (`app/(main)/page.tsx`, `.n-daynav` in globals.css). `calDate` was always the day that module showed, but nothing could change it. ‹ › step a day; **Today** appears when you are off today and snaps back. The title sits in a fixed-width slot so › does not move under the pointer. The rooms, the PRS/ERS/ARS/TRS counts and an empty room's click (it books on the day being looked at) all already followed `calDate`. The load effect now ignores a day's answer if a newer day was asked for meanwhile.
4. The runner landing's line under **App guide** reads "step by step" (it said "two minutes").

**Watch-outs.**
- **The runner guide has not been seen on a real iPhone.** It is tested in a phone-sized Chromium at 360, 375x560 and 390 wide (every step lands on screen, the panel stays pinned). Safari specifics covered in CSS: `viewport-fit=cover`, safe-area padding under the panel, `100dvh` with a `100vh` fallback, no text auto-resize, `touch-action: manipulation`.
- The guide lives in an iframe that scrolls inside itself (`app/runner/sop/page.tsx` gives it a fixed height). The pinned panel depends on that. If the wrapper ever lets the iframe grow to its content, the panel will stop sticking.
- One step describes the food-receipts sheet in words; that sheet is not drawn.
- Mic inventory is still "Coming soon" for runners, so the guide only shows its greyed tile. `runner/screens/mics.html` is drawn and waiting for the day it goes live.
- Three lines in the guide are POLICY the code cannot confirm: waive the 3% "only if the office told you to"; "leave the room / the food budget / the service fee % alone" (none is locked for runners); last 4 of the card "so the office can match this payment". Eli has seen them.
- Dashboard arrows: the "→" on that module still opens the calendar on today, not on the day being looked at (the calendar page takes no date in its address).

**Found while fact-checking the guide, not fixed** (all in docs/TODO.md): petty cash "Counted — no change" with an empty count box records "not counted"; the missed-punch page goes by the calendar day and reads "6:00" as AM; a late submit silently leaves out an earlier night with no Arrived/Left; the studio page's date header changes at midnight while the page stays on last night; a red equipment pill raises no flag; the hub hint says "everything here saves as you tap".

**Verified.** `tsc` passes; both guides' step tests pass (runner 172 steps at 360 / 375x560 / 390 / 1320; billing 198 at 1320); an independent fact-check of the runner copy against the code found 7 wrong and about 20 misleading statements, all corrected before it shipped. **Not seen against the live app.**

**Files.** public/runner-sop.html · public/billing-sop.html (rebuilt) · docs/sop-build/{build.py, engine.js, shell.css, test.py, headnote.txt, content_runner.py, runner/**} · app/(main)/page.tsx · styles/globals.css · app/runner/page.tsx

## v1.43.9 — Four things the SOP drawing turned up — Oct 8, 2026

**Why.** Drawing every billing screen from the code for the walkthrough SOP (v1.43.8) surfaced four places where the screen was wrong or a button could not do its job. Eli: *"lets fix those things you found."* No migration.

1. **Undo Mark sent / Undo Mark paid** (`undoSent`, `undoPaid` in lib/billing; two new items in the row ⋯). Mark sent and Mark paid are one press with no question, and their only undo was Pull it back - which also clears the approval stamps, and `enforce_invoice_approver` lets only an owner change those. So the person who presses Mark sent (billing) could never undo it. The light undo takes back only the stamp: `sent → approved` (sent_at cleared) and `paid → sent` (paid_at cleared, original sent date kept). Invoice, package and approval untouched; conditional on the row still being in that state. Billing rows only. Eli chose this over letting billing strip approvals.
2. **Pull it back is offered to owners only** (`isOwner` on `MoreModal`). For everyone else it could only ever answer "ask an owner".
3. **A paid invoice stops aging and owes nothing on screen.** `ageDays` is frozen at sent → paid once the state is `paid` (it kept counting from sent for ever). The hub's Balance cell on a paid billing row shows the amount paid, dimmed, with "Paid in full" on hover - Mark paid writes no payment row, so the cell used to show the full amount as if still owed. Display only: `row.balance`, the stats and the sort are unchanged.
4. **Tenant incidentals keep their own clock** (`StampCell` in TenantsView). The line borrowed the rent late rule against its own month, which is the month BEFORE the board's - so it read LATE in red from the moment it appeared until paid, even right after Mark sent. Now: not sent → "send by" the 3rd of the board month, red "was due" once past it; sent → Late only at 31 days unpaid.
5. **Petty Cash buttons are visible.** The studio picker, Download CSV and Print were `c-pill` - a status chip with dark ink and no fill of its own, so near-black on the near-black page, with no selected look. Now `c-soft c-control c-raised`, the chosen studio `c-on`.

**Watch-outs.**
- `undoSent` returns the row to `approved` even if it has no PO (a row cannot normally be sent without one). `awaitingPo` is derived from the PO field, so such a row would simply show in Awaiting PO.
- After Undo Mark sent the row's button is **Mark sent** again (the package was already built), and "Built, not sent" will show if that download is two or more days old. That is accurate.
- None of the hub's state buttons write History, and neither do the undos.
- The Billing SOP was rebuilt for this: `docs/sop-build/screens/more.html` + `content.py` (Undo steps, Pull it back as owners-only, incidentals wording). 198 steps.

**Verified.** `tsc` + `selftest` pass; the SOP's step test passes (198 steps). **Not seen against the live app.**

**Files.** `lib/billing.ts` · `app/(main)/billing/page.tsx` · `components/billing/TenantsView.tsx` · `components/billing/PettyCashSection.tsx` · `public/billing-sop.html` · `docs/sop-build/{content.py,build.py,headnote.txt,screens/more.html}` · `lib/testBatches.ts` · `public/sop.html` · `docs/TODO.md`

---

## v1.43.8 — Billing SOP, walkthrough edition — Oct 7, 2026

**Why.** The Oct 6 rewrite was right on the facts but all text. Eli: *"i did like it where it shows the actual app pages and highlights the boxes and then explains it. i think thats how we should do all SOPs. and keep the copy tight as when its long they just check out."* This is that pattern, and the pattern for every SOP from here.

**What it is.** `public/billing-sop.html`: 14 chapters, 24 walkthroughs, 197 steps over 24 drawn screens. Each walkthrough is a static HTML drawing of the real screen, a sticky step box above it, and Next / Back. A step names `data-k` keys on the drawing; the engine cuts holes in a dimming layer over the screen and rings them. A step can also set `data-state` on the screen (`owner`, `tentative`, `paid`, `warn`...) to show the same screen in another condition. Clicking any part of a picture jumps to its step; arrow keys step; it follows the app's light/dark when it can read it.

**It is BUILT - sources in `docs/sop-build/`.**
- `content.py` - chapters, walks, and every step's words (keys, title, body, optional state).
- `screens/NAME.html` - one drawn screen each; all CSS scoped under `.scr-NAME`.
- `shell.css`, `engine.js`, `headnote.txt`; `build.py` (`python3 docs/sop-build/build.py public/billing-sop.html`) asserts every key a step names exists on its screen.
- `test.py` steps through every step in a headless browser and fails if nothing lights up or the lit part is off-screen (needs Playwright; not part of `selftest`).
- `BRIEF.md`, `render.py`, `harness_head.html` - how a screen is drawn and checked.

**How it was made (do the next SOP the same way).** Seven parallel passes each read the code that renders a set of screens and drew them, reporting per key what the code says it does. The step copy was written from those reports plus the fact-checked Oct 6 text. A separate fact-check pass then read all 197 steps against the code: 6 wrong, 11 misleading, 10 picture mismatches, 7 label notes - all applied.

**Watch-outs.**
- **Shell classes are all `sop-*`.** The drawn screens bring their own class names (`.bar`, `.row`, `.btn`); the first build had a shell `.bar{position:sticky}` leak into the work order drawing. Do not add an un-prefixed class or a bare element reset to `shell.css`.
- **Facts the Oct 6 text had wrong, now corrected:** the work order's Cancel / Complete WO / Save (and Remove hold, and a block's Delete) are at the TOP of the work order, not the bottom; Arrived / Left / No show, the HR/DAY switch and the 1ST/2ND chip live in the day sheet, not on the card; a Paid COD row has no Download button; a COD "Needs approval" row sits under the Paid latch; the package window's tab order is Package (owner), Previously saved / As sent, Work order, Invoice; the Closed tab is Billing-side only (closed COD rows land there); a drop on a row that already has an invoice asks "Replace it"; a Flo "missed yesterday" line does not clear on a tick; Your list's backlog count includes today.
- Sample data is fictional throughout. No real client, invoice or amount is drawn.
- Not seen inside the app's iframe; verified as a standalone page in dark, light and at phone width.

**Also.** Test items and the v1.43 release note said Remove hold and the block Delete are "bottom left"; they are top left, beside Cancel. Fixed. One new test item (`v143-sop-walkthrough`).

**Files.** `public/billing-sop.html` · `docs/sop-build/**` (new) · `app/(main)/sop/billing/page.tsx` (comment) · `lib/testBatches.ts` · `public/sop.html` · `docs/TODO.md`

---

## v1.43.7 — Remove hold; Removed holds tab; the approval strip on every tab — Oct 7, 2026

**Why.** v1.43.2 took Delete off every session's work order (WO-1240). Right for real work, wrong for a hold: holds are dropped several times a week and the only way left was the billing hub's typed-confirm delete. Eli: *"how do we delete holds? … instead of 'delete' it should be 'remove hold' and when you click it a window pops up, delete all days or just one… select which days to delete or keep. this solves the problem of people trying to delete just one day and accidentally deleting all. and then i want on the billing hub a 'removed holds' where they will all live. put beside closed."* And: *"approval bin should always be there."* Mock: `docs/design-refs/remove-hold-mock.html`.

**Migration (run by hand, BEFORE the push):** `20261007120000_remove_hold.sql`. Needs `20261005180000` and `20261006120000` first. Idempotent.
- `deleted_work_orders.kind` gains `'hold'` and `'hold_days'`.
- `delete_with_archive()`'s body moved, unchanged, to `app_private.archive_and_delete(p_wo_id, p_booking_id, p_kind)` (not callable from the app; carries its own role guard anyway). `delete_with_archive` is now role check + that call, and logs a TENTATIVE session as `'hold'`.
- **`remove_hold(p_wo_id, p_dates text[], p_whole boolean)`** — SECURITY DEFINER; owner / manager / billing / **asst_manager**. Tentative only; refuses a completed, invoiced or paid work order and any day that is confirmed, submitted or reviewed. `p_whole` → `archive_and_delete(..., 'hold')`. Otherwise snapshots the days' `studio_time_rows`, any `wo_rate_bundles` on those dates and the hold's cards (`cards_before`) as kind `'hold_days'`, deletes the rows and bundles, and writes a `wo_activity` line.
- `recover_deleted_work_order()` gains a `'hold_days'` branch: restores the rows (strict) and a one-day card per recovered day per room, cloned from `cards_before`. Refuses if the hold is gone, if the work order has been invoiced since, or if a day is on it again; marks returning days tentative if the session was confirmed meanwhile.

**What changed.**
1. **Work order card: "Remove hold"** in the old Delete slot — `!readOnly && !runner && !isBlock`, the four roles, on-screen status tentative, desktop only (like the block Delete). `openRemoveHold` **saves first if anything is unsaved** (the database works from the saved work order), then freezes the day list into `holdDayList` and opens `components/calendar/RemoveHoldModal.tsx`.
2. **The pop-up** opens with nothing ticked. Some days ticked → those days; every day ticked → the button and the line above it turn to "Remove whole hold" in red; one-day hold → a plain confirm. Confirmed / submitted / reviewed days show greyed and cannot be ticked. Fixed-height list.
3. **`doRemoveHold`**: whole → toast, `onSaved()`, `onClose()` with no save (nothing left to save to). Some days → drops them from `stRows`, `originalStRowsRef`, `deletedRowsRef` and `bundles`, marks the work order unsaved (`dirtyFields` `'hold_redraw'`), and an effect on the next render runs `handleClose(false)` so the projection re-draws the calendar cards.
4. **Billing hub: "Removed holds" tab** after Closed on both pipelines (`holdsView` — not a `BucketKey`; a removed hold has no row). `components/billing/RemovedHolds.tsx`, fed by `fetchDeleted('holds')`. Recover per entry. The ⋯ → Deleted work orders modal now lists work orders and blocks only (`fetchDeleted('deleted')`).
5. **The "Ready for your approval" strip shows on every tab** — it was pinned to In progress on the billing side. Only a search hides it.
6. One realtime channel on `deleted_work_orders` per page: the hub's `billing-removed-holds`. `DeletedLogModal` lost its own channel and takes a `version` prop.

**Watch-outs.**
- **"Whole" is never inferred.** The card always sends the dates it was showing plus `p_whole`; `remove_hold` refuses with "This hold changed while you had it open" if they do not match the hold as it is now (a day added or removed by someone else). Do not "simplify" this back to `p_dates null = everything` — the first draft had exactly that and a review reproduced a one-day request deleting the work order.
- **The card re-draw is a second step.** `remove_hold` commits, then the client's save re-projects the cards. If that save stops (venue guard, connection), the days are gone but the bar is stale: the user gets a toast and the work order stays dirty until a save lands. Don't run that save from `doRemoveHold` itself — its closure still holds the removed rows and `save_work_order_atomic` upserts whatever it is handed.
- `refreshFromDb` now has a generation guard (`refreshGenRef`): a read that started before a removal landed is discarded.
- **Recovered days come back as separate one-day cards** until the work order is next saved. Deliberate: cards are a TS projection and recovery happens with no work order open. The cards are the saved ones narrowed to a day — nothing is computed in SQL.
- A hold deleted from the hub's row ⋯ lands under **Removed holds**, not Deleted work orders.
- An assistant manager can remove holds but cannot **recover** them (the log is owner / manager / billing, as before) and cannot see the tab.
- Not removed with a day: dated `equipment_condition_*` rows and expenses. A hold should have none.
- Saving first means a hold that cannot currently be saved (e.g. a day with no venue) must be fixed before days can be removed from it — but only when it has unsaved edits.

**Verified.** `tsc` + `scripts/selftest.mjs` pass. The SQL was run on a local Postgres 16 against a synthetic schema, with `date`-typed and `text`-typed date columns, twice (idempotent): role refusals, every refusal above, the changed-while-open cases, some-days remove → recover (rows, staff line, blanket rate, cards), whole remove → recover, recover order (whole then days). An independent review pass found 3 should-fix and 9 minor issues; all 3 and 7 of the minor ones are fixed in this version. **Not seen against the live app.**

**Files.** `supabase/migrations/20261007120000_remove_hold.sql` · `components/calendar/RemoveHoldModal.tsx` (new) · `components/billing/RemovedHolds.tsx` (new) · `components/calendar/WorkOrderPopup.tsx` · `app/(main)/billing/page.tsx` · `components/billing/DeletedLog.tsx` · `lib/deleteSession.ts` · `docs/design-refs/remove-hold-mock.html`

---

## v1.43.6 — The gaps the SOP rewrite turned up: nine fixes — Oct 6, 2026

**Why.** Writing the Billing SOP from the code (v1.43.5) and fact-checking it surfaced nine places where the app did not do what its own comments, changelog or screen said. Eli: *"we should fix all of them."* Every fix was then reviewed by a second pass, twice; that review found a laundering hole in the first draft of #3 and a silent-loss regression in the first draft of #2, both closed before this shipped.

1. **Mark reviewed submits a missed night in your name again** (v1.39.4 had it; the code had lost it). `rescueIdsForDay` / `submitForRunner` in WorkOrderPopup: on review, rows of a day that is over (before `opsToday()`), on a confirmed night of a non-lockout session, that no runner sent, are stamped `submitted` + reviewer + time + **`submitted_for_runner`**. Decided from the SAVED rows, per day (a runner-submitted night is never overwritten), and written with a guard so a runner submitting at the same moment wins. Reopening the review does not un-submit.
2. **Cancel puts a deleted day back whole.** "Delete day" removes rows at once; Cancel re-inserted the on-screen row from a field list that had fallen behind the table (a submitted night came back "Not submitted", no Arrived/Left), re-inserted rows that were never saved (a phantom billable day), and did not check the insert. Now the SAVED copy is parked at delete time (`deleteStRow` / `deleteDayRows`) and restored by an idempotent upsert; a failure is reported and the popup stays open.
3. **A dropped file is checked before it lands** (`attachFile`, billing hub). Refused on sent / paid / closed rows; asks before replacing an existing invoice (re-checked against the row as it is at the moment of confirming); attaches at once only when the row has none. New ⋯ item **Remove the attached invoice** (`detachInvoice` / `canDetachInvoice`, lib/billing) while no approval is STORED.
4. **The package window no longer drops work-order edits.** WorkOrderPopup reports unsaved edits to its host (`onDirtyChange`, which also counts payments and rentals); PackageModal blocks Close, backdrop, tab switches and Approve / Don't approve while dirty, with one answer: go back and use the work order's own Save or Cancel.
5. **Pull it back clears the paid stamp** (`invoice_paid_at`), so "Received this month" no longer keeps money that was un-received. It also writes the row BEFORE deleting files, and says in words when it is the owners-only rule.
6. **Flo's COD line and the COD-out tile** (`fetchBalancesQueue`) skip closed work orders and read `fee_amount`.
7. **"Built, not sent" is billing only.** COD has no Mark sent to clear it.
8. **Reopen goes back where the evidence says**: sent -> sent; invoice on file -> Needs approval; no invoice -> Needs invoice if the work order was completed, otherwise no state. It never restores an approval.
9. **COLLECT, the payment pre-fill and the card-amount warning include food**, matching Balance Due. (COD rarely carries food; that is exactly when nobody would notice.)

**Also fixed, found on the way: recover could not survive a new column.** `recover_deleted_work_order()` inserted `select *` from `jsonb_populate_recordset`, which writes an explicit NULL for any column added after the snapshot was taken - so every `not null default` column added since (no_show on Oct 5, submitted_for_runner today) made older snapshots unrecoverable. It now inserts only the columns the snapshot carries (`app_private.restore_rows`), strictly for the cards and the work order, leniently for children. Reproduced and verified on a local Postgres.

**Migrations:** `20261006120000_st_rows_submitted_for_runner.sql` - the column, `app_private.restore_rows`, and the replaced `recover_deleted_work_order`. **Run before the push**: the rescue stamp and Cancel's restore both name the new column.

**Watch-outs:**
- **`submitted_for_runner` is how two rulings coexist.** Daily Ops' "WO not submitted" badge must outlive an office rescue (Oct 5), and a rescue must put a name on the night (Sep 23). Status alone could not say both. `lib/unsubmitted.ts` now asks two questions: `stillOwed` (pop-up, runner hub) and `neverByRunner` (Daily Ops, `includeCovered`). It selects `*` on purpose - a named column that is missing would fail the query and read as "everything unsubmitted".
- **`detachInvoice` is gated on the STORED state, not the derived step.** An approved row that drifted is derived back to step 2; detaching there would null the invoiced total and let the next PDF be "approved" at new numbers with no owner. Do not relax `canDetachInvoice` to `step < 3`.
- **Pull it back changes the approval stamps, and `enforce_invoice_approver` (20260811120000) lets only an owner do that.** For a non-owner it fails cleanly now (row and files untouched, a plain-words message). NOT verified against the live trigger. If Lori needs to pull back herself, that is a deliberate change to the trigger, not a bug.
- The host-dirty check exists only for a host that unmounts the popup without saving. `isDirty()` itself is unchanged and still fail-safe.
- Not fixed, still in TODO: Seed reloads every day and drops unsaved edits; the × on a staff line clears it in the database at once.

**Files:** `supabase/migrations/20261006120000_st_rows_submitted_for_runner.sql`, `components/calendar/WorkOrderPopup.tsx`, `app/(main)/billing/page.tsx`, `lib/billing.ts`, `lib/myday.ts`, `lib/unsubmitted.ts`, `public/billing-sop.html`.

---

## v1.43.5 — Billing SOP rewritten from the app as it stands — Oct 6, 2026

**Why.** The role manuals were last edited Aug 20 (launch day), 69 releases back. The Billing one still taught a My Day page, a Flags page, three lights on hub rows, an Attach-invoice button, a PO gate on approval, and COD with no approval. Eli: *"grab all the current logic and make new ones… this is how we created them in the first place."* Billing first, as the trial.

- **`public/billing-sop.html` replaced** (11 chapters: Your job · A session start to finish · The work order · The Billing hub · COD · Tenants/SRS/Petty cash · Dashboard · Flo · Daily Ops & Flags · The rhythm · Help & words). Same shell (chapter rail, hints, theme flip). Every label is quoted as the app prints it.
- **Method, for the next three manuals:** each screen's facts were read out of the code that draws it, the draft was then fact-checked against the code by a separate pass (about 240 claims; 7 wrong and 13 too strong, all corrected). Not from the changelog: several entries describe behaviour the code no longer has.
- **Dropped on purpose:** the full drawn mock of the work order (it was the first thing to go stale) and the list of the Billing seat's duties (they live in `myday_duties` and change without a release; the manual points at Your list).
- `public/billing-sop.html` is now the source; there is no design-refs original to re-copy.

**Found while writing it (NOT fixed - see docs/TODO.md):** Mark reviewed no longer stamps a never-submitted day "submitted in your name" (v1.39.4 says it does; the tooltip still promises it); the COLLECT box and the card-amount warning leave food out while Balance Due includes it; plus seven more hub/dashboard gaps reported by the fact-check and not yet verified by hand.

**Migrations:** none. **Files:** `public/billing-sop.html`, `app/(main)/sop/billing/page.tsx` (comment).

---

## v1.43.4 — "Is that the card amount?" on a payment row; Approve jumps to the next package; TV walls poll every 15s — Oct 6, 2026

**Why (payments).** A $410 COD session paid 30% / 70% by card. The terminal ran $126.69 and $295.61 ($422.30, correct) and those receipt numbers were typed into **Toward balance** - which takes the amount BEFORE the fee - so the 3% went on twice: $434.97 "paid", balance -$12.30, and nothing on the sheet said why. The other 11 card payments in the Oct 3 backup are clean; this is an entry mistake the screen made easy.

- **`payRowWarning(row)`** (WorkOrderPopup) - a red line inside the payment row, COD card rows carrying a fee only. Fires when the typed amount **overpays** the balance (computed without that row), or when it is odd cents but exactly a whole-dollar amount + 3% (the deposit case, which overpays nothing). Offers a one-tap **Use $X** (the amount before the fee) when that is plausibly what was meant. **Warns, never blocks** - a client can overpay on purpose.
- Shows on saved rows too, so a work order that already has the mistake flags itself when opened.

**Why (approvals).** Eli: *"when i hit approve i want it to jump to the next one… instead of going back to the billing hub page and i have to click the next one."*

- **`openNextApproval(after)`** (`app/(main)/billing/page.tsx`). Approve or Don't approve in the package window swaps it to the next package in `approvalQueue` order (oldest first, continuing from the one just decided, wrapping to any skipped). Nothing left -> it closes; "All caught up" only when the whole queue is empty.
- `PackageModal` takes `onDecided` and is **keyed on the work order**, so the view, the built preview and a half-typed return note never carry across. It stays busy until the swap, so a second click cannot hit the row just approved.
- **Only rows that open as a package are stepped to.** A queue row with no invoice on file opens the work order, which has no Approve in it; those stay in the strip. The strip's own Approve buttons are unchanged (you are already on the hub).

**Why (TV walls).** Vercel usage was $16.38 in ten days: ~240,000 function calls a day from the panels' 5-second change check. `POLL_MS` 5000 -> 15000 in `app/display/[room]/route.ts` (shipped earlier the same day). Expect ~80k calls/day; the shared CDN-cached probe in TODO is still the real fix.

**Migrations:** none.

**Watch-outs:** the "whole dollars + 3%" test will be a coincidence for roughly one odd-cents amount in a hundred - that is why it is a question, not an error. The warning reads the row after blur (the fee is derived on blur), so it does not flicker while typing. It does not look at what the terminal actually charged; nothing in the app can.

**Files:** `components/calendar/WorkOrderPopup.tsx`, `app/(main)/billing/page.tsx`, `app/display/[room]/route.ts`, `docs/TV-DISPLAY-BRIEF.md`.

---

## v1.43.3 — "No show" beside Arrived / Left — Oct 5, 2026

**Why.** Eli: *"add a 'no show' option on the WO card when artists don't show up. this would be only right beside the actual arrival times."* Until now a no-show left Arrived / Left blank, which the runner's submit gate refuses - so the runner either could not submit or typed made-up times.

- **`studio_time_rows.no_show`** (boolean, default false), one per studio-time row. A **No show** chip sits in the same row as the Arrived / Left wells (runner and office; hidden when read-only). Tapping sets it and clears both times; typing a time clears it (`updateStRow`, same pattern as Times TBD).
- **The Arrived/Left submit gate accepts it** (`lacksActual` in `handleRunnerSubmit`). The gate sheet now says "or tap No show if they never came".
- The day card shows a red "No show" where "Actually here 7:00 PM - 2:00 AM" would be. The history logs it (`lib/woActivity.ts`, "No show").

**Migrations:** `20261005190000_st_rows_no_show.sql` - the column only; `save_work_order_atomic` is a generic applier. Run before the push or every WO save fails on the unknown column.

**Watch-outs:** **no money math reads it** - a no-show bills exactly as booked, same law as the actual times. If Eli later wants a no-show fee or a status, that is a separate decision; do not hang it on this flag quietly. It is deliberately shown nowhere else (not the hub, not Daily Ops, not the PDF). `handleCancel`'s row re-insert does not carry it (nor the actual times - pre-existing).

**Files:** `supabase/migrations/20261005190000_st_rows_no_show.sql`, `components/calendar/WorkOrderPopup.tsx`, `lib/woActivity.ts`.

---

## v1.43.2 — Deletes are kept and recoverable; a session is deleted from the billing hub only — Oct 5, 2026

**Why.** WO-1240 (Epic Records / Molly Santana, Ameraycan B, Sep 23–29 + a tentative Oct 3; runner-submitted, invoice 34828 approved) was gone from the calendar and the hub. The nightly backups placed the delete on Oct 2 between 7:23 AM and ~5:40 PM PT; nothing in the app could say who. Cause: **"Delete session" in the WO popup deleted the WHOLE work order behind whichever card was open** — every card, day and payment — and `wo_activity` cascades from the WO, so its history went with it. Eli: *"get rid of the delete button that's on the WOs. only a delete button from the billing hub. and i do want lori and fernando to be able to do this. i just want an in app log for all deletions and a recover function."*

- **`delete_with_archive(p_wo_id, p_booking_id)`** — the only delete path. SECURITY DEFINER, role-checked (owner / manager / billing). Snapshots `work_orders`, `bookings`, **every public table with a `work_order_id` column** (found in `information_schema`, so a table added later is kept without touching this) and `srs_log` by card, writes one `deleted_work_orders` row (who, when, title, detail, snapshot), then deletes. One transaction: nothing is deleted without being kept.
- **`recover_deleted_work_order(p_id)`** — cards back first (unlinked), then the WO, relink, then every other table in the snapshot (`wo_rate_bundles` first), relink the lead, add a "Recovered — it had been deleted by X on …" line to `wo_activity`, stamp the log row. Original ids and WO number. Refuses if already recovered or if the WO id / WO number / a card exists again; all-or-nothing.
- **`lib/deleteSession.ts` rewritten.** `deleteWorkOrderEverywhere(woId)` (hub) and the new `deleteBlock(booking)` both call the RPC; `fetchDeleted()` / `recoverDeleted(id)` for the log. `deleteSessionAndWO` is gone, and with it every client-side `.delete()` on `work_orders` / `bookings`.
- **WO popup: Delete is blocks only** (`!readOnly && onDelete && isBlock`, "Delete block?"). Tour / Tech / Open hours / Tenant never reach the hub, so they keep it. Calendar + dashboard call `deleteBlock` and only close on success; Daily Ops passes no `onDelete`.
- **Billing hub:** row ⋯ → Delete is `canDelete` (owner / manager / billing — was Eli only). Modal copy now says the whole WO goes and a copy is kept. Page ⋯ gains **Deleted work orders** → `components/billing/DeletedLog.tsx` (fixed-height list, two-step Recover, realtime on `deleted_work_orders`).
- **WO-1240 itself** predates the log: rebuilt from the Oct 2 backup as a one-off transaction (`restore-WO-1240.sql`, handed to Eli, not in the repo). The tentative Oct 3 row was left out — that night lives on a newer October WO.

**Migrations:** `20261005180000_deleted_work_orders.sql` — table (select-only RLS for owner/manager/billing, **no write policy**: only the two functions write it), both functions, grants, realtime. Run before the push.

**Watch-outs:**
- **RLS still permits a direct DELETE on `work_orders` / `bookings` for the office roles.** The guarantee is the code path, not the policy. Never add a client-side delete on those tables. If you tighten the policy, check what `save_work_order_atomic` does to projection cards first.
- The snapshot discovers child tables; the DELETE list in the function is explicit. A new child table whose FK is not `on delete cascade` must be added to that list or the delete fails (loudly — nothing is removed).
- Recover is `insert … select * from jsonb_populate_recordset(null::<table>, …)`. A column dropped since the snapshot is ignored; a NEW `not null` column without a default makes the recover fail (again loudly, nothing changed).
- **WO-number gaps are not deletions.** `create_work_order_atomic` burns a sequence value on every `on conflict (booking_id) do nothing`. There were ~95 gaps on Oct 5 and almost none are deletes. The log is the only evidence.
- Deleting a block is now owner / manager / billing (the RPC's role check). Assistant managers can no longer delete a Tour.
- Not fixed, in TODO: "Delete day" removes rows immediately but is only logged if the WO is then saved; two row-deleting routines in WorkOrderPopup (the "live date range sync" effect and the day-rate "dedup by date" reconcile).
- SQL was exercised on a local Postgres mirror of the Oct 2 backup (role refusals, delete → archive, recover = identical rows, double recover refused, blocks with and without a dormant WO). Not exercised against production before the push.

**Files:** `supabase/migrations/20261005180000_deleted_work_orders.sql`, `lib/deleteSession.ts`, `components/billing/DeletedLog.tsx`, `components/calendar/WorkOrderPopup.tsx`, `app/(main)/billing/page.tsx`, `app/(main)/calendar/page.tsx`, `app/(main)/page.tsx`, `app/(main)/daily-ops/page.tsx`, `CLAUDE.md`.

---

## v1.43.1 — Runners can submit after 8:50 AM; signature ink; petty cash history — Oct 5, 2026

**Why.** Three notes from the floor. (1) Sessions run past 8:50 AM; once the operational day rolled, the runner had no way to submit last night's work order. (2) The signature on the assistant's WO was drawn in black on the dark screen — invisible. (3) Runners only saw tonight's petty cash, so they could not check the box against earlier counts.

- **Submit works whenever** (`WorkOrderPopup`: `runnerSubmittable()` → `handleRunnerSubmit()`). One tap sends today's rows plus any earlier studio days that are unsent, unlocked and not tentative/cancelled. An earlier day missing Arrived/Left is skipped when today has rows; otherwise the usual Arrived/Left gate applies. One `wo_activity` entry, a change per day sent.
- **The runner hub carries yesterday's unsubmitted sessions** at the top of the same list (`fetchUnsubmittedSessions({ from: yesterday, to: yesterday, slug })`). Nothing else changed: the morning still flags it not submitted until it is.
- **Signature ink** draws in the resolved `--c-fg`; the stored copy is re-inked `#111111` (`sigReink` / `sigDataUrl`) so the PDF and the light theme still get a dark signature.
- **`components/runner/PettyCashHistory.tsx`** — read-only, last 14 days, per day: opening (`petty_cash_opening` RPC), lines, expected, counted, by whom, note, over/short. Fixed 320px box, scrolls inside.

**Rejected (built, then removed the same hour):** a day picker on submit, a separate "Not submitted yet" section on the hub, and a 3-day limit. Eli: *"an open WO is an open WO… keeping everything as it is now but allowing runners to submit."*

**Migrations:** none. **Files:** `components/calendar/WorkOrderPopup.tsx`, `app/runner/[studio]/page.tsx`, `components/runner/PettyCashHistory.tsx`, `app/runner/[studio]/petty-cash/page.tsx`.

---

## v1.43.0 — Daily Ops: four fixed cards, "WO not submitted" badges, Flags as a tab — Oct 5, 2026

**Why.** Eli wants accountability for runners who do not submit a work order, owned by the Billing Coordinator, as a list that can be checked off — *without* a new page ("we keep adding things to the rail"). Daily Ops and Flags were both under-used, and the Daily Ops "Needs you" queue repeated what the studio cards already showed.

- **`/daily-ops` rewritten** (`app/(main)/daily-ops/page.tsx`). Title tabs like the billing hub: **Daily Ops | Flags** (`?tab=flags`). Four studio cards at ONE height (`CARD_H = 312`, phone `490`): duties and their dots on the left, a lane on the right holding `WoBadge`s then that studio's tasks, notes in the footer. The lane scrolls; the card never grows.
- **"WO not submitted" badge** (the wording is Eli's — do not shorten to "missing"): room · client, an initials chip, a check. Who = the last runner to save that WO that ops day (`wo_activity`), else the closing-checklist name, else `?` (`fetchNightMissedWorkOrders`, `lib/unsubmitted.ts`). Tap opens the WO; the check writes `daily_ops_reviews` key `wo:<bookingId>`.
- **The "Needs you" queue is not rendered** any more. Duty check-offs moved onto the dots; keys are now `missing:<studio>:<shift>:<duty>` and the old `missing:<studio>:<duty>` still counts.
- **Studio tasks live in the card.** Ticking one writes `studio_tasks.done_by` (initials) from the office and from the runner hub.
- **Flags moved verbatim** to `components/flags/FlagsView.tsx` and renders as the tab. `/flags` and `/tasks` are redirect stubs to `/daily-ops?tab=flags` (`?item=` carried). Rail: the Flags item is gone; a tech sees one item, "Flags", pointing at the tab.
- **`lib/unsubmitted.ts`:** `covered` on each session, `includeCovered` option, and it now skips WO-less imported cards whose day predates `imported_at`.
- **CLAUDE.md, Locked Design Conventions:** *boxes are a fixed size; content scrolls inside them; a box never grows.* Eli has asked for this repeatedly — a mock with same-row boxes at different heights is wrong.

**Migrations:** `20261005120000_daily_ops_reviews_billing.sql` — adds `billing` to `dor_ins` / `dor_del` so the Billing role can check items off. Ran Oct 5 (verified in `pg_policies`).

**Watch-outs:** pushed straight to `main` on a clean type-check and self-test, never seen against live data first (Eli's call). `loadNight` still builds the queue nobody renders. Admin roles only — runners do not see this page. The tab is read from `window.location` on mount, not `useSearchParams`.

**Files:** `app/(main)/daily-ops/page.tsx`, `lib/dailyOps.ts`, `lib/unsubmitted.ts`, `components/flags/FlagsView.tsx`, `app/(main)/flags/page.tsx`, `app/(main)/tasks/page.tsx`, `components/layout/Rail.tsx`, `app/(main)/page.tsx`, `lib/floLines.ts`, `app/runner/[studio]/page.tsx`, `CLAUDE.md`, `docs/design-refs/daily-ops-cards-options.html`.

---

## v1.42.1 — Top clients: rolling window, counted from days worked; labels grouped by label — Oct 2, 2026

**Why.** Eli: *"we have CODs who have definitely booked more than one session within the past month… for the labels, I really think it should just be grouped by the label… click on the label… see who's booking the most… maybe it's a rolling 30-day thing. You tell me."* Three bugs in v1.42.0: (1) the window was the calendar month by the WO's `session_date`, so on Oct 2 it showed only sessions that STARTED Oct 1–2 — and a lockout starting Oct 1 counted all its future days (Olivia 14, "10 Summers" 62); (2) the tenant exclusion matched lease names against `client`, and Mustard's WO is under "10 Summers"; (3) the label side split by A&R.

- **Window = last 30 / 90 days / 12 months ending today** (switch in the strip; 30 default). Counted from `studio_time_rows.date` inside the window — days and dollars of those days only. A session = a WO with ≥1 in-window day. Paginated (12 months can pass 1,000 rows).
- **Label/Billing grouped by label**; tap a label → artist · A&R breakdown, ranked the same way. COD unchanged (client account).
- **Mustard excluded by his booking** (`SHARED_RUNNER` venue/room, status lockout|tenant → its `work_order_id`), not by name.
- **Ranked by dollars, then days** (same day: Eli — Epic's long run on one WO read as "a couple sessions" while spending the most). The right column is $ over days; WO count moves under the name; the bar is relative to #1's dollars.
- **Days / $ switch** beside the window (Eli: "i want to be able to see it based on days booked"). Days is the default; sorting, the bar and the bold figure follow the switch, breakdowns too.
- **A session = one room on one day** (Eli: "2 rooms one day is 2 sessions… really its not days, its number of sessions"): distinct date × studio on each WO's in-window rows. The switch reads **Sessions / $**; the work-order count sits under the name.
- Top 5 each with "Show all N". Dollars = studio + engineering of in-window days; the WO discount is no longer applied (it belongs to the whole WO, not a slice).

**Migrations:** none. **Files:** `lib/topClients.ts`, `components/clients/TopClients.tsx`.

---

## v1.42.0 — Lakers tickets, Top clients, one Admin dropdown — Oct 1, 2026

**Why.** Eli keeps the yearly Lakers giveaway in a spreadsheet (who got each game, who was offered and passed, two "claimed" checkboxes). And: *"who is booking the most each month, so i can get a glimpse of who our best clients are."*

- **`/lakers`** (`app/(main)/lakers/page.tsx`, `lib/lakers.ts`) — season list, one row per game grouped by month, no summary cards (ruled out in round 2). Tap a game → recipient (suggests everyone who's had tickets with this-season / all-time counts), company, passed list, note, delete. **Mine / Theirs** ticks toggle on the row. **Paste schedule** parses the home-game list copied off the web (date in `10/21/2025`, `2025-10-21` or `Tue, Oct 21` form, optional time, rest = opponent; year inferred from the season; tested on mixed formats). Season switcher always includes the current season (26–27) so the new schedule has a home. Owners + Eli only.
- **Seeded all three seasons** from the workbook: 134 games (23–24 45, 24–25 46, 25–26 43 incl. the two Houston playoff games from the CSV). Dropped: TV; *Potential* (a running wish-list, not per game); *Accepted*. "N/A" (23–24 road preseason) and "Postponed" → blank recipient + note.
- **Top clients** (`components/clients/TopClients.tsx`, `lib/topClients.ts`) at the top of the CRM's Clients tab. Two boxes: **COD by client account**; **Label/Billing by label + A&R** (the hero, per round 2), artists underneath. Ranked by **sessions** (WOs starting in the month), dollars alongside (studio + engineering after discount — rentals/food are pass-through). Excludes cancelled/non-session statuses, closed WOs, and tenants (Mustard would top COD monthly). Month arrows. Anyone with Lakers tickets this season gets a 🏀 count (owners only — RLS).
- **Rail:** Rates + Positions + Lakers are one **Admin** click-dropdown (Eli: "combine the two admin things to one 'admin' thing… that drops down"). A group whose children are all filtered out disappears.

**Migrations:** `20261001150000_lakers_games.sql` — `lakers_games` (unique season+date+opponent; owner-only RLS) + the 134-row seed. Ends with a per-season count.

**Watch-outs:** RLS is `get_my_role() = 'owner'` — the rail also lets Eli in by email, but if Eli's profile role isn't `owner` the page will load empty. Top clients' 🏀 match is on exact name (client name / A&R full name vs the recipient as typed). A multi-month WO counts in the month it starts.

**Files:** `app/(main)/lakers/page.tsx`, `lib/lakers.ts`, `components/clients/TopClients.tsx`, `lib/topClients.ts`, `app/(main)/clients/page.tsx`, `components/layout/Rail.tsx`.

---

## v1.42.1 — Rentals do the math; Qty sits beside Rate — Oct 2, 2026

**Why.** Eli: "the rentals aren't doing the math properly." They weren't doing any: Qty, Rate and Charge were three independent typed fields and the total summed Charge. A runner who filled qty + rate and left Charge blank put $0 on the WO, the PDF and Financials.

- **Charge derives from qty × rate** (`calcRentalCharge`, `lib/time.ts`) whenever either is typed; blank qty means 1. Typing into Charge still overrides until qty or rate changes — same rule as OT charge on a day row.
- **Columns reordered** on the WO screen and the PDF: Item · Supplier · Date(s) used · **Qty · Rate · Charge**. The line reads as the invoice line it is.
- Backfill of old rows with qty + rate but no charge: SELECT in the Oct 2 chat; decide after seeing the count.

**Migrations:** none. **Files:** `lib/time.ts`, `components/calendar/WorkOrderPopup.tsx`, `lib/woPdf.ts`.

---

## v1.41.1 — Labels have no "rep"; the client search fills the chain downward — Oct 1, 2026

*Landed inside commit `0844486` ("SRS: backfill the WO flag") — two chats, one working tree, the other's `git add -A` took these files along. Same version number was picked twice; renumbered here.*

**Why.** Eli: "for labels really need just A&R and admin and then the artists roster… type Until Japan and it pre-fills Until Japan, Sesson and Interscope; type Interscope and it pre-fills nothing." The `NO REP` flag was enforcing a primary-rep concept (the label row's leftover `fname/lname`) that the business doesn't have — 10K Projects has a dozen A&Rs.

**The chain** (`components/shared/ClientPanel.tsx`, `applyClientAutofill`): pick an **artist** → artist + its A&R + label (+ admin via the existing auto-pick); pick an **A&R** → A&R + label, and the artist too if that A&R has exactly one; pick a **label** → the label only, A&R left blank to type (a label with exactly one A&R still auto-fills, as before). Picking an A&R from search now links the card (`anr_contact_id`), not just the name. The label suggestion row no longer shows a rep subline.

**The artist field narrows to the A&R**: once an A&R is on the record, the artist dropdown offers *their* artists (`client_contacts.artists`); the label's whole roster is the fallback.

**Fix flags for labels** (`ClientList.fixReason`): `NO CONTACTS` or `NO A&R`. `NO REP` / `REP NOT A CONTACT` are gone.

**Not yet:** the profile still shows the ★ primary-rep control from v1.39.x and still writes label `fname/lname`; harmless now that nothing reads it on pick, and it comes off in the profile pass (A&R cards carrying their artists, COD "contact is someone else").

**Migrations:** none. **Files:** `components/shared/ClientPanel.tsx`, `components/clients/ClientList.tsx`.

---

## v1.40.5 — Clients list: the page is the box — Oct 1, 2026

**Why.** Eli: "paginate the left column at the same length as the right… no weird bottoms of boxes that differ."

The client list no longer scrolls inside its panel. It measures the height the grid gives it, measures the first rendered row, and shows exactly as many rows as fit; the pager (pinned to the panel's foot) pages the rest. A `ResizeObserver` re-fits on window resize or when the filter tabs wrap. The profile column scrolls on its own as before, and both panels end on the same line because both are `flex: 1` in the same grid row.

**Migrations:** none. **Files:** `components/clients/ClientList.tsx`.

---

## v1.41.0 — SRS gets its own page, and the fee % is adjustable — Oct 1, 2026

**Why.** Eli couldn't find the SRS list. It was the "SRS Log" tab on `/admin`; the rail rebuild gave the other Admin tabs their own routes and dropped `/admin`, so it was only reachable by URL. Underneath, two bugs: a row was only written to `srs_log` when SRS was ticked **at booking creation on the calendar** (ticking it on the WO — the normal path — wrote nothing, so sessions fell off), and `srs_fee_amount` was hard-coded `null`, so the fee column was always "—". Plus the % was a flat 10%; Eli: *"typically 20% on one offs and we go down to 10% if its a low rate or extended booking."*

- **`/srs`, under Billing in the rail** (owner/manager/billing). One ongoing list, owed on top (orange Mark paid), paid below (greyed, green "Paid · date", tap to undo). Mock `docs/design-refs/srs-options.html`, option A.
- **The list is the WOs:** `work_orders.is_srs = true`. Nothing has to be written for a session to appear. Closed (written-off) WOs and $0 fees are hidden unless already paid.
- **Fee = pct × `computeWoTotals().studio`** (charge + OT, cancelled days excluded, engineering excluded, before any WO discount).
- **Percent:** studio default `app_settings.srs_default_pct` (20; owner/manager edit via ✎) + per-WO override `srs_payouts.fee_pct` (anyone with access, tap the % chip; quick 20/15/10).
- **Paid freezes it:** Mark paid asks the date, writes `paid_pct` + `paid_amount`. Changing the default never re-prices a paid row.
- Admin's SRS Log tab removed from its nav; its section code is dead and reads the retired `srs_log`.
- **WO SRS pop-up fixed** (`components/shared/ClientPanel.tsx`): it was a translucent `--c-wash` card the WO bled through. Now a standard `c-modal`, closes on backdrop, has Cancel; "Apply to profile" (now "Every session for this client") only shows when a client is on file — before, it silently did nothing without one — and its write goes through `dbResult`.
- **SRS saves on the tap** (`WorkOrderPopup.handleClientChange` → `writeSrsNow`): writes `work_orders.is_srs` and the WO's `bookings.is_srs` immediately with a toast, no longer a dirty field. Found when Eli ticked SRS on Concord WO-1156 after the fact and it never reached the row (unsaved). Also fixes un-ticking: initWO ORs `booking.is_srs` back in, so an un-tick that left the booking flagged never stuck.
- Rail: group children now go through `filterItems` too (they didn't — a role filter on a child was silently ignored).

**Migrations:** `20261001140000_srs_history.sql` — new `srs_history`: Eli's "Paramount SRS Log" spreadsheet (Dec 2023 → Jun 2026), 19 rows entered as recorded (amount, %, paid — not recomputed), shown under Paid marked "from the log", read-only. Skipped: Concord 2024 (cancelled), all AG Cook (gone), Ted Perlman + TBA (no amount). `20261001130000_srs_backfill_wo_flag.sql` — sets `work_orders.is_srs` where the booking or `srs_log` said SRS (older sessions had the flag only on the booking, so the new list missed them; found after first run, Eli: "i dont see any of the past ones"). `20261001120000_srs_payouts.sql` — `app_settings` (new, generic key/value), `srs_payouts` (one row per WO, created on first touch), carries over `srs_log` rows already marked paid (at 10%, dollars computed). Ends with a `select` of counts.

**Watch-outs:** `srs_log` is still written by the calendar's booking-create path; nothing reads it. Legacy paid rows have `paid_amount` null and display at 10% of today's room charges — if a WO's rooms changed after payment, that number moved. A discount on the WO does **not** reduce the SRS fee — raise with Eli if a kill-fee session is ever SRS.

**Files:** `app/(main)/srs/page.tsx` (new), `lib/srs.ts` (new), `components/layout/Rail.tsx`, `app/(main)/admin/page.tsx`, `public/sop.html`.

---

## v1.40.4 — Export the work order early, for COD — Oct 1, 2026

**Why.** Eli: COD clients' business management sometimes need the WO in hand before they'll pay the balance, and the only export sat behind approval.

The row's ⋯ menu on any COD row gains **Export the work order PDF — for the client, before approval**. It is the existing `wo=1` export (work order alone, no invoice stapled, internal fields excluded by `lib/woPdf`) with a button; the route never gated on approval. Hidden once the full package has been downloaded (that row shows "Download the package again" instead). **The WO-only export now carries the food expense table and receipt photos** whenever the WO has a food budget — the client asked to pay the food line sees what's behind it. Only the attached invoice remains full-package-only. (This also applies to the WO screen's own Export PDF.) COD only — approval protects the *invoice*, which this doesn't include; billing clients still go through the cycle.

**Migrations:** none. **Files:** `app/(main)/billing/page.tsx`.

---

## v1.40.3 — A 24-hour day is 24 hours — Sep 30, 2026

**Why.** A 4 PM – 4 PM day card read as no hours, so no overtime (12h incl., $195/hr → should have been 12h OT). `calcHours` wrapped the clock then threw away exactly 24h with a `>= 24h → null` guard — the one case the guard could ever fire. Removed; same clock in and out is a full day. The engineer line was unaffected (18.5h, under the guard).

**Watch-out:** rows saved before this keep their stored `ot_hours = 0`. Re-pick the End time on the card (or any edit that touches times) and OT recalculates.

**Migrations:** none. **Files:** `lib/time.ts`.

---

## v1.40.2 — Lead notes are internal; lead card reordered — Sep 30, 2026

**Why.** Eli: the CRM lead's Notes were landing in the work order's **Session notes**, which print on the client's PDF. They are the office's notes about the person and the deal.

- `lib/createWorkOrder.ts` + the popup's booking-only fallback seed `booking_notes` (internal, never printed) from `booking.notes`; `session_notes` starts empty and is typed on purpose.
- CRM lead card order: **Booking Notes (internal)** → Log Activity → Activity fold. Reverses the 2026-09-06 order.
- Existing WOs whose session_notes came from a lead are not touched — eyeball with the SELECT in the Sep 30 chat before moving anything.

**Migrations:** none. **Files:** `lib/createWorkOrder.ts`, `components/calendar/WorkOrderPopup.tsx`, `app/(main)/crm/page.tsx`.

---

## v1.40.1 — SMS opt-in on the registration form + the Texting list — Sep 29, 2026

**Why.** Eli asked whether the form's "Communication" paragraph was a clear enough opt-in for promotional texts. It wasn't: buried in the T&C behind one "I agree", never says "text", no frequency/rates/STOP, nothing stored. TCPA wants prior express written consent as its own unchecked box; 10DLC registration asks to see it. *(Not legal advice — the shape is the standard one carriers accept.)*

**What changed.**
- **The box.** `SMS_CONSENT_TEXT` (`lib/terms.ts`) rendered as its own unchecked checkbox directly under the phone field on `/register/[token]`. Optional. The T&C "Communication" section now points at it and separates email from text.
- **Stored** (migration `20260929120000_sms_opt_in.sql`): `clients.sms_opt_in / sms_opt_in_at / sms_opt_in_phone / sms_opt_out_at`, plus append-only **`sms_consent_log`** (client, phone, opt_in/opt_out, source registration|staff|sms, the exact consent text, IP, user agent, by_staff). The register route writes both with the service role. Consent is tied to the number: the list flags ⚠ when the client's phone no longer matches the one they consented on.
- **Texting tab in the CRM** (`components/crm/TextingListView.tsx`): the clients table filtered on `sms_opt_in` — grows on its own. Filters: search, opted-in date range, source (how heard), city, last session (90d / 6mo / 1yr / never), show opted-out. **Export CSV** of the current filter. Per row: **Opt out** (records a STOP) / **Opt in** (a yes the office took) — both confirmed inline and logged as `staff`.
- RegViewModal shows a "Text messages" line beside Terms.
- Terms tidy: one name throughout ("Paramount Recording Studios"), the technical-issues sentence fixed, policy bullets punctuated.

**Not done, deliberately:** nothing sends texts. When a provider is wired up, the STOP webhook writes `sms_consent_log` with `source = 'sms'` and flips the flag; the send job reads this list. A public privacy policy URL is still needed for 10DLC.

**Migrations:** `20260929120000_sms_opt_in.sql`. **Files:** `lib/terms.ts`, `lib/supabase.ts`, `app/register/[token]/page.tsx`, `app/api/register/route.ts`, `components/crm/TextingListView.tsx` (new), `app/(main)/crm/page.tsx`, `components/shared/RegViewModal.tsx`.

---

## v1.40.0 — Tenants: leases are data, rent has a ledger, only Mustard has a work order — Sep 28, 2026

**Why.** Eli: *"tenants pay rent, not work orders."* Camper's and MBA's monthly lockouts had full work orders that nobody filled, approved or invoiced — they existed only because Financials reads `studio_time_rows`, so a fake WO was the only way to get rent on the chart. And MBA's deal (Track South + PR1, $7,000, from Sep 16) runs 16th → 15th as a full month, which a code roster can't express. The rework, in three staff-facing rules (`docs/design-refs/tenants-simple.html`):

1. **Rent is on the Tenants tab, three taps a month.** Sent → Paid → In QB. Unpaid five days past the period start goes red.
2. **Tenants don't have work orders — except Mustard.** His is a normal WO (runners fill day cards, office approves daily) priced $0 room / 12 hrs included / $165 OT; rent is on the tab, OT + shared-runner hours bill through Billing.
3. **Financials spreads rent per day by itself.**

**What changed.**
- **`leases` table** (migration `20260928120000_leases.sql`) replaces `TENANT_ROOMS` in code. Tenant, venue, room label, amount, `anchor_day` (1; MBA 16), start/end date, `has_work_order` (Mustard only), notes. Seeded from the Sep roster with Mustard corrected to **$29,500** and MBA added. Owner/manager edit; everyone on the rent board reads. Delete is owner-only and refused once a month is stamped — a departing tenant gets an end date.
- **`tenant_rent_months`** gains `lease_id` (new key; `room_id` kept nullable until a later drop), `amount` (frozen on the period's first stamp — a rent change never re-prices history) and `paid_amount`. Backfilled from the old room keys.
- **Periods** (`lib/tenants.periodFor`): anchor to anchor, keyed by the month they start in. Send-by = start − 6 days, late from start + 5 days. Nothing is prorated.
- **Tenants tab** (`components/billing/TenantsView.tsx`): period + due date on each row; **Mark paid asks how much and when** (amount prefilled in full, date defaults to today; less = **Partial**, row keeps offering Mark paid for the balance); every row ends in the same two fixed columns — a coloured status word with its date, and a 96px button (tap the word to undo); tap a name for the **ledger** (every period: invoiced / paid / balance / who stamped what); **✎ edits the tenant**, **+ Tenant** adds one; past/future tenants fold under a toggle. Incidentals line + Mustard sheet follow `has_work_order`.
- **Financials**: fifth stream **Tenants** — each lease *without* a work order straight-lined (amount ÷ period days) across its period; `FinCategory` gains `'tenant'`. A lease *with* a work order (Mustard) carries its rent on the WO rows via the Monthly split and shows in Room as before — the tenant stream skips it.
- **Booking status `tenant`** (`lib/supabase.ts`): an unstaffed lease block. In `NON_SESSION_STATUSES` (no WO ever), no payment strip. **Its own colour — electric aqua (`--c-st-tenant` #2ee8fd, Eli's swatch pick)** — a new carved slot, because green is Confirmed, harbor is Tour and orchid is Tech on the same calendar. Eight statuses broke the one-line WO status housing (CONFIRMED ran into TENTATIVE), so `.c-seg-status` now wraps into two rows of four. **`lockout` now means the staffed kind only** (Mustard). Picker label "Tenant" in the WO popup.

**One-time cleanup (SQL, Eli):** flip Camper's and MBA's lockout bookings to `status = 'tenant'`, delete their WOs from the hub (⋯ → Delete WO), Mustard's rows keep the $29,500 Monthly split (ruled after a brief detour through $0 — Eli: the WO must reflect the rent).

**Also in this version — the client extended.** An invoiced-but-unsent work order that is still running (new day cards not yet submitted) derives back to **In progress** instead of sitting in the owner's approval queue (`lib/billing.ts`, beside the drift rule). Derived, never written; once the new nights are in and reviewed it returns to Needs approval, and drift flags the stale package until a corrected one is dropped. Not applied once sent — Pull it back is the deliberate act there.

**Watch-outs.** `TenantsView` still opens its own channels and must never mount beside `WorkOrderPopup`. `fetchFinancialLines` now calls `fetchLeases()` — one extra query per load. `room_id` on `tenant_rent_months` is dead weight: drop it in a later migration once no old stamps matter.

**Migrations:** `20260928120000_leases.sql`. **Files:** `lib/tenants.ts`, `components/billing/TenantsView.tsx`, `lib/financials.ts`, `lib/supabase.ts`, `lib/createWorkOrder.ts`, `app/(main)/calendar/page.tsx`, `app/(main)/page.tsx`, `app/display/[room]/route.ts`, `components/calendar/SessionCard.tsx`, `components/calendar/WorkOrderPopup.tsx`, `components/carved/index.tsx`, `app/(main)/billing/page.tsx`, `docs/design-refs/tenants-simple.html`, `docs/design-refs/tenants-ledger-options.html`.

---

## v1.39.6 — Petty cash moves to its own route under Billing — Sep 24, 2026

**Why.** Eli: *"you put it in the billing hub as a tab, I want it as a selector on the rail under billing."*

It shipped a day earlier in the billing hub's heading, beside Billing, COD, Tenants and Financials. Wrong shelf. Those words are **pipelines and views of one thing — invoices** — and the heading's job is to say which pipeline you are looking at. A month of cash movements is not a pipeline, has no bucket and no next action. Sitting up there it also competed with the **COD** toggle, which is in the title on purpose so nobody forgets COD (ruling 2026-08-13).

Now `/petty-cash`, in the rail under **Billing** between *Billing Hub* and *Client AP Protocols* — billing-adjacent things the same people need, reached without changing what the billing page is about. Same component, same behaviour, same CSV and print.

Techs are excluded from the route alongside `/billing*` and `/ap-protocols`.

**Migrations:** none. **Files:** `app/(main)/petty-cash/page.tsx` (new), `components/layout/Rail.tsx`, `app/(main)/billing/page.tsx`.

---

## v1.39.5 — The morning pop-up is last night only — Sep 23, 2026

**Why.** Eli: *"I think it should only show last night's unsubmitted WOs… ideally we are correcting all of those every day. There should never be an unsubmitted WO hanging around."*

`UNSUB_LOOKBACK_DAYS` 14 → **1**. The fourteen-day window meant the pop-up carried every unhandled night forward, so it read as a backlog nobody could clear in one sitting — and a list you cannot finish gets dismissed rather than worked. That is exactly what was happening.

One night makes it what its name says. Copy now leads with **"Last night:"** and tells the reader plainly that these will not appear here again, only as a red flag in the billing hub.

**The trade-off, stated.** Miss a morning and that night never returns to the pop-up. It is not lost — the billing hub keeps its red flag with the runner's name, and that is the surface built for working a queue. The pop-up is a morning glance, not a to-do list. This only works if the office genuinely clears it daily, which is the standard Eli set.

**Migrations:** none. **Files:** `app/(main)/page.tsx`.

---

## v1.39.4 — The office can rescue one day of a multi-day, in its own name — Sep 23, 2026

**Why.** Eli: *"on a multi-day session, if a runner forgets, how does office just close off that one day to make it 'submitted'? I notice card view does have the checkmark to make that it has been reviewed. Right now it looks like admins can only complete a full WO."*

**They always could.** The per-row ✓ sets `admin_locked`, and `unsubmittedDaysOf` and `fetchUnsubmittedSessions` both skip a locked day — so reviewing a single day has always taken it out of the flag and out of the morning pop-up. Completing the whole work order was never the only route.

**What it didn't do was put a name on it.** A 20-day session rescued one day at a time left no trace of who rescued which day, and the billing row stayed nameless until somebody completed the entire work order. So a day the runner never turned in is now **submitted in the reviewer's name** when it is reviewed: `status='submitted'`, `submitted_by_name`, `submitted_at`, alongside the lock.

That is not a fiction. After the night has passed the duty is the office's (the 2026-09-22 ruling), and the person pressing ✓ is the one discharging it. **A day the runner did submit keeps the runner's name** — the review is a second act on top of it, not a replacement, so the `SENT_STATUSES` guard only stamps rows that were never sent.

The ✓ now carries a `title` that says which of the two it is about to do, because the button's meaning changes with the row's state and nothing on screen said so.

**Watch-out.** The activity log distinguishes the two: *"Submitted for the runner and reviewed the day"* vs *"Reviewed the day"*. Unlocking still logs *"Review reopened"* and deliberately does **not** un-submit — once the office has taken a day on, that fact stays on the record.

**Migrations:** none.

**Files:** `components/calendar/WorkOrderPopup.tsx`.

---

## v1.39.3 — One sentence for the submit trail; Arrived/Left required; the closing stop becomes a prompt — Sep 23, 2026

### The billing row always says who submitted it

Eli: *"it will always say submitted by. If they forget it goes flag in red, correct, document by who corrected."*

The runner's window closes with the night — after that it is the office's job, so **the office taking it over is still a submission, just by someone else.** The green chip therefore reads **"Submitted by &lt;admin&gt;"**, not "Completed by". The old wording named the button pressed rather than the duty discharged, and it forced a reader to hold two vocabularies for one column.

The column now reads, in every state: warm **"Submitted by &lt;runner&gt;"** → red **"Never submitted · &lt;runner&gt;"** when they forgot → green **"Submitted by &lt;admin&gt;"** once the office corrected and completed it.

**Rows completed before `completed_by_name` existed** (anything before 2026-09-22) have no name to show, and were reading red even though the office had fixed them — which is what Eli was seeing on old work orders. They now read green as **"Submitted by the office"**, via a new `woCompleted` flag on `InvoiceRow`. Inventing a name for a press nobody recorded would be worse than admitting the trail starts later.

### Arrived / Left are required to submit

Eli: *"runners are not putting in actual arrival and departure times… if they submit a WO that doesn't have that they have to correct before submitting."*

`handleRunnerSubmit` now refuses while any of **today's** studio rows is missing `actual_from_time` or `actual_to_time`, and names the rooms that need filling. Days marked tentative or cancelled are exempt — they were never sessions to time — and staff sub-rows follow their studio row as always.

**This one IS a gate, and the contrast with the change below is the point.** The runner filling in a work order is standing in front of the answer; the information is one field away and cannot be reconstructed the next morning by anybody. The office can correct a rate. It cannot remember what time a client walked out.

### The closing-checklist stop becomes a prompt

Eli: *"sometimes runners leave before the session ends, in some occasions."*

It shipped as a hard stop with no bypass, and that was wrong for a real and ordinary case: a closer who goes home while someone else's session is still running **cannot** submit that work order, so the stop was holding their closing checklist hostage to a night that was not theirs to turn in. Blocking a task somebody can do, to punish one they cannot, teaches people the app is an obstacle.

The sheet still appears, still lists each unsubmitted session, still links straight to each work order — and now offers **"Not mine — close"** beside **"Back to the checklist"**. Hot red becomes warm amber, because this is no longer a wall. The accountability never lived here anyway: it lives in the billing hub's red flag and the office's morning pop-up, both of which name the runner.

**Watch-outs.**
- The two behaviours look inconsistent from the outside and are not: gate where the person has the answer in hand, prompt where they may not. Anyone tempted to "make them consistent" should read both comment blocks first.
- `woCompleted` reads `work_orders.status`, already in the billing select — no new column, no migration.
- The Arrived/Left gate fires **before** the save in `handleRunnerSubmit`, so a blocked submit leaves the form exactly as typed.

**Migrations:** none.

**Files:** `app/(main)/billing/page.tsx`, `lib/billing.ts`, `components/calendar/WorkOrderPopup.tsx`, `app/runner/[studio]/checklist/[type]/page.tsx`.

---

## v1.39.1 — Petty cash gets a month view, in the billing hub — Sep 23, 2026

**Why.** Eli's accountant: *"I like the look of petty cash on Flo. We were wondering if there's a way to print the logs at the end of each month? I need to enter the transactions on QuickBooks and reconcile the accounts."* And Eli: *"where does this show up on the admin side? It's hard to find."*

**It was hard to find because it barely existed.** The only office windows onto petty cash were the dashboard's daily-ops modal and Admin → Ops Log, and **both show one day**. No range, no totals, no export. A month-end reconciliation meant opening thirty modals and retyping.

**Now it is a tab in the billing hub** — `Billing · COD · Petty Cash · Tenants · Financials`. It goes here rather than Admin because the people who need it at month end are already in this hub. Like Tenants and Financials it is a `view`, deliberately **not** a `Pipeline` value: `Pipeline` types the invoice buckets, and a month of cash movements has no bucket, no row and no next action.

**What the page is.** One studio, one month: every transaction with a **running balance** down the page, the period's opening and closing as bookends, the last count, and — the part that makes it an accounting document — **every night the box disagreed with the ledger**, with the counter's name and their own note.

The period's opening comes from `petty_cash_opening()`, the same SQL the runner page and the daily-ops modal read, so the accountant's figure and the runner's figure cannot disagree.

**Two outputs.** **Download CSV** (Date, Description, Type, Amount, Signed Amount, Balance, Studio) with the opening and closing as rows in the file, so a copy opened in a week still says what it opened at. BOM-prefixed so Excel reads it as UTF-8. And **Print**, which is what they literally asked for: app chrome hidden, colour dropped to ink, `thead` repeating per page.

**Watch-outs.**
- The CSV shape is a guess at what their QuickBooks wants. Nobody has confirmed it — expect one round of column renaming.
- Variances recompute the expected balance by replaying entries up to that date rather than trusting a stored figure, so a back-dated entry changes an old variance. That is correct, and it is also why the printed copy is a snapshot, not a record.
- Access is whatever already gates the billing hub (`owner`/`manager`/`billing`/`asst_manager`). Petty cash is not owner-only, unlike Financials.
- There is almost no history: 12 entries at Paramount, 3 at Ameraycan, 2 at Encore, none at Track. September will print nearly empty; October is the first clean month.

**Migration — and a v1.39.0 bug this caught.** `supabase/migrations/20260923140000_petty_cash_opening_text_dates.sql`.

`petty_cash_opening()` shipped assuming `date` was a `date` column. **Both petty cash tables store it as TEXT**, so every call raised `42883: operator does not exist: text < date` and the function was unusable — meaning the runner page and this new view were both calling something that could not execute. ISO `YYYY-MM-DD` sorts lexicographically exactly as it sorts chronologically, so the comparison moves to text, and taking `p_date` as text makes the function correct whether the columns are text or date — the property the first version lacked.

The `(text, date)` signature is **dropped**, not left alongside: two overloads would make supabase-js's `rpc()` ambiguous, since it sends the date as a JSON string either way. The v1.39.0 migration file was corrected in place as well, so a fresh bootstrap never builds the broken version.

**Cutover ran the same day** — first real counts recorded as 2026-09-23 closes: Paramount $209.24, Encore $297.25, Ameraycan $5.26. Track has no cash box on record and was left uncounted.

**Files:** `components/billing/PettyCashSection.tsx` (new), `app/(main)/billing/page.tsx`.

---

## v1.39.0 — Petty cash becomes a daily ledger — Sep 23, 2026

**Why.** A runner told Eli the opening balance is always the same number. It was.

**What it actually was.** The runner page loaded *every entry that studio had ever made* — no date filter — and labelled the original seed "Opening balance". The arithmetic was internally consistent (seed + all history = the real balance) but the label was a lie, and the seed was re-stamped onto each day's row, so the number never moved. Two live consequences:

- A runner typed the night's cash in as a **cash-in entry**. In a perpetual ledger that never washes out — it inflates that studio's balance permanently.
- The opening stayed an **editable input** while every entry ever was summed against it. One well-meant correction would have added the entire transaction history on top of itself.

**And the office side was worse.** `lib/dailyOps` and the daily-ops modal already scoped entries to one day, but still read `amount` as that day's opening. So the modal's Closing Balance has been *seed + one night's movement* since it shipped — a number that never meant anything.

**The rule, now in SQL so the two surfaces cannot disagree:**

> `petty_cash_opening(studio, date)` = the most recent **counted** close before `date`, plus every entry logged after that count and before `date`.

Cash is physical, so a count is the truth and the ledger resets to it. A skipped night does not break the chain — the next runner still opens at the last real count plus whatever was logged since. With no count on record it falls back to the studio's seed.

**The opening is no longer a field.** It is a read-only fact with a receipt: tapping it shows "Sat Sep 20 — counted by Cris · $360.00" and "logged since · −$20.00". A runner who thinks it is wrong counts the box and types the count; the difference is the signal and it goes to the office with their note attached.

**The seed** moves to its own table, `petty_cash_seed`, readable by everyone and settable only by `owner` / `manager` / `billing` (Eli: Fernando and Lori too). A runner overwriting the seed was the landmine this removes.

**Four confirm sheets, not one per action.** A prompt on every change trains people to tap through the one that mattered, so prompts sit only where money moves or something cannot be walked back:

| Moment | What it does |
|---|---|
| Cash **in** within 5% (or $5) of the opening | Names the amount and the opening, explains that cash in means money physically added. "That's not right" flips it to Out and clears the amount. |
| Editing an entry already saved | Offers **Add a new entry** first, since that is usually the right answer; changing it is the red button. Asked once per entry per visit. |
| Box doesn't match | Folded into the save sheet — never a block, with a note field the office reads on the row. |
| Save | Opened at / In / Out / Should be / You counted, and names **tomorrow's opening out loud**. |

That last line is the one that teaches the model: the carry-forward stops being invisible.

**Migration:** `supabase/migrations/20260923120000_petty_cash_daily_ledger.sql` — `petty_cash_seed` table + RLS, `counted_by_name` and `count_note` on `petty_cash_balances`, and the `petty_cash_opening()` function. Idempotent, rewrites no history.

**CUTOVER IS NOT DONE BY THE MIGRATION.** Seeds are inserted at 0 with the note "awaiting first count", deliberately: the real cutover is a counted close typed tonight per studio, by someone who physically counted the box. Until that happens each studio opens from 0 plus its history.

**Watch-outs.**
- `amount` on `petty_cash_balances` changes meaning: it is now that day's derived opening, stamped on save, not a typed figure. Old rows still hold the seed — harmless, since nothing reads them as openings any more.
- The modal falls back to the stored `amount` if the RPC returns null, so a night saved before this change still renders.
- Entries are scoped to `opsToday()`, the 8:50 AM boundary — an after-midnight entry belongs to the night in progress, same as everywhere else.
- Every edit to an entry funnels through `patchEntry` so the two guards cannot be bypassed by one of the three inputs forgetting to call them. Add a fourth input and route it through there too.

**Files:** `supabase/migrations/20260923120000_petty_cash_daily_ledger.sql`, `app/runner/[studio]/petty-cash/page.tsx`, `components/dashboard/DailyOpsModal.tsx`, `docs/design-refs/petty-cash-daily-options.html`.

---

## v1.38.4 — "Approved" becomes "Ready to send" — Sep 22, 2026

**Why.** Eli: *"I think we should change the green Approved badge in the billing hub to Ready to send."*

Every other label in that column names the state or the next act — Needs review, Needs invoice, Needs approval, Awaiting PO, Sent, Paid. "Approved" was the odd one out: it reported a finished act and left the reader to work out that an invoice was now sitting there waiting to go.

**Billing only. COD keeps "Approved"** — its ladder ends at the owner's sign-off, there is nothing to send, and the same words there would promise an act that does not exist.

**The lights are unchanged** (`Reviewed · Invoiced · Approved`). They are the record of what HAPPENED; the badge says what the row NEEDS. The two are not meant to match.

**The key stays `'approved'`** — `STAGE_STYLE`, `QUEUE_RANK` and the stage dividers are keyed on it, so only the words moved. Badge colour, sort order and grouping are untouched.

**Left alone deliberately:** the "Approved 12 Sep" hint next to Awaiting PO and the "Approved — $1,240" toast after the owner signs off. Both report the act, not the state, so both are still right.

**Migrations:** none. **Files:** `lib/billing.ts`, `public/sop.html`.

---

## v1.38.3 — Times survive the squeeze — Sep 22, 2026

**Why.** Eli: *"is there a way to make these slimmer sessions show the start times at minimum… my goal is to avoid the giant stretch that happens on a cal row. So truncated to keep scanning easy, but minimum need the start/end times for each day. If we can do that without changing the height, that'd be great."* Reference: `docs/design-refs/cal-slim-times-options.html`, option A.

**Row height is unchanged.** Everything below happens inside the pixels the grid already gives.

**Two separate faults, same cause.**

The first: a single-day card in a 3-lane room row gets 24px, and `cardTiers` drops the times under 36px. Three stacked sessions read as three names with no hours anywhere. Now under 36px the card puts the range and the name on ONE line, time first — `6P–1A  Melly Mike`. The column scans vertically and the NAME takes the ellipsis, because a clipped name is recoverable from the room and the hour and a missing time is not. Phones are excluded: a 26px scan chip has no room for either half to survive.

The second, worse one: `spineMode` required 56px — a room row to itself. The moment anything else landed in that room that week, the multi-day bar fell back to the ladder card and stamped **day one's times across the whole span**. Four days reading 6P–1A because Monday was. That is worse than showing nothing because it is confidently wrong, and it silently undid the per-day work from Sep 18.

**The spine now has three tiers, all at the same row height:**

| Tier | Height | Spine bar | Cells |
|---|---|---|---|
| full | ≥ 56 | name · label · N days | times **and** staff |
| slim | ≥ 34 | name · label · N days | times only |
| flat | < 34 | name only, 9.5px, tight | times only |

Staff is what gives at slim, because the times are the floor Eli set and staff is one click away. At flat the label and the day count go too.

**Rejected: moving the name to a left block at the flat tier.** It was built and thrown away. In the flow it broke the day alignment that is the entire point of the cells; overlaid on them it hid day one's time — reintroducing the exact fault that makes the old fallback wrong. Compressing the bar keeps ONE structure at every height and every day keeps its own range.

**Also:** the spine's COD bar now uses the 4px sliver below `CARD_FULL_H`, same rule the ladder card has always used. A 14px word-bar was eating half a 24px flat spine.

**Watch-outs.**
- `.c-ev-spinebar-flat` has to override `.c-ev-spinename`'s font size on the CHILD. A child's `font-size` beats an inherited one — the same trap `.c-mono` set in the footer. Setting it on the bar alone does nothing.
- TV displays are untouched: `app/display/[room]/route.ts` builds its own HTML and never imports `SessionCard`. Verified, not assumed.
- Runner hub passes `height={90}`, so it stays on the full card. Also verified.
- `.c-ev-cell:has(...)` centres the single line at slim/flat. `:has()` is fine in every browser the office runs; if a panel ever renders it top-aligned, that selector is why.

**Migrations:** none.

**Files:** `components/calendar/SessionCard.tsx`, `app/(main)/calendar/page.tsx`, `styles/globals.css`, `docs/design-refs/cal-slim-times-options.html`.

---

## v1.38.2 — The submit trail: who missed it, who covered it — Sep 22, 2026

**Why.** Eli: *"on the billing hub it shows submitted by (runner name) and it shows 'runner never submitted' — I want that to show the runner name. And when they forget and then the admin fixes and completes the WO it should show in green completed by (admin name). This way we have the trail."*

**The flag cell now tells the whole story in one chip:**

| State | Chip | Colour |
|---|---|---|
| Night nobody submitted, still open | `Never submitted · Cris · 3 days` | hot |
| Same night, office fixed it and pressed **Complete WO** | `Completed by Fernando` | booked green |
| Normal submitted day | `Submitted by <runner>` (unchanged) | warm |

**Where the runner's name comes from.** There is no submitter — that is the whole point of the flag. The name is whoever filed **that studio's closing checklist that night** (`daily_ops_submissions`, category `closing_checklist`/`closing`, keyed slug+date), which is the runner who was in the building. No checklist filed either → the chip stays nameless rather than guessing. This is the same resolution `fetchUnsubmittedSessions` already used for the office pop-up, so the pop-up and the hub name the same person.

That lookup needs the **venue**, which only the booking card carries, so `lib/billing` now reads `bookings(work_order_id, location)` — but only for the work orders that actually have an unsubmitted day, so a clean month costs zero extra queries.

**Green only where a night was missed.** `Completed by X` is gated on `unsubmittedDays.length > 0`. Complete WO is how almost every work order enters billing, so an ungated badge would have printed on nearly every row and meant nothing.

**This is also what clears the morning pop-up.** The office dashboard pop-up (and the billing flag) clear on exactly three acts: the runner submits late, the office locks the day in review, or **someone presses Complete WO**. The billing pipeline — raising, sending, approving, paying an invoice — touches none of them, which is why the same four sessions reappeared every morning while the office worked around them. Completing the work order is the act; the green chip is the receipt for it.

**Migration (run before the push):** `supabase/migrations/20260922120000_wo_completed_by.sql` — `work_orders.completed_by_name text`, nullable, idempotent. Written by `handleComplete` from the admin's profile display name (the same source as the runner's submit tag) and **cleared on reopen**.

**Watch-outs.**
- `completed_by_name` is on the `work_orders` select in `lib/billing`. Any other explicit `.select()` list that wants it must add it — `computeWoTotals` callers do not need it.
- Historical completions have `completed_by_name` null, so they show the red chip until someone reopens and re-completes. Deliberate: we do not invent a name for a press that happened before the column existed.
- The green chip is a record, not a task. It is not a bucket, not a filter, and it does not gate anything.

**Files:** `supabase/migrations/20260922120000_wo_completed_by.sql`, `lib/billing.ts`, `components/calendar/WorkOrderPopup.tsx`, `app/(main)/billing/page.tsx`, `styles/globals.css`.

---

## v1.38.1 — Dashboard room card shows every session in the room — Sep 21, 2026

Eli: "dashboard cal does not show if there are two sessions in one day. only
shows the first session." `ROOMS.map` used `bookings.find(...)` — first
match wins, the night session vanished. Now `filter`: one session renders
exactly as before; two or more render one card with the room label once
and a block per session (`.n-rs`), each in its own status colour, each
opening its own work order. `app/(main)/page.tsx`, `styles/globals.css`
(`.n-multi`, `.n-rs`). No migrations.

---

## v1.38.0 — Positions, and Hiring becomes a walk-through — Sep 21, 2026

- **Migration `20260921130000_hr_positions.sql`** — `hr_positions` (title,
  is_supervisory, vacation_days, default_hours_week, reports_to, prsflo_role,
  jd_body, jd_is_draft, sort_order, is_active; select for all authenticated,
  write owner/manager; realtime), seeded with five positions and three real
  JDs (Studio Manager's is a draft). `user_profiles.position_title`.
  `hr_cases.position_id / from_position_title / was_supervisory`.
- `app/(main)/positions/page.tsx` — Admin → Positions: list + inline editor
  (supervisory seg, vacation, hours, reports to, PRSFlo role, JD textarea,
  draft/final, retired). Rail item owner/manager.
- `lib/hrChecklists.ts` — ctx gains `position` + `wasSupervisory`;
  `newlySupervisory()`. New hire: harassment row split into 1-hour /
  2-hour by position, WPV-at-hire row added. Promotion: Manager-flag row
  only if supervisory; course row only if newly supervisory.
- `lib/hrCases.ts` — `HrPosition` type; `createCase` carries the position
  and resolves the list with it.
- `app/(main)/hiring/page.tsx` — four-step walk-through with a plain-words
  review; case view marks the NOW group; position facts under the name;
  runners in the Who picker; `from → to` title on a promotion.
- `lib/supabase.ts` — `UserProfile.position_title`. `components/layout/Rail.tsx`.

**Watch-outs:** `position_title` on profiles is free text matched to
`hr_positions.title` — renaming a position on the page does not rename
profiles (the "role and position changed" case step is still a hand tick;
one-tap is on the TODO). Cases created before this migration have no
position; their lists were resolved without one (the old conditional rows).

---

## v1.37.0 — Hiring: one case per person, the checklist for it (part 1 of 2) — Sep 21, 2026

`/hiring` stops being a placeholder. Type a name, pick New hire / Promotion /
Separation, one date → the checklist for it, dated from that date, ADP steps
with the WFN menu path in the help text. Separation asks the separation type
first and stamps `final_pay_due` (LC 201/202); involuntary gets a red banner.
Owner + manager only (rail, page body, RLS). Realtime on all three tables.
Mock: `docs/design-refs/hiring-options.html`.

- **Migration `20260921120000_hr_cases.sql`** — `hr_cases`, `hr_case_items`,
  `hr_documents`, private bucket `hr-documents`, RLS (owner/manager), grants,
  realtime. `hr_documents` is carried now so part 2 (send / sign / PDF) needs
  no schema step. No delete policy on documents; no update/delete on the bucket.
- `lib/hrChecklists.ts` — the three lists as code + `resolveChecklist` (dates:
  `addDays` / `addMonths` / `addBusinessDays` for I-9 §2) + `finalPayDue`.
- `lib/hrCases.ts` — types, `createCase` (insert case → copy items; removes
  the case if the items insert fails), `progress`, `nextUp`.
- `app/(main)/hiring/page.tsx` — list (open / closed) + case view. Items tick
  with `done_at`/`done_by`; the two Documents rows carry `auto_key =
  'docs_signed'` and are hand-ticked until part 2. A new-hire case links to
  its `user_profiles` row once that exists (day-one step).
- `components/layout/Rail.tsx` — `/hiring` hidden from billing / asst / tech.

**Watch-outs:** a case's items are a COPY — editing `lib/hrChecklists.ts` does
not touch open cases. `hr_documents` exists but nothing writes it yet.

---

## v1.36.2 — One work order, one bar: day cells wear their own status colour — Sep 19, 2026

Eli: "is there a way to keep this connected for multi-day on one work order?
just change the colour?" Status per day splits a run into one card per status;
on the desktop grid `mergeWoRuns` folds adjacent (or overlapping) cards of one
WO in one room back into a single spine bar, and each day cell wears its own
card's fill (`cardStatusOn`, `.c-ev-cell-own`; cancelled cells struck). The
bar reads confirmed if any member day is. Click opens the first member card
(same WO). Cards and the projection are untouched — this is only how the grid
draws them; the phone keeps separate chips. `app/(main)/calendar/page.tsx`,
`styles/globals.css`. No migrations.

---

## v1.36.1 — Day status in the money column; open seats say which seat — Sep 19, 2026

- **Placement (option C, `docs/design-refs/wo-day-status-placement-options.html`):**
  the day's Confirmed / Tentative / Cancelled picker lives in the desktop day
  card's right-hand money column above the day total; the header row never wraps
  the date again. Phone day card and day sheet keep the small pill under the
  header. "Not billed" replaces "Day total" on a cancelled day.
- **Open seat says which seat** (Eli: "we may know if it's 2nd or 1st but not
  who"): a staff row with a role and no name renders as `1ST-?` / `2ND-?` on the
  calendar footer, in the spine cells and the day view (`staffByDay` /
  `dayInfo` carry `engTbd` / `asstTbd`; `eng_visible === false` rows stay
  hidden). Nothing new on the WO — the role toggle + empty name already is that
  state.
- WO opens in card view always (Eli, "list isn't that helpful"); list stays
  as the toggle.

No migrations.

---

## v1.36.0 — Status per day: confirmed Mon–Wed, tentative Thu–Fri, one work order — Sep 19, 2026

Step 3 of `docs/design-refs/wo-per-day-status-options.html`. Eli: "make one
booking and have some days confirmed and some tentative — move the confirmed /
tentative / cancelled bar to each day instead of the WO as a whole." **This one
is WO logic** — the change is made at one layer so every status reader keeps
working:

- **Data:** `studio_time_rows.day_status` (`confirmed|tentative|cancelled|null`;
  null = same as the session). Every existing row null → nothing changes on day
  one. In the row save payload.
- **WO status bar = all days:** tapping a status writes `session_status` AND
  clears every `day_status`. When days differ the bar shows a disabled **Mixed**
  pill (gradient) with a "3 confirmed · 2 tentative" line under it.
- **Day pill:** Confirmed / Tentative / Cancelled on each desktop day card, phone
  day card and the day sheet header (`dayStatusPill`); office only; only while
  the session is a session (Tour/Tech/Open Hrs/Lockout stay WO-level).
  `setDayStatus` writes every row of that date; same-as-session → null.
- **Projection splits on status** (`buildBookingProjection`: the room group key
  gains the effective status; `Seg.status` → each card's `bookings.status`). So
  the calendar colour, runner hub, daily-ops sweeps, TV walls and the unsubmitted
  rule are right without knowing days can differ.
- **Guards per day:** confirm-needs-times runs over the effectively-confirmed rows
  only (and still refuses Times TBD there); confirm-needs-client and the
  calendar-lead write fire when ANY day is confirmed (or lockout). The Times TBD
  button shows on any day that isn't effectively confirmed.
- **Cancelled day:** row kept (history), zeroed at total time —
  `computeWoTotals` drops `day_status === 'cancelled'` rows (all five callers;
  billing + myday select lists gained `day_status`); the desktop day card
  strikes through at 50% with $0; the PDF line says CANCELLED with no money.
  Kill fee = the WO discount, unchanged. `unsubmittedDaysOf` /
  `fetchUnsubmittedSessions` skip tentative/cancelled days.

**Migration (run first — the preview shares the live DB):**
`20260919130000_st_rows_day_status.sql`. **Watch-outs:** `effDayStatus(row,
sessionStatus)` is the ONE place the effective status is derived in the popup —
use it, don't read `day_status` raw. The projection's primary card is still the
earliest segment, whatever its status. A whole-WO cancel (session_status
`cancelled`) is unchanged — it never zeroes rows; only an explicit per-day
cancel does.

---

## v1.35.2 — Day view shows each day's own times and staff; day-view cards un-broken — Sep 19, 2026

Eli: "the day view is not showing accurate day by day — Melly Mike still shows
the day-one info on all days. Also the cal cards are all fucked up, COD strip
in the middle." Two fixes in `app/(main)/calendar/page.tsx`:

- **Day view per day:** the view read the projection card (day 1's from/to and
  first-named staff). Now one `studio_time_rows` read for the date's WOs, kept
  in `dayInfo` beside the bookings (never written onto them — a `TBD`
  from_time must not seed a form on click). Cards render and sort by that day's
  own times/staff; Times TBD reads "TBD". Display only.
- **Card layout:** the day- and studio-view chips were `minHeight` blocks;
  `.c-evbody` is `height:100%`, which is AUTO against min-height, so the body
  ended mid-chip — COD strip in the middle, footer gone. Chips are `display:
  grid` now (the runner hub's Aug 16 fix), so the body fills the chip.

No migrations.

---

## v1.35.1 — Times TBD on a day; staff TBD made visible — Sep 19, 2026

Step 2 of `docs/design-refs/wo-per-day-status-options.html`. Eli: "a TBD button
for times as well as the staff for days that are tentative where we don't know
yet."

- **Times TBD:** a dashed TBD button beside Start/End on the day sheet (office,
  not on confirmed/lockout sessions). Tap → clears the times and marks the day
  (warm); typing a time un-marks it (`updateStRow`). The desktop day card shows
  a warm "Times TBD" chip in place of the range. The calendar spine cell reads
  `TBD`. The confirm-needs-times guard names it: "(marked TBD)" — a confirmed
  day has to have decided times.
- **Staff TBD:** no data change — an empty `eng_name` already is "engineer,
  TBD". The day card's grey text becomes a dashed TBD chip; the sheet's name
  field placeholder reads "Engineer · TBD" / "Assistant · TBD".
- `times_tbd` IS in the row save payload (unlike status/submitted_*) — it is
  schedule data.

**Migration (run first):** `20260919120000_st_rows_times_tbd.sql` —
`studio_time_rows.times_tbd boolean not null default false`. **Files:**
`WorkOrderPopup.tsx`, `lib/woValidation.ts`, `app/(main)/calendar/page.tsx`.

---

## v1.35.0 — Multi-day calendar cards: the spine — Sep 18, 2026

Eli (WO-1198 Melly Mike): "the cal card only reflects the times/staff for the
first day. We need to see how each day is staffed and the start time. Only the
card display, not WO logic." Round 2: "we like B but I want some link between
the days." Picked **B1** of `docs/design-refs/cal-multiday-linked-options.html`
(round 1 in `cal-multiday-card-options.html`).

- A multi-day bar is still one chip (one click, one hover, one colour). Inside:
  a darker **spine** across the top (name · label · `#inv · N days`, or
  `days 3–7 of 20` when clipped to the window) and a **cell per day column**
  with that day's own times and initials from `studio_time_rows`. A day that
  matches the day before is drawn at 55%; a day with no studio row reads
  `— / TBD`; a row naming nobody reads TBD (not the projection's collapsed
  names). Long bars repeat the name along the spine every 7 days.
- Tiers by column width: ≥88px times + staff; 58–87 start time + staff; <58
  staff only. Desktop only, chip ≥56px tall — stacked/Rooms-mode slivers and
  the phone's 26px chips keep the ladder card.
- Data: the calendar's batched `studio_time_rows` read gains `studio,
  from_time, to_time` → `timesByDay` keyed `wo|date|room` with a `wo|date`
  fallback. One query for the visible range, as before.
- **WO logic untouched** — projection, save, cards. The per-day status work
  (`docs/design-refs/wo-per-day-status-options.html`) is the next step and IS
  WO logic; it goes on a branch.

**Files:** `app/(main)/calendar/page.tsx`, `styles/globals.css` (`.c-ev-spine*`,
`.c-ev-cell*`). No migrations.

---

## v1.34.2 — (reverted) calendar rows growing for stacked sessions — Sep 18, 2026

Shipped for an hour, then pulled: Eli tried it and ditched it ("we're going to
ditch that, revert"). The Aug ruling stands — desktop rows stay fixed and stacked
cards share the cell. Code is back to exactly v1.34.1 in `app/(main)/calendar/page.tsx`;
kept here so nobody re-proposes it.

---

## v1.34.1 — Office pages reload when the phone wakes up — Sep 18, 2026

Eli: "the CRM on my computer and my phone are not really syncing in real time."
The realtime channels were fine while the socket was open; the phone drops the
socket every time the screen locks and Supabase never replays missed events. The
runner pages and the WO popup already had the fix (`hooks/useReloadOnReturn`,
Aug 16) — the office pages didn't. Added to CRM, billing hub, clients and
calendar: reload on `visibilitychange` → visible and window focus.

Also: `WebInquiryProvider` never subscribed to `leads` DELETE, so a lead deleted
on one device stayed on every other screen. **No migrations.**

---

## v1.34.0 — Client capture on the work order: no more "mike" — Sep 18, 2026

Eli: "we are going straight to the calendar for a lot of bookings and not the
CRM… people are just double-clicking a square, typing a name (spelled wrong,
first name only, nickname, name/name). We need to prevent this. And tie any
booking made straight to the cal and confirmed to a booked line in the CRM so
it plays into the metrics. Idiot proof." Mock: `docs/design-refs/wo-client-capture-options.html`.

**The hole:** ClientPanel's dropdown row "+ New client: 'mike'" created a profile
from the raw string in ONE tap (split on first space, no phone, no last name), the
pencil-rename did the same for an unlinked name, and a WO saved fine with no
client at all.

- **Search results you can recognise** (`ClientPanel`): header "On file · N
  matches"; each row = type chip, phone/email tail, `N sessions · last <date>`
  (one `bookings` query per search for the matched ids); exact name match sorts
  first with "✓ on file" and Enter picks it.
- **New client is a card** (`openNewCard` / `createClientFromCard`): first + last
  as two fields (Label: company + A&R first/last), phone OR email required,
  "name/name" refused. Live **Looks like…** duplicate check (`dupe`): same phone
  last-7 or email = hard, same first + last within one edit = soft; must be
  answered (Use / No, different person). Both old one-tap paths now route here.
- **On file / Not on file** line under the hero name; bare-name records get a
  warm chip + "Put on file →" (opens the card pre-filled).
- **Confirmed needs a client** (`WorkOrderPopup.handleClose`): `confirmed` or
  `lockout` with no `client_id` → red banner "Who's this session for?" with a
  button that scrolls the client block into view; save refused. Tentative saves
  with a name. Office-only.
- **The CRM line, written for you** (`writeCalendarLead`): confirmed + client on
  file + no lead behind it → one `leads` row (status booked, source `Calendar`,
  client/WO linked, dates, venue, booking type from session type, rate as
  quote, `created_by_name`), remembered on `work_orders.lead_id`. Start-Booking
  WOs record their `leadId` there too. Cancelling later → that lead `dead`.
- CRM: Booked pill shows "· N from calendar"; the lead's creation label reads
  "Booked on the calendar · Eli".

**Migration (run first):** `20260918120000_wo_lead_link.sql` —
`work_orders.lead_id int → leads`, `leads.created_by_name text`,
`leads.work_order_id uuid → work_orders`. **Watch-outs:** `lead_id` is written by
its own update after the atomic save, never in `woUpdate`. The bookings status
list for history counts is `confirmed/lockout/completed`. Runners never see the
client block, so none of this touches runner mode.

---

## v1.33.3 — Billing row says who submitted; multi-day sessions say "needs review · in progress" — Sep 17, 2026

Eli: "Fernando just needs something on the WO row in the billing hub that says
'this WO was submitted by bla bla'… still want ideas for the multi-day — could be
as simple as the badge saying needs review / in progress." Picked 1A + 2A from
`docs/design-refs/submitted-row-options.html` (round 1, the per-day strip in
`multiday-review-options.html`, rejected: "a 20-day session would not fit").

- **Flag cell (1A):** step-0 rows read `Submitted · Hunter 12:14 AM` in warm —
  same column as the hot "Runner never submitted", so it's the runner's line
  either way. On a running multi-day it reads `Day 2 · Hunter 12:40 AM`.
- **Stage badge (2A):** a running multi-day with a night waiting on review is
  NEEDS REVIEW over *in progress*; with everything-in reviewed it's IN PROGRESS
  over *all reviewed* (`.c-bbin-two`). One-night sessions unchanged.
- **The rule underneath (the real fix):** `arrived` was `ended || anySubmitted`,
  so day 1's submit parked a lockout in Needs review for its whole run. Now
  `arrived = ended || needsReview || allDaysSubmitted`, where `needsReview` = a
  submitted day not yet `admin_locked`, or a past day nobody submitted. Same
  value feeds `deriveBucket` (COD's review bin) and `billingStage`.
- `InvoiceRow` gains `submittedBy / submittedAt / daysTotal / daysSubmitted /
  stillRunning / needsReview`. The studio_time_rows select list gained
  `submitted_by_name, submitted_at` (explicit list — watch-out).

**Migrations:** none (uses v1.33.2's columns). **Files:** `lib/billing.ts`,
`app/(main)/billing/page.tsx`, `styles/globals.css`.

---

## v1.33.2 — The day's submit state says who and when — Sep 17, 2026

Eli: "can we have the runner name included in that tag on the rows in the WO?"
The day cards and day sheet showed a coloured dot (warm = submitted, green =
approved). Now a pill: **Approved** / **Submitted · Hunter · 12:14 AM** / and for
the office only, **Not submitted** in hot on a past day (same rule as the billing
flag). The table's tiny date-cell dot keeps its size but gets a hover title.

**Migration (run first):** `20260917150000_st_rows_submitted_by.sql` —
`studio_time_rows.submitted_by_name text`, `submitted_at timestamptz`, backfilled
from `wo_activity` (kind `submitted`, `changes[].day`). `handleRunnerSubmit` writes
both with `status`. **Watch-out:** like `status`, these are NOT in `stPayloads` —
a save must never clobber them. `dayStateTag(rows, date, small)` in
WorkOrderPopup is the one renderer; `dotColor` / `sheetDot` are gone.

---

## v1.33.1 — Unsubmitted work orders: a hard stop at closing, a pop-up for the office — Sep 17, 2026

Eli: "some runners forget to submit WOs. huge problem… this is like a fireable
offense… unsubmitted WOs means a runner didn't even look at it and it's our only
way to know what to collect." Round 1 (a morning-after strip on the hub) was
rejected — "too late the day after" — and a session-end reminder was rejected too:
"runners need to work on the closing checklist, so make the notification show
when they go to submit the closing checklist." Office side: "a pop up when they
log in in the morning as well as a little thing on the row in the billing hub."

**The rule (`lib/unsubmitted.ts`, one function, three readers):** a confirmed
booking's day is unsubmitted when it has no WO, or the WO has no studio row
dated that day, or a studio row dated that day is still `in_progress` (not
`admin_locked`). Completed WOs skipped. Lockouts never (no nightly submit).
`closedBy` = `daily_ops_submissions.staff_name` for `closing_checklist` that
studio/date.

- Runner: `checklist/[type]` — `submitClosingGuarded()` runs the query for
  today + this studio on Submit closing; any hit → bottom sheet "Can't close
  yet" listing each session (tap → the WO, or `/wo/new?booking_id=` when there
  is none). **No bypass.** Opening checklist untouched.
- Office dashboard: once per ops day per device (`prsflo-unsubmitted-seen`),
  14-day lookback to yesterday, not for techs. Rows open the WO in place
  (`setDashEditBooking`); "Billing hub →" or "Later today" (= seen).
- Billing hub: `InvoiceRow.unsubmittedDays` (`unsubmittedDaysOf(stRows, today)`)
  → hot "Runner never submitted" in the flag cell, ranked above every other flag.
  **Watch-out:** the billing `studio_time_rows` select list gained `studio,
  admin_locked` — explicit list, would silently return nothing otherwise.

**Migrations:** none. **Mock:** `docs/design-refs/unsubmitted-wo-options.html`
(rounds 1–2 kept in the header comment). **Later:** push to the closer at the
booked end time; 9:05 AM email to the office — one call each on the same query.

---

## v1.33.0 — FLAGS: one page, two departments (flags + tasks merged) — Sep 15–16, 2026

Eli: "the first-iteration builds kinda suck… really rethink these to make them meaningful,
and we can probably combine to one page. Flags + Tasks." Then, on the round-1 mock's
grab button: "If people have an option to grab something, nobody will ever grab
anything. If it's billing, it just becomes billing. If it's tech, it becomes tech."
Mock `docs/design-refs/flags-options.html` (round 3). Migration `20260915140000`.

**The model.** A flag is anything that needs doing; a task is a flag someone typed. One
row: `dashboard_tasks` (it already had source/source_id/photo/comments/RLS). A flag is
never nobody's — its KIND decides its DEPARTMENT by trigger the moment it exists:
Facility · Gear (mics are gear) → **Tech**; Clients & billing · Office → **Admin**.
EVERY intake flag (runner checklist, WO needs-attention) lands as Office → Admin; Admin triages it to Tech by changing the kind (round 4: runner flags defaulting to Tech put far too much on the tech list).
Admin can change a kind, which moves the flag, and can put a person's name on one;
that is the only assignment step. No grab, no unassigned pile, no acknowledge.

**Intake untouched.** `flags` stays the intake table — the runner checklist and the WO
popup insert/update it exactly as before. `trg_mirror_flag_to_task` mirrors every flags
row into `dashboard_tasks` (text = runner note, photo, initials, studio); a runner
re-save follows through; "Needs attention cleared by runner" completes the task.
`trg_mirror_task_to_flag` sends status the other way (done → resolved, reopen →
pending, remove → deleted), so the Admin Flags tab keeps reading the same truth.
Backfill creates a task for every existing flag.

**Visibility (RLS rewritten for this table).** tech: every non-private row with
`department = 'tech'`. owner/manager/billing/asst_manager: every non-private row.
Everyone: rows they created or were assigned. Eli's `is_private` rows: unchanged. The
July per-person tiers and the paired-role peer clause are superseded here
(`is_task_peer()` is left in place, unused). INSERT: admin roles anything; tech only
with `assigned_by = self`. New RPC `flag_roster()` (SECURITY DEFINER, names only) so
tech can populate names without reading `user_profiles`.

**The page** (`app/(main)/flags/page.tsx`, `lib/flags.ts`, `hooks/useFlagsVersion.ts`).
Header with open / over-72h / done-today counts and a search. Composer is one line
("Add a flag…") that opens inline: text, kind (tech seats see only Facility/Gear),
studio, assign-to (Admin only), due, photo. Chips: All · Mine · I assigned (Admin) ·
kinds · PRS/ARS/ERS/TRK; the scope chip is remembered per person in localStorage.
Admin sees Admin and Tech as two columns BESIDE each other (round 5 — stacked
sections shoved Tech to the bottom of a long Admin list); tech sees one column. Every
column is one designed height — 8 rows of 52px plus a pager — and the detail card that
opens beside them is exactly that height (the CRM's list ⇄ profile pattern, the
dashboard's fixed-geometry law). Selecting a flag pages its column to it. Oldest first. Age is the
only red (open > 72h). Row: kind dot · text · studio code · source line ("runner
checklist · Hunter" / "work order · …" / who added it) · due · age · name-or-department
· done circle. Done on an Admin flag is the tap; on a Tech flag it opens the sheet
(what was done, vendor, cost). "Not a real issue" closes with a note, no cost, two
taps. Detail is a sticky right panel on desktop, a bottom sheet on mobile: photo
(signed), assign / kind / due (Admin), notes with photos, Done, Reopen, Remove (Admin).
Realtime via one shared `flags-shared` channel over `dashboard_tasks` +
`dashboard_task_comments`. Deep link `/flags?item=<id>` from the dashboard's Your List.

**Flags are for unusual things.** Runners had been using the checklist's "Needs
attention / runner notes" box as shift chat, so every shift note became a flag. The
box is now "Raise a flag" with a red "Unusual things only" line (broken, missing,
damaged, unsafe, client problem, couldn't finish) and points everything else to Notes;
the WO needs-attention placeholder says the same in runner mode. Initials now show on
WO flags too (they were already stored; the source line dropped them).

**Retired.** `/tasks` → redirect stub (do not delete); the Tasks rail item; the
name-tab roster page. `lib/tasks.ts` is untouched — the dashboard's Your List and
Flo's briefing still read through it.

**Migrations:** `20260915140000_flags_one_page.sql` — run by hand BEFORE this branch
merges (the composer writes `kind`/`department`, which do not exist until it runs).

**Watch-outs.** (1) The backfill assumes no pre-existing `dashboard_tasks` rows with
`source in ('runner_flag','wo_flag')` — the audit found none; if the insert complains
about duplicates, that assumption was wrong. (2) `assigned_role` is a legacy NOT NULL
column; new rows write `'admin'` regardless of department — routing is `department`
now. (3) Tech's Shift Notes access (Runner tab only) is NOT in this version — separate
change. (4) Mic QC as a source (a bad/missing mic making a Gear flag) is specced in the
mock and NOT built yet.

## v1.32.7 — WO day sheet fits a phone again — Sep 17, 2026

Eli (WO-1150 on the phone): "have a ui issue on the phone for WO cards now since we
added the ot… should all fit with no zoom or scrolling side to side." The v1.32-era
rate row (/HR·/DAY toggle + Room rate + Hours included + OT rate) was four
fixed-width tiles in one `nowrap` flex row — ~520px on a ~330px sheet — and it
pushed the whole bottom sheet wider than the screen (START clipped on the left,
side scroll).

- Rate row now `flexWrap: 'wrap'`: toggle + room rate on line one, hours + OT on
  line two on a phone; desktop is wide enough that nothing moves.
- Tiles are `boxSizing: border-box` with `maxWidth: 100%` (widths bumped by the
  28px padding so they look identical: 178 / 140 / 156).
- Sheet scroll body gets `overflowX: hidden` so nothing inside it can ever widen
  the sheet again.

**Migrations:** none. **Files:** `components/calendar/WorkOrderPopup.tsx`.

---

## v1.32.6 — Food expenses bill with a service fee — 45%, adjustable per WO — Sep 17, 2026

Eli: "there needs to be a service fee added to the food expense — show it in the modal on
the WO and in the PDF"; then "change it to 45%, and make it adjustable on the WO."
Migration `20260917120000`: `work_orders.food_fee_pct text` (whole percent; NULL = default).
`FOOD_SERVICE_FEE_PCT = 45`, `foodFeePct(raw)` and `foodServiceFee(receipts, pct)` live in
`lib/woTotals` (one place). The expense modal keeps its three tiles (Budget · Spent ·
Remaining — the runner's view) and adds a bill line under them: **Receipts + Service fee
[45]% = Billed** — the percent is a small input on the WO, blank means the default. The
package's Food Budget page prints Receipts / Service fee (N%) / **Total billed**, then
Budget / Remaining. The budget is still compared against receipts — that's what the runners
were given to spend; the fee is what the label pays.

Watch-out: food expenses have never been part of `computeWoTotals` — the expense report
bills as its own page, so the fee does not move the work order's grand total. If that
should change, it's a ruling, not a bug. The fee percent rides the atomic WO save like every
other WO field; `/api/wo-package` selects `*`, so the PDF sees it.

## v1.32.5 — COD gets the queue order too — Sep 16, 2026

Eli: "we didn't fix up the order for needs review in COD like we did for billing — needs
review invoices were buried." The Sep 14 queue-order default (`sortCol = 'queue'`) was
gated on `pipeline === 'billing'`; COD's In progress still opened newest-first. Now In
progress and Balance due open in queue order on both sides, and `QUEUE_RANK` gains
`balance: -1` so a combined COD view leads with balance due, then review, invoice,
approval. Stage dividers follow, as on the billing side.
COD now **lands on Balance due + Needs review** (was Balance due + In progress — sessions
still running, nothing to do). The remembered-bins key was bumped so everyone gets the new
default once; their next choice sticks as before.

## v1.32.4 — Delete a work order from the billing hub (Eli only) — Sep 16, 2026

Eli: "make a delete WO button, only me, from the billing hub." The row's ⋯ menu gains
**Delete this work order — and its calendar cards, rows and log** (rendered only when the
signed-in email is Eli's; the prop is absent for everyone else). A typed confirmation —
the WO number — then `deleteWorkOrderEverywhere` (lib/deleteSession): studio time, equipment
rows and notes, rentals, payments, the SRS log and every booking card that points at the
WO, then the WO row itself (`wo_expenses` / `wo_activity` / `wo_rate_bundles` cascade). In
order, stopping at the first failure, WO row last — a failed child delete never leaves a
headless set behind. No archive, no undo; the toast says which step failed if one does.

Also answered: deleting a session from the calendar (`deleteSessionAndWO`) takes the WO and
every sibling card with it, and `bookings.work_order_id` cascades from the WO — so it is not
how a WO ends up without a room. The four roomless bookings were roomless at creation (the
old CRM path, shut in v1.27.0).

## v1.32.3 — Moving a day: the date is a chip, on the card and the sheet — Sep 16, 2026

Eli: "it doesn't work to change the date on a day card — little arrows do nothing, nothing
on the card view." The sheet's ‹ › step *between* the WO's days (dead on a one-day WO) and
"✎ date" was an invisible native input laid over the text that iPad Safari often wouldn't
open. Mock `docs/design-refs/wo-day-date-options.html`; Eli picked the card-size chip for
both surfaces ("don't like the big +−").

`renderDateChip`: a small pill — **−** · **Thu, Oct 15 ▾** · **+** — on the card header
(where the date already sat, no EDIT needed) and in the sheet header. − / + move the day
by one; the date is a real `<input type=date>` sized to the label (`showPicker()` where
supported) so the platform picker opens everywhere. `moveDay` moves every row of the day
and the day's `wo_rate_bundles` row, then follows the day. Locked / read-only / runner
show the date plain. ‹ › survive only on multi-day WOs, at a real tap size, with
"2 of 4" beside them.

## v1.32.2 — The missing-WO alarm counted multi-booking siblings; anomalies always show — Sep 16, 2026

Eli, comparing his dashboard to Sierra's: the missing-WO and roomless alarms showed for a
tech and not for him. Two things.

**The statement's cap hid data alarms.** Red lines were capped at three; three duty misses
filled the slots and cut "13 sessions missing a work order" and "4 bookings with no room" —
for the owner, on the morning they mattered. `FloBullet.anomaly` marks those two; the
statement shows every anomaly first, then up to three of the rest. A data failure outranks
queue pressure.

**The 13 were a false alarm.** `fetchNeedsWoQueue` confirmed a WO only by
`work_orders.booking_id = booking.id`. A multi-booking WO (Concord's four rooms on Sep 2,
Omari Clark's six Studio E dates, Epic/Umi, two Guitar Centers) names its *first* booking
there; the siblings carry `bookings.work_order_id` and nothing points back — so every sibling
counted as an orphan. Now a booking has a WO when either direction resolves, both confirmed
against `work_orders`. Eli's rule stands: a session cannot exist without a work order. The
alarm was half a check.

**The 4 roomless were real, and small:** tentative holds with blank location/studio from Sep 6
and Sep 10, before v1.27.0 shut those entry points — including Philippe Havelange twice
(WO-1131 / WO-1132, four minutes apart). Fix by hand: set the studio or cancel; delete the
duplicate.

## v1.32.1 — Techs: calendar back, CRM and money gone, flags in their place — Sep 16, 2026

Tom and Sierra's first login: both calendars blank. The July 2 migration that gave `tech`
SELECT on `bookings` / `clients` / `client_contacts` (`20260702183452`) had never run on the
live DB — techs could read work orders but not the sessions they hang off. Re-applied in
SQL; no code. Standing lesson: **a migration file in the repo is not a migration that ran** —
`pg_policies` is the truth.

Then, Eli: "they don't need much but cal and flags." Dashboard row 1 for `tech` is one
portal — **Flags — tech**: open count, how many are over 72h, the three newest with
studio · kind · age — instead of CRM + The money. The rail drops the Billing group and AP
Protocols for techs (CRM was already gone). RLS already scopes `dashboard_tasks` to the tech
department, so the portal reads `fetchOpenFlags()` as-is.

The statement at the top read the whole business to a tech (billing alarms, landed clients,
Flo's synopsis) and "Full briefing" opened the company briefing. For `tech` the statement is
now computed locally — aging tech flags in red, sessions today across N rooms, open-tech-list
count — with no Flo prose and no briefing affordance. The 8:50 briefing has no tech slice by
design; it reads the seats, not the buildings.

## v1.32.0 — Memos go out as a newsletter too; the campaign route gets a lock — Sep 15, 2026 (late)

Eli: "for these I'd also like it to be an email, like a newsletter, just for the owners and
office admin… owners aren't on the app as much." Migration `20260915130000`.

**Every memo can be emailed.** Composer gains an **Email** toggle — "Also email the office"
(default) / "App only". On send, after the in-app memo lands, `/api/memo-email` mails
every active `owner / manager / billing / asst_manager` profile (by `user_profiles.email`)
through Resend. Runners are never mailed — they sign in the app. Any sent memo also has an
**Email the office** / **Email again** button on its scoreboard; the header shows "emailed
Sep 15 to 6".

**The email is a newsletter, not the page.** Mail clients strip CSS variables, `color-mix`,
grid — everything the designed pages are made of — so `lib/server/memoEmail.buildMemoEmail`
builds a light, table-based mail: PRSFlo · Memo, the date, "From Eli · to runners", the title,
the page's own `<h1>` + first paragraph (`pageExcerpt`), and one button, **Read the full
memo**. A typed note rides inline in full (`sanitizeNoteServer`, the DOMParser-free twin of
`sanitizeNote`). Footer says signatures are collected in the app.

**The login-free copy.** `/m/<token>` (`app/m/[token]/route.ts`) renders the memo with the
service role — the designed page stamped dark, a note in a plain shell. The token is 48 hex
chars minted once per memo on first send (`memos.email_token`) and never listed; it is the
whole gate, like a newsletter's "view in browser". `noindex`, `no-store`, no referrer.
Archived memos still open, so an old email keeps working.

**Also: `/api/send-campaign` was open.** It sent mail from the studio's domain to arbitrary
addresses with no auth at all (found while auditing after the prober). Gated now — session +
owner/manager — and the CRM sends the bearer token.

`NEXT_PUBLIC_APP_URL` is optional; the route falls back to the request origin for links.

## v1.31.0 — Notes: a room you go to, @mentions, General, mention + time = task — Sep 15, 2026 (late)

Runner report: "@ people like Slack… notify them when tagged and given a start time… a
General chat." Eli: "spaces you want to live in — easy nav, easy understand, easy input."
Mock `docs/design-refs/runner-channel-options.html`, option A. Migration `20260915120000`.

**The room.** `/runner/<studio>/notes` — full screen, tabs for the studio and General
(unread count on the tab you're not on, warm when something's for you), feed with avatars
and date rulers, composer pinned at the bottom. **Newest at the bottom** — this supersedes
the Sep 1 "newest at the top" ruling, which was made for a window on the hub where you
wrote and read under your thumbs; in a room the thumbs are at the bottom. The hub keeps a
**doorway**: last message, "3 new · 1 for you", tap to enter (lands on the channel with
the mention when there is one). `RunnerNotesChannel` grew a `variant`: `'room'` for the
page, `'panel'` for the admin Runner-notes tab (newest first, composer above, as before).

**@mentions.** The @ button opens the roster — runners and office together, via
`mention_roster()` (SECURITY DEFINER, names only: runners can't SELECT other profiles
since the Jul 2 hardening). Picking someone inserts `@Handle` (first name; first name +
last initial when two people share one). Handles are parsed at send from the plain text,
so a hand-typed `@Hunter` resolves too; unresolvable ones are ignored. Stored as
`runner_note_posts.mentions uuid[]`. A tagged person sees a warm edge on the message;
`@Handle` renders bold (`<b>` survives `sanitizeNote`; a chip span would not).

**Mention + time = task.** Exactly one mention and a time token ("3pm", "3:30", "15:00")
in a **studio** channel makes a `studio_tasks` row for that person: `assigned_to`,
`assigned_to_name`, `due_time`, `post_id`; the post carries `task_id`. The task card shows
under the message and under "From the office" on the hub ("for Hunter · from Fernando ·
3:00 PM"); checking it off on the hub shows done in the room. A time in General makes no
task (a task needs a hub to land on) — the composer says so. The composer previews what
the message will do before Send.

**Reads.** `runner_note_reads (user_id, channel, last_read_at)` via `channel_read()`.
Unread = posts after my stamp that aren't mine; "for you" = those that mention me.
Opening the room stamps it; "New since you looked" anchors on the stamp as it stood on
open and stays put for the visit. 30-day window, "30+" cap.

**Channels.** `runner_note_posts.channel` (`paramount|ameraycan|encore|track|general`),
backfilled from `studio`; `studio` is now nullable (General has none). The runner home's
studio picker and the admin Runner-notes tab both gained General.

**Not in this build:** push. The badge answers "what's new" when the hub opens; push
(mentions, tasks, memos — never every note) is its own night: service worker, a
device-subscriptions table, one send route, a VAPID key pair in Vercel. Office-side
mention badge on the rail — next.

## v1.30.0 — Runner app, ERS report batch 1: stock search, closing count, mics that moved — Sep 15, 2026

The ERS runners sent a list. Most of it was the ERS stock list itself (edited in SQL,
no code — teas, gloves, mop heads, dryer sheets, detergent, D batteries in; Earl Grey,
Silk, Poms, 2450s out; ice reads "2 bags per room"). The rest:

**Stock page.** An always-visible search box under the title (the mics page's pattern)
matching name, target, category and location; a non-empty query opens every group.
`stock_items.free_qty` (migration `20260915100000`) flips one item's Qty input to the
full keyboard — for counts written "3 Sm / 3 Large". Everything else keeps the Aug 31
number pad. Flag an item in SQL; there's no UI for it yet.

**Low carries over — and now says so.** Runner: "it shows an item as low from the day
prior… not sure if this will be confusing." The carry-over stays (Low is a state of the
shelf, not an observation — a blank slate would zero the office's low count every night
and hide what nobody bought). An inherited Low is now a dashed outline pill reading
"LOW · since 9/12" instead of a filled LOW; one tap confirms it (filled, tonight's call),
a second clears it. `lowSince` walks the held check history for the run's first night.

**Runner hub — the tile that didn't flip.** "Mic inventory didn't appear on my phone
after Hunter did it." Every table the hub reads was on a realtime channel except
`daily_ops_submissions`, the one the duty tiles read. Channel added (+ `petty_cash_balances`
for the count below). Reopening the app worked before because `useReloadOnReturn` refetches
on focus — that's why it "populated after a few tries".

**Stock — "did I skip one?"** Title fine print and the landing buttons read `40/113
counted` (green when complete, warm until then). Counts the unfiltered list, so a search
can't make it lie.

**Petty cash — the closer's half.** Petty cash is one duty both shifts touch; the opener's
count marked it submitted, so the closer's tile read "Submitted" before they'd done
anything. Now the closing count IS the closer's act: the hub tile reads "Opened · count at
close" (warm) until `counted_close` lands, then "Counted at close"; in the daily-ops sweep
the closer's petty-cash duty is pending/missing without a closing count even when the
opener submitted. The opener's side is unchanged. "Counted — no change" still exists for
the opener's nothing-happened night.

**Stock — runners no longer add items.** Eli: "maybe we shouldn't have runners add." The
list is the office's document; a runner adding on the spot produced a second "Crystal
Geyser" at ARS with counts split across two rows for weeks. "+ Add item" is gone; in its
place, "Missing an item? Tell the office ›" files a suggestion into `app_feedback` (the
same dev bin the runner-home "Report something" card writes to) with the studio and list
named. The office edits the list in SQL — an admin stock-list editor is the obvious next
step if that keeps happening. `addItem()` and the custom-row save path remain for rows
already added that way.

**Petty cash.** "Counted at close" beside the computed closing balance, with "Matches
the ledger" / "Short by $X" under it. Saved on the day's `petty_cash_balances` row
(`counted_close`, migration `20260915110000`); the daily-ops modal shows computed vs
counted and the difference. A mismatch is information, not a block. **The count does not
roll into tomorrow's opening** — the page is a running ledger (every entry, all time,
against one typed float), so pre-filling would double-count. Watch-out for whoever
touches this next: `DailyOpsModal.renderPettyCash` computes closing from *today's*
entries against *today's* balance row; the runner page sums *all* entries against the
*latest* balance row. They agree only when the float is re-typed each day. Pre-existing;
not changed tonight.

**Mic inventory — a mic that moved is not a mic that's missing** (mock
`docs/design-refs/mic-transfer-options.html`, option A; Eli: "sure do A"). No schema
change: `mic_checkins.studio` already says who saw it. Runner page: a home mic whose
latest prior checkin came from another studio renders AWAY — dashed cool cell, "AT ERS",
"at ERS · 9/14" — leaves the tab's expected count ("61/84"), and can't be in the missing
alert (away means found). Tapping it HERE ends the loan. The home tab also gets an
"Also here · from PRS" strip: other studios' mics this studio saw last (or tapped
tonight), counted with its own. Admin Mic Inventory shows the same "At ERS" chip in the
status column, and an away mic isn't flagged missing there. Rejected: an explicit
"transferred" status (same sentence, more ceremony, and it fails the night nobody marks
it); changing `home_studio` for a loan (that's a permanent move — Manage Mics already
does it). Rule for the one-sheet: **a mic from another studio — tap it HERE on THAT
studio's tab the night it arrives.**

**Checklists.** "Complete office run (Wednesdays)" → "(Thursdays — from Wednesday
night's office count)" in all four studios. The count is Wednesday; the run was always
Thursday; the line said otherwise.

Also tonight, no code: two self-registered auth users deleted, public sign-up disabled,
a stray anon SELECT policy on `flags` dropped (PROJECT_LOG, "a prober").

## v1.29.0 — MEMOS: write it once, everyone reads it, you can see who did — Sep 14, 2026 (late)

Eli: "a company memo — type into it and send to admin, runners or both. They each get
notified as a pop-up and they have to read and sign they acknowledge. Want the
accountability, but mostly want people to actually read and learn." Mock:
`docs/design-refs/memos-options.html`. The SOP gate generalized to a feed.

**Migration `20260914160000_memos.sql`** — `memos`, `memo_receipts`,
`user_profiles.last_seen_at`; RLS (`memo_audiences_for_me()`); RPCs `memo_seen`,
`memo_defer`, `memo_ack`, `touch_last_seen` (SECURITY DEFINER, own row only); a trigger that
refuses edits to a sent memo; realtime on both tables.

- **Two kinds.** `note` — typed in the app (RichNoteEditor, rendered through `sanitizeNote`).
  `page` — a designed memo (the WO one-sheet): full HTML dropped or pasted in, rendered
  INLINE in a sandboxed `<iframe srcdoc>` with no scripts (Eli: "not extra clicks to view
  an attachment").
- **Audience by role, strict** (`admin` / `runners` / `everyone`), enforced in RLS and
  re-applied client-side for senders, who can SELECT everything: a runner-only memo never
  pops for Eli. Senders: owner + manager.
- **The pop-up** (`components/memos/MemoGate.tsx`, mounted in BOTH layouts) shows only on
  the landing surface — `/` for admin, `/runner/[studio]` for runners — one memo at a time,
  oldest first. **Soft then hard:** "I'll read it later" once; every later open shows it
  again with the deadline ("Not now" still works); `HARD_AFTER_HOURS` (48) after the first
  deferral it blocks until signed and says why. Signature = initials, pre-filled from the
  profile, editable. "Just read" memos take one **Got it**.
- **`/memos`** (rail → Operations, unread badge): everyone's board with their own status;
  owners/managers get compose + every memo with done/total + a per-memo scoreboard —
  signed · put it off (with when it blocks) · opened, not signed · hasn't opened the app
  (last open date, from `last_seen_at`) — and Archive.
- **Runner hub:** a Memos tile with the unread count, and a strip above the tiles while
  anything is unread; `/runner/[studio]/memos` is their board.
- **`hooks/useMyMemos.ts`** — ONE shared channel (`memos-shared`) for `memos` +
  `memo_receipts`; the gate, rail badge, hub tile and both boards read it. Never open
  another.

> ⚠ **WATCH-OUT — a sent memo cannot be edited, by trigger.** Six signatures on a changed
> text mean nothing. Archive and send a correction. The compose form says so.

> ⚠ **WATCH-OUT — `last_seen_at` is stamped by the gate on mount**, so "hasn't opened the
> app" is only as fresh as the last time a surface with `MemoGate` loaded. Both layouts
> mount it; a new layout that doesn't will read as "never".

### Fix a client's name where it sits (WO-1184)

"Julia Calvo-Junkin" was typed as a label while the database is still being filled; the
only edit on the WO's client card was ✕ (clear and search), which for a misspelled NEW
client offered to create a second profile beside the wrong one. And `propagateClientRename`
**never touched `work_orders`** — its comment claimed WOs read the client through the
booking, but `work_orders.label|client` are their own copies and the billing hub, the
invoice PDF and the WO header read those. Fixing the profile fixed the calendar card and
left the invoice misspelled.

- **✎ on the client card** (`ClientPanel`, every surface that uses it): edit the hero name in
  place. Linked to a profile → the profile is renamed and `propagateClientRename` carries
  it to every booking, lead **and work order** linked by `client_id`. Not linked → the name
  is saved as a new profile and this record is linked, so the next booking autofills.
- `propagateClientRename` now patches `work_orders` (`label` ← label, `client` ← person).
- **Client search shows a label as the label.** A label client's fname/lname are its primary
  A&R, and the search row led with them — typing "BMG" listed "Julia Calvo-Junkin" with
  nothing saying it was BMG, beside a second "BMG" row. Label first, "A&R · name" under it.
- **Choosing a label auto-links its A&R card.** It filled the A&R's name but never linked
  the card, so email and phone stayed blank. The A&R whose name matches the record wins;
  a label with exactly one A&R needs no choice. Contact details fill only where empty.

### Late-session fixes (Sep 14–15, from using it)

- **Artist on the label's own roster is searchable.** Artist matches only read each A&R
  card's `artists[]`; a roster artist on the label profile (`clients.artists`) was invisible.
  Matched client-side like the contacts; picking it links the matching A&R.
- **A&R artists save on add/remove**, like tags. The card's own Save sat under the profile's
  big Save and was easy to miss, and any refetch reset the chips. A name typed but not
  "+ Add"ed still counts on Save. (`app_errors` showed no failed save — the artist was
  lost on screen before Save was ever pressed.)
- **A designed memo takes the app's theme.** In a srcdoc frame `prefers-color-scheme`
  follows the OS and the app's `<html data-theme>` is invisible; the frame is stamped
  with the app's theme at render (`themedSrcDoc`), so sent memos pick it up too.
- **Memo explainer** at the top of every pop-up while memos are new (`MEMO_INTRO_UNTIL`,
  2026-11-01, self-retiring).
- **Wall displays: today is Los Angeles' today.** `app/display/[room]/route.ts` runs on
  Vercel (UTC); from 5 PM Pacific the displays flipped to tomorrow. `now` rebuilt from LA
  wall-clock parts; the clock stamp reads the real instant so it is not shifted twice.

> ⚠ **WATCH-OUT — any server route that does date math must convert to LA first.** The
> displays were the only server-rendered calendar; the cron endpoints already use
> `opsToday()`-style logic. A `new Date()` on Vercel is UTC.

**Seen in `app_errors`, not fixed:** "Flo briefing (cron)" returned malformed JSON on Sep
10 and Sep 13 (`lib/server/floBriefing.ts`) — the model's output needs a tolerant parse
or a retry. Separate session.

**Files:** `lib/memos.ts`, `hooks/useMyMemos.ts`, `components/memos/MemoView.tsx`,
`components/memos/MemoGate.tsx`, `app/(main)/memos/page.tsx`,
`app/runner/[studio]/memos/page.tsx`, `app/runner/[studio]/page.tsx`, `app/(main)/layout.tsx`,
`app/runner/layout.tsx`, `components/layout/Rail.tsx`

---

## v1.28.0 — THE COLLECT DISPLAY, the roomless alarm, and the blanket rate built — Sep 14, 2026

Three items off the v1.27.0 "Open" list, in priority order: the display that cost the studio
3% at the desk, the alarm nothing had, and the whole-building rate that had been priced by
hand twice.

**Migration (run by hand, BEFORE the push — the save RPC's signature changes):**
- `20260914130000_wo_rate_bundles.sql` — `wo_rate_bundles` table (one per WO per day),
  `studio_time_rows.bundle_id`, RLS mirroring `studio_time_rows`, and
  `save_work_order_atomic` **re-created with two new parameters** (`p_bundles`,
  `p_bundle_deletes`). The old 8-arg overload is dropped first; until this runs, every
  WO save from the new build fails with "function does not exist".

### The COLLECT display (WorkOrderPopup, admin + runner)

A runner read "Balance Due $180.00", quoted it, ran $180 on the terminal, THEN picked
Credit Card. The row derived the 3% out of the $180 charged; the studio ate $5.24. The bug
was TIME: bold cash number on open, small card number one line under it, fee chip only after
the pick.

- **COLLECT block at the top of Payments**: cash/Zelle/check amount and card amount (incl.
  3%) at equal size and colour, before any method is chosen. "Already collected" history
  underneath so a later OT payment visibly carries its own 3%.
- **The method pick fills the amount** on a new row; the dropdown shows the amount next to
  each method. A typed amount is never overwritten; a pre-filled one re-fills on a method
  change (`prefilledPayIdsRef`).
- **"If paying by card (incl. 3%)" is gone from the totals block.** Do not re-add it.

> ⚠ **WATCH-OUT — the collect numbers come from the PERSISTED payments (`paySnapRef`), not
> the live rows.** Otherwise picking Cash pre-fills $180, the live balance drops to $0, and
> switching that row to Credit Card pre-fills $0. The row being filled in IS the collection
> in progress; the block must keep showing what it was filled from until Save re-baselines.

### The roomless alarm

`isCalendarRoom(venue, room)` (lib/studios) is the one predicate for "lands in a calendar
column". `fetchRoomlessQueue` (lib/myday, −90/+180 days, imported excluded, cancelled
INCLUDED) feeds a RED Flo bullet naming up to three handles (WO number, else client · date).
The dashboard's `loadMyDay` now re-runs on the page's `bookings` channel — it only refreshed
on duty ticks before, which also meant the missing-WO alarm was not live.

### The blanket rate — built (Option B: the day header owns the price)

`lib/woBundles.ts`. A bundle is `(work_order_id, date, amount)`; every room row on that day
is a member; each member's `charge` is its allocated share, pro-rata by the row's own
`rate_daily`, remainder to the largest rack, Σ = amount to the penny. **`rate_daily` stays
RACK** — it is the allocation basis and the OT basis ("OT is rack", ruling 5).

- List view: a **Blanket rate** toggle on the first row of any multi-room day; rate/day
  input; readout (rooms · % off rack · shares ✓). Members: Day/Hr frozen, Total tagged SHARE.
- Day card reads "Blanket rate $6,670/day"; day sheet's Billing shows the one price above
  the rooms' shares. Runner sees it read-only.
- PDF (`lib/woPdf.ts`): **one line per bundled day** — `PRS ALL · Paramount — whole building ·
  Studios A, B, C, E, X · $6,670` — rooms named, never the per-room split (ruling 3).
  Overtime prints as its own room line under it. Staff sub-rows now APPEND (several rooms'
  staff hang under one printed line) — they used to overwrite.

> ⚠ **WATCH-OUT — the landmine is defused by RE-ESTABLISHING, not guarding.** Six code paths
> derive a day row's charge from `rate_daily` and none know about bundles. Instead of
> guarding each (the "edit both blocks" trap), an effect in WorkOrderPopup runs
> `allocateBundleShares` after ANY rows/bundles change and writes the share back.
> `normalizeStRow` keeps the STORED charge for a bundled row — deriving from rack on load
> made every bundled WO open dirty. If you add a seventh charge-deriving path, you need do
> nothing; if you add a path that writes `charge` to the DB directly, you do.

> ⚠ **WATCH-OUT — `includedHoursFor` was inside the component.** The v1.27.0 fix could not
> reach `normalizeStRow` (the LOAD path), `applyMonthlySplit` or `toggleRowRateType`, which
> kept a literal 12 — a 9-hour day loaded with its OT computed against twelve until a time
> was touched. Hoisted to module level; all three now read `included_hours`.

**Same evening, two amendments (migration `20260914140000_wo_rate_bundles_ot.sql`):**
- **The switch shows on ANY dated day**, one room or five. WO-1076 had one room row and a
  two-room gate made the control invisible on exactly the WO it was for. Also on the day
  sheet's Billing box now — one-day sessions open in Cards, where list view's switch never
  showed.
- **OT on a bundled day is a TYPED amount** (`wo_rate_bundles.ot_amount`), allocated across
  the rooms into `ot_charge` with the same weights as the rate; member rows' `ot_hours` are
  cleared and never clocked. Supersedes ruling 5 ("OT is rack") for bundled days only —
  Eli: "these are always custom so need full flex… just allocate the OT across." The PDF
  prints it in the day line's OT column, never per room.

- **Named "Blanket rate"** everywhere (Eli) — button, sheet, card, PDF line
  ("Paramount — blanket rate · Studios A, B").
- **Adding a room copies less**: the rate carries over only for the SAME room (Studio B
  inheriting Studio A's $3,150 skewed every share); staff carries over only onto a NEW day
  (a second room on a staffed day made "2ND Wyatt Sayre" twice).
- **"→ all days"** on the strip copies a day's rate + OT onto every dated day, creating
  bundles where missing.
- The sheet's generic `select` rule no longer hits `select.c-input` (the Add-dates room
  read as a sheared "ERS B" — 10px padding on a 32px fixed height).

### Room rates + the multi-room Seed (same evening; mock `docs/design-refs/wo-seed-rooms-and-rates-options.html`)

**Migration `20260914150000_room_rates.sql`** — `room_rates(venue, room, day_rate, min_hours)`,
seeded from the rate sheet with Paramount A corrected to $1,750; RLS read staff / write
owner+manager+billing / delete owner; realtime.

- **`lib/roomRates.ts`** — `fetchRoomRates`, `dayRateFor(rates, venue, letter)`,
  `hourlyFromDay` (÷ 10). **Reads in exactly three places** (Eli: "not anywhere else"):
  the Add-dates prompt (a *different* room arrives at its own rate, named before you
  press), the Seed panel, and a blank row's room pick (`rateFillFor`). **Fills, never
  overrides** a typed rate. Not the lead form; never an existing row.
- **A new ADMIN rail group** (Eli: "we should create one so that we don't create more
  existing tabs") — owner/manager/billing only — holding `/rates`
  (`components/admin/RoomRatesSection.tsx`): day rate editable in place, hourly derived and
  shown, min hours display-only. The old `/admin` page stays out of the nav; this group is
  its rebuilt home, one page at a time.
- **Seed panel takes rooms, plural, and a blanket price.** `SeedGroup.studio/location` →
  `rooms: string[]` (`venue|letter` chips) + `rateByRoom` (filled from the table when a
  room is picked, editable) + `blanket`/`blanketOt`. Five rooms × two days is one press:
  rows per room, **staff once per day** (rooms after the first seed `engRole: 'none'`),
  and when a blanket is typed, `wo_rate_bundles` upserted per date and every member row's
  share **written to the DB immediately** — this path saves directly, so waiting for the
  next Save would have left billing reading rack.

> ⚠ **WATCH-OUT — `seedStudioTimeRows`' own `skipExisting` skips by DATE ALONE.** Right for
> one room, wrong for five: the second room would be skipped on every day the first has.
> The multi-room seed passes `skipExisting: false` and skips per `(venue|letter, date)`
> itself. Don't "simplify" it back. **Closed, not parked:** the blanket
calendar card — one card per room, as any multi-room day (Eli: "leave as separate cards"). The Concord one-off rows (WO-1156) are NOT bundled — they
carry the share in `rate_daily` and keep working; converting them is a separate SQL.

### Billing hub: Awaiting PO parked, In progress is a queue, the pager is pinned

Eli, after a week on the hub: most invoices sat in Awaiting PO, and Needs-review rows were
landing on page 2 behind them. Three changes, all billing-side (COD untouched):

- **`po` bucket — "Awaiting PO" tab.** `deriveBucket` takes `awaitingPo`; a billing row at
  step 3 with no PO (and not `no_po_needed`) parks there — same move as Not started: waiting
  on someone else leaves the working list. Sorted oldest-approved first (the chase list).
  The row's button is still Add PO; `billingStage`, `nextAction`, the dashboard tiles
  (`lib/home.ts` reads stages, not buckets) and the approvals strip are unchanged.
- **In progress opens in QUEUE order** (`SortCol 'queue'`, `queueRank` over `billingStage`:
  review → invoice → approval → not approved → approved; date desc inside). Stage dividers
  ("Needs review · 6", counted across the whole tab, not the page) replace day dividers under
  this order; clicking Date restores the dated list with day dividers. Supersedes the Sep 3
  date-desc default for In progress only.
- **The pager is pinned** when there is more than one page (`.c-bpager-pinned`, sticky
  bottom) and reads "Page 1 of 3 · 1–15 of 38 · **23 more**".

**Files:** `lib/woBundles.ts` (new), `lib/studios.ts`, `lib/myday.ts`, `lib/woPdf.ts`,
`components/calendar/WorkOrderPopup.tsx`, `app/(main)/page.tsx`, `app/api/wo-package/route.ts`,
`supabase/migrations/20260914130000_wo_rate_bundles.sql`,
`docs/design-refs/wo-collect-display-options.html` (new)

---

## v1.27.0 — MONEY CORRECTNESS: four billing bugs, cancelled sessions, and adding days — Sep 9–14, 2026

The theme is **numbers that were quietly wrong**. Four separate over- or under-billing
defects, all invisible because each half of the calculation read correctly on its own.
Plus the calendar stops fragmenting multi-room sessions, and cancelled sessions finally
reach billing.

**Migrations (both run by hand — the code reads these columns and errors without them):**
- `20260910120000_wo_discount_and_closed_note.sql` — `work_orders.discount_kind|discount_value|discount_label`, `work_orders.invoice_closed_note`, widened `invoice_closed_reason` CHECK.
- `20260914120000_st_included_hours.sql` — `studio_time_rows.included_hours` (nullable; NULL = 12).

### The billing bugs

**1 · Hourly rows were billing overtime on top of the hours (WO-1121).** An hourly row
derived `ot_hours = actual − booked`, but the hourly charge is `total_hours × rate` and
`total_hours` is the ACTUAL figure — so an overrun hour was charged twice. Booked 8, ran
9, billed 10. **Hourly rows now have no overtime at all**: a long session simply bills more
hours, which is what an hourly rate means. Overtime is a day-rate concept only. The OT
cell is no longer an input on hourly rows.

**2 · The billing hub under-reported every balance by the card fee.** Its payment query
selected `amount` but not `fee_amount`, so `computeWoTotals` summed `cardFees` to 0 and
the grand total came out short by every 3% surcharge on the order. WO-1121 read $136.80 in
the hub against $180.00 on the work order. **Affected every WO with a card payment.**

**3 · Day rates were assumed to buy 12 hours (WO-1076).** `actual − 12` was hard-coded, as
was the sheet's `'12h lockout'` label — a literal string that read nothing and so lied on
every non-12h day. A 9–6 day billed its tenth hour free; a 4-hour event could never incur
OT. `included_hours` is a field now, NULL = 12.

**4 · …and its follow-up: OT hours moved but the charge didn't.** `included_hours` was
added to the block deriving OT hours and not the one computing OT charge, so the sheet read
"OT 1h × $325/hr" directly above $0.00.

> ⚠ **WATCH-OUT — the dependency-list trap, twice in one session.** `updateStRow` derives OT
> hours in one block and OT charge in another, keyed on explicit `'field' in updates` lists.
> Edit one without the other and the hours and the money disagree on screen. Any input that
> can move OT hours belongs in BOTH.

> ⚠ **WATCH-OUT — `computeWoTotals` has four callers and two use explicit column lists.**
> The WO screen, the billing hub, the My Day balance queue and the invoice PDF. A field the
> function needs is silently zero unless each `.select()` is remembered. This caused bug 2
> and nearly caused the discount to no-op in the hub.

### Cancelled sessions are billable

`NON_SESSION_STATUSES` was `['tour','tech','open_hours','cancelled']` — one constant doing
two jobs. A Tour is never charged; a cancelled session usually IS (50% kill fee is the
house norm). Now blocks only. Cancellations get work orders and reach the hub; **not**
charging one is a decision recorded by voiding it in Closed, not a disappearance.

- **Work-order discount** (`discount_kind|value|label`). Applies to the whole WO — studio,
  engineering, rentals. **Never** baked into `studio_time_rows.charge`: rows keep their full
  booked value and the reduction is applied once at total time, so no recompute can wipe it
  and the WO can still say what the session was worth before the discount.
- **Card fees are untouched by it** — a fee attaches to a PAYMENT, not the invoice, because
  clients pay in increments and OT lands after the fact.
  `grand = studio + engineer + rentals − discount + Σ payment fees`.
- **No 50% pre-fill**, deliberately — sessions are sometimes billed in full, and a default
  that silently halves one is worse than typing two characters.
- **Closed gets seven reasons plus a free-text note**, required only on "Other". Renders on
  the row, clears on reopen. The two legacy values stay legal and old rows are not rewritten.

### The calendar stops fragmenting sessions

- **Same-day rows continue a run** instead of opening a second segment — two rows on one
  date drew two overlapping bars for one session.
- **The projection groups by ROOM before walking dates.** It used to walk every dated row in
  one date-sorted pass with "did the room change?" inline, which is correct only with one
  room in play: two rooms over two days interleave (A10, B10, A11, B11) and wrote FOUR
  one-day cards instead of two two-day bars. Six rows over three days wrote six.
- **Adding days is one prompt**: First day / Last day / Studio, with the room a `<select>`.
  `+ Add Studio Time` used to append a row with an EMPTY date, and picking one already in the
  table was the ordinary way to trigger the duplicate-date bug. `+ Add Engineer` /
  `+ Add Assistant` are gone — they made undated, roomless staff rows, and every room row
  already carries its 1ST/2ND line.

### Roomless bookings

A booking with no studio matches no calendar column, so it saves, gets a work order, and
renders nowhere. Four Concord sessions vanished this way.

- **ClientProfile's Start Booking is removed.** It pushed `?newBooking=1&clientId=` with no
  `leadId`, so there was no lead to read a room from — it made a roomless session on **every**
  press, not as an edge case.
- **CRM's Start Booking is gated** on room, date and rate. Not `disabled` — it stays
  clickable and says what is missing, because a disabled control that explains nothing is its
  own defect.

**Files:** `lib/createWorkOrder.ts`, `lib/woTotals.ts`, `lib/billing.ts`, `lib/myday.ts`,
`lib/woPdf.ts`, `lib/supabase.ts`, `components/calendar/WorkOrderPopup.tsx`,
`components/clients/ClientProfile.tsx`, `app/(main)/crm/page.tsx`,
`app/(main)/billing/page.tsx`, `app/api/wo-package/route.ts`

---

## v1.26.0 — CLIENT AP PROTOCOLS, and the invisible booking cards — Sep 8, 2026

**Migrations (run by Eli, same day):**
`20260908120000_ap_profiles.sql` — the `ap_profiles` table + `clients.ap_profile_id`
/ `clients.ap_notes`, RLS (read: staff; write: billing/manager/owner; delete:
owner), realtime publication + REPLICA IDENTITY FULL.
`20260908130000_ap_profiles_seed.sql` — 25 label procedures + 1 global reference
card, seeded from *Label_Billing Client AP Structure.xlsx*. Idempotent
(`on conflict (name) do update`).
`20260908140000_wo_ap_ticks.sql` — `work_orders.ap_ticks jsonb`.
`20260908150000_ap_tick_set.sql` — the `ap_tick_set` RPC.

### Studio names: one vocabulary (WO-1140)

**The bug.** A multi-day work order showed on the calendar in Studio C only. The
projection was innocent — it built all four segments and all four booking cards
saved. But three carried `studio = 'PRS-A'`, and the calendar grid matches
`bookings.studio` against `STUDIO_LOCATIONS[venue].rooms` **exactly**, so those
cards existed in the database, returned from every query, and painted in no room
at all. 12 of 14 days were invisible.

**Root cause.** The Seed panel's studio field was a free-text `<input>`. Someone
typed `PRS-A`. `toStudioLetter()` — the one normalizer it passed through — only
matched `/Studio\s+([A-Z])/i`, so the value fell through to `s.trim()` untouched.

**Fixed at four layers**, because one was not enough:
- `toStudioLetter` strips venue codes (`PRS-A` / `PRS A` / `PRSA` → `A`,
  `TRS North` → `North`) and upper-cases bare letters.
- `roomLabelForVenue` resolves the same shapes on the way to a card, and now
  `console.warn`s with the venue's valid rooms when it cannot.
- The Seed field is a `<select>`; **no room is a text input anywhere** in the app.
- Four `studioLetter || booking.studio` fallbacks were writing a raw label into a
  letter column — all closed.
- `normalizeStRow` normalizes on load, so legacy rows repair themselves on the
  next save.

⚠ **WATCH-OUT:** `roomCode()` MINTS `"PRS A"` for the WO PDF. That string is
display-only and must never be written back to a row. It is precisely why
`toStudioLetter` strips codes rather than trusting callers.

`scripts/diagnose-wo.mjs <wo#>` was added to diagnose this class: it prints the
studio time rows, the booking cards that exist, and what the projection *would*
build, and flags any card whose studio is not a real room at its venue.

### Payment methods

Wire and ACH added. The WO payment-row list and the client COD list were two
lists that disagreed in both directions (COD had Venmo, which no payment row
could record; payment rows had Debit Card, which no client could be flagged
for). Merged into `lib/payments.ts` — `PAYMENT_METHODS` + `CARD_PAYMENT_METHODS`.

⚠ **WATCH-OUT:** `CARD_PAYMENT_METHODS` drives the 3% surcharge. Bank transfers
are deliberately absent. Adding one starts billing clients 3% on wires.

### Client AP Protocols (`/ap-protocols`)

How each label wants its invoice submitted — portal or AP email, PO discipline,
the steps. Reachable from the **AP** chip beside a client name on a Billing Hub
row, the ⋯ menu, and the client profile. `components/billing/ApCard.tsx` is the
right-side panel; `components/admin/ApProfilesSection.tsx` is the editor.

Shape: many clients → one procedure, matching the source sheet (under UMG only
Capitol carried a procedure; the other twelve inherit). `clients.ap_notes` is the
per-client addendum. The page lays out majors → their procedures → the clients
on each, with independents as a grid, and links clients inline.

⚠ **WATCH-OUTS:**
- **There is no password column and there must never be one.** The source sheet
  had nine plaintext portal logins. These portals hold our remittance bank
  details and let a vendor change them, and every table is copied to the Drive
  backup nightly. `credential_hint` is a POINTER.
- `ap_ticks` is a **handoff, not decoration** — written one key at a time through
  `ap_tick_set` so two people cannot clobber each other, each tick stamping who
  and when. It gates nothing.
- The seed's `on conflict (name)` means renaming a procedure in the database
  without editing the seed file will INSERT duplicates under the old names the
  next time it runs. Procedure names are shortened for DISPLAY only.
- The AP chip's only condition is `apProfileId`. **No client linked = no chip
  anywhere**, which looks identical to the feature being broken.

### WO PDF: sanitize before MEASURING (WO-1081)

`cf3c85d` (v1.25.1) collapsed control characters in `winAnsiSafe`, called from
`Sheet.text()` at draw time. Necessary but not sufficient:
`font.widthOfTextAtSize()` ALSO encodes, and `wrapLines` / `paragraph` measure
raw text before anything is drawn. A stored newline threw there — on a work
order whose visible fields all looked clean.

⚠ **WATCH-OUT:** `selftest` now **FAILS** (not warns) if any function in
`lib/woPdf.ts` encodes text without sanitizing. The guard was wrong twice before
it was right — v1 matched the word `winAnsiSafe` inside its own comment, v2
tracked variable names file-wide so one function's clean `rest` vouched for
another's. It is verified by reintroducing the bug in three places.

**Files:** `lib/time.ts`, `lib/studios.ts`, `lib/payments.ts`, `lib/woPdf.ts`,
`lib/billing.ts`, `lib/seedStudioTimeRows.ts`, `components/calendar/WorkOrderPopup.tsx`,
`components/billing/ApCard.tsx`, `components/admin/ApProfilesSection.tsx`,
`components/clients/ClientProfile.tsx`, `components/layout/Rail.tsx`,
`app/(main)/billing/page.tsx`, `app/(main)/ap-protocols/page.tsx`,
`scripts/selftest.mjs`, `scripts/push.sh`, `scripts/diagnose-wo.mjs`.

---

## v1.25.1 — Light goes noir's mirror, the wall displays, and the Owner's Page — Sep 7, 2026

No migrations.

**LIGHT MODE IS NOW NOIR'S MIRROR (site-wide token flip).** Near-white ground
`#fdfcf9`, off-white grey boxes `#f1efe9` (darker than the ground, so boxes carve
IN rather than out), near-black ink `#1a1712`; washes and shadows re-tuned. **The
dashboard joined light mode, superseding the v1.24.0 "theme-FIXED dark" ruling** —
ink-filled pills (view-as, queue tabs) switch their text to `var(--n-stage)` so
they survive both registers. Status palette untouched.

**Flo briefing polish.** Headline bullets with jump chips; the briefing
auto-opens once per operational day.

**Billing: the close-with-reason exit is on EVERY live row.** The `step >= 2` gate
left duplicate step-0/1 rows (the "Lonzo twins") with no ⋯ menu and no way out of
AR. Paid and closed rows still cannot close. Relaxed in `Row` + `MoreModal`;
`closeInvoice` / `CloseModal` unchanged.

**The Owner's Page.** A big-print one-pager for the owner's day (dashboard, CRM,
billing hub), with an executive tone pass, theme-matched, and a one-time popup on
the dashboard.

**TV wall displays** (`/display/[room]`):
- Polls back to 5s + a 15-minute watchdog — the WordPress host whitelisted the
  four studio IPs, so Varnish no longer 429s the panels. ⚠ If 429s return, set
  `POLL_MS` to 60000 and the watchdog to 3600 FIRST, then re-request the
  whitelist.
- Multi-day sessions render a FULL card per day; only lockouts and blocks keep
  the compact strip.
- **Explicit bold on every string.** The panels fall back to Helvetica when Arial
  Black is missing, and an unweighted name rendered REGULAR — thin from across a
  room. `html,body` carries a `font-weight:700` floor.
- **A rolling window centred on today, by MEASUREMENT.** Two attempts to predict
  which row today would land on both failed on the wall, because a row is as tall
  as its busiest day and the server cannot know that. `centerToday()` measures
  after paint and slides the grid under a fixed weekday strip. ⚠ Do not try to
  land today on a row number again.

**WO PDF (WO-1064)** — `winAnsiSafe` collapses newlines and control characters;
`oneLine()` strips line breaks from session info, rentals and memos at input and
save. ⚠ Rows written BEFORE this still hold newlines; see WO-1081 in v1.26.0.

**Package modal:** "As built" tab renamed "Previously saved".

**Standing docs** caught up to the noir UI (CLAUDE.md route map, design spec
palette + radius ladder).

---

## v1.25.0 — FLO SPEAKS: the AI briefing, and the Lonzo fix — Sep 7, 2026

**Migration `20260907150000_flo_briefings.sql`** (run by Eli same day): the
`flo_briefings` table — one row per operational day, `shared` jsonb string[]
+ `slices` jsonb per-seat, authenticated SELECT only (service role is the
only writer), realtime publication + REPLICA IDENTITY FULL.

**Flo's first real AI.** `lib/server/floBriefing.ts` (SERVER-ONLY — never
import client-side) gathers the night's office shift notes + runner channel
(26h), open flags with ages, holds overlapping the next 7 days, the 8-day
duty tick record, and open non-private tasks; sends ONE Sonnet call; writes
the day's `flo_briefings` row. **The prompt in that file IS Flo's
personality** — voice ruling: just the facts, no invented numbers, dashboard
numbers stay the deterministic statement's job. Audience ruling: `shared`
for everyone; per-seat `slices` accountability (each person sees their own;
owners see all — sliced by REAL role in the UI, not RLS). Two callers:
`/api/cron/flo-briefing` (Vercel cron 15:50 + 16:50 UTC — the DST pair;
idempotent, `?force=1` regenerates) and `/api/flo-briefing-now` (POST — the
dashboard's **Brief me now** button; verifies the caller's Supabase access
token + role owner/manager/billing). Dashboard: "Full briefing →" opens the
pop-up; "Brief me now → / Re-brief ↻" with a reading state.

**The plumbing gauntlet (all fixed, in order):** Vercel's bot firewall
challenges curl (the button exists because of this); `ANTHROPIC_API_KEY`
was never set in Vercel production (new `prsflow` console key created —
NOTE: the receipt-OCR route shares this key and its model id is equally
stale); model id `claude-sonnet-4-5-20251001` 404'd → **`claude-sonnet-5`**;
Sonnet 5's default ADAPTIVE THINKING spent the max_tokens budget before any
JSON was written → `thinking: { type: 'disabled' }` + ceiling 4000 + 350-word
budget + outermost-{} parser.

**THE LONZO FIVE (dup-session bug + guard).** Five WOs (1123–1127) for one
Sep 5 session, minutes apart: Start Booking's URL-param effect
(`/calendar?newBooking=1&clientId=…`) created a session+WO per firing, and
`router.replace` strips the params ASYNCHRONOUSLY — plus human retries when
nothing seemed to happen. Fix in `app/(main)/calendar/page.tsx`:
consume-once ref on BOTH param effects (resets when the URL is clean);
in-flight latch on `createBookingAndOpenWO`; and **THE DUPLICATE GUARD** —
before creating, look for a live (confirmed/tentative, non-imported) session
for the same client (client_id, else name/label/artist, case-insensitive)
overlapping the same dates → `window.confirm`; Cancel opens the existing
session's WO instead of creating a twin.

**Dashboard follow-ups:** holds queue now includes holds ALREADY UNDERWAY
(`fetchBookingQueue` gained a `span` flag — end_date-overlap match, holds
only; the missing Invoke hold) and the slice(0,6) cap is gone (the box
scrolls); row 1 columns 1.2fr/1.6fr/.8fr (Landed & in the air slimmed for
Your List); room grid rows stretch to fill the 356px portal
(`grid-auto-rows:minmax(78px,1fr)`) + card type bumped.

**WATCH-OUTS:**
1. **The 8:50 boundary now lives in THREE places:** `lib/time` (client),
   the shift-note RLS policies (SQL), and `opsTodayLA()` in
   `lib/server/floBriefing.ts` (server — lib/time's version reads the
   runtime's LOCAL clock and is wrong on a UTC server). Move one, move all.
2. **Do not re-enable thinking** on the briefing call and do not assume a
   dated Sonnet id — both failure modes present as Brief-me-now errors
   (ceiling hit / 404).
3. A `flo_briefings` row is readable by ALL authenticated staff — the
   per-seat slice privacy is UI-enforced. Never feed the generator anything
   truly private (private tasks are excluded at the query).
4. `fetchBookingQueue`'s `span` flag is HOLDS-ONLY on purpose — the booked
   and open-hours queues still window on start_date.
5. The receipt-OCR route still uses the stale dated Sonnet id — first
   runner receipt scan will 404; same one-line fix as the briefing.

**Files:** `lib/server/floBriefing.ts` (new), `app/api/cron/flo-briefing/`
(new), `app/api/flo-briefing-now/` (new), `app/(main)/page.tsx`,
`app/(main)/calendar/page.tsx`, `lib/home.ts`, `lib/myday.ts`,
`styles/globals.css`, `vercel.json`, `supabase/migrations/20260907150000`.

---

## v1.24.0 — THE NOIR DASHBOARD — Sep 6–7, 2026 (merged to main Sep 7)

Built on `feature/dashboard-noir`, merged whole. The Flo glow/light show
was CUT before merge (Eli: "ditch the light show" — the CSS survives in
`docs/design-refs/dashboard-flo-ribbon-final.html` if ever wanted). Design
law: `dashboard-anchor-noir.html` A1 (layout); narrative in PROJECT_LOG.

**Migration `20260907120000_billing_seat_rename.sql`** (run by Eli, Sep 7):
`user_profiles.display_name` 'Aaron' → **'Billing'** for the billing seat —
every surface that names the seat (staff grid, dashboard view-as/queue
tabs, task tabs, briefings) reads display_name, so the rename is the fix.
`lib/tasks.ts` labels/primaryName follow ('Aaron' kept as a names fallback);
shift-notes card label 'Billing Ops' → 'Billing'.

**The dashboard absorbs /my-day and goes noir.** `app/(main)/page.tsx`
rebuilt: statement Flo (composeBriefing's real bullets, reds first, landed
line from real names), five fixed-geometry portals — Tonight (356px, full
card anatomy: artist/client/times/initials), Your List (merged duties +
tasks + approvals with kind tags; Fernando/Aaron peek tabs for Eli), Landed
& In The Air (names, never money), CRM (big count + breathing inquiry block
with lead names), The Money (billing pipeline: COD out + review/approval/
send in ladder colours via `lib/home.ts fetchBillingPulse` — same
derivations as the billing page). Retired from the dashboard: studio
squares, flags panel, staff grid, approvals banner, task/flag modals
(~1,300 lines).

**`lib/home.ts`** — landed-today (created-today, confirmed, native, deduped
by work_order_id), new-inquiry names (WebInquiryProvider's exact predicate),
billing pulse, holds-week. Null-on-failure throughout.

**NOIR SITE-WIDE (dark register only):** `--c-bg` #1b1a17→#0b0a09, `--c-fg`
#d9d6cd→#f2efe7, `--c-srf` #242320→#151412, washes/fg-tiers/flo-ink/zebra
re-tuned. Light mode untouched. Supersedes §7c's dim-room values.
**RADIUS STEP-DOWN site-wide:** containers 40→16, inner 26/20→12, big
modals 18→14; pills stay 99.

**Shift Notes** is its own page (`/shift-notes`, rail item under Operations,
same audience gate as old /my-day): Manager|Runner tabs — the runner
channel's admin view MOVED here off Daily Ops; manager log paginates by
7 day-groups. All draft machinery moved verbatim. **/my-day → redirect
stub** to `/` (the /clients precedent). **CRM:** page height reclaims the
52px the retired top nav still subtracted; Log Activity composer moved
above static Notes.

**Sep 7 additions (same branch, before merge):**

- **Billing stage colours (Eli ruling):** In progress + Not started = GREY
  (dormant, not signals); **Needs review = AMBER** (work in front of you);
  **Needs approval = BLUE** (waiting on an owner); Awaiting PO light blue,
  Approved/Paid green, Balance due / Not approved hot. `STAGE_STYLE` +
  the dashboard money tiles match — they must never diverge again.
- **THE FULL COD SWEEP:** the staged layout is universal (`staged = true`) —
  COD rows wear stage badges via `billingStage`'s new COD ladder branch
  (incl. new StageKey `'balance'`), the lights and bin badges are retired,
  COD gets the Not started split (`deriveBucket` + tab), a Download button
  after approval (`nextAction`), and Add-a-PO from the ⋯ menu.
- **Pagination made stable (the "page 2 deals one WO at a time" bug):** the
  fetch ordered by `session_date` alone and sessions cluster on the same
  days, so Postgres returned equal-date rows in ARBITRARY order — and every
  action's realtime refetch could permute them, changing which row occupied
  slot 16. Fix: `workOrderId` as the final tiebreaker in `sortByColumn` AND
  every `sortBucket` branch, plus a secondary `.order('id')` on the fetch.
  **Watch-out: any new comparator over invoice rows must end on a total
  order** or page membership churns again.
- **Inquiry block goes uncontacted-BLUE** on the dashboard (red reads as a
  problem; a lead is good news). A red pending-flags square was built
  alongside and ditched the same day (commit `efdc2fa` adds it, the merge
  commit removes it) — don't resurrect it from the diff.

**WATCH-OUTS:**
1. The noir dashboard is theme-FIXED dark (`html.n-page` + `.n-home`
   scoped tokens) — light-theme users get a noir home page. Deliberate.
2. `html.n-page .c-frame` override exists because `.c-frame` paints
   `--c-bg` over the body — remove both together if ever refactored.
3. Fixed geometry is hardcoded px (row 1 = 356, row 2 = 196). Change them
   in ONE place (`globals.css` NOIR block) or masonry returns.
4. Daily Ops no longer hosts the runner-notes channel — its page channel
   still subscribes to `runner_note_posts` for the sweep cards; don't
   "clean up" that subscription.

**Files:** `app/(main)/page.tsx`, `lib/home.ts`,
`app/(main)/shift-notes/page.tsx`, `app/(main)/my-day/page.tsx`,
`app/(main)/daily-ops/page.tsx`, `app/(main)/crm/page.tsx`,
`components/layout/Rail.tsx`, `styles/globals.css`, ~20 design-ref mocks.

---

## v1.23.1 — Weekends off, COD-only money, and the masonry bugs — Sep 6, 2026

**No migrations.** Shipped straight to main between releases.

**ROLE_WORKDAYS (`lib/myday.ts`):** daily duties are due only on days the
role is IN — manager AND billing = Mon–Fri. Weekends never go red on the
grid or in Flo; Monday covers Sat/Sun because every backlog scan walks due
days only. **DAILY cadence only** — weekly/monthly judge off due_days
exactly as before (a sticky monthly landing on a weekend must still
escalate). **WATCH-OUT:** if a role's schedule changes, edit ROLE_WORKDAYS —
don't touch the duty seeds.

**Flo's money went COD-only at the source:** `fetchBalancesQueue` filters
`payment_status='COD'` (same predicate as lib/billing) — label balances are
mid-pipeline, not "outstanding". Every consumer (briefing line, dashboard
stat, My Day queue) inherited the fix.

**Two masonry bugs, one disease:** bare `fr` grid tracks let a long nowrap
flag note's min-content blow its track — page-wide first (Today's Sessions
shoved off-screen), then the staff-grid/flags sub-grid (flags row painted
over the calendar). Both pinned with `minmax(0,…)`. **WATCH-OUT:** any new
dashboard grid track must be `minmax(0, Xfr)` — never bare `Xfr`.

**Files:** `lib/myday.ts`, `app/(main)/page.tsx` (pre-rebuild).

---

## v1.23.0 — The activity log gets a pen: typed notes with a stamp — Sep 5, 2026

**Migration `20260905130000_lead_activity_notes_realtime.sql`** (run by Eli
same day): adds `lead_activity` to the `supabase_realtime` publication +
`REPLICA IDENTITY FULL` (idempotent), and carries a verify SELECT for any
CHECK constraint on `type` — none found, `'note'` inserts cleanly.

**Log Activity composer on the CRM lead panel.** Staff were writing
conversation and rate updates into the static Notes blob — undated,
uninitialed — because the Contact button was the only way into the activity
log. New band under Notes: type, press Log (or Cmd/Ctrl+Enter) → inserts a
`lead_activity` row with `type:'note'`, text stored `XX - your note` (same
shape as touch entries), initials auto-resolved from `useUserProfile`. A live
preview of the stamp shows beside the button. Entries render interleaved with
touches in the Activity fold, newest first; typed notes get the full-strength
ink dot (`var(--c-fg)`) — the keyword colouring in `activityColor()` is for
machine-built touch text and would mis-colour a free-text note that mentions
"call".

**The Activity fold defaults OPEN** (controlled `activityOpen` state, same
pattern as Tags) — a collapsed fold hiding the log was half of why staff
bypassed it. **The static Notes band is untouched**: it stays the standing
booking notes (who the person is / what they need); dated happenings go in
Log Activity.

**Realtime:** new per-lead channel `crm-lead-activity-[id]` on
`lead_activity` bumps `activityVersion` → the fold refetches; own writes bump
it directly so the entry appears even before the publication event lands.

**WATCH-OUTS:**
1. **The CRM's main `lead_activity` fetch filters `.eq('type','touch')` — keep
   it that way.** `'note'` rows must never feed the touch/cooldown machinery
   (`latestTouch`, Needs Contact); logging a note is deliberately NOT a touch.
2. `lead_activity` was created outside the repo's migration history — the
   Sep 5 migration is the first repo file to touch it. If the table is ever
   rebuilt from repo SQL alone, it won't exist; its DDL lives only in the
   live DB.
3. Initials are parsed from the leading `XX - ` of the note text (same
   convention as touches) — don't change the stored shape without checking
   `activityColor()` and any future initials parsing.

**Files:** `app/(main)/crm/page.tsx`,
`supabase/migrations/20260905130000_lead_activity_notes_realtime.sql`.
(`55cfe3b` / `78ae389`)

---

## v1.22.0 — Billing badges, the minimal button ladder, and the late PO — Sep 3, 2026

**No migrations.** One session, all display/derivation side plus two silent-bug
fixes. The mock is `docs/design-refs/billing-badges-po-simple.html`, whose
header comment records the rulings verbatim.

**The stage badge replaces the three lights (billing only).** `billingStage()`
in `lib/billing.ts` — the COD bin badge, promoted to the billing rows: In
progress (COD's exact blue) → Needs review → Needs invoice → Needs approval
(amber = waiting on someone in-house) → Awaiting PO (lighter blue `#b9d5f1`,
waiting on the label) → Approved (green — Eli's call; the Paid tab is rarely
open so the two greens never sit together) → Sent → Paid, plus hot **Not
approved** for a standing rejection and grey Closed. The ladder is strictly
linear, so one word carries the whole position. COD's lights and bins are
untouched; in search, billing hits wear their stage and COD hits wear their
bin in the same leading column (`.c-bstaged` grid).

**The button column stops narrating.** A billing row's button is only ever a
real act: **Add PO → Download → Mark sent → Mark paid** (+ Reopen in Closed).
Gone from the rows: *Approve* (owners approve from the strip or the package
window — `nextAction` still returns it, because `approvalQueue` membership IS
that predicate; the Row merely hides the label), *Attach invoice* (the flag
cell's "Drop invoice here · or click" opens the picker), and *Send for
approval* (see the drop-to-requeue below). The greyed Download on PO-blocked
rows is gone too — `nextAction` returns **Add PO** there, so nothing on a
billing row ever renders disabled. Buttons are never green (colour belongs to
status; a button is a verb) — the package window's Approve lost its green fill
to match.

**Add PO — the late-PO flow (reverses Aug 11's "PO is edited on the WO only"
for the post-approval case).** An approved package waiting on its PO gets an
inline strip under the row (`.c-bpostrip` — a fold, not a modal): PO number
(same `work_orders.po_number` field the WO writes), optionally the re-issued
invoice PDF (labels usually re-date it to the PO date; the date lives in the
PDF), then Save & download → the row's button is Mark sent. **No re-approval —
the money never moved, and the money is the only thing an owner signed.** The
PO write and the strip both log `wo_activity` lines. "No PO required" moved
into the row's ⋯. A PO arriving after SENDING is deliberately not built —
pending Eli's confirmation it ever happens.

**Drop-to-requeue (softens Sep 1's "explicit press" ruling).** Dropping a
corrected invoice on a Not-approved row clears the rejection and returns it to
the owner's queue, logged as `resubmitted`. A drop is not a save side-effect —
it is aimed at the invoice, and a real fix always ends in a corrected invoice.
`resubmitForApproval` still exists but nothing renders it.

**Silent bug #1 — replacement attach no longer re-baselines an approved
total.** `uploadInvoiceDoc` snapshots `invoice_total` on the FIRST attach only
(`!row.hasInvoiceDoc`). It used to re-snapshot on every attach, so edit-a-rate
→ drift demotes 3→2 → drop a new PDF → drift vanished and the row read
Approved with no owner. Now a pure PDF swap keeps the approval (no money
moved) and a post-edit swap stays demoted; `approveInvoice`'s re-snapshot is
the one place the baseline moves.

**Silent bug #2 — the as-sent artifact is frozen.** `/api/wo-package` used to
rebuild and re-store on every call; pulling a sent package a month later
replaced the record of what the client received. Once `invoice_sent_at` is
set the route serves the STORED bytes and writes nothing (fallback: rebuild
without storing if the stored copy is unreadable). Pull it back — which clears
`invoice_sent_at` — is the deliberate act that reopens the archive.

**Not started is a tab (half-reverses Aug 19's "ditch the upcoming bin").**
Future sessions were clogging the date-sorted In progress list. New billing
bucket `notstarted` — ONLY sessions whose first day is in the future, so
today's work stays In progress (which is what the Aug 19 complaint was
actually about). Soonest first; excluded from `pipelineCount` (the heading
number tracks work, not the booking calendar); In progress is still the
landing tab. In practice these rows are all step 0 (Eli: nothing is invoiced
or approved before the session).

**Sort + day dividers.** Billing headers sort on click (desc → asc → back to
the date default; Status/WO/Client/Balance/Age; "Next" deliberately not —
it derives from the step). Day dividers (`.c-bday`, session-date groups)
render only under date order — over money-ordered rows a date heading lies.
Awaiting payment defaults to Age (the chase order, kept); Not started to
soonest-first. **Page size unified at 15** (was 10/20).

**WATCH-OUT #1 — `nextAction` still says 'Approve'; the Row hides it.**
`approvalQueue`, the Rail badge, the banner, the strip and the "Waiting on
approval" stat (now literally `nextAction(r) === 'Approve'` — the old
`step===2 && bucket==='progress'` copy would have missed a parked row) all
read that one predicate. Do not "clean up" nextAction to return null at step
2, and do not re-add an Approve button to billing rows without removing the
hide in `Row` (`hideLabel`).

**WATCH-OUT #2 — `invoice_total` moves in exactly two places now:** the first
attach and `approveInvoice`. A third writer reopens silent-bug #1. If a
replacement PDF shows a drift ⚠ at step 2 that the new PDF already fixed,
that is by design — approving re-baselines.

**WATCH-OUT #3 — the route's store is gated on `!invoice_sent_at`.** Any new
caller of `/api/wo-package` gets the frozen artifact for sent rows
automatically. A genuine re-send feature must go through a deliberate design
(new column or activity entry for the re-send date, aging keeps the original)
— not by removing the gate.

**WATCH-OUT #4 — `notstarted` is billing-only and derived.** COD never gets
it (`deriveBucket`'s COD branch returns first). The rejected-row check in
`nextAction` includes it; anything else that special-cases `bucket ===
'progress'` on the billing side should ask whether it means notstarted too.

**WATCH-OUT #5 — the staged grid has no lights column.** `.c-bstaged` (billing
pipeline, or any search) is a different template from `.c-bmulti` (COD
latches). A COD search hit renders its bin badge and NO lights; that is
deliberate — one grid per panel.

**Files:** `lib/billing.ts`, `app/(main)/billing/page.tsx`,
`app/api/wo-package/route.ts`, `styles/globals.css`,
`docs/design-refs/billing-badges-po-simple.html` (new mock).

---

## v1.21.0 — Tenants, the Mustard exception, and two stale-page bugs — Sep 2–3, 2026

**One migration, hand-run.** A new billing section, a designated exception
tenant, and a sweep of Admin → Errors.

**Billing — the Tenants section** (mocks `tenants-tab-options.html` option A,
`mustard-shared-runner-options.html` option A). Third word in the hub's
heading beside Billing and COD, its own branch like Financials. A rent board:
month picker, four figures, one row per tenant room grouped by venue with
empty rooms dashed. Per row the ladder is **Mark sent → Mark paid → In QB**,
each a stored stamp with its date and a ↩ that clears the last one; unpaid
past the 5th goes hot. **The roster and rents live in `lib/tenants.ts`**, not a
table (the `lib/nadines.ts` precedent — deal terms change by commit).

**Billing — the Mustard shared-runner sheet.** Mustard (ERS·B lockout) is
billed runner hours as incidentals, at HALF for any hour a billed ERS·A
session was also running. Fully derived: his runner hours are studio-time rows
on his lockout WO, ERS·A's are rows on billed work orders (filtered through
the same `bookingShouldHaveWorkOrder` gate the pipeline uses), and
`fetchSharedRunnerMonth` intersects them per day — merged intervals, so a
double-booked day can't double-halve an hour. Output is **hours only** (Eli):
solo + shared → billable (solo + shared ÷ 2). Days where ERS·A ran with no
runner hours typed render dashed, never as zero.

**Work orders — lockouts are the designated exception.** `woNeedsTimes()`
exempts `status='lockout'` from the missing-times rule entirely (the runner
types Mustard's times live; admin creates and reviews only). The runner hub
now selects `['confirmed','lockout']` so a lockout card reaches the phone at
all — **only there**; daily ops, checklists and admin queues still exclude
lockouts by status. The monthly modal's **Staff** choice (No staff / Assistant)
is now its own control instead of `eng_visible: !monthlyNA`.

**Work orders — confirming requires times.** Admin cannot save a work order
whose session status is Confirmed while any dated studio day is missing From
or To (`confirmStartProblem`); the offending days are named and their rows
highlighted. Tentative saves freely; lockouts exempt. The runner's warning
banner now only flags days that have HAPPENED (`findMissingTimes(rows, asOf)`),
and every banner caps its detail at four rows + "+ N more".

**My Day — the "it cleared my checkboxes" fix.** `fetchDuties`/`fetchEntries`
return **null** on failure instead of `[]`, and the page keeps its current
state on null: one flaky read used to repaint every ticked duty unchecked while
the database was fine. Separately, duty ticks moved to `opsToday()` — the Sep 1
calendar-day carve-out is superseded per the no-12a law.

**Runner — mics stale-page fix.** A draft holding only typed initials no longer
pins the page `dirty` (which silenced both the realtime channel and the
reload-on-return), and reload-on-return is no longer dirty-gated: `load()`
overlays the draft on the server rows, so the merge protects in-progress taps.

**Runner — home rebuilt.** No remembered studio (the key is actively removed);
the app always lands on the picker. Punch / App guide / Runners manual / Report
a bug moved from the studio hub to the landing (none belong to a studio), and
notes there sit behind explicit studio tabs with no default. Petty cash gained
**"Counted — no change"** (same save path) and `opsToday()`. The **mic
inventory tile is greyed with "Coming soon"** for a one-week hold —
`MICS_COMING_SOON` in `app/runner/[studio]/page.tsx`, delete it to ship.

**Error sweep** (from Admin → Errors). `/api/wo-package` wraps the build and
returns NAMED failures instead of an anonymous 500; `woPdf` strips characters
the standard fonts can't encode (one emoji killed a whole package) and throws a
named error for an unreadable invoice attachment rather than silently building
a package missing its bill. `lib/financials.priorBucket` clamps the day when
shifting a year back — a leap-day window edge produced `2023-02-29`.

**Also:** per-expense receipt buttons become the receipt thumbnail; the WO
session-notes popover is opaque (it was using a translucent tint as its own
background); the runner day sheet is sized in `dvh` so its footer clears the
home indicator; the WO status bar fits all seven pills on one line via a
full-width `c-seg-status` housing.

**Migration (hand-run, verified):** `20260902120000_tenant_rent_months.sql` —
plus one hand-run data op (Sam Jurequi `runner` → `asst_manager`, so his login
lands on the dashboard).

**WATCH-OUT #1 — the tenant roster is CODE.** `TENANT_ROOMS` and
`SHARED_RUNNER` in `lib/tenants.ts`. A rent change or a new tenant is a commit,
not a form. `room_id` values are the `tenant_rent_months` key — **never rename
one** once stamps exist or that room's history is orphaned.

**WATCH-OUT #2 — `TenantsView` opens a `studio_time_rows` channel.** That is
only safe because the tenants branch returns early and unmounts
`WorkOrderPopup` (which opens its own filtered one). Mounting `TenantsView`
anywhere it can share a page with the popup breaks the one-channel-per-table
rule — one of the two has to go.

**WATCH-OUT #3 — lockout exemptions all key on ONE fact.** `status ===
'lockout'`, via `woNeedsTimes`. Don't add a second flag for "no times needed";
extend that predicate. And the runner hub's `['confirmed','lockout']` select is
deliberately the ONLY operational surface that admits lockouts.

**WATCH-OUT #4 — an empty array is an answer, a failed fetch is not.** The My
Day loaders return null on error and callers keep their state. Any new loader
whose result replaces rendered state should do the same; returning `[]` for a
failure is how a screen silently claims work was lost.

**WATCH-OUT #5 — the WO status bar fits SEVEN pills.** An eighth status breaks
it. The fix then is a shorter label (OPEN HRS is already the short form), never
re-adding horizontal scroll — the Aug 26 scroll is what hid Lockout.

**KNOWN, NOT YET FIXED (found while scoping the PO work):**
`uploadInvoiceDoc` re-snapshots `invoice_total` on every attach, so a
replacement PDF after a money edit silently re-baselines an approved figure;
and re-downloading a SENT package overwrites the as-sent artifact because
`/api/wo-package` stores its bytes on every call. Both are scoped in
`docs/design-refs/PROMPT-billing-po-and-list.md`.

**Files:** `lib/tenants.ts` (new), `components/billing/TenantsView.tsx` (new),
`lib/woValidation.ts`, `lib/myday.ts`, `lib/financials.ts`, `lib/woPdf.ts`,
`app/api/wo-package/route.ts`, `app/(main)/billing/page.tsx`,
`app/(main)/my-day/page.tsx`, `components/calendar/WorkOrderPopup.tsx`,
`app/runner/page.tsx`, `app/runner/[studio]/page.tsx`,
`app/runner/[studio]/mics/page.tsx`,
`app/runner/[studio]/petty-cash/page.tsx`, `styles/globals.css`,
`docs/TV-DISPLAY-BRIEF.md`, `wordpress/prsflow-display-proxy.php` (new),
four mocks + one prompt in `docs/design-refs/`, + the migration.

---

## v1.20.0 — WO history, the approvals queue, the runner notes channel, actual vs billed — Sep 1, 2026

**One long session, six features, five migrations.** All hand-run and verified
in production the same day.

**Billing — the approvals queue (mock `billing-approval-notify-options.html`,
options A+B+D).** One derivation — `approvalQueue()` in `lib/billing.ts` —
feeds three surfaces: a teal count badge on the Rail's Billing item (owners
only, `c-rail-badge.c-ok`), an owner banner on the dashboard (count + summed
total, hidden at zero, real identity not viewAs), and an owners-only sweep
strip pinned above the hub's lists with inline Approve per row (drift ⚠ with
invoiced-vs-now in the tooltip; PO chip informational — it blocks sending, not
approval). Realtime consolidated into `hooks/useWoInvoicesVersion.ts` (the
`useClientsVersion` pattern, on `work_orders` + `payment_rows`); the billing
page's own `billing-hub` channel was retired onto it.

**Billing — COD gains the owner's approval** (restores the Aug 11 words: COD is
"checked for accuracy, APPROVED, done"). Third light; `deriveStep` COD branch
returns 3 on `state='approved'` + doc; `nextAction` offers Approve on
paid+reviewed COD rows (Paid bucket, step 2); the approval stamp is the ONE
stored state a COD work order carries — buckets stay computed. `approvalQueue`
now derives membership from `nextAction(r) === 'Approve'`, so badge/banner/
strip/row can never disagree, and the strip shows on both pipelines (COD chip).

**WO history (mock `wo-history-options.html`, options A+C).** Append-only
`wo_activity`: one entry per save (who · when · what, from → to) computed by TS
diffs at the save choke points (`lib/woActivity.ts` — the popup already held
row baselines for Cancel-revert; `woSnapRef` added the WO-fields twin), plus
the CREATION SNAPSHOT as entry zero via `createWorkOrderForBooking` (fresh
creates only — the RPC's `created` flag gates it). The ladder in house
convention: runner SUBMITS the day, admin REVIEWS it (the per-row lock —
`handleToggleLock`, whose write was silent and is now dbResult-checked), owner
APPROVES the invoice (`approveInvoice` logs with the amount signed off).
Viewer: `WoHistoryModal` — ⟲ History in the WO letterhead, sentence feed,
Original card pinned last, "Compare to now" flips it into Original ⇄ Now with
changed lines tinted. `after_invoice` marks changes made after the invoice was
attached (billing's drift, surfaced in the feed).

**The midnight pass** (Eli: "there should be no constraints or logic based on
12a — that does not apply to our 24/7 business"). `handleRunnerSubmit`, the
Submit-today footer and the WO expense-date prefill moved `getLocalToday()` →
`opsToday()` — the submit was the Aug 28 rule's one miss in the popup: at 12:01
AM it matched no rows and silently marked nothing. Manager note posts
(`myday_note_posts`) now stamp the OPERATIONAL day, so a closer's 1 AM post
files under the night it describes instead of jumping to the top of the new
day (backfill SQL re-filed old posts; that table's `date` is a real `date`
column, not text). `opsDayOf(iso)` added to `lib/time.ts` — shiftLogDate for a
moment that isn't now, used to file day-less records at READ time.

**Daily Ops attribution.** `flags.created_by_name` stamped at all three flag
sources (checklist NA = the typed initials, re-stamped on resubmit; WO flag +
manual flag = profile name) and shown in the queue sub-line. The sweep card
split **Opener / Closer** (opener: opening checklist · petty cash · stock;
closer: closing checklist · petty cash · mic inventory — petty cash is ONE
duty shown under both), each shift's header carrying its person from that
shift's own submissions.

**Runner notes channel (mock `runner-notes-options.html`, option A).**
`runner_note_posts` — day-less by design, pure submit order, newest first —
replaces the v4 autosaving shift doc as the WRITE surface. Inline on the studio
hub (`components/runner/RunnerNotesChannel.tsx`): composer above the feed
(RichNote, role chips that persist between sends, every keystroke mirrored
synchronously to `lib/draft`, cleared only on confirmed Send), photos
upload-on-pick into `checklist-photos/runner-notes/` (paths drafted, so photos
survive navigation; thumbnails + lightbox; photo-only posts allowed), own
posts editable, display-only date dividers. The Shift notes tile + page are
GONE (`/runner/[studio]/shift-notes` is a redirect stub — two write surfaces
would diverge); non-empty shift docs were poured in as history by the
migration's one-time backfill. Admin view: the same component on Daily Ops
with studio tabs (office posts wear an Office chip), `subscribe={false}` +
`reloadKey` riding the page's own channel per the duplicate-channels rule. The
sweep files posts under nights via `opsDayOf` at read time.

**WO actual vs billed times (mock `wo-actual-times-options.html`, option B —
typed, no punch buttons).** `studio_time_rows.actual_from_time/actual_to_time`:
dashed Arrived/Left wells in the day sheet under each room's times ("Client
actually here · billed stays as booked"), a quiet times-only line on the day
card (no percentage — Eli), history-logged as "Arrived (actual)"/"Left
(actual)". Read by NO money math and never drawn on the client PDF (`woPdf`
draws only named fields — verified zero references). Utilization is a later
one-query report.

**Access + roster.** The `invoices` bucket policies widened to include
`asst_manager` (read/insert/update; DELETE stays owner-only, approval stays
owners-only via the trigger) — fixes "new row violates row-level security" on
invoice attach for assistant managers. **Sam Jurequi replaced Quinn** as Asst
Mgr pair primary (`lib/tasks.ts` names/primaryName → 'Sam'; display_name must
be exactly `Sam`); Quinn's open tasks reassigned to Sam's id, her PIN deleted,
login unlinked, profile soft-deleted.

**Also:** the day sheet's STUDIO header is the same venue+room select the list
view has (card-view parity — the Aug 20 ✎-date precedent).

**Migrations (all hand-run, all verified):** `20260901120000_wo_activity.sql`,
`20260901130000_flags_created_by_name.sql`,
`20260901140000_runner_note_posts.sql` (incl. `photo_urls` + the shift-docs
backfill), `20260901150000_st_actual_times.sql`,
`20260901160000_invoices_asst_manager.sql` — plus two hand-run data ops (the
notes ops-day backfill; the Sam/Quinn swap).

**WATCH-OUT #1 — `approvalQueue` membership IS `nextAction(r) === 'Approve'`.**
Never re-implement the predicate; a badge that says 3 over a strip that shows 4
is worse than no badge. COD approval writes `invoice_state='approved'` — the
one stored state on COD; its buckets still never read state.

**WATCH-OUT #2 — `wo_activity` is append-only BY POLICY ABSENCE** (no
UPDATE/DELETE policies). TS diffs at the save choke points are the logging
mechanism — a new write path that bypasses the popup/create/submit/lock/approve
sites writes no history; add the `logWoActivity` call where the write lives,
never a second diff engine, never a DB trigger.

**WATCH-OUT #3 — `opsDayOf` shares the 8:50 boundary.** If it ever moves:
`shiftLogDate`, `opsDayOf`, and the `shift_note_docs` / `shift_log_entries`
RLS policies move together.

**WATCH-OUT #4 — the channel is the ONLY runner-notes write surface.**
`/runner/[studio]/shift-notes` must stay a redirect — reviving the old editor
writes into `shift_note_docs`, which nothing reads anymore. The backfill runs
once, into an empty table only.

**WATCH-OUT #5 — actual times must stay out of money and off the PDF.** They
are internal-only by ruling; `woPdf` can't leak them because it draws only
named fields — which also means any future "print actuals for staff" feature is
a deliberate add, not a default.

**WATCH-OUT #6 — `lib/tasks.ts` matches display_name EXACTLY** (case-
insensitive). Sam's row must read `Sam`, not `Sam Jurequi`, or the Asst Mgr
tab and assign option silently resolve to nothing.

**WATCH-OUT #7 — one `runner_note_posts` channel per page.** The hub lets
`RunnerNotesChannel` subscribe itself; Daily Ops passes `subscribe={false}` and
bumps `reloadKey` from its own page channel. Mounting the component elsewhere
means choosing one of those two modes.

**Files:** `lib/billing.ts`, `lib/woActivity.ts` (new), `lib/createWorkOrder.ts`,
`lib/dailyOps.ts`, `lib/tasks.ts`, `lib/time.ts`,
`hooks/useWoInvoicesVersion.ts` (new), `components/runner/RunnerNotesChannel.tsx`
(new), `components/calendar/WoHistoryModal.tsx` (new),
`components/calendar/WorkOrderPopup.tsx`, `components/layout/Rail.tsx`,
`app/(main)/billing/page.tsx`, `app/(main)/page.tsx`, `app/(main)/my-day/page.tsx`,
`app/(main)/daily-ops/page.tsx`, `app/runner/[studio]/page.tsx`,
`app/runner/[studio]/shift-notes/page.tsx` (now a redirect stub),
`app/runner/[studio]/checklist/[type]/page.tsx`, `styles/globals.css`,
`CLAUDE.md`, four mocks in `docs/design-refs/`, + the five migrations.

---

## v1.19.1 — Notes that survive, Billing Ops, the phone calendar, stock by location — Aug 31, 2026

**Billing.** **The PO now blocks SENDING, not approving** — reversing the
Aug 11 ruling. Owner approval asserts the work order is complete and the
invoice correct; a label's PO takes weeks and shouldn't hold an internal
sign-off. `awaitingPo` is unchanged (derived from step 2, chip still shows);
only the hub's `blocked` moved to Download/Mark sent. Approve stays owners-only
via the `enforce_invoice_approver` trigger.

**My Day.** `myday_note_drafts` — the composer autosaves, **one row per author**
(not per date), private to the author, `editing_post_id` persisted so a resumed
edit updates rather than duplicating; cleared on submit. 800ms debounce plus a
flush on unmount / `visibilitychange` / `pagehide`. `dbResult` gained
`{ silent }`. **"Billing Ops"** replaces the person's name on the billing card
(Aaron left; it is an unowned role until a rehire), and the **manager gets the
card switch** on `/my-day` — Fernando · Billing Ops. Dashboard untouched.

**Daily ops.** Pages forward to **Today**: unsubmitted duties read `not yet`
(neutral) instead of `never submitted` (red), and their absence rows stay out
of the queue while the day is still running. **Track is dormant**
(`DORMANT_STUDIOS`) — greyed, no absence rows, all logic intact.

**Runner.** Bug/idea submission card on the studio hub → `app_feedback` with
`source='runner'` (+ `studio`, `photo_url`), read in **DEV → Runner**; the
office board is now scoped to `source='office'`. Stock: qty opens the **decimal**
pad, each row shows the **last prior day's count** with its date, and the list
groups by **location** by default with a Type toggle (persisted per device).

**Calendar on mobile.** Day view: teal occupied bar removed (both breakpoints),
**pinned** month picker with dots on days that have sessions. Grid: rows 79 →
**26px** (option A of `docs/design-refs/calendar-grid-mobile-options.html`) so
all 11 rooms fit one screen; chips carry the artist name only; a tap opens a
**read-only synopsis card** with Expand into the work order.

**Fixes.** `marginLeft: -12` on the calendar page is now desktop-only (it was
cancelling the left page gutter on phones — the "nothing is centred" bug).
RichNote draws its own bullet (WebKit wasn't painting native markers in
`contentEditable`) and the B / • buttons have a real on/off state. Dashboard
duty rows: the backlog scope is quiet inline text, not the alarm-red
`c-myday-due` pill that crushed the title to one word per line; the label reads
"covering 5 days (since Thu 8/27)" instead of naming four days for a count of
five.

**Migrations (all hand-run):** `20260831120000_myday_note_drafts.sql`,
`20260831130000_app_feedback_runner.sql`,
`20260831140000_stock_locations.sql` (134 Paramount rows placed BY ID across
eight locations).

**WATCH-OUT #1 — never commit from the sandbox, and never against a copied
index.** Working around the undeletable `.git/index.lock` with
`GIT_INDEX_FILE=<copy of .git/index>` publishes that stale index as the whole
tree: a commit about duty rows silently deleted the entire v1.19.0 docs pass and
reached `main`. Eli's own `git add <file> && git commit` then re-reverted them,
because commit publishes the index, not the named files. Recovery:
`git read-tree HEAD` + `git add -A` into a FRESH temp index. See
`docs/working-conventions.md` §1 and §3b — and note the copy of that doc in the
chat's attached project knowledge is an OLDER FILE describing the retired
Claude Code era; read the repo's.

**WATCH-OUT #2 — a `myday_note_drafts` row is per AUTHOR, not per date.** Date
keying would strand an unsubmitted note at midnight, which is the bug this
table exists to prevent. On submit, **cancel the debounce before deleting the
row** or the pending timer resurrects the posted text.

**WATCH-OUT #3 — `dbResult(..., { silent: true })` suppresses the TOAST ONLY.**
app_errors and the false return are unchanged, and the caller MUST show the
failure in its own UI.

**WATCH-OUT #4 — the runner card lives on `/runner/[studio]`, not `/runner`.**
The picker bounces straight to the last-used studio, so the hub is the landing
page — and it supplies the studio for free.

**WATCH-OUT #5 — mobile grid chips carry NO `minHeight`.** At `MOBILE_ROW_H`
26 a 44px floor makes every chip taller than its lane slot, which is the Aug 26
overspill bug (stacked sessions painting over each other).

**WATCH-OUT #6 — check for desktop-only offsets before chasing a phone layout.**
Two plausible fixes (an overflow guard, removing a gutter) both missed; the
cause was one unconditional `marginLeft: -12`.

**Files:** `lib/billing.ts`, `app/(main)/billing/page.tsx`, `lib/myday.ts`,
`lib/db.ts`, `lib/dailyOps.ts`, `app/(main)/my-day/page.tsx`,
`app/(main)/daily-ops/page.tsx`, `app/(main)/page.tsx`,
`app/(main)/calendar/page.tsx`, `app/(main)/feedback/page.tsx`,
`app/runner/[studio]/page.tsx`, `app/runner/[studio]/stock/page.tsx`,
`components/shared/RichNote.tsx`, `components/dev/RunnerSubmissionsSection.tsx`,
`styles/globals.css`, `docs/working-conventions.md`,
`docs/design-refs/calendar-grid-mobile-options.html`, + the three migrations.

---

## v1.19.0 — The 2026 import, monthly lockouts, the 8:50 operational day, notes that survive — Aug 26–31, 2026

**Six days, four unlogged sessions, written up Aug 31.** The mic Sheet from
v1.18.0 **is merged to `main`** — that entry's "branch `mic-sheet` pending"
caveat no longer applies.

**Calendar history import.** `scripts/importCalendar2026.mjs` rebuilds the year
from the WordPress export. It **snapshots then DELETES all `bookings` rows**
before inserting (approved — everything there was test data).
`bookings.imported_at`: NULL = born in PRSFlo, non-NULL = imported.

**Money.**
- `'lockout'` `BookingStatus` — rent-only monthlies. Occupied and payable,
  nothing daily. Gets a WO (rent is invoiced), reads booked-green.
- **Monthly split**: a flat monthly ($19.5k/$29.5k) allocated across dated
  studio rows by largest-remainder, summing to the cent. Rows then behave as
  ordinary day-rate rows. OT typed per deal.
- **`DAY_HOUR_RATIO = 10`** (`lib/woTotals.ts`) — day rate is always 10×
  hourly; day-row OT = day ÷ 10. Twin-field sync on edit and batch.
- **3% card surcharge** on COD WOs (`payment_rows.fee_amount`): `amount` is
  what hit the card, `fee_amount` the slice inside it, derived via
  `cardFeeOfCharged`. Added to the grand total, so a card payment moves the
  balance by exactly its base. WO shows "If paying by card (incl. 3%)".

**Notes.**
- **Shift notes v4** → `shift_note_docs`: one large autosaving field per runner
  per shift, opener/floater/closer chips, ~1s debounce + flush on close + draft
  net, 8:50 seal kept. Replaces the never-adopted `shift_log_entries`.
- **`components/shared/RichNote.tsx`** — the app's only rich-text surface: bold,
  bullets, tab indent. contentEditable + `execCommand`, no dependency.
  Whitelist `sanitizeNote()` at edit-sync AND display; paste forced to plain
  text; legacy plain-text notes render unchanged, **no data migration**.
- **`runner_section_notes`** — one shared general-notes box per (studio,
  operational day, section: stock|office|mics), surfaced in Daily Ops.
- **`myday_note_drafts`** — the manager composer autosaves, **one row per
  author** (not per date), private to the author, cleared on submit;
  `editing_post_id` persisted so a resumed edit updates rather than duplicates.
  800ms debounce + flush on unmount/`visibilitychange`/`pagehide`.

**The operational day.** `opsToday()` (= `shiftLogDate()`, 8:50 AM LA) is the
day key for every runner surface: sessions and WOs survive midnight, checklists
file under the night, the Wednesday office gate holds. **Punches deliberately
stay on the calendar day** (payroll counts midnights).

**Runner test pass (ARS).** Soundstar → Ameraycan; TEST MIC deactivated; bagel
flavor order in the par text; **Dairy & Creamers → Fridge** (butter, cream
cheese, cookie dough, ice moved in — the runner walks to one fridge); mic
check-in test data wiped; Odds typed quantities; Genelec qty via `mics.has_qty`;
`RunnerGuard` defers expiry while typing (the mid-stock logout); ARS + ERS
office stock lists seeded.

**Also.** Registration "Create profile" now actually writes
`clients.profile_confirmed_at` (badge cleared optimistically and returned on
refetch); `leasing` lead status (orchid, aliased to `--c-st-tech`, excluded
from needs-contact predicates); iPhone dashboard/calendar pass; WO popup crash
(`wo` dereferenced above its null guard in the card-fee block); calendar mobile
room-row height uses MAX `numLanes`; `dbResult` gained `{ silent }`.

**Migrations (all hand-run):** `20260826120000_ars_ers_stock.sql`,
`20260826130000_ars_ers_office_stock.sql`, `20260826140000_shift_note_docs.sql`,
`20260826150000_bookings_imported_at.sql`,
`20260826160000_payment_rows_fee_amount.sql`,
`20260828120000_ars_runner_feedback.sql`,
`20260828130000_runner_section_notes.sql`,
`20260831120000_myday_note_drafts.sql` (run Aug 31 — verified `to_regclass`
non-null; the first `select` came back NULL because the file hadn't been run
yet, which is the normal failure and not a code fault).

**WATCH-OUT #1 — `imported_at` is provenance, not state.** Promotion of a
future-dated imported booking must NOT clear it. Past + imported = read-only
history everywhere (no WO, no invoice number, no daily ops, no runner hub);
today-or-later + imported = a legacy WO-less block the promotion path adopts.
This is enforced in the UI, not RLS, precisely because RLS can't allow
promotion and forbid editing at once. Imported rows are also excluded from My
Day's missing-WO alarm — that alarm means "a WO failed to create", and forty
years of history is not an anomaly.

**WATCH-OUT #2 — a lockout is excluded BY STATUS.** Every operational surface
selects `status='confirmed'`, so `'lockout'` never matches and needs no
exclusion flag anywhere. Don't add one. And don't add `'lockout'` to
`NON_SESSION_STATUSES` — unlike Tour/Tech/Open-Hours it *must* get a WO.

**WATCH-OUT #3 — `opsToday()` vs `getLocalToday()`.** Runner surfaces use
`opsToday()`; admin/calendar surfaces use `getLocalToday()`. Using the wrong
one is invisible in daylight and wrong for nine hours a night. If the 8:50
boundary moves, `shiftLogDate()` **and** the `shift_note_docs` /
`shift_log_entries` RLS policies move together — the interval is hard-coded in
the SQL.

**WATCH-OUT #4 — `DAY_HOUR_RATIO` takes no exceptions.** Special deals are
typed after converting. The moment the constant grows an exception list it
stops being a law. Monthly OT is the one deliberate opt-out (typed per deal,
never autofilled).

**WATCH-OUT #5 — `dbResult(label, error, { silent: true })` suppresses the
TOAST ONLY.** The `app_errors` report and the false return are unchanged, and
a silent caller MUST surface failure in its own UI (the composer lozenge does).
Silence in the interface is the defect class this helper exists to kill.

**WATCH-OUT #6 — cancel the debounce before deleting a draft.** On submit,
`myday_note_drafts` is deleted; if the pending autosave timer is still armed it
fires afterwards and resurrects the text that was just posted.

**Files:** `scripts/importCalendar2026.mjs`, `components/calendar/WorkOrderPopup.tsx`,
`lib/woTotals.ts`, `lib/woPdf.ts`, `lib/supabase.ts`, `lib/time.ts`, `lib/dailyOps.ts`,
`lib/myday.ts`, `lib/db.ts`, `lib/format.ts`, `lib/checklist-items.ts`,
`components/shared/RichNote.tsx`, `components/carved/index.tsx`,
`components/ui/StatusBadge.tsx`, `app/(main)/my-day/page.tsx`,
`app/(main)/calendar/page.tsx`, `app/(main)/page.tsx`, `app/(main)/daily-ops/page.tsx`,
`app/runner/[studio]/{page,stock,mics,shift-notes,checklist}`, `styles/globals.css`,
plus the eight migrations above.

---

## v1.18.0 — Runner feedback pass + the mic Sheet — Aug 25, 2026

**Everything from the runner's Aug 24 test pass, plus the mic inventory
rebuilt as Option A ("The Sheet") from
`docs/design-refs/mic-inventory-options.html`.** Two pushes: the feedback pass
went to `main`; **the mic Sheet is on branch `mic-sheet` pending Eli's iPad
check** — merge it before trusting this entry's mic notes in production.

**Feedback pass (main):**
- Stock data corrections (migration below): six items → Cleaning; the PRS-X
  check-daily list is now Chobani Sweet Cream Creamer (renamed from Vanilla,
  history kept) + Mini Half n Half + 1/2 Gallon 2% Milk (the two individual
  creamer-packet items lost the marker); French Vanilla K-Cups → Pike Place;
  bagels ordered Plain/Everything/Cinnamon (rows ≥68 shifted +2); the junk
  "C" item from the add-item bug deleted; `mics` AKG 300B → 3000B typo fixed.
- **Stock add-item bug fixed** — the name cell rendered an editable input only
  while `item === ''`, so the FIRST KEYSTROKE flipped it to a read-only span.
  Unsaved rows now keep the input until Save assigns an id, and get an × to
  discard (saved rows deliberately have no delete — office manages those).
- Checklist "Complete office run (Thursdays)" → **(Wednesdays)** (3
  occurrences in `lib/checklist-items.ts`), matching the office-stock day.
- **Initials auto-fill from the login profile** on the runner checklist and
  mics pages (shift-notes already did this) — runners have their own logins
  now. Guarded: never overwrites a loaded/draft value; the shared
  `runner@paramountrecording.com` account still types manually. Canonical
  `profileInitials()` added to `lib/format.ts` (older local copies in
  MicInventorySection/OpenItemsSection left as-is).
- **"?" hint tips were translucent — fixed by PORTALING the tip to `<body>`.**
  Root cause: CSS `opacity` dims an element's entire subtree including
  absolutely-positioned children, and hints often sit inside `.c-label`
  (opacity 0.45). No background value can fix inherited opacity.

**The mic Sheet (branch `mic-sheet`):** full rebuild of
`app/runner/[studio]/mics/page.tsx`. Per-studio tabs (home studio first —
PRS · ARS · ERS · TRK · Floating · Odds) with live progress counts; a
birdseye grid (`auto-fill minmax(150px,1fr)` — ~2 cols phone, 4+ iPad) where
**tap = HERE** and tapping a marked cell opens a fixed-position Room /
Missing / Clear popover; pinned search; missing-streak alert strip; a dim
**last-night reference** per cell (display only). Odds tab keeps qty
steppers. Data model, the four save/submit upserts, `lib/draft` persistence,
the dirty-guarded realtime channel and the footer are all unchanged — no
migration.

**Migrations:** `20260825120000_stock_runner_feedback.sql` (run by Eli,
Aug 25 — verified: the AKG rename shows in the live catalog).

**WATCH-OUT #1 — never define components inside a page component's body.**
The mic page's jump-to-top-on-every-tap bug was `MicRow`/`OddsRow`/
`SectionHeader` declared inside `MicsPage()`: every render created new
component types, so React unmounted and rebuilt the whole DOM subtree. The
rebuild renders inline JSX only. If a list resets scroll on tap, look for
this first.

**WATCH-OUT #2 — inherited opacity vs floating UI.** Any tooltip/popover
rendered inside a dimmed container is dimmed with it. `Hint` now portals;
the mic popover is `position: fixed` measured from the tapped cell. Don't
move either back inline.

**WATCH-OUT #3 — last-night refs are reference, never state.** The mic page
fetches a 4-day window (latest prior checkin per mic) plus a 21-day
`status='missing'` query for streaks — both under PostgREST's silent
1,000-row cap because ~270 checkin rows land per night. Widen the windows and
you WILL hit the cap. And never pre-fill tonight's status from them: eyes on
every mic every night is a business rule (pre-filling masks theft).

**WATCH-OUT #4 — the "Other studio mics" section is gone by design.** A stray
ARS mic seen at Paramount is marked from the ARS tab; the checkin still
writes under the CURRENT studio's key (`mic_checkins.studio`), so tabs are
navigation only and the admin's home-studio resolution is unaffected.

**WATCH-OUT #5 — design-ref options pages must be STATIC markup.** v1 of the
mic options page built its rows with JS and the file preview (no JS) showed
one mic. The rebuilt page's rows are generated into the HTML; the catalog
snapshot lives beside it (`mic-catalog-2026-08-25.json`, 272 items pulled
live Aug 25).

**Files:** `app/runner/[studio]/mics/page.tsx` (rebuilt),
`app/runner/[studio]/stock/page.tsx`, `app/runner/[studio]/checklist/[type]/page.tsx`,
`lib/checklist-items.ts`, `lib/format.ts`, `components/ui/Hint.tsx`,
`docs/design-refs/mic-inventory-options.html` + `mic-catalog-2026-08-25.json`,
`supabase/migrations/20260825120000_stock_runner_feedback.sql`.

---

## v1.17.0 — Stock v3, runner draft persistence, WO food-budget expenses, Complete↔Reopen — Aug 24, 2026

*(Written Aug 25 — the Aug 24 session ended without its wrap-up; reconstructed
from the commits and Eli's summary.)*

- **Stock page rebuilt (v3, Option C from
  `docs/design-refs/stock-density-options.html`):** landing with two big
  buttons — **PRS Stock / Office** (office greyed off-day, pulsing DUE TODAY
  badge + auto-expand on Wednesday; warn-don't-block); collapsible category
  groups; ONE-line rows (~40px); tap a name to expand notes + that item's
  past checks. **History lives in the new `stock_checks` table** (one row per
  item per date — the paper sheet's date columns); `stock_items` keeps
  mirroring CURRENT qty/low/notes because `lib/dailyOps` + `DailyOpsModal`
  read it. **qty is TEXT** — the sheet says "0.5", "IFAK", "✓"; the app must
  not be dumber than the clipboard it replaces. The real Paramount lists were
  seeded (98 nightly + 35 office; **placeholder rows wiped**), bagels split
  into three flavors, and the categories regrouped (one Food, one Water,
  plain Condiments).
- **`lib/draft.ts` — runner input never dies.** Stock, petty cash and mics
  mirror typed-but-unsaved input to localStorage and restore it on return;
  cleared ONLY on successful save. Checklist attention-notes flush on unmount
  instead of dying in the debounce window. **Keep this pattern on any runner
  surface** — a batch page without it wipes a runner's count on a mis-tap.
- **Food-budget expense report on the WO** (`wo_expenses` table): runners fill
  date/place/amount rows and photograph receipts from the Session Info card.
  **Writes are IMMEDIATE — never routed through the WO's batched save.**
  Receipts land in `checklist-photos/wo-receipts/`; the invoice PDF package
  gains a B&W expense page + captioned receipt pages. WO top reordered
  (status + type above client), two-bubble food row.
- **WO Complete flips to Reopen once completed** (confirm-guarded; restores
  OPEN and pulls the WO back out of needs_invoice — never a sent invoice).
  Reverses the Aug 11 Re-open removal after an accidental Complete had no
  in-app undo.
- **Red "Balance due" is COD-only** — the chip and totals line render plain
  for Billing sessions; red means collect at the desk.
- **WO client search "+ New client" row** creates + attaches a profile for
  unknown names (COD person / Billing label) — no more blank-WO dead end.
  The Add Client modal and the WO client card gained an Artist field for COD
  too (save path already carried artist).
- **Shift notes v3:** type, submit, done — no opener/closer toggle (the
  timestamp tells the story); posts live only in the chronological log,
  always editable by their author.
- Clients tab carved to match the lead tracker; Calendar's "+ New Booking"
  button removed (empty grid cells and Start Booking are the create paths).

**Migrations (all run by Eli, Aug 24):** `20260824120000_myday_note_entries`,
`20260824130000_myday_note_posts`, `20260824140000_stock_sections`,
`20260824150000_stock_checks`, `20260824160000_bagel_flavors`,
`20260824170000_stock_regroup`, `20260824180000_wo_expenses`.

**WATCH-OUT #1 — `stock_checks` vs `stock_items` is deliberate duplication.**
Checks are history; `stock_items.qty/low/notes` is the current-state mirror
that dailyOps surfaces read. Don't "normalize" it away.

**WATCH-OUT #2 — Paramount stock rows were WIPED and reseeded** by
`20260824140000` — quantities typed against the old placeholder list are
gone on purpose (they never matched the paper).

**WATCH-OUT #3 — stock qty (and `stock_checks.qty`) is TEXT.** Don't parse it
back to a number for display or comparisons; `parseInt` is only used for the
legacy `stock_items.qty` integer mirror.

**Files:** `app/runner/[studio]/stock/page.tsx` (rebuilt), `lib/draft.ts`
(new), `app/runner/[studio]/petty-cash/page.tsx`,
`app/runner/[studio]/mics/page.tsx`, `app/runner/[studio]/checklist/[type]/page.tsx`,
`components/calendar/WorkOrderPopup.tsx`, `lib/woPdf.ts`,
`app/runner/[studio]/wo/[id]/page.tsx`, `app/(main)/crm` (Clients tab carve).

---

## v1.16.2 — iPhone icon: Vercel Bot Protection was challenging iOS's icon fetcher — Aug 22, 2026

**The new ribbon icon showed as a letter-tile "P" on iPhone Add-to-Home-Screen
while working everywhere else.** Root cause was OUTSIDE the repo: Vercel's Bot
Protection (rolled out platform-wide in 2026) serves a browser challenge to
"non-browser sources" — and iOS fetches home-screen icons with a background
system service, which is one. The fetcher got challenge HTML instead of a PNG;
iOS 26's new fallback is a letter tile (it used to be a page screenshot). No
error is logged anywhere. Proof: nextjs.org — Vercel's own site — letter-tiled
on the same phone while non-Vercel sites worked.

**The fix is a Vercel dashboard Firewall rule, "Allow PWA icons"** — Bypass for
request paths starting `/apple-touch-icon`, `/icon-`, `/runner-`,
`/manifest.json`, `/favicon` (static public assets; nothing sensitive). Bot
Protection stays ON for everything else.

**Migrations:** none.

**WATCH-OUT #1 — the rule lives in the Vercel dashboard, not the repo.** A
redeploy cannot restore it; `vercel.json` doesn't know it exists. Recorded as
an ONBOARDING landmine. If iPhone icons ever letter-tile again, check the
Firewall tab FIRST.

**WATCH-OUT #2 — debugging fallout, kept deliberately:** the icon assets now
have `-v2` URL aliases (a cache-bust theory that proved unnecessary but is
harmless and left in place — layouts/manifests reference the `-v2` names), and
all home-screen PNGs are square/opaque per Apple spec (correct regardless).
Two temporary debug pages (`public/icon-test-{a,b}.html`) were removed.

**Files:** `public/icon-test-a.html` + `public/icon-test-b.html` (deleted).

---

## v1.16.1 — The Ribbon: brand mark gets its colour back — Aug 22, 2026

**The monochrome wave mark is retired for THE RIBBON — one solid twisted-ribbon
wave, sea green `#43dfae`, fixed in both themes.** Eli's read on the carved
monochrome mark: "when we ditched the colors it now looks a little bland" →
"take the logo and just fill it in, one color." Options round in
`docs/design-refs/brand-mark-options.html` (colour directions A–E, fill
constructions G1–G3, wordmark font audition F1–F4); picks: **G1 Ribbon · sea
green · Archivo Black**. Recorded as **spec §20** — the second sanctioned
exception to Law 3, alongside the Flo glow's exception to §7.

**Migrations:** none.

**WATCH-OUT #1 — the ribbon path lives in TWO files by design and they must
stay identical:** `components/PRSFloIcon.tsx` (in-app mark) and
`scripts/generate-icons.js` (app-icon assets). Change one, change both, re-run
`node scripts/generate-icons.js` (10 assets).

**WATCH-OUT #2 — never render the mark in `currentColor`, and never reintroduce
the three-wave strokes, gradients, or the old radial glow.** The colour is the
brand exception; the flatness is still law.

**WATCH-OUT #3 — installed PWAs cache their icon.** Staff with the old
teal/lime icon on their home screen may keep it until they remove and re-add
the app. Not a bug.

**Also:** `Wordmark.tsx` casing restored to `PRS` + `Flo` (capital F, lowercase
l-o — was `FLO` since the carved redesign). Face unchanged (Archivo Black,
.45 opacity, −.02em); Eli auditioned Syne/Inter/DM Mono and kept Archivo.
Runner icon set keeps its orange identity via warm amber `#ffa94d`
(`--c-st-warm`), replacing the old orange gradient.

**Files:** `components/PRSFloIcon.tsx`, `components/layout/Wordmark.tsx`,
`scripts/generate-icons.js`, `public/icon.svg` + 5 main PNGs,
`public/runner-icon.svg` + 3 runner PNGs, `docs/PRSFLO-DESIGN-SPEC.md` (§4
amendment + new §20), `CLAUDE.md`, `docs/design-refs/brand-mark-options.html`.

---

## v1.16.0 — Financials: nine years of revenue in the billing hub — Aug 20, 2026

**Owner-only revenue chart, plus the 2017–2026 archive imported out of the "PRS
Daily Numbers" spreadsheet.** $51,744,630 across 55,601 rows.

**Migrations (BOTH run by hand, both already applied):**
- `20260820140000_financial_history.sql` — the archive table. Owner-only SELECT
  via `get_my_role()`, **no write policy at all** (imports are service-role),
  unique on `(source_key, category)` so a re-import upserts, explicit GRANT
  (post-2026-05-30 table, not grandfathered).
- `20260820150000_financial_history_rollups.sql` — `financial_monthly(scope, day)`,
  `financial_rooms()`, `financial_latest_date()`. All **SECURITY INVOKER**, so the
  owner-only policy still governs them.

**WATCH-OUT #1 — never `select` raw rows from `financial_history`.** PostgREST
caps a response at 1,000 rows **and does not tell you it did**. The first build
selected 55,601 and silently got 2017, so the chart drew nine years as one bump
in 2017 and nothing after — no error, which sent the diagnosis down an RLS
rabbit hole. That is what the rollup functions exist for; they are bounded by
months, not by row count, so they cannot truncate as the archive grows.

**WATCH-OUT #2 — the archive is DAILY and that is load-bearing.** The partial
current month is compared against the *same day range* a year earlier
(`amount_to_day`), not against a whole month. Roll the storage up to months to
save space and the comparison becomes a false 60% collapse every month.

**WATCH-OUT #3 — three streams, not four, before Aug 2026.** The spreadsheet has
no assistant column in nine years, and per Eli the assistant is not an itemized
cost at all. See `docs/BILLING-MODEL-OPEN-QUESTIONS.md` — the Assistant metric
is currently a modelling artefact, and rental history is PRS's *share* while
live `rental_rows.charge` is *gross*.

**WATCH-OUT #4 — the spreadsheet disagrees with itself on 124 days.** Room cells
vs its own roll-up columns, net −$19,368 of $51.7M (0.04%). The import takes the
room cells (typed source) over the roll-up (drifted formula). The
`TOTAL <year>` rows in the 2024/2025/2026 tabs are stale or blank — do not
reconcile against them, which cost an hour.

**Bugs fixed in the same pass:**
- `.c-table-row` is `display: grid` in `globals.css`; putting it on a `<tr>`
  destroys table layout and stacks every cell into column one. **There is no
  `<table>` in the Financials view now.**
- Axis year labels were filtered by `i % every` and *then* tested for January,
  so nearly every January was discarded before it could be drawn.
- The brush read `win` from a stale closure, so fast drags computed each step
  from an out-of-date window. Functional `setWin(prev => …)` now.
- `scripts/import-financial-history.mjs` split on `\n`; Python's `csv.writer`
  emits CRLF, so every last field kept a `\r` — Postgres was asked for a column
  called `source_key\r` and 400'd with a genuinely baffling message.

**`srv2129@gmail.com` removed from all nine `isEli` checks** (dashboard, Nav,
Rail, billing, CRM campaigns, feedback, my-day, nadines). Eli confirms the
address is used nowhere — not PRSFlo, GitHub, Vercel or Supabase. As written it
granted owner-level UI across eight surfaces to an address nobody controls.

**Files:** `lib/financials.ts` (new), `components/billing/FinancialsView.tsx`
(new), `app/(main)/billing/page.tsx` (Financials is a third title beside
Billing/COD, owner-gated), `scripts/extract-financial-history.py` (new),
`scripts/import-financial-history.mjs` (new), both migrations,
`docs/BILLING-MODEL-OPEN-QUESTIONS.md` (new).

---

## v1.15.1 — Launch night: the PIN outage, and the WO staffing repair — Aug 20, 2026

**Everything real use found in the hours after launch.** Nothing here is a
feature; it is the list of things that only break when actual people use them.

**Migrations: none.** Two one-off SQL fixes were run by hand (below).

**THE PIN OUTAGE — three faults stacked, in the order they were found:**
1. `staff_pins.pin_hash` was written by bcryptjs as `$2b$`; pgcrypto's `crypt()` **silently no-matches** `$2b$` — every correct PIN read as wrong, with no error. Fixed live: `update staff_pins set pin_hash = '$2a$' || substring(pin_hash from 5) where pin_hash like '$2b$%';` — for digit-only input the formats are byte-identical, so **the printed PINs stayed valid**. `scripts/set-pins.mjs` now forces the `$2a$` prefix on the salt.
2. `app/api/auth/pin/route.ts` still validated `/^\d{4}$/` — it rejected every 6-digit PIN with a bare 400 **before the lookup**. **THREE PLACES MOVE TOGETHER when PIN length changes: this regex, `PIN_LENGTH` in `app/(auth)/login/page.tsx`, and the digit count in `scripts/set-pins.mjs`.**
3. The pad rendered any non-401 failure as "something went wrong", which hid both of the above for an hour. It now prints the server's own code (`sign-in failed · bad_request`), the same "a message may only claim what it knows" rule applied to the email path earlier that day.

**Watch-out:** `set-pins.mjs` rotates **every** auth password, so email/password login stops working for everyone until they use Forgot password. That is by design (the PIN becomes the key) but it removes the fallback door — don't run it without a way back in.

**WO staffing, audited then repaired (the session-creation path).** An earlier fix that "added a staff line" created a **standalone** row (`studio: ''`), which broke everything downstream: a standalone row has no room times of its own, so the `eng_from_time || from_time` fallback resolved to empty and staff times never appeared; the times were also copied once at creation, so entering room times later did nothing; and the row saved even when untouched, littering `studio_time_rows`. Repaired:
- **The first staffer is the room row's own slot** — `eng_visible` already defaults to **true**, so the slot exists on every room row. The card/sheet filters were demanding a name or a rate as well, which is what hid the legitimate "engineer, TBD" state; they now ask only `eng_visible !== false`. Nothing is auto-created or auto-revealed — an auto-reveal would have silently undone the × that means "no staff today".
- **`staffTimes(row)`** resolves a staff line's times live: own times → same-row room times → **that date's room row**. Standalone staff now inherit and keep inheriting.
- **Rates moved to where the work happens**: room rate (+ /HR · /DAY toggle) sits under the room's time wells, each staffer's rate under theirs, warm-tinted when a NAMED engineer has none. The Billing block keeps OT and the computed summary — same fields, same rows, either place.
- **× on every staff block**: standalone staffers delete; the room's own slot hides (`eng_visible: false`). Writes immediately — NOT on the Cancel revert path.

**Also:** equipment pills cycle **blank → OK → Not OK → blank** on both surfaces (an accidental tap before a session can be zeroed; clearing a Not OK leaves its note row intact); the day-sheet time-picker chevron left the tab order (`tabIndex={-1}`) so Start tabs straight to End; New Lead search dropdowns paint on `--c-bg` with a shadow instead of translucent `--c-wash` (the "see-through" bug); registration banner rebuilt as mock option D — names the people waiting, per-row Create profile, teal `regPulse` header, "+N more" opens the modal.

**Files:** `app/api/auth/pin/route.ts`, `app/(auth)/login/page.tsx`, `scripts/set-pins.mjs`, `components/calendar/WorkOrderPopup.tsx`, `components/clients/RegistrationBanner.tsx`, `app/(main)/crm/page.tsx`, `styles/globals.css`, `docs/design-refs/reg-banner-options.html`.

---

## v1.15.0 — LAUNCHED TO PRODUCTION (merged to `main`) — Aug 20, 2026

**Launch day: the redesign went live, and the day-one wave of fixes real use
demanded.** From here on, shipping = commit to `redesign/carved` AND merge to
`main` — production only sees what reaches main.

**Migrations (run by Eli in the SQL editor):**
- `supabase/migrations/20260820130000_shift_log_edit.sql` — `shift_log_entries.edited_at` + the `shift_log_edit_live` UPDATE policy (edits allowed only while the log is live; seals 8:50 AM America/Los_Angeles). Verify: `select policyname from pg_policies where tablename='shift_log_entries';`
- One-offs, already run: `supabase/myday_reanchor_20260819.sql` (My Day wipe + re-anchor; run ONCE more the morning staff start), and the launch reset (Aug 19 re-run).
- Operational, not SQL: `scripts/set-pins.mjs` (requires `npm i -D bcryptjs`) — deals unique 6-digit PINs to every active profile and **rotates every auth password**.

**Watch-outs:**
- **The 8:50 AM seal lives in TWO places** — `lib/time.ts shiftLogDate()` and the `shift_log_edit_live` policy. Change the time in both or date-attribution and editability disagree.
- **`PIN_LENGTH` (login page) must match `set-pins.mjs`** (both 6). The script rotates ALL passwords — after running it, PINs are the way in; email fallback requires "Forgot password". Re-running rotates everyone.
- **`public/billing-sop.html` / `public/manager-sop.html` are SERVED COPIES** of the `docs/design-refs/` mocks — edit the mock, re-copy. `public/sop.html` is edited directly (canonical) and its VERSIONS parse is selftest-checked.
- **The `'upcoming'` BucketKey no longer exists.** Everything pre-send is `progress` (COD included — COD gained the tab); `InvoiceRow.notStarted` drives the chip and the split sort. Anything reintroducing an upcoming bucket fights `deriveBucket`.
- **`RunnerGuard` gates `/runner/*`** (any session passes; `/runner/sop` public) and expires RUNNER-role sessions (4h or crossing 8:50) — staff sessions are exempt on purpose; don't "fix" that.
- **CRM desktop renders at `zoom: 0.9`** with height compensated by `/0.9` — copy that pair together or the page under-fills the viewport.
- Dashboard room cards are 84px — below the 74px body threshold the card tier ladder drops the staff-initials footer (deliberate; 94 restores it).
- The login page's "Invalid email or password" is now ONLY allowed for real credential rejections; other failures name themselves system problems and embed the raw error.

**Files:** `lib/billing.ts`, `app/(main)/billing/page.tsx`, `styles/globals.css`, `components/calendar/WorkOrderPopup.tsx`, `components/shared/ClientPanel.tsx`, `app/(auth)/login/page.tsx`, `app/register/layout.tsx`, `app/(main)/crm/page.tsx`, `app/(main)/page.tsx`, `components/layout/Rail.tsx`, `app/(main)/training/page.tsx`, `app/(main)/sop/{billing,manager}/page.tsx`, `public/{sop,billing-sop,manager-sop}.html`, `components/runner/RunnerGuard.tsx`, `app/runner/layout.tsx`, `app/runner/page.tsx`, `app/runner/[studio]/page.tsx`, `app/runner/[studio]/shift-notes/page.tsx`, `app/runner/punch/page.tsx`, `lib/time.ts`, `scripts/set-pins.mjs`, `CLAUDE.md`.

---

## v1.14.0 — UNRELEASED (branch `redesign/carved`) — Aug 18, 2026

**The admin desktop work order is two columns: words left, numbers right.**

**Migrations: none.** No schema, no RPC, no data change of any kind. This is a
layout commit: the diff touches `components/calendar/WorkOrderPopup.tsx` and
`components/shared/ClientPanel.tsx` and nothing else. No save, query, realtime
channel, atomic RPC, projection or `lib/woPdf.ts` line was edited — verified by
grepping the diff for `supabase` / `.rpc(` / `.insert(` / `.update(` /
`.upsert(` / `.delete(` / `channel(` / `dbResult` / `buildBookingProjection`,
which returns exactly one hit and it is a comment.

Built to `docs/design-refs/wo-compact-options.html`. That file's header comment
is the ruling list; read it before changing this layout.

- **Two columns, `0.72fr / 1.28fr`**, gated on one flag: `const wide =
  !isMobile && !isBlock`. Blocks (Tour/Tech/Open Hours) keep the single column —
  they have no numbers column to sit beside. Sheet cap **920 → 1320** for `wide`
  only.
- **LEFT (words)**: open-space letterhead top-left (branding + address left, big
  WO number + invoice # + status right) replacing the centred masthead → ★ the
  locked contact card → Invoice/PO/Food row (3 fields, PO gets 1.35 because it
  carries the Not-req'd toggle) → Booking notes (INTERNAL tag + wash2) → Session
  notes (plain) → Needs attention.
- **Needs attention is now a strip pinned to the column bottom**
  (`margin-top: auto`) that **grows only when it has content** — new UI-only
  state `naOpen`, plus `naHasContent` (note text OR photos). Mobile ignores both
  and always renders the full field. Nothing was removed: open the strip and the
  textarea, the photo grid and + Add photo are all there.
- **RIGHT (numbers)**: studio-time bin → pinned itemized total → rentals bin →
  payments + totals. The two bins scroll independently; everything below them is
  pinned.
- **`ScrollHints`** (new, module scope) — bottom fade + "↓ N more day/row/rental"
  pill, rendered **only while content remains below** and hidden at the bottom.
  N is counted from the DOM (children whose bottom edge is past the visible
  edge), re-measured on scroll via a listener and on content change via a
  `ResizeObserver` + `MutationObserver` set up once.
- **Pinned itemized total** replaces the "Studio: $x / Eng: $y" chip: Studio,
  one line per engineer/assistant, OT note, arch total, with the three add-row
  links beside it. Figures come from `computeWoTotals` and from
  `engChargeForRow` **regrouped by person** — the same per-row function the
  totals use, so the staff lines sum to Eng Total by construction. No view
  invents math.
- **Per-day song notes** moved into each desktop day card's middle column, read
  from the existing `session_info` field (still edited in the day sheet). Desktop
  card is now three regions: day / notes / money.
- **`ClientPanel` gains `layout?: 'stack' | 'wide'`** (default `'stack'` —
  every other caller unchanged). `wide` = LABEL is hero for label clients, artist
  well sized to content, A&R **beside** Admin, emails ellipsize, Email/Call/Text
  collapse to ✉ ☎ 💬 beside the name. Same state, same searches, same writes.
- **`STUDIO_SHORT`/`roomCode` in the studio-time fallback option** — the
  unknown-venue case printed a bare room letter, and every venue has a Studio A.
  Now PRS B / ARS A / ERS B / **TRS** North (TRS, not TRK — the Aug 13 ruling).

### Watch-outs

- **`display: contents` + flex `order` is what keeps mobile identical.** Off
  `wide`, both column wrappers collapse to `display: contents`, so every child
  becomes a direct flex item of the body again — and each one carries an explicit
  `order` from the `ORD` map that restores the original sequence. **If you add a
  child to either column, give it an `ORD` entry**, or it will land at the top of
  the phone layout. The numbers are spaced by 10 so you can insert without
  renumbering.
- **The old "BOTTOM TWO COLUMNS" grid is gone.** Session Notes + the COD
  legal/signature block moved into the words column; payments/totals stayed in
  the numbers column. On mobile they are two stacked cards with the body's own
  gap instead of one grid with an internal gap — same pixels, different DOM.
- **`ST_MINW = 848`** is on both the header grid and the row scroller on
  purpose. The inner scroller has `overflow-y: auto`, which computes
  `overflow-x` to `auto` too; without a matching min-width it grows its own
  horizontal scrollbar and the header stops lining up with the cells. One
  scrollbar, on the outer container, moves both.
- **List view scrolls sideways ~50px at the 1320 cap.** The 14 columns need
  848px and the numbers column gets ~800. This is the price of the ruling that
  every cell stays typeable (the mock's list was a read-only audit table; that
  was declined). Raising the sheet cap to ~1400 removes it.
- **`ST_BIN_H = 322`** is the days-bin height and the one number to change.
  There is a recorded tension: the old single-column cap was 420 (~5 days) and
  Eli wanted ~8 (~690px). The two-column layout cannot spend that — the itemized
  total, rentals and payments all sit under the bin and must not scroll away.
  322 keeps all four on screen at 900px tall and shows ~3–4 days. **The scroll
  indicator is the mitigation and is therefore not optional.**
- **The mock's Complete pill in the letterhead was deliberately NOT built.** The
  action bar already carries Complete WO, and a second one beside the title is
  what the 2026-08-13 ruling ("a million buttons up here") removed. The
  letterhead carries the status badge only.
- The session-level top block renders on mobile too but is `display: none`
  there, so its internal restructure (2-column grid → single stack via
  `display: contents` on the old left wrapper) is invisible on phones.
  `ClientPanel` still mounts exactly once either way.
- **Not verified in a browser.** tsc clean, `selftest` PASS (6 ok · 3 warnings
  at baseline · 0 failures), full `next build` green. Nobody has looked at it.

**Files:** `components/calendar/WorkOrderPopup.tsx`,
`components/shared/ClientPanel.tsx`. Mock: `docs/design-refs/wo-compact-options.html`.

---

## v1.13.0 — UNRELEASED (branch `redesign/carved`) — Aug 17, 2026

**Launch prep: SOPs, app-wide hints, Settings, Engineers, day-not-night.**

**Migrations: none.** Two hand-run SQL artifacts exist (NOT schema
migrations): `supabase/launch_reset_20260817.sql` — the one-shot operational
wipe at go-live (keeps CRM untouched; re-anchors `myday_duties.created_at` so
Flo starts with zero history-based red; built-in before/after verification
that must show all ✓) — and a one-liner renaming the "last night's invoices"
duty label (in PROJECT_LOG). `scripts/create-runners.mjs` creates the 10
individual runner accounts (adopt-or-create auth, role `runner`, readable
passwords, prints credentials, **emails nothing**; re-running rotates).

- **Helpful hints** — `components/ui/Hint.tsx` (`Hint`, `useHints`,
  `setHintsEnabled`) + `.c-hint`/`.c-hint-tip` in globals.css. Coach marks
  app-wide, default ON, persisted to `localStorage['prsflo-hints']`; seeded ×9
  (dashboard ×2, billing ×2, daily-ops ×2, runner hub ×2 + engineers).
- **Rail**: foot collapsed into a **Settings** disclosure (SOP, DEV, hints,
  theme, Sign Out). **Admin de-nav'd** (route alive for bookmarks; rebuild is
  a later phase). **Engineers** rebuilt at `/engineers` under Operations —
  soft skin, realtime channel `engineers-page`, `dbResult` on writes (the
  Admin copy had neither). Roster only; session history stays in Admin.
- **Runner app SOP** at `/runner/sop` (iframe over `public/runner-sop.html`);
  hub quiet register gains a live "App guide" row. The Runners-manual slot
  stays Coming soon — that's Eli's separate JOB manual, digitized later.
- **SOP design mocks**: `docs/design-refs/billing-sop.html` +
  `manager-sop.html` — chaptered, flow-first, real Flo box port (ring
  animation), real WO click-through walkthrough (billing ch. 03), oversight
  chapters (billing-from-where-you-sit, the runner's day). Ruling: all admin
  manuals visible to all admin staff; runners see only theirs.
- **Daily Ops**: queue paginated (`QUEUE_PAGE = 10`, pager only on overflow);
  sweep leads with a date hero + ‹ ›/touch-swipe day paging (replaces the
  retired ops log). Hero copy "Last night" → "Yesterday".
- **Terminology ruling: day, never night** (24/7 operation) — applied to
  daily-ops copy, `lib/dailyOps.ts` queue sub, and all three SOPs.
- **Go-live removals**: `app/(main)/preview/` + `components/dev/DeviceToggle.tsx`
  deleted; rail Runner Hub reverted to `/runner`.
- SOP `VERSIONS` updated: v1.10.0–v1.13.0 entries added (the owed set).
- **`scripts/selftest.mjs`** — run before every hand-off (CLAUDE.md →
  Commands): tsc, service-key-in-client-code, tracked env files, VERSIONS
  parse, optional `--build` (works in the Claude sandbox), plus landmine
  WARN counters with baselines (`.maybeSingle()` 25 · dead engineer_rate
  reads 2 · no-dbResult writers 23, as of 2026-08-17). Judge the delta.
- **Venue guard (WorkOrderPopup)**: saving now REFUSES (office only) when a
  dated studio row has no venue — a venue-less row projected a booking card
  the calendar cannot place (found in launch testing). Red banner + row
  highlight via the existing missing-times mechanism.
- **Day sheet on admin desktop** is a centered 620px card, not the phone
  bottom-sheet (which rendered full-bleed under the rail). Phones unchanged;
  hint text reads "‹ ›" instead of "swipe" on desktop.
- **Ghost tables**: `expense_rows` and `stock_items` do NOT exist in the live
  DB despite being documented (found by the launch-reset run + confirmed via
  information_schema). Data-model docs corrected. `stock_items` ruled FIX
  (Eli): migration `20260818120000_stock_items.sql` creates it — RLS
  authenticated-ALL, UNIQUE(studio, item), realtime publication. Zero code
  changes; the Stock page already seeds its defaults in the UI. **Run by
  hand + verify before trusting the Stock tile.**
- **`docs/HARDENING.md`** — standing security/stability checklist (2FA on
  master accounts, restore test, offboarding, WO audit trail, npm audit
  deferred to post-launch week one). Sessions surface it when Eli asks
  "what else".

**⚠ Watch-outs**

- **The launch-reset SQL wipes ALL bookings + work orders** (Eli's ruling:
  everything is test data). It is all-or-nothing; if it errors, nothing was
  deleted. Verify the end-state SELECT before letting anyone in.
- **Hints stop propagation** — a `<Hint>` inside a clickable row is safe, but
  don't wrap one in an element that needs the click to bubble.
- The duty label rename (DB seed) must be run or the My Day card and the
  manuals disagree on "last night's" vs "yesterday's".
- `/engineers` and Admin's engineers tab now coexist — edits in either are
  fine (both write `engineers`; the new page is realtime), but Admin's copy
  is scheduled to die in the Phase-B rebuild.

**Files:** `components/ui/Hint.tsx`, `styles/globals.css`,
`components/layout/Rail.tsx`, `app/(main)/{page,billing/page,daily-ops/page,engineers/page,layout}.tsx`,
`app/runner/[studio]/page.tsx`, `app/runner/sop/page.tsx`, `public/runner-sop.html`,
`public/sop.html`, `lib/dailyOps.ts`, `lib/testBatches.ts`,
`scripts/create-runners.mjs`, `supabase/launch_reset_20260817.sql`,
`docs/design-refs/{billing-sop,manager-sop}.html`,
`docs/sop-drafts/{BILLING-SOP-DRAFT,LAUNCH-ANNOUNCEMENT}.md`.
Deleted: `app/(main)/preview/`, `components/dev/DeviceToggle.tsx`.

---

## v1.12.0 — UNRELEASED (branch `redesign/carved`) — Aug 16, 2026 (second sitting)

**Day sheet final + OT-from-the-clock + the open work order goes LIVE.**
Mock-approved redesign (pair blocks, big type-or-dropdown time wells, swipe
between days), OT derived as time-beyond-agreement, and a two-way live-merge
so admin and runner see each other's saves inside the open popup.

**Migrations: none.** (`20260816120000_studio_time_rows_status.sql` is a
record of a column verified already present — running it is a no-op.)

**Day sheet (mock `runner-wo-day-sheet-final.html`, partially superseded note
in-file):** pair blocks — studio + each staffer same shape, staff times
auto-follow studio's until edited; wells accept typed times or a half-hour
▾ dropdown that opens AT the shown time; hours chip per row; >14h AM/PM
warning (warn-only, both studio + staff); swipe/chevrons between days
(approved days open 👁 view-only); billing block = flat itemized list, OT its
own line only when present, staff rate wells (office inputs, runner text).
Runner always defaults to cards; phone list inputs scoped to 30px min-height.

**OT model:** hourly runner time edits recompute `ot_hours` = actual − booked
hours (from `booking.from_time/to_time`); day-rate keeps auto past-12h.
Runner never types OT. Admin list view stays manual. The pre-approval flag
and Extend&collect from the option mocks were dropped by ruling — not built.

**Live-merge:** `wo-live-<id>` channel on work_orders + studio_time_rows +
equipment rows/notes + rental_rows + payment_rows → debounced
`refreshFromDb()`. Merge rule: adopt remote per field UNLESS the local field
differs from the load-time original (your unsaved edits win). Rentals/
payments adopt only while untouched vs snapshot. Foreground-return refreshes.
Hub pill now shows Not submitted / Submitted / Approved (Completed outranks);
hub listens to studio_time_rows.

**⚠ Watch-outs**

- **The live-merge callbacks read ref mirrors** (`dirtyFieldsRef`,
  `openNoteKeyRef`, `loadingRef`) because the channel closes over
  first-render state. If you add state the merge must respect, mirror it —
  reading the state var directly will silently use a stale value.
- **`originalStRowsRef` is the merge baseline.** Anything that mutates
  stRows outside updateStRow must leave it coherent, or per-field "dirty"
  detection lies. After every successful save it is re-baselined along with
  `paySnapRef`/`rentSnapRef`.
- **Runner OT auto-derive keys off `booking.from_time/to_time`** — live, not
  snapshotted. An office schedule edit moves the OT baseline for later runner
  edits. Accepted for v1; per-row included-hours is the upgrade if it bites.
- Same field edited both sides before either saves: last save wins (stated
  to Eli, accepted).
- **Files:** `components/calendar/WorkOrderPopup.tsx`,
  `app/runner/[studio]/page.tsx`, `hooks/useReloadOnReturn.ts` (+5 runner
  pages), `lib/format.ts` (`longDate`), mocks ×3, `docs/SOP-REWORK-BRIEF.md`.

---

## v1.11.0 — UNRELEASED (branch `redesign/carved`) — Aug 16, 2026

**The runner work order IS the admin work order.** `WorkOrderPopup` gains
`mode="runner"` (field-level locks, Submit as the terminal act) and a
list ⇄ cards view toggle for everyone; the 1,595-line runner WO page becomes a
136-line wrapper. Runner-facing copy now tracks the clock (24/7 operation).

**Migrations: none.** But **verify `studio_time_rows.status` exists in the
live DB** (`select status from studio_time_rows limit 1;`) — Submit writes it.
The column shipped with the old Finish flow and is documented in CLAUDE.md,
but per the July 17 / Aug 14 lesson, verify the end state before trusting it.

**What runner mode does** (spec §15 + Eli's corrections; mock
`docs/design-refs/runner-wo-views.html`):

- Forces the phone layout (`isMobile = raw || runner`); overlay starts at
  `top: 0` (runner routes have no Nav).
- Session Info card = the locked top ("Set by the office") + A&R `tel:` pill +
  "Balance due" chip. The editable META/client panel never renders.
- Rates are read-only TEXT (list cells, eng sub-row, sheet billing block);
  `updateStRow` also strips `rate`/`rate_daily`/`ot_rate`/`eng_rate`/
  `row_rate_type` in runner mode as defence in depth.
- `admin_locked` rows render inert (`pointerEvents: none` — note the lock and
  delete cells' own `pointerEvents: 'auto'` had to be runner-gated or they
  punch through the parent's `none`).
- Hidden for runners: batch edit, seed panel, add/delete rows, date pickers,
  lock toggles, Complete WO. Present: times, staff (name + 1ST/2ND), OT
  hours, equipment pills, song titles, payments, rentals, both notes, NA
  photos (upload ported — immediate write), COD signature, totals.
- **Submit footer**: same atomic save (`handleClose(false)`), then today's
  dated rows → `status='submitted'`. Re-opens stay editable; the button
  becomes "Update submission". Only office approval locks a day.
- Flag sync (needs-attention note ⇄ `wo_flag` raise/update/resolve) runs
  inside every successful runner save, not just Submit.
- Runner mode is **adopt-only** in `initWO` — the create-fallback is gated.
- Live missing-times warning (warn-only) ported from the old page; the
  eng-rate and duplicate-staff warnings are hidden in runner mode (rates are
  locked there — a banner naming an unfixable problem trains people to
  ignore banners).

**View toggle (both modes):** list = the §16/§18 day blocks, unchanged;
cards = one day per card, tap → bottom day sheet (start / end / OT /
engineer / song title / equipment; admin gets rate inputs in the sheet).
Defaults decided once per open: phones cards ≤3 distinct days else list;
desktop always list.

**24/7 copy:** `dayPart`/`dayPartLabel`/`dayPartPossessive` added to
`lib/time.ts` (4–12 morning · 12–17 day · else night). Used by
`app/runner/page.tsx` ("Where are you this morning?"), the hub's duties
label, shift-notes headings, and the punch form's shift button.

**⚠ Watch-outs**

- **`StRow.status` is state-only.** It is deliberately NOT in `stPayloads`,
  so the atomic save can never clobber a submitted/approved status. If you
  add fields to the save payload, do not add `status`.
- **Old runner-WO deep links still work** (`/runner/[studio]/wo/[id]` and
  `?booking_id=` both resolve), but the page no longer has its own realtime
  re-fetch — it inherits the popup's LOCAL-FIRST model (subscribes to
  `work_orders` status only). That is the standing WO-popup exception to the
  realtime rule, now covering the runner too.
- **Runner saves ride `save_work_order_atomic` + the booking projection** —
  the deliberate unification. A runner's Save/Submit now writes booking
  cards. The Aug 16 test batch exists to shake this path down.
- The Aug 14 claim that expenses/receipt OCR would make the shared component
  grow was stale — nothing references `expense_rows` or the OCR route
  anywhere; they were already gone from the runner page.
- SOP `VERSIONS` owed at merge now covers v1.9.1 + v1.10.0 + v1.11.0.

**Files:** `components/calendar/WorkOrderPopup.tsx` (+~700),
`app/runner/[studio]/wo/[id]/page.tsx` (1,595 → 136), `lib/time.ts`,
`app/runner/page.tsx`, `app/runner/[studio]/page.tsx`,
`app/runner/[studio]/shift-notes/page.tsx`, `app/runner/punch/page.tsx`,
`lib/testBatches.ts`, mock `docs/design-refs/runner-wo-views.html`.

---

## v1.10.0 — UNRELEASED (branch `redesign/carved`) — Aug 14, 2026

The runner subtree becomes a real product (tasks, punches, shift logs, one
landing, whole-surface port), `/daily-ops` lands as the studio manager's
morning, and **the July 2 RLS lockdown is made real** — it had never actually
taken effect in the live database.

**Migrations — run by hand, in order:**

| File | What |
|---|---|
| `20260814120000_studio_tasks.sql` | `studio_tasks` — per-STUDIO tasks (no assignment; runners rotate). RLS any-authenticated, realtime. |
| `20260814130000_drop_legacy_open_policies.sql` | **The important one.** Dynamically drops every `public` policy whose `qual`/`with_check` is literally `true`, except a five-table allowlist. Then **re-run `20260702161117_rls_security_hardening.sql` in full** (idempotent) and verify with the query in the file header. |
| `20260814150000_punch_correction_requests.sql` | HR-SPEC §5 punch table + `set_punch_report_class()` trigger (same-day vs late is derived server-side, never client-chosen). No DELETE policy — it is a legal record. |
| `20260814160000_shift_logs_and_reviews.sql` | `shift_log_entries` (append-only; no UPDATE/DELETE policies by design) + `daily_ops_reviews` ((date, item_key) "seen" markers). |

**⚠ Watch-outs**

- **RLS was not in effect before this release.** `20260702161117` created the
  tiered policies but only dropped the five legacy `Public access` ones it
  named; ~40 older open policies survived, including `user_profiles` open to
  **anon**. Policies are PERMISSIVE and OR together, so one open policy voids
  the whole model. After running the drop migration, **re-run the July 2
  hardening and then verify against `pg_policies`** — a migration having run
  is not evidence it achieved its goal.
- **The five deliberately-open tables** are `app_feedback`,
  `dashboard_task_comments`, `studio_tasks`, `test_results`,
  `venue_open_items`. Anything else appearing in the verify query is a
  regression.
- **`SessionCardBody` gained a `large` prop.** Opt-in only — omit it and
  calendar/dashboard output is byte-identical. Do not make it the default.
- **`daily_ops_reviews` item keys are load-bearing** (`missing:<studio>:<duty>`,
  `mic:<studio>:<id>`, `note:<id>`). Renaming one orphans its cleared state.
  Flags are NOT marked here — a flag item clears by acknowledging the flag.
- **Punch form and shift-log authorship still take typed identity** while the
  shared runner login exists. The punch form refuses that login outright
  rather than filing an unattributable record; it self-enables when individual
  runner accounts are created.
- **TEMPORARY, remove at go-live:** `app/(main)/preview/`,
  `components/dev/DeviceToggle.tsx`, and the rail's Runner Hub entry pointing
  at `/preview?path=/runner&device=phone` (revert to `/runner`).

### What shipped

- **Runner hub additions (spec §15b, option A):** `studio_tasks` section above
  sessions with tap-to-complete; quiet bottom register (punch, manual).
  Session cards now render the SHARED `SessionCardBody` — same status colours,
  COD strip, invoice and staff tags as the calendar, at `large` size.
- **Missed punches (HR-SPEC §5):** `/runner/punch` (form + personal 90-day
  record, colour-banded) and `/punches` for managers — queue with
  approve/adjust/reject, an "Enter in ADP" list with the auto-composed comment
  + copy, and per-person counts (**counts, not points**; percentages wait for
  scheduling). Shared helpers in `lib/punches.ts`.
- **Shift logs:** `/runner/[studio]/shift-notes` — append-only entries per
  studio per night, multiple authors, replaces the Slack post.
- **`/daily-ops` (spec §19):** queue left (flags, absences, missing mics,
  notes; tap to clear; "Yesterday is done" when empty) + studio-task manager
  beneath; 2×2 studio sweep right with shift-log popup; night pager. Data
  layer `lib/dailyOps.ts`.
- **One-landing `/runner`:** remembered studio skips the picker, header
  switcher pills, `?choose=1` returns and un-remembers. Picker ported to soft
  skin.
- **Soft-skin port of the remaining runner pages** (checklists, mics, petty
  cash, stock) — surface only; queries, `dirtyRef` realtime guards, instant
  saves and flag-raising untouched.
- **Office-only `AdminReturn` bar** across `/runner/*` so admins can use the
  hub and get back; renders nothing for runners and the public.
- **Rail regrouped:** Dashboard · Calendar · My Day, then Business, then
  **Operations** (Daily Ops, Runner Hub, Mic Inventory, Tasks, Flags,
  Nadine's). "Studio" group retired.
- **Fixes:** dashboard room cards no longer change height with content (booked
  120 / empty 76 → uniform); day nav moved onto the sessions title row; CRM
  lead-panel double padding trimmed and date inputs unpinned from `width: 92`
  (they were clipping inside an already-wide well).

**Files:** `app/runner/page.tsx`, `app/runner/[studio]/{page,shift-notes,mics,petty-cash,stock,checklist/[type]}/…`,
`app/runner/punch/page.tsx`, `app/runner/layout.tsx`, `components/runner/AdminReturn.tsx`,
`app/(main)/{daily-ops,punches,preview}/page.tsx`, `app/(main)/page.tsx`, `app/(main)/crm/page.tsx`,
`app/(main)/layout.tsx`, `components/layout/Rail.tsx`, `components/calendar/SessionCard.tsx`,
`components/dev/DeviceToggle.tsx`, `lib/{punches,dailyOps}.ts`, four migrations,
`docs/PRSFLO-DESIGN-SPEC.md` (§15b, §19), `docs/design-refs/{runner-hub-additions,admin-runner-hub-options,daily-ops-final}.html`.

---

## v1.9.1 — UNRELEASED (branch `redesign/carved`) — Aug 13, 2026

**The work order PDF becomes the work order**, v1.9.0's flagged open item. Plus a
blank fillable form, five real bugs found by tracing the admin workflow end to
end, and the first rulings of the runner redesign.

**Migrations — run by hand, in order:**

| File | What |
|---|---|
| `20260813120000_wipe_stale_packages.sql` | Nulls `invoice_package_path` on every work order. The snapshots taken before the PDF rebuild are faithful copies of a document we replaced. **Run AFTER deploying**, or a download in the gap writes a fresh stale one. |
| `20260813130000_dedupe_staff_rows.sql` | One-off clean-up: standalone staff rows duplicating a studio row's staff on the same day. Step 1 lists, step 2 deletes. |

**⚠ Storage files cannot be deleted from SQL.** Supabase's `storage.protect_delete()`
trigger rejects `delete from storage.objects` (42501). The wipe migration clears
POINTERS only; the orphaned objects stay in the private `invoices` bucket,
unreferenced and unreachable. Removing them needs the Storage API.

### What shipped

- **`lib/woPdf.ts` rebuilt as a section-by-section replica of the WO screen** —
  same twelve studio-time columns, engineer sub-rows, rentals, session notes,
  payments, six totals, COD terms + signature. Verified by rendering and
  inspecting, not by compiling: that caught engineer sub-rows never drawing,
  clipped columns, and every table's header rule striking through its first row.
- **Session Info WRAPS and grows the row, with no line limit.** The one place the
  PDF deliberately differs from the screen, and it differs by showing MORE — the
  screen truncates into a popover, and paper has no popover.
- **Internal fields are STRIPPED from the record before drawing** (`INTERNAL_ONLY`),
  not merely omitted from the layout. Booking Notes and Needs Attention can no
  longer leak by someone adding a field to a section.
- **Blank work order** — `/api/wo-package?blank=1`, behind a page-level `⋯` on
  `/billing`. 188 real AcroForm fields, so it can be typed into or printed and
  filled by hand. Creates nothing, stores nothing.
- **Invoice pages come FIRST, work order behind** — AP opens it to pay a bill.
- **Studio column prints `PRS A` / `TRS North`**, from the new shared
  `lib/studios.STUDIO_SHORT` + `roomCode()`. Track is **TRS**, not TRK; three
  private copies of that map were deleted.

### Bugs found by tracing the workflow

- **A drifted invoice could never be approved.** Approving set `approved` (step 3);
  `deriveStep` immediately demoted it to 2 because `invoice_total` still held the
  old figure. The button appeared dead forever. `approveInvoice` now re-snapshots
  `invoice_total` — which is what approval means.
- **Complete WO never saved or closed**, despite a comment claiming it did since
  Aug 11. It now saves, stamps, closes — and will NOT stamp if the save failed
  (`handleClose` returns a boolean now).
- **Four fields never marked the WO dirty** (session notes, print name, needs
  attention, signature), so Complete WO stayed greyed after editing them.
- **Equipment condition only worked on day one.** Rows are seeded at WO creation
  for the dates the booking had THEN; later days had no row and the buttons were
  gated on `row &&`. First tap now creates it. That write was also unchecked.
- **Double-clicking a row button opened the work order** behind it.
- A billing row whose booking was deleted did nothing on double-click, silently.
- Mobile still offered `Re-open WO`, removed on desktop in v1.9.0.

### Two new warnings on the work order

- **Engineer line with hours and no rate** → will bill $0. **Engineers only** —
  assistants are never rated, and warning on them would fire on most sessions.
- **The same person on two lines for one day** → will be charged twice. Found in
  live data (WO-1018, 29–30 July, both at the retired $55). `+ Add Engineer`
  pre-fills the previous staff line, so pressing it on an already-staffed session
  makes an exact duplicate.

### Design rulings (spec)

- **§15 Runner hub = Day card.** Built: `/runner/[studio]` ported to soft skin.
  The work order page is NOT built yet.
- **§16 Studio Time = day blocks**, zebra retired. **§16c table chrome is TEXT,
  not bars** — headers and footers lose their fill, subtotals get a result chip,
  only entries are filled and rounded. §16b (round every strip) is superseded,
  kept for its reasoning.
- **§17 the pipeline IS the title** on `/billing` — Billing and COD both live in
  the heading with live counts; COD's goes hot on a balance. The top-right pill
  switch and `.c-bsegdot` are gone.
- **§18 equipment condition lives IN the studio day** — a third line per day
  block, one pill per item, **tap cycles blank → OK → Not OK → OK …** and never
  returns to blank (blank means nobody has answered; a third tap must not
  destroy that). The separate date-column table is DELETED.

### Later the same day — the design pass

- **Section headers are text app-wide.** `.c-lozenge` lost its fill. Three rules
  depended on that fill and broke silently: the count badge inverted against it
  (so it vanished), the action link took the bar's contrast colour, and
  `SectionHeader` also carries `.c-anchor`, whose drop shadow became a smudge
  under bare text. All three fixed in the same change.
- **WO meta row:** PO # widened and moved beside Inv #; the "PO req'd Yes/No"
  segment is gone — **the PO field answers its own question** with a `Not req'd`
  chip inside the well. Food stopped being a Yes/No that reveals a box and is
  now just an amount; `food_budget` is derived from it.
- **The WO header stays put while the body scrolls.** `position: sticky` was
  already on it and could never work: `.c-sheet` carries `overflow: hidden`, so
  the SHEET was the sticky scrollport. The sheet is a flex column with an
  overflowing body now, matching what mobile already did.
- **One action bar** — Cancel · Complete WO · Save. The title bar's Cancel/Close
  pair is gone (it sat directly above a second row with the same two words), and
  `Close` is renamed `Save`. `Save & download` stays only on read-only WOs.
- Column headers now match section headers (Inter 800, `--c-fg` at 45%).
- Billing: list header shows a COUNT ONLY; the package window's Work order /
  Invoice toggle is centred; the search bar matches `.c-input` geometry.

### Watch-outs from the design pass

- **`.c-sheet button:not(…)` / `.c-panel button:not(…)` will eat a new pill.**
  Those scoped defaults give any raw `<button>` carved padding, its own
  background and a raised shadow, and they out-specify a plain class. `.c-eqpill`
  and `.c-poreq` rendered oversized with no status colour until they were added
  to the `:not()` list — **any new in-sheet control must be added there too.**
- **An unclassed `<input>` inherits a sunken box** from the global input rule
  (`input:not(.c-input)` gets an inset shadow). That produced both the "box in a
  bubble" on the billing search and the pale field boxes in `ClientPanel`. A
  wrapper-styled field needs `box-shadow: none` or the `.c-tin` class.
- **Studio Time is a scroll box, not paginated** (`maxHeight: 420`). With
  equipment the day block is ~86px, so ~5 days are visible; Eli wants ~8, which
  means ~690px. **Not changed** — it also decides how much screen the table takes
  before rentals and payments.
- `fmtDate` and `sessionDates` were deleted with the equipment table.

### Watch-outs

- **`bookings.engineer_rate` is DEAD. Do not read it.** Nothing writes it since
  the booking form was deleted. Five surfaces still did, so the WO screen showed
  engineer charges that billing and the invoice would never bill. All removed,
  and `woTotals.fallbackEngRate` is gone.
- **The blank PDF is safe while it is a FORM.** If one gets filled in for real
  paid work, that job never enters AR. That is the signal it needs a real session.
- `lib/woPdf.ts` and the WO screen remain two descriptions of one layout. A new
  PRINTABLE section must be added to both; a `data-no-print` one to neither.
- `/wo/[id]/print` is **actually deleted** now. CLAUDE.md had claimed so since June
  while the route still shipped.
- `.claude/worktrees/` is an abandoned June copy of the app — gitignored, skipped
  by tsc (dot-folder), harmless where it sits, but it pollutes every grep. See
  ONBOARDING §5.

**Files:** `lib/woPdf.ts`, `lib/billing.ts`, `lib/woTotals.ts`, `lib/woValidation.ts`,
`lib/studios.ts`, `app/api/wo-package/route.ts`, `app/(main)/billing/page.tsx`,
`app/(main)/page.tsx`, `components/calendar/WorkOrderPopup.tsx`,
`components/shared/StudioSelect.tsx`, `app/runner/[studio]/page.tsx`,
`app/runner/[studio]/wo/[id]/page.tsx`, `styles/globals.css`, `CLAUDE.md`,
`docs/ONBOARDING.md`, `docs/PRSFLO-DESIGN-SPEC.md`, three new files in
`docs/design-refs/`. Deleted: `app/wo/[id]/print/`.

---

## v1.9.0 — UNRELEASED (branch `redesign/carved`) — Aug 11–12, 2026

**THE BILLING HUB replaces `/wo-hub` AND the Dropbox invoice-filing system**, and the
work order becomes a real generated PDF. Designed in `docs/design-refs/billing-hub-v2.html`
(v2 — `billing-hub-final.html` is STALE and carries a banner saying so; do not port from it).

**Migrations — run by hand, in order:**

| File | What |
|---|---|
| `20260811120000_billing_hub.sql` | Invoice lifecycle on `work_orders` (`invoice_state`, closed/approved/sent/paid stamps, `invoice_doc_path`), private `invoices` bucket + policies, owners-only `enforce_invoice_approver` trigger |
| `20260811130000_billing_needs_invoice.sql` | Widens the `invoice_state` CHECK to include `needs_invoice` |
| `20260811140000_billing_invoiced_total.sql` | `invoice_total` — the snapshot that makes drift detectable |
| `20260811150000_billing_no_po_needed.sql` | `no_po_needed` on the WORK ORDER. Supersedes `clients.requires_po`, which is now DORMANT (kept, commented, unread) |
| `20260811160000_billing_downloaded_at.sql` | `invoice_downloaded_at` — download and send became two acts |
| `20260811170000_billing_package_snapshot.sql` | `invoice_package_path` — the merged PDF exactly as it went out |

**New dependency:** `pdf-lib` (creates AND merges; no headless browser). In `package.json`
and the lockfile, so Vercel installs it — nothing to run by hand.

### What shipped

- **Two pipelines, not one.** `Billing` (assemble → approve → send → chase → paid) and
  `COD` (money is in → check it → done) get a toggle. Four tabs / three tabs, replacing v1's
  nine. COD's side leads with **Balance due**, and the toggle carries a hot dot whenever one
  exists so a missed collection is visible from the billing side.
- **Three derived lights per row** — `Reviewed › Invoiced › Approved` (COD shows two).
  The rungs v1 modelled as four separate tabs are one package being assembled.
- **Drag a QuickBooks PDF onto a row** to attach it; the work order routes itself.
- **Approval is owners-only** (UI + Postgres trigger) and is GATED: reviewed + invoiced +
  PO sorted. A blocked Approve renders greyed with `AWAITING PO` in the flag column.
- **Awaiting-PO is DERIVED**, from the work order's `po_number` / `no_po_needed`. It was a
  stored state in v1.
- **Download and Mark sent are two acts.** PRSFlo builds the file; a person emails it. A
  package built but not marked sent for 2 days goes hot on the row AND on the tab count.
- **`/api/wo-package`** draws the work order as a black-and-white PDF (`lib/woPdf.ts`) and
  staples the invoice's pages on. Accepts an image attachment as a page. Stores the exact
  bytes it served so the package window can show the ARTIFACT, not a re-render.
- **`window.print()` and the ~90-line print stylesheet are DELETED.** One generator, so the
  work order's layout is described in one place.
- **Work order footer:** `Close & Save` → `Close` (prompts only when something changed);
  `Complete WO` saves and closes and greys out until there IS a change; `Print` gone;
  `Export PDF` → `Save & download`. **`Re-open WO` was removed.**
- **Editing an approved package voids the approval** (derived, not written) — but NOT once
  sent, where the drift flag plus a deliberate Pull it back is the honest path.
- Double-click a row to open it. Date range + rooms on the line. 20 per page on In progress.

### Watch-outs

- **The PDF layout is NOT finished.** It is a generic invoice, not a replica of the work
  order screen. Eli's ruling: two versions only — the digital WO and a flat black-and-white
  exact representation. **Rebuilding `lib/woPdf.ts` against the WO screen is the next job,
  and any `invoice_package_path` snapshots taken before it ships must be wiped**, or a test
  download will masquerade as a record of what a client received.
- **`lib/woPdf.ts` and the WO screen are two descriptions of one layout.** Row data flows
  through automatically; a whole NEW SECTION added to the screen will silently not appear in
  the PDF. Add it in both.
- Approving cannot be bypassed client-side — the trigger fires on ANY change to
  `invoice_approved_at`/`_by`, in either direction, so billing cannot strip an approval.
- `/api/wo-package` verifies the caller's token AND role before the service-role client
  reads anything. A work order id alone must never be enough.
- The route needs `SUPABASE_SERVICE_ROLE_KEY` in **Preview** as well as Production.
- Blocks (Tour/Tech/Open Hours) and tentative/cancelled sessions are filtered out
  **only before the pipeline** — once a WO has an `invoice_state` it stays visible, so
  cancelling a session can never make a sent invoice vanish from AR.
- **Do not do text-range surgery on `app/(main)/billing/page.tsx`.** Two edits this session
  cut more than intended (the PO removal deleted the package and ⋯ modal render blocks).

**Files:** `lib/billing.ts`, `lib/woPdf.ts`, `lib/woTotals.ts`, `lib/woValidation.ts`,
`app/(main)/billing/page.tsx`, `app/api/wo-package/route.ts`,
`components/calendar/WorkOrderPopup.tsx`, `components/layout/Rail.tsx`, `styles/globals.css`,
`docs/design-refs/billing-hub-v2.html`, `docs/AR-SCOPING.md`.

---

## v1.8.0 — UNRELEASED (branch `redesign/carved`) — Aug 10, 2026

**MY DAY — the operational duties layer goes live.** Built from `docs/MYDAY-BUILD.md`.
Replaces the `FLO_STATIC` / `MYDAY_STATIC` / `DGRID_STATIC` placeholders the v1.7.0 frame
shipped with. Also two extractions from the work-order screen that were prerequisites.

**Migrations — run by hand, in order:**

| File | What |
|---|---|
| `20260810120000_myday.sql` | The four tables + seed: `myday_duties`, `myday_entries`, `myday_queue_steps`, `myday_notes`. RLS, explicit GRANTs, replica identity, publication. |
| `20260810130000_myday_anyday_duties.sql` | Adds `always_available`; valley checks + office stock → `cumulative`. |
| `20260810140000_myday_day_scoped_duties.sql` | Reverses `always_available` for those two (same day). |
| `20260810150000_myday_retire_create_wos.sql` | Retires `bil_create_wos`. |
| `20260810160000_myday_retire_calendar_lookahead.sql` | Retires `mgr_calendar_lookahead`. |
| `20260810170000_myday_srs_roundup.sql` | Adds the monthly SRS round-up for billing. |

**What shipped**

1. **`lib/myday.ts`** — duty fetch/complete, backlog, the five computed queues, the
   14-day grid, and `composeBriefing` (template sentences over real numbers, **no AI**).
2. **Dashboard** — My Day card, Flo briefing and staff grid all live. View-as gained a
   third option: `eli | fernando | aaron`, where **`eli` is oversight and has no duty
   card** (duties are scoped to manager + billing). Toggle labels come from the roster.
3. **`/my-day`** — the Workbench page (`docs/design-refs/my-day-final.html`). Rail entry
   under Dashboard, gated to owner/manager/billing.
4. **`lib/woTotals.ts`** — WO money math extracted from `WorkOrderPopup`'s derived-totals
   block so the balances queue can reuse it. Behaviour-preserving.
5. **`lib/woValidation.ts`** — session + staff times required before **Complete WO**
   (admin, blocks) and warned about on the runner WO page (**warns, never blocks**).
   Staff times now mirror session times on newly added rows.

**WATCH-OUTS**

- **Seed migrations rewrite themselves on every run.** `20260810120000` upserts with
  `ON CONFLICT DO UPDATE`, so any hand-tweak to a seeded duty MUST also be written back
  into that file or a future replay silently reverts it. This bit twice in one session.
  `is_active` is deliberately excluded from the update list — that is what makes
  "retired" survive a replay.
- **Retire duties, never delete them.** `myday_entries` FK to `myday_duties`; a delete
  cascades the completion history away. Set `is_active = false`.
- **`captured` is jsonb, not the specced `captured_count numeric`** — the billing COD duty
  captures three figures. Single-capture duties are a one-key object.
- **Monthly duties are STICKY** (`STICKY_CADENCES` in `lib/myday.ts`): they stay on the
  card past their due date and escalate, and they **skip the backlog tally** — the 30-day
  scan can only reach one prior monthly occurrence, so the count was arbitrary.
- **Every retrospective judgement is bounded by `duty.created_at`** (`dutyExistedOn`).
  Without it, day one of My Day reports a month of misses for everyone.
- **`fetchBillingBrief().paymentsReceived` counts PRSFlo payments only.** Anything zeroed
  straight into QuickBooks never touches `payment_rows`. The UI carries a footnote saying
  so; remove it only when QBO lands.
- **Staffing derives from `studio_time_rows.eng_name`, not `bookings.engineer_name`** —
  the booking columns are a projection and can be seeded while no real name is on a line.
- **Do not name an inline-`onclick` handler after a DOM property.** A mock's toggle named
  `role()` silently read the button's ARIA `role` instead. Cost 20 minutes.

**Files:** `lib/myday.ts` · `lib/woTotals.ts` · `lib/woValidation.ts` ·
`app/(main)/my-day/page.tsx` · `app/(main)/page.tsx` · `app/runner/[studio]/wo/[id]/page.tsx` ·
`components/calendar/WorkOrderPopup.tsx` · `components/layout/Rail.tsx` · `styles/globals.css` ·
`docs/MYDAY-BUILD.md` · `docs/AR-SCOPING.md` (new) · `docs/design-refs/my-day-options.html`,
`my-day-final.html` (new) · six migrations above.

**Known-not-done:** `quarterly` cadence (needs a month+day `due_days` shape — add with the
first real quarterly duty). Backup does not cover Supabase storage — see
`docs/AR-SCOPING.md` §6, a prerequisite for the AR work.

---

## v1.7.0 — UNRELEASED (branch `redesign/carved`) — Aug 7–10, 2026

**The §14 frame + the SOFT skin.** One working session (Cowork, single chat — the F/O
relay is retired per BUILD-HANDOFF). Six pieces:

1. **Side nav rail replaces the top nav app-wide** (`components/layout/Rail.tsx`, slimmed
   to 176px; `NavGate` now renders it; `app/(main)/layout.tsx` wraps everything in
   `.c-frame`). Mobile = 52px top bar + hamburger drawer. Theme toggle + Sign Out live in
   the rail foot. `Nav.tsx` is dead but not deleted.
2. **Placeholder pages** so every rail link resolves: `/daily-ops`, `/punches`, `/hiring`,
   `/training` (`PlaceholderPage.tsx`); `/flags` + `/mic-inventory` are thin hosts for the
   existing admin sections.
3. **Command-row dashboard** (`app/(main)/page.tsx` rebuilt): PIPELINE indicator (count +
   heat breakdown + solid-hot pulsing "N NEW INQUIRIES" bar) + 4 studio cards with session
   counts · console = Flo box (static briefing, Aurora ring — the app's only glow) → My Day
   (static stub) side-by-side with My Tasks (LIVE, personal — name tabs shelved, logic kept
   in `lib/tasks.ts`) · staff 14-day grid (static stub) + Flags indicator · 12-room
   sessions pane (incl. PRS · Nadine's, display-only). **LocationStrip retired** — its
   drawer (ops approvals) is only in Admin until the Phase B Daily Ops page.
4. **Density law (spec §2b):** compact primitives site-wide (wells 32px, rows one-line,
   trimmed paddings), CRM lead rows single-line with metadata right, lead profile fits one
   viewport, page gutter/panel padding trimmed.
5. **SOFT SKIN replaces carved (spec §7c):** one override block at the END of
   `globals.css` — surfaces are flat raised (`--c-srf` + `--c-softsh`), holders are wash
   fills, no inset anywhere. **Delete that block and carved returns.** Flo ring untouched.
6. Polish: WO tables get wash gutters + `.c-tin-show` persistent field chips on
   rentals/payments; client card fields bare + bigger; COD lead card packs like billing;
   session grid auto-stacks on narrow panels; calendar `height` → `maxHeight` (kills the
   dead black slab below the last row — stale top-nav math).

**Migrations:** none. **Watch-outs:** (a) the soft block must stay LAST in `globals.css` —
anything appended after it can re-fight the input-in-well specificity war (see the "NO
BUBBLES IN BUBBLES" comment); (b) dashboard My Day / Flo briefing / staff grid are FAKE
static content until the HR layer — don't let staff read them as real; (c) `--bg`-era
`.c-nav*` CSS and `Nav.tsx` are dead law awaiting deletion; (d) `useIsMobile` is
desktop-first, so phones paint the desktop rail for one frame.

**Files:** `styles/globals.css`, `components/layout/{Rail,NavGate,PlaceholderPage}.tsx`,
`app/(main)/{layout,page}.tsx`, `app/(main)/{daily-ops,punches,hiring,training,flags,mic-inventory}/page.tsx`,
`app/(main)/{crm,calendar}/page.tsx`, `components/calendar/WorkOrderPopup.tsx`,
`components/shared/ClientPanel.tsx`, `docs/PRSFLO-DESIGN-SPEC.md`, mocks in `docs/design-refs/`.

---

## v1.6.2 — HOTFIX to `main` — Aug 6, 2026

**New-inquiry email alert.** `lib/sendMail.ts` (new) + `app/api/inquiry/route.ts` +
`app/api/send-campaign/route.ts`. The inquiry form used to live on Squarespace and emailed
the team, so a new lead arrived as a phone notification. Moving it into PRSFlo removed that
— the lead lands in the CRM and nothing tells anyone. Every web inquiry now also emails
`info@paramountrecording.com`, with `reply_to` set to the customer.

Plain `fetch` to the Resend REST API — no npm dependency. The verified sender was a private
const inside `/api/send-campaign`; it is now `MAIL_FROM_DEFAULT` in `lib/sendMail.ts` and the
campaign route imports it.

Cherry-picked from `redesign/carved` (`2061487`) to `main` as `95dfe98`.

**Migrations:** none.

**Env:** `RESEND_API_KEY` (required — **was never actually set in Vercel until now**, so
email campaigns had never worked either). `MAIL_FROM` and `INQUIRY_ALERT_TO` are optional
overrides; both default in code.

**Watch-outs:**
- **The send is after the insert and its result is deliberately ignored.** A lead that saved
  without an email is a missed notification; a lead lost because mail was down is a lost
  customer. Do not make the mail result gate the response.
- **It is `await`ed, not fire-and-forget.** A serverless function can be frozen the moment it
  returns, so a dangling promise may never run.
- `sendMail` returns `{ok:false}` rather than throwing when `RESEND_API_KEY` is absent, so
  local dev and preview deployments keep working with mail simply skipped.
- Resend requires the sending domain to be **verified**, which is a DNS step outside this
  repo. An unverified domain fails with 403.

---

## v1.6.1 — HOTFIX to `main` — Aug 6, 2026

**Runner sign out.** `app/runner/page.tsx`. The PIN login mints a real Supabase session, but
`/runner/*` sits outside the nav by design and `Nav.tsx` was the **only** place in the app
that called `supabase.auth.signOut()`. A phone signed into the Runner PWA was signed in
permanently: the installed app starts at `/runner`, and `/login` redirects already-authenticated
users to `/`, so there was no route out. Sign Out now sits under the studio cards on the
Runner Hub landing — reachable from anywhere in the subtree via the ← on a studio hub.

Cherry-picked from `redesign/carved` (`84a2ceb`) to `main` as `4b74ae2`. **The only commit
from the redesign branch that has gone to production.**

**Migrations:** none. **Watch-out:** this only surfaced because Eli got stuck on his own
phone. The runner subtree is worth auditing for other things that assume nav chrome exists.

---

## v1.6.0 — UNRELEASED (branch `redesign/carved`) — Jul 30 – Aug 6, 2026

**"Carved" design system: real token + primitive layer replacing the light-mode patch layer. Dashboard, nav, login and Daily Ops migrated. Nothing merged to `main`.**

Spec: `docs/PRSFLO-DESIGN-SPEC.md` + `prsflo-final-mock.html` (the mock is the visual source of truth). Read those before touching any of this.

- **New token set, permanently `--c-` prefixed.** `--c-bg/-fg/-wash/-wash2/-chip-ink`, six `--c-st-*` status colours, `--c-ivory`, `--c-hot-text`, and two muted ink steps `--c-fg-2`/`--c-fg-3` added during migration. **The prefix is permanent — there is no planned sweep to reclaim the bare names.** `--bg` already existed meaning something incompatible (`#0d0f14` dark / `transparent` light, with the page gradient and ~66 override rules depending on it), so reusing the name would have broken the app on contact. One prefix also makes the whole new system greppable.
- **Theme polarity is INVERTED from the spec, and must stay that way.** The spec and mock put light on `:root` and dark on `[data-theme="dark"]`. This app is the opposite: dark is the *absence* of the attribute (`Nav.tsx` calls `removeAttribute`, `app/layout.tsx` only ever sets `"light"`), so `[data-theme="dark"]` matches nothing here. Dark values live on `:root`, light overrides follow in `[data-theme="light"]` — **equal specificity, so the light block must stay after the root block.**
- **Primitives** in `components/carved/index.tsx` — Button, SoftButton, Input, Panel, StatusPill, StatusDot, Count, RoomCard, EventChip, Row, Table, Modal, NewLeadPulse, plus `toCarvedStatus`/`statusFillClass`. Class-driven, zero inline style objects. `SectionHeader` and `StatusBadge` were **extended** with a `carved` prop rather than duplicated; default `false`, so every existing caller renders unchanged.
- **`/dev-style`** — style guide at `app/(main)/dev-style/page.tsx`: every primitive and state, with a theme toggle. Auth-gated, no nav link (type the path).
- **Wordmark is now a component**, `components/layout/Wordmark.tsx` — Archivo Black, `PRS` full + `FLO` at .45, tracking −.02em, monochrome in both themes. Rendered by nav, login, reset-password, runner hub and the SOP gate. **The locked rule in `CLAUDE.md` changed shape**: it used to say "copy these exact spans out of `Nav.tsx`", which had already failed once and was being enforced by hand across five files. `PRSFloIcon` went monochrome (three `currentColor` waves at .35/.6/1), lost its teal glow, and **dropped `'use client'`** — CSS handles the theme, so it no longer needs a `MutationObserver`.
- **Surfaces migrated:** dashboard (panels, 11-room grid as carved status pools, tasks, flags, all seven modals), `LocationStrip` + its daily-ops drawer, `DailyOpsModal`, nav chrome, login, reset-password.
- **31 legacy light-mode override rules deleted** as their markup migrated — the four dashboard `data-panel` gradients, `data-room-cell`, `data-session-active`, `data-studio-card`, four `data-studio-index` gradients, four nav rules, three login rules, `data-ops-modal`, two `data-ops-col`, two `data-session-card`, `data-checklist-section`.
- **Scrollbars and native widget chrome** were still painting legacy `--border` (`#2a2e3d` / `#cbd5e1` — both desaturated blue), which read as a stray blue bar down every scrolling surface once the ground went warm. Retargeted to carved ink with a transparent track. `select`/`input[type=date]` got a light `color-scheme` so the OS stops drawing dark native panels on light paper.

### Aug 6 — calendar frozen, Work Order migrated

- **Calendar is FROZEN by ruling.** Grid, cards, COD strips, per-day staffing, long-bar payload, hover card, month rail. No further calendar work.
- **One session card, four surfaces** — `components/calendar/SessionCard.tsx`. Calendar grid, day view, studio view and the dashboard room grid each had their own copy and had already drifted (different fonts on the client line, staff stacked vs inline, invoice shown in two of four). Byte-identical copies of `fmtTime`/`initials` folded in.
- **Card anatomy (spec §10b):** payload → footer band (invoice# left, staff right) → COD strip. Billing renders **no** payment element; silence is the billing signal. Tour/Tech/Open Hours render none either — they're occupancy, not billable work.
- **Content ladder is by HEIGHT, never width.** A narrow column ellipsises; it never hides (F-18/F-19). Stacked sessions split a fixed cell, so a short card sheds footer → client line → times, and the COD bar shrinks to a 4px sliver rather than leaving.
- **`sessionFillClass()` is the only status→colour decision in the app.** The dashboard was using `status === 'tentative' ? amber : green`, sending tech, tour, open hours **and cancelled** down the green branch.
- **`--c-st-tech` added** (orchid `#b5a3ef`). Tech, tour and open hours are now three distinct statuses. **This makes seven status colours where spec §3 lists six — the spec needs updating.**
- **Continuous horizontal zoom** replaces Week / 2 Wks / Month (three fixed column widths wearing names). Trackpad pinch, `[`/`]`, and a `− 14d +` control; persisted to `localStorage['prsflo-cal-colzoom']`. **Pinching anywhere on the calendar page no longer zooms the browser** — that's the trade.
- **Row height is two modes, not a ladder.** 'Fit' and the 80px step looked identical because the fit calculation was floored at one card's height and never actually squeezed. Now `Card` (fixed) and `All rooms` (divide the viewport, no floor).
- **Sticky month rail** — segments derive from the same `days` array the grid renders from, so an infinite-scroll re-anchor re-renders them for free. Tint alternates on the **absolute month number**, not array index.
- **Work Order popup migrated end to end** — shell, header, footer, body, meta, client panel, all four tables.
- **IdWell (spec §8):** short identifier fields carry their label inside the well and share rows. Invoice #, PO # and Food went from three full-width rows to one line; Booking Notes absorbed the height.
- **Segmented controls (spec §8):** one raised housing, options transparent inside it, selected pressed + filled. Status selector fills with its own status colour. Applied to status, session type, food, client COD/Billing, and three pairs in the batch panel.
- **TABLE EXEMPTION (spec §8):** no wells or carving inside data tables. Bare transparent inputs, zebra rows, wash on hover/focus, one `TCELL_X = 6` inset shared by headers, text cells and inputs. Money columns right-align header *and* value.
- **WO print** was blank since `2e67ec0` un-portaled the popup (the CSS required `body > [data-wo-portal]`) — now isolated by visibility, which works at any depth. The flatten rule matches on the `c-` prefix instead of a hand-written class list that went stale the moment the body migrated.
- **Entered-value weight raised to 500** app-wide on the WO (`.c-tin`, `.c-well` children, `.c-input`, `.c-area`, computed cells). Placeholders stay 400 — that difference is now what separates a value from a hint. 500 not 600 because DM Mono only ships 400/500.

- **Default theme is now DARK.** The pre-paint script in `app/layout.tsx` sets `light` only when explicitly saved; `Nav.tsx`'s mount effect matches. **These two must always agree or the page paints one theme and flips on hydration.** Existing preferences are kept; only fresh devices change. PWA `theme_color` in both manifests and in metadata moved off the legacy `#0d0f14` to `#1b1a17` — it was flashing the old ground on every app launch.
- **Welcome splash fixed.** It was never unmigrated — a legacy rule painted `[data-splash]` and `[data-auth-hold]` with the retired blue→rose gradient `!important`, so light mode showed the old app's colours full-screen on the way into the new one. The AuthGuard hold moved from `var(--bg)` (transparent in light, which is why the override existed) to `var(--c-bg)`, and the rule was **deleted** — last consumer migrated. Legacy light rules: 23 → 21.

**`[style*=` substring-matcher count (spec §11 metric): 32 → 30.** Three dead
`[style*="position:fixed"]` selectors deleted — React writes inline styles through the CSSOM
and the browser serialises the attribute *with* a space, so the no-space variants could never
match anything this app renders.

**Migrations:** none. This is presentation only — no schema, no queries, no handlers.

**Watch-outs:**
- **SPECIFICITY — the single most expensive thing in this branch.** `.c-sheet button:not(…)×6` is **(0,7,1)** and `.c-sheet input:not([type="file"]):not(.c-input)` is **(0,3,1)**. Three separate features were written against them and lost silently: segmented options rendered as individual raised pills ("bubbles in bubbles") and never received their status fills; inputs inside wells got a second carved box with its own padding, which clipped the first character of the email field; and bare table cells had no effect at all. **Any new recipe targeting an element inside `.c-sheet`/`.c-panel` must either be added to that rule's `:not()` exclusion list or be written to deliberately outrank it — and the arithmetic must be checked, not estimated.** A first attempt at the `.c-tin` override was (0,4,0), which still loses to (0,4,1) on element count.
- **`.c-mono` sets `font-size: 12.5px`, not just a typeface.** Anything wearing it renders at 12.5 regardless of its container's font-size. This silently oversized the card footer through two attempted fixes. A guard now pins it to `inherit` inside `.c-ev-foot`.
- **`overflow: hidden` on an ancestor kills a sticky descendant** — the clipping box becomes its scroll container, so it gets zero sticky range. Cost the month rail one commit, and it is the reason CSS sticky could never have worked for the long-bar chip payload. Sticky is already clamped to its containing block; a clip is not needed for push-out behaviour.
- **`[data-theme="light"] [style*="position: fixed"] input {…!important}` is still live** and still needed by `/admin`, `/wo-hub`, `/tasks`, `/clients`, the runner pages, `DailyOpsModal` and `LocationStrip`. It is scoped to exclude carved classes. **Delete it when the last of those migrates, not before.**
- **A carved recipe that paints a shadow needs an explicit light-side rule.** Dark-first recipes get captured by the legacy light overrides. Scripted check: every `.c-` rule with a non-`none` `box-shadow` must have a matching `[data-theme="light"]` rule. Two were found this way (`.c-control:active`, `.c-row.c-selected`).
- **`.c-sheet` gives raw `<button>`/`<input>`/`<textarea>` carved defaults.** This is a deliberate compromise for ~38 one-off controls inside migrated modals, and it is *not* the pattern being retired: the old layer matched inline-style **substrings across the whole document**; these are component-scoped element selectors visible from the markup. **Prefer primitives in new code.** Those controls had their inline `background` stripped so the scoped rules win without `!important` — don't re-add inline backgrounds there.
- **The `[style*=` metric recommended earlier was wrong.** 38 of the 54 occurrences are inside `@media print` (the WO print stylesheet) and have nothing to do with theming. **Track the legacy override layer instead: `[data-theme="light"]` selectors that do NOT contain `.c-` — 27 remaining as of Aug 1, down from ~66.**
- **`DailyOpsModal` lost its required `color` prop** and `TwoCheckbox` lost its optional one — per-studio colour is retired. `LocationStrip`'s `SectionLabel` still *accepts* `orange` but **ignores it**; clean up or restore deliberately.
- **A scripted token-swap is not a migration.** The first pass over the dashboard modals swapped tokens, fonts and borders by regex — which strips legacy styling but cannot *add* carved structure, producing "typography arrived, physics didn't". Daily Ops had to be redone applying recipes by hand. Migrate surfaces by applying recipes, not by find-and-replace.
- **Still un-migrated as of Aug 1:** admin, WO Hub, **WorkOrderPopup** (2,835 lines — the largest remaining piece), runner, `/tasks`, the welcome splash. The nav paints carved ground on *every* route, so those pages show a warm bar over the old ground until they migrate. (CRM and the calendar were completed Jul 31 – Aug 1; `webInquiryPulse` went with the CRM pass.)
- **`public/sop.html` was deliberately NOT updated**, though the end-of-session ritual in `CLAUDE.md` requires it: spec §1 explicitly fences that file off as a separate project. Staff notes for this work are owed once it merges.

**Added Jul 31 – Aug 1 (CRM, calendar, references):**

- **CRM migrated in full** — lead list, detail panel, clients, registrations, every modal, and the **seven shared components CRM renders** (`StaffPicker`, `StudioSelect`, `ClientPanel`, `RegViewModal`, `ContactPicker`, `ArtistPicker`, `PhoneInput`). *A page is not a surface; it is the page plus everything it renders* — the accent survived a "finished" CRM because those seven were missed.
- **Lead profile ported to `docs/design-refs/lead-profile-final.html`** — meta-line identity (`COD · source · age`), bare-Archivo name with focus-only affordance, `aka` well, CONTACT/SESSION/NOTES bands (flat wash, zero depth), one well recipe, segmented housings, calcline, Activity/Tags folds, footer delete.
- **V3 recipes added:** `.c-well`, `.c-band`, `.c-seg`, `.c-mini`, `.c-fold`, `.c-metaline`, `.c-artist-sub`, `.c-calcline`, `.c-returning`, `.c-danger`, `.c-nc-toggle`, `.c-pressed`.
- **Field geometry radius 14 / height 40 app-wide** (supersedes §7 "inputs 99px"; mock wins).
- **`--c-st-warm` violet → amber `#ffa94d`** — one token edit propagated to all 25 consumers with zero hardcoded literals, which is the first proof the token layer works.
- **Returning badge** on approved email-OR-phone match against `clients`, counting DISTINCT engagements from `bookings`.
- **Calendar** — status-fill chips, grid restored per the §10 exemption (row separators, day ticks, heavier week/month ticks), full-width location bars, chip payload in chip-ink, staffing bottom-right, **per-day staffing read from `studio_time_rows`**, long-bar tape labels.
- **Design references committed** — `docs/PRSFLO-DESIGN-SPEC.md` and `docs/design-refs/` were session-only and are now in the repo.

**Watch-outs added this period:**
- **The `[style*=` metric is WRONG and is retired.** 38 of 54 occurrences are in `@media print`. Track `[data-theme="light"]` selectors without `.c-` — **27 left, from ~66.**
- **Theme rules need the `[data-theme="light"]` prefix on EVERY selector in a comma group.** One missing prefix applied a 70%-white shadow in dark mode.
- **`:not()` chains inflate specificity** — a scoped default at (0,6,1) silently outranks a targeted rule at (0,1,1). Use explicit opt-out classes, not source order.
- **`clients.phone` holds MIXED formats** — `ClientProfile` writes digits-only, `/api/register` writes raw as typed. Any phone matching must normalise both sides; PostgREST can't, so narrow on the last 4 digits and compare exactly in JS.
- **Calendar per-day staffing is a §10 behavioural exception**, display-only, Eli-approved. Do not "fix" it by splitting runs in `projectBookingCards` — that edits the atomic WO save path.
- **A scripted token-swap is not a migration.** Regex retires legacy values; it cannot add carved structure. Apply recipes surface by surface.

**Files (added):** `app/(main)/crm/page.tsx`, `app/(main)/calendar/page.tsx`, `components/clients/*`, `components/crm/*`, `components/shared/{StaffPicker,StudioSelect,ClientPanel,RegViewModal,ContactPicker,ArtistPicker,PhoneInput}.tsx`, `docs/PRSFLO-DESIGN-SPEC.md`, `docs/design-refs/*`.

**Files:** `styles/globals.css`, `components/carved/index.tsx`, `components/layout/Wordmark.tsx`, `components/layout/Nav.tsx`, `components/PRSFloIcon.tsx`, `components/ui/SectionHeader.tsx`, `components/ui/StatusBadge.tsx`, `components/SopGate.tsx`, `components/dashboard/LocationStrip.tsx`, `components/dashboard/DailyOpsModal.tsx`, `app/(main)/page.tsx`, `app/(main)/dev-style/page.tsx`, `app/(auth)/login/page.tsx`, `app/(auth)/reset-password/page.tsx`, `app/runner/page.tsx`, `docs/working-conventions.md`, `CLAUDE.md`.

---

## v1.5.1 — Jul 30, 2026

**Runner couldn't open work orders on multi-day sessions. Mobile WO sheet layout.**

- **The runner hit "Work order not yet created — contact office." on a WO that plainly existed.** The hub resolved a booking's WO by asking *which work order has `booking_id` = this booking*. Since the July 2026 rebuild that question has the wrong shape: a WO save writes **several booking projection cards** (one per consecutive same-room run) and they all carry `work_order_id`, but `work_orders.booking_id` names only **one** of them — the original. So the original card opened fine and every other card dead-ended. Any multi-day or multi-room session was affected. Both the hub's `woMap` and the WO page's resolver now read the card's own forward link (`bookings.work_order_id`) first, falling back to the old reverse lookup for pre-rebuild rows.
- **The nav painted through the middle of the mobile WO sheet.** Nav is `z-index: 99999` and deliberately above all modals, so a sheet starting at `top: 0` doesn't cover it — it gets covered. The desktop branch has always used `top: 52` for exactly this reason; the mobile branch never carried it over. Mobile now offsets 52 as well (the Nav is 52px tall on mobile too — the 44px is the hamburger button *inside* the bar), and the inner containers switched `100dvh` → `100%` so they don't overflow by the nav's height and push the footer buttons off-screen.
- **Removed a leftover per-studio accent** on the mobile WO header. It tinted the header's bottom border by venue, and mapped `ameraycan` → `var(--hot)` — the **lead-temperature red** used everywhere else for danger, errors and cancelled sessions. Every Ameraycan work order opened with a 3px red bar and read as broken. Per-studio colour coding had already been removed across the runner, admin, LocationStrip and dashboard; this survived because its comment claimed to mirror the Runner Hub header, which had itself moved to a neutral 1px border in that same pass. The comment was stale, not the design.

**Migrations:** none.
**Watch-outs:** `work_orders.booking_id` is now a **fallback**, not the primary link — it is still load-bearing for create-idempotency and must not be dropped outside the planned Step 9. When adding any new booking → WO lookup, read `bookings.work_order_id`. And don't reintroduce venue colours without reintroducing them everywhere; if you do, don't borrow a token that already carries meaning.
**Files:** `app/runner/[studio]/page.tsx`, `app/runner/[studio]/wo/[id]/page.tsx`, `components/calendar/WorkOrderPopup.tsx`.

---

## v1.5.0 — Jul 29, 2026

**Security: PIN login taken down after a distributed brute-force attempt.**

- **The incident.** `POST /api/auth/pin` took sustained guessing from **~50 distinct IPs** at roughly one attempt per second — spread deliberately so no single IP carried enough load to trip the per-IP lockout. Found by chance in the Vercel request log; nothing in the app reported it.
- **Why it was worth attacking.** `verify_staff_pin(p_pin)` takes **only the PIN** — no username, no email — and matches it against every staff row at once. With 4 digits (10,000 combinations) and ~10 provisioned accounts, **any random guess had roughly a 1-in-1,000 chance of hitting a real account.**
- **The bug that made it cheap.** The lockout wrote `fail_count: willLock ? 0 : nextCount` — **resetting the counter on lockout**. Five fails → 30s lock → counter back to zero, forever. ~600 attempts/hour/IP, and the escalation the code appeared to have was unreachable.
- **Fixed:** counter only ever climbs; lockout escalates `30s → 2m → 10m → 60m`; forgiveness is a **6-hour quiet period since the last failure** (`DECAY_MS`), not surviving a lockout. New append-only `pin_login_failures` (ip, user_agent, outcome) — `pin_login_attempts` holds one row per IP and is deleted on success, so it can never answer "what happened last night". Login countdown humanised (`3600s` → `60m`).
- **Then taken down entirely.** The app is not live yet (a handful of real users), which reverses the cost/benefit: all `staff_pins` rows deleted, all sessions revoked, everyone moved to email + password. `PIN_LOGIN_ENABLED = false` in `app/(auth)/login/page.tsx` hides the numpad and defaults the screen to email — with zero PIN rows the pad could only fail silently and look like a broken app.
- **`scripts/set-one-password.mjs`** — sets a known password on one account via the admin API, no email. Written because Supabase's built-in sender caps at ~2 messages/hour and that cap was reached with a manager locked out mid-shift. Refuses macOS **curly quotes**, which bash passes through as literal characters — the first real run set a password *including* the quote marks and login failed while `auth.users` looked perfectly healthy.
- **Also shipped:** the registration ID viewer no longer auto-downloads files (`isDoc = !isImagePath(...) || imgFailed` conflated "is a PDF" with "the image failed to load", so a failed `<img>` rendered an `<iframe>` at a format the browser can't display inline — which makes it download). Now `isPdf` gates the iframe, with an honest HEIC fallback panel. Client-facing forms (`/register/:token`, `/inquiry`) forced dark; `/register/view/:clientId` excluded as it's a white print sheet.

**Migrations:** `20260729140000_pin_login_failures.sql` — **run**. No insert policy by design: the route writes with the service-role key (which bypasses RLS), so nothing holding a browser token can flood or forge the log. SELECT is owner/manager only.

**Watch-outs:**
- **Staff Supabase passwords are random 32-char strings from `set-staff-passwords.mjs` that nobody knows.** Any design that throttles or disables PIN login *globally* therefore locks out the entire team with no recovery path. A global rate limit was proposed and withdrawn for exactly this reason.
- **Supabase silently falls back to the project Site URL** when a `redirectTo` isn't on the Redirect URLs allowlist. Reset emails were going to `http://localhost:3000` even though the code correctly hardcodes production. Fixed in the dashboard; would have hit every staff member.
- **Vercel Bot Protection is set to Challenge.** It challenges non-browser traffic — which the two Vercel Crons also are. Confirm `auto-demote` (09:00) and `reset-needs-action` (15:00) still run.
- The lockout cap is **60 minutes on purpose**. Staff at one studio share a public IP; an unbounded lock would let one runner's mistype take a room offline mid-session. Don't "harden" it without solving the shared-IP problem first.
- `PIN_LOGIN_ENABLED` is the single flip to bring PINs back. Nothing else needs changing — the PIN code paths are untouched.

**Files:** `app/api/auth/pin/route.ts`, `app/(auth)/login/page.tsx`, `scripts/set-one-password.mjs`, `components/shared/RegViewModal.tsx`, `app/layout.tsx`, `supabase/migrations/20260729140000_pin_login_failures.sql`.

---

## v1.4.3 — Jul 29, 2026

**DEV page restructure + floating-panel fixes.**

- **Errors moved from Admin → DEV**, and gated to **Eli's accounts only** (`srv2129@gmail.com` / `eli@paramountrecording.com`), matching the CRM Campaigns gate. Deliberately narrower than the `app_errors` RLS policy, which still allows owner/manager — this only hides the surface. Raw stack traces in front of staff invite alarm about failures that are already handled, and it's a developer tool, not an operations one.
- DEV page rebuilt with a **left sidebar mirroring the Admin page**, so the two internal tool pages navigate identically. Sections: Feedback (any staff) · Testing (PIN) · Errors (Eli).
- **Floating tester: "Continue" always opened at item 1.** The positioning effect ran on batch-id change alone, at which point `results` was still empty because the fetch hadn't resolved — so "first untested" always computed as item 1. It now waits for `loading` to finish and fires once per batch via a ref, so it can't jump the tester mid-tap when a verdict lands.
- **The header counter looked stuck.** It showed `tested/total` (verdicts recorded), which reads as a position indicator that doesn't move with Prev/Next. Now shows both, labelled: `Item N of 38` and `N done`.

- **Third-party error noise filtered.** `window.onerror` catches everything on the page, including browser extensions and iOS webviews probing for native bridges (`window.webkit.messageHandlers`). Those aren't our bugs and can't be acted on, and an error log nobody trusts is one nobody reads. `ErrorReporter` now drops a small allowlist of provably-external patterns: the webkit bridge probe, opaque cross-origin `Script error.`, and the benign `ResizeObserver loop` warning.

**Migrations:** none.
**Watch-outs:** conflating "where am I in the list" with "how many are done" is the kind of thing that reads as a bug even when the number is correct. Label counters. Only add to `IGNORED_ERROR_PATTERNS` for errors provably not ours — the filter is there to protect signal, not to hide failures.

**Confirmed from the live error log (Jul 29):** the error-boundary entry read `cannot add 'postgres_changes' callbacks for realtime:test-results-wo-runner-2026-07 after 'subscribe()'` — note the channel name with **no instance suffix**. This is the exact mechanism behind the duplicate-channel bug: supabase-js hands back the *same already-subscribed channel object* for a duplicate name, and calling `.on()` on it after `subscribe()` throws. The unique-name-per-mount fix in v1.4.2 addresses it directly.

**Files:** `app/(main)/feedback/page.tsx`, `app/(main)/admin/page.tsx`, `components/dev/TestingFloater.tsx`, `components/ErrorReporter.tsx`.

---

## v1.4.2 — Jul 29, 2026

**Testing tooling fixes + failure export.**

- `useTestResults` named its realtime channel `test-results-${batchId}`, but the hook mounts in **three** places simultaneously (a card per batch, the review view, the floating panel). Same batch → duplicate channel names on one table → the error boundary Eli hit. Each mount now appends a module-level sequence number.
- Removed two `!` non-null assertions on `TEST_BATCHES.find(...)`. A stale batch id in `sessionStorage` (or a batch removed in a later deploy) would have thrown and taken the whole page down.
- Floating tester: notes moved **above** the verdict and are always visible; the note now saves *with* the verdict. Previously "Save note" defaulted `status` to `'fail'`, writing a verdict nobody chose. Navigation is explicit Prev/Next, with **Next blocked until a verdict exists**; auto-advance removed so a tester can go back and change an answer. Note drafts are held per item so moving between items never loses typing.
- **Copy for Claude** on Admin → Errors, and **Copy failures + notes** on a test batch review. Claude has no database access, so without an export the diagnosis loop depends on retyping or screenshotting stack traces — which is where the URL, `meta.source` and exact message get dropped.

**Migrations:** none.
**Watch-outs:** the `status` column on `test_results` is NOT NULL, which is why a note can't be saved without a verdict. If a "note only, decide later" flow is ever wanted, that column has to become nullable first.
**Files:** `hooks/useTestResults.ts`, `components/dev/TestingFloater.tsx`, `components/dev/TestingSection.tsx`, `components/admin/ErrorsSection.tsx`.

---

## v1.4.0 – v1.4.1 — Jul 29, 2026

**DEV tab: staff feedback + PIN-gated test batches. Error checks across the runner WO.**

- Nav `Feedback` → **`DEV`**; route stays `/feedback` (renaming would break bookmarks for no gain). The page is a tab shell; the existing feedback board moved verbatim into a `FeedbackBoard` component.
- **Test batch definitions live in CODE** (`lib/testBatches.ts`), only verdicts in the database (`test_results`). A batch is authored in the same commit as the work it covers, so checklist and feature can't drift, and no migration is needed per batch. Item `id`s are **half the results key — never rename one after testing starts** or its verdict is orphaned.
- Testing lands on **batch cards** with status *derived* from results (Not started / N tested / Done · N broken), so it can't go stale. This replaced a planned "active/done flag" — derived state needed no flag.
- **Floating tester panel** in the `(main)` layout: one item at a time, draggable with a clamped position, minimises to a pill, position persisted. Deliberately **not on `/runner`** — runner testing happens on a phone with the checklist on a computer, so a panel there would only cover the UI under test. Being in `(main)` also keeps it off `/login`, `/register`, `/inquiry`. Items carry a Phone/Desktop badge (`deviceFor()`).
- **Runner WO error checks.** `handleSaveChanges` called `router.push` back to the studio hub **unconditionally with no writes checked** — a save that failed on flaky studio wifi bounced the runner away believing their shift was recorded. It now collects each write's error, reports once, and stays on the page. Also wrapped: session notes, equipment condition + notes, date reorder, and both needs-attention photo writes (previously `console.error` only, invisible on a phone).

**Migrations:** `20260729120000_test_results.sql` (one table, unique on `(batch_id, item_id)`).
**Watch-outs:** the testing PIN is a **soft gate, not security** — everything behind it is already readable by any signed-in staff under RLS. Don't let that pattern spread to anything that matters.
**Files:** `app/(main)/feedback/page.tsx`, `components/dev/*`, `hooks/useTestResults.ts`, `lib/testBatches.ts`, `app/runner/[studio]/wo/[id]/page.tsx`.

---

## v1.3.0 – v1.3.2 — Jul 29, 2026

**Runner WO readability, staff reassignment, admin batch edit.**

- Runner Studio Time table: type 9–10px → 11–12px, numbers off `--text2`, cells centred, **Date + Studio frozen** (`position: sticky`), **Studio column added** (it never existed — the cause of a false "duplicate rows" report), zebra **by day** not by row, **today-only default** with an `All N days` toggle. Filtering is render-only; the save loop iterates all rows so hidden-day edits still save.
- Runner staff reassignment: pill → **Change** → sheet with a role-filtered roster. **Single-day only** — bulk editing from a shared phone would rewrite days the runner can't see.
- Admin **Batch Edit** panel: scope *All days* or *Date range*; per-field checkboxes for room, times, rate + type, OT, staff, session info. **Unticked fields are never written.** Skips standalone staff rows and `admin_locked` rows. Routes through `updateStRow` so all derived billing recalculates through one path. Local-first — Cancel reverts the whole batch. Replaced per-cell fill-down arrows.
- Staff times now follow session times **unless independently set** (the test is whether the staff time still equals the session's previous time).

**Migrations:** none.
**Watch-outs:** sticky cell backgrounds **must be opaque** — passing the row's translucent tint let scrolling columns bleed through the frozen ones. They composite the tint over `var(--surface)`.
**Consolidations:** `getLocalToday` → `lib/time.ts` (was byte-identical in **five** files; timezone-sensitive date maths duplicated six ways). Runner table's `ST_GRID` column template defined once (was three copies, so header and body could drift out of alignment).

---

## v1.2.0 – v1.2.1 — Jul 28–29, 2026

**Staffing chosen on the lead; runner PIN provisioned.**

- `leads.staff_role` + `leads.staff_name`, `bookings.staff_mode`. Staffing is picked on the lead (Eng / Asst / **No Staff** + optional roster name, free text allowed) and seeds every WO studio-time row. **`leads.engineer_needed` is now vestigial** — backfilled, unread, drop in a later cleanup.
- `studio_time_rows.eng_role` default flipped to **`assistant`** — an engineer is the exception. Every default was flipped in step across seven places (`seedStudioTimeRows`, `normalizeStRow`, `addStRow`, `addEngRow`, `clearEngRow`, the Seed panel, `buildBookingProjection`).
- Runner PIN: the profile and `staff_pins` row existed but **`auth_user_id` was NULL**, and `set-staff-passwords.mjs` explicitly *skipped* rows without one — so re-running it could never fix the runner. The script now creates (or adopts) the auth account and links it. One PIN pad, role-aware landing: runners → `/runner`.
- Runner lockout: `AuthGuard` bounces `runner` sessions out of the internal app before render.

**Migrations:** `20260728210000_studio_time_rows_eng_role_default_assistant.sql`, `20260728220000_lead_and_booking_staffing.sql`.
**Watch-outs:** `bookings.staff_mode` is an **explicit column, not overloading `engineer_status`** — that column already defaults to `'not_needed'`, so a calendar-made booking and a deliberately unstaffed one would be indistinguishable. Also: `buildRowPayload` used to write `eng_role` only inside its `if (rate or name)` branch, silently dropping the role on the "engineer, TBD" case.
**Architecture decision:** ONE app, not a separate runner app/URL. RLS already grants the runner role nothing on `leads`/`clients`/`client_contacts`/`registration_tokens`/`engineers`/`qc_reports`/`srs_log`, so the CRM was never exposed. Forking would duplicate the WO's studio-time model, seeding and atomic RPCs — the highest-risk code in the repo.

---

## v1.1.0 – v1.1.1 — Jul 28, 2026

**CRM batch: shared Asst Mgr tasks, registrations database, lead date ranges, rename propagation.**

- **Asst Mgr tasks shared.** Root cause was RLS, not UI: the policy let an own-only role read only rows where `assigned_by`/`assigned_to` was their own profile, so Isaac could not SELECT a task assigned to Quinn *at the database level*. Added a peer clause via `is_task_peer(uuid)`. The client-side `.or()` filter was **removed** — it re-implemented the policy in narrower form and was what hid the teammate's task.
- New CRM **REGISTRATIONS** tab (search + date range + 25/page), pending-reg banner moved to CRM page level, **Copy Address** mailing block on registration records.
- `leads.session_end_date` for multi-day holds; the calendar seeds `bookings.end_date` from it.
- **Client renames propagate** (`lib/propagateClientRename.ts`) to `bookings` and `leads` by `client_id`, and to `bookings.ordered_by` by `anr_contact_id`. **Names only** — artist is per-session for a label, and contact details record who was reachable at booking time.
- **First/last are two separate fields anywhere a person's name is edited** (standing convention). Individual client profiles gained real First + Last fields; a combined-only name can't propagate without guessing where to split it.
- Start Booking restored to the lead detail; **the lead is marked booked when the SESSION IS SAVED**, not when the button is pressed, so opening a WO to check a rate and backing out doesn't close a lead out.
- Shared `clients` realtime channel (`hooks/useClientsVersion.ts`) — four consumers, one subscription.

**Migrations:** `20260728190000_leads_session_end_date.sql`, `20260728200000_dashboard_tasks_peer_role.sql`.
**Watch-outs:** don't re-add a client-side `assigned_to`/`assigned_by` filter to the own-only fetchers in `lib/tasks.ts`; those queries intentionally let RLS do the scoping. The lead→WO link is component state only, so an abandoned-then-reopened WO won't mark the lead — a durable `bookings.lead_id` is scoped into Step 9.

---

## Earlier

Before v1.1.0 the project wasn't version-numbered. See `docs/PROJECT_LOG.md` for the full session-by-session history, and `docs/PRSFlow-Tech-Stack.md` → Done table for the feature inventory.
