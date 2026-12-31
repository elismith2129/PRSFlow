# PRSFlo — To-do (standing list)

*One list, kept current. Session notes in PROJECT_LOG.md say what happened; this
says what's still owed. Add when something is parked, strike when it ships
(move it to the CHANGELOG), and date every line so stale items are obvious.
Newest at the top of each group.*

## Work order on the phone (Dec 30, v1.70.0)

- [ ] **Look at it on a phone.** Not seen by Claude. Send a screenshot of the ADD form (Calendar, + Add on a room): title, status row, client box, session type, booking notes. Anything cramped or spilling gets a second pass. *(Dec 30)*
- [x] ~~Eli to rule on the read-only summary card~~ Ruled Dec 30: "i dont want to change anything other than this input form." Existing phone work orders are back to the read-only card (v1.70.1).
- [ ] **Rentals on a phone** is wider than the screen and scrolls sideways; its fourth column is cut off in the Dec 30 screenshot. Hidden while ADDING (v1.70.1), unchanged on existing work orders. Say if it should stack. *(Dec 30)*
- [ ] **The strip above the phone sheet** is blank when the page is scrolled. Could be reclaimed (sheet to the very top) if the phone bar is hidden while a work order is open. *(Dec 30)*
- [ ] **Manager SOP** phone pictures of the work order are now out of date. Next SOP pass. *(Dec 30)*

## Billing search by payment (Dec 30, v1.69.0)

- [ ] **Look at it in a browser.** Not seen by Claude. Search a card's last four, a memo and an amount; the chip after the client name should say which payment matched and should not push the row taller. *(Dec 30)*
- [ ] **Tell Lori** it is in, and that it only finds what was typed in the Memo and Last 4 boxes. *(Dec 30)*
- [ ] **Billing SOP:** the search section does not mention payments. Next SOP pass. *(Dec 30)*
- [ ] **Not built:** finding a billing (label) invoice by cheque or ACH number. Mark paid records no payment line, so there is nothing to search. Say if wanted. *(Dec 30)*

## Staff logins in the app (Dec 30, v1.68.0)

- [x] ~~Run the staff SQL~~ Run and pushed Dec 30 (the Staff tab loaded and worked).
- [x] ~~Elise~~ Eli removed her from Hiring › Staff on Dec 30: 'i actually removed her in the app'. First live use of Remove access.
- [ ] **Look at it in a browser.** Not seen by Claude, and built without a mock. The Dec 30 Staff test batch. First: add a test person, sign in with the PIN on a phone, freeze, try the PIN, unfreeze, remove. *(Dec 30)*
- [ ] **Eli to rule:** can Fernando remove access and deal PINs, or owners only (today: owners only). *(Dec 30)*
- [ ] **Eli to rule:** close the one-hour gap. A person removed while signed in keeps a working token for up to an hour (their page closes on its next load). Tightening `get_my_role()` ends it at once; needs the live definition read first. *(Dec 30)*
- [ ] **Not built:** a record of who removed or froze whom; a sign-in log (counts per person); removing from a Separation case in one click; editing a name or email. Say if wanted. *(Dec 30)*
- [ ] **Billing/manager SOPs** do not mention Staff (owner only). Add to the owner notes at the next SOP pass. *(Dec 30)*

## Campaign cards (Dec 30, v1.66.0)

- [ ] **Look at it in a browser.** Not seen by Claude. The picture fills the top of each card; the scheduled card shows its time and Cancel on the picture; five numbers along the bottom; tap opens the people. The four items in the Dec 30 test batch. *(Dec 30)*
- [ ] **Eli to rule if wanted:** scheduled chip is dark, the mock drew amber. *(Dec 30)*
- [x] ~~v1.66.1 picture window~~ Replaced in v1.66.2: fills the width, square window, scrolls.
- [ ] **v1.67.0 people window: run the SQL first, then look at it.** `20261230120000_contact_list_adds.sql` BEFORE the push, read-back 1 / 3 / 1. Not seen in a browser by Claude. The four people-window items in the Dec 30 test batch. *(Dec 30)*
- [ ] **Take off for good, for anyone.** Eli, Dec 30: "so we cant remove people either?" Today only a hand-added person can be taken off a list for good. Offered: Off <list> for good (a stored removal that beats the rule) and Never email this person (a block, like an unsubscribe). Eli: "well come back." Needs a small SQL change to `contact_list_adds` (or a sister table). *(Dec 30)*
- [ ] **Eli to rule if wanted:** a new address is saved as a contact even when added for one send; Take off is this send only for people on a list by rule. *(Dec 30)*
- [ ] **Not built:** a place on the Contacts tab to see everyone added by hand, and add from there. Today it is only reachable from New campaign. *(Dec 30)*
- [x] ~~Resend plan allowance~~ Eli upgraded to Pro on Dec 29/30: 50,000 a month, no daily cap.
- [ ] **First real campaign: stage it.** Active clients, then Lapsed, then Never booked, checking Bounced between each. *(Dec 30)*

## Backup hotfix (Dec 29, v1.64.2)

- [ ] **Re-run Daily Backup by hand** after the push (GitHub → Actions → Daily Backup → Run workflow) and check both steps go green. If the Sheet step is still red, its log now says why; paste it. *(Dec 29)*
- [ ] **Ask billing:** did the billing hub show "Loading invoices failed" or an empty list in the last few days? Same code, same limit. *(Dec 29)*
- [ ] **Check the 1,000-row cap.** Compare `select count(*) from studio_time_rows` with what the hub loads; if the project's max-rows was never raised, long reads elsewhere may be cut short without an error. *(Dec 29)*
- [ ] **Not audited:** other reads that put every id in one request (`.in(…, allIds)`) will hit the same wall as tables grow. *(Dec 29)*
- [ ] **Workflow housekeeping:** move `actions/checkout` and `actions/setup-node` off v4 to clear the Node 20 warning. *(Dec 29)*

## The menu without drop-downs (Dec 28, v1.64.0)

- [x] ~~Run the menu SQL~~ Confirmed Dec 29 (1 table, 3 policies). It may not have applied on Dec 28: the same pop-up failure. Edit menu would not have saved until then.
- [ ] **Look at it in a browser.** Not seen by Claude. First: the More panel sits beside the menu and is not cut off; the phone drawer; nothing scrolls. The six Menu items in the Dec 28 test batch. *(Dec 28)*
- [ ] **Tell the office** the menu changed and that Settings → Edit menu lets them choose their own. A memo, or it will read as pages going missing. *(Dec 28)*
- [ ] **Billing SOP chapter 01: the picture of the rail** is the pre-October one. Words fixed in v1.64.0; the picture goes in the redraw pass (Nov 18 item). *(Dec 28)*
- [ ] **Eli to rule if wanted:** different default main pages per role (billing with Petty Cash in the menu, say). Today everyone starts from the same nine and changes their own. *(Dec 28)*
- [x] ~~Eli to rule on `docs/design-refs/rail-flat-options.html`~~ Ruled Dec 28: A as drawn, with a per-person setting. B (all 22 flat) measured about 800px and does not fit his 728px window.

## Contacts and campaigns rework (Dec 28, v1.63.0 = stage 1 of 4)

Mock and rulings: `docs/design-refs/campaigns-options.html`.

- [x] ~~Everyone read 2,070, not 2,125~~ Explained Dec 28 from Eli's screenshot: about 55 email fields hold text that is not an address. Not a bug.
- [ ] **About 55 email fields hold junk or a typo** (7 of them on client accounts, which is why the no-email list reads 53, not 46). The client ones are on the no-email list. A query to list the lead ones is in the Dec 28 chat if Eli wants to rescue the typos. *(Dec 28)*
- [ ] **The Texting view is unmounted (v1.63.1).** A STOP taken by phone has nowhere to be recorded until it is back. Remount `TextingListView` before any texting is built. *(Dec 28)*
- [ ] **Run the Dec 28 test batch.** Nothing here was run against live data. First check: Everyone reads about 2,125 and the tab number about 46. *(Dec 28)*
- [x] ~~Run the campaigns SQL~~ Ran Dec 29, read-back 9 / 2 / 13 / 1.
- [x] ~~Vercel: set `NEXT_PUBLIC_APP_URL`~~ Done by Eli Dec 29, redeployed.
- [x] ~~Resend hookup for results~~ Done by Eli Dec 29: webhook, `RESEND_WEBHOOK_SECRET`, open and click tracking on `links.paramountrecording.com` (Pixelgate added the CNAME, verified 2:10 PM).
- [ ] **Check the Resend plan's allowance** before a list of 2,000. Out of quota stops the send part-way and leaves the rest queued (Finish sending resumes). *(Dec 28)*
- [x] ~~First real use~~ Dec 29, Eli: flyer, test, send to one, unsubscribe over a tracked link. Worked.
- [ ] **Still not run:** Upload HTML with pictures, schedule 15 minutes out, schedule and cancel, the nudge cron, a send over 100, and whether Delivered / Opened / Clicked count in the archive. *(Dec 29)*
- [ ] **Vercel says "DNS Change Recommended"** on prsflow.paramountrecording.com. Eli asked to be reminded. Click the amber button, send what it shows, and it goes to Pixelgate. Advisory; the site works. *(Dec 29)*
- [ ] **Can Resend leave the Unsubscribe link untracked?** With click tracking on it goes through `links.paramountrecording.com`. Claude owes Eli an answer before the first big send. *(Dec 29)*
- [ ] **Overseas contacts.** The setup follows US law. Canada and Europe generally want permission first; a lawyer's question if the list has many. *(Dec 29)*
- [ ] **A put-back-on-the-list button.** Done by hand in SQL on Dec 29 for Eli's own address. Not built. *(Dec 29)*
- [ ] **Resend Forge:** revisit when it supports open and click tracking. *(Dec 29)*
- [ ] **Flyer headline above the picture?** Eli: leave the order for now. *(Dec 29)*
- [ ] **Eli to confirm the footer address:** 6245 Santa Monica Blvd, Los Angeles, CA 90038 (`STUDIO_POSTAL`, `lib/campaignEmail.ts`). It prints on every campaign. *(Dec 28)*
- [ ] **Delete two dead files** at the next cleanup: `components/crm/CampaignsPanel.tsx` (unmounted) and the body of `app/api/send-campaign/route.ts` (410 stub). Needs the delete prompt. *(Dec 28)*
- [x] ~~Run the audience + schedule SQL~~ Ran Dec 29 in the same box.
- [x] ~~Scheduling a send; more than one list; hand-picked people~~ Built Dec 29 into v1.65.0 on Eli's ask.
- [ ] **Eli to know:** a scheduled send is frozen when scheduled (people who inquire afterwards are not added), and cancelling a big one takes a few minutes; a half-finished cancel still sends the rest. *(Dec 29)*
- [ ] **Not built:** recurring sends; saving a hand-picked list to reuse; re-subscribing someone from the app; storage cleanup of old drafts' pictures. Say if wanted. *(Dec 29)*
- [x] ~~Stage 2: send · Stage 3: metrics · Stage 4: the monthly nudge reminder~~ Built Dec 28 as v1.65.0.
- [ ] **Eli to rule on Claude's list definitions** (PROJECT_LOG Dec 28, "Claude's calls"): who counts as a client, Active = 180 days or upcoming, who the nudge leaves off. *(Dec 28)*
- [ ] **Parked by Eli:** the nudge's discount ("figure this out later"). When there is one, staff apply it as the existing work-order discount. *(Dec 28)*
- [ ] **Text size across the app.** Eli called both Contacts tabs too small (Dec 28). Fixed there (v1.63.2, v1.64.1, and the page's 90% zoom removed). The CRM page still runs at 90% zoom with 11px lists; ask before changing it, staff use it all day. *(Dec 28)*
- [ ] **Sweep older pages for explaining sentences** and move them behind the "?" (new house rule, Dec 28). The Texting list still has one under its header. Not done here: one change at a time. *(Dec 28)*
- [x] ~~Opt-in or opt-out for business lists~~ Settled Dec 28 as opt-out (everyone is emailable until they unsubscribe), Claude's call under CAN-SPAM. Say if a business list should be opt-in only.

## Are the staff duties working? (Dec 22, raised by Eli)

- [ ] **Eli to rule on the duty list.** The red miss lines are off his page (v1.62.1), but the duties still run and still go red for the manager. He says staff are not using them. Before changing anything, run the completion-rate query Claude gave in chat (Dec 22) to see which duties are actually ticked. *(Dec 22)*
- [ ] **Valley checks moved to another staff member** and are "less structured" now. In the app they are still a manager-seat duty, so they will read as missed forever. Reassign the duty, change what it asks for, or retire it. *(Dec 22)*
- [ ] **Not changed:** the 8:50 AI briefing and the Full briefing window can still mention a staff miss to Eli. Say if those should go quiet too. *(Dec 22)*

## Add from the phone + holds wait for Save (Dec 21, v1.62.0)

- [ ] **Run the Dec 21 phone test batch** on a real phone and on desktop. Not run against live data. *(Dec 21)*
- [ ] **Watch the Removed holds tab** in the billing hub. Every new booking that is opened and cancelled is listed there. If it gets noisy, the fix is a small migration (a draft flag + a discard that skips the log); it needs Eli's ruling because it means a never-saved booking is deleted without being kept. *(Dec 21)*
- [ ] **Eli to rule:** if a phone dies or a tab is force-closed mid-form, the empty hold stays on the calendar. Add a cleanup for never-saved empty holds, or leave it? *(Dec 21)*
- [ ] **Not built:** + Add on the desktop Day view (desktop still uses double-click on the grid). Say if wanted. *(Dec 21)*
- [ ] **Known:** while a new booking's form is open, its empty hold shows on the calendar and TV walls. It goes when the form is cancelled. *(Dec 21)*

## CRM notes follow the booking (Dec 21, v1.61.0)

- [ ] **Run the Dec 21 test batch** on the live app. Nothing here was run against real data. The four cases: one fresh lead pulls silently · two leads show the list · a lead with no account fills the new-client card · no lead behaves as before. *(Dec 21)*
- [ ] **Eli to rule:** a client's ONLY open lead pulls silently when it is under 30 days old or asks for the day being booked; an older one shows the list with one row. Right window, or always pull / always ask? (`FRESH_LEAD_DAYS` in `lib/leadPull.ts`.) *(Dec 21)*
- [ ] **Eli to rule:** on a label, a lone lead for a different artist than the session shows the list instead of pulling. Fine? *(Dec 21)*
- [ ] **Known gap:** a lead with no client link, for a person who does have an account, is found only if staff pick the lead row in the search, not the client row. Fix would be matching by phone/email when the client is picked. Not built; ask if it shows up. *(Dec 21)*
- [ ] **Only notes are pulled.** Rate, dates and staffing on the lead are not copied when the session starts on the calendar (Start Booking does copy them). Say if they should be. *(Dec 21)*

## Nadine's on the calendar + TV wall (Dec 16, v1.60.0)

- [ ] **Point the Nadine's TV at** `http://paramountrecordingla.com/prsflow-display/prs-nadines` (after the push). Check it in a laptop browser first. *(Dec 16)*
- [ ] **If that TV is not on a network the WordPress host has whitelisted**, the 15-second poll can hit "429 Too Many Requests" (see `docs/TV-DISPLAY-BRIEF.md`) — ask the host to add that building's IP. *(Dec 16)*
- [ ] **Eli to rule:** a Nadine's booking is a normal Paramount booking (work order, billing hub, Paramount runner hub and daily ops). Fine as is, or does Nadine's need its own event type / stay out of the runner hub? *(Dec 16)*
- [ ] **Room rate for Nadine's** — none on file; add one in Admin → Room rates if it should prefill. *(Dec 16)*
- [ ] **Print one Nadine's work order PDF** and check "PRS Nadine's" fits the Studio column. *(Dec 16)*

## Nadine's design tracker (Dec 7, v1.59.0)

- [ ] **Run the migration** `20261207120000_design_tracker.sql` before the push; expect `tables_ready = 6`, `settings_rows = 1`. Safe to re-run if the first draft was already run. *(Dec 7)*
- [x] ~~Read and sign the agreement in Setup~~ the in-app agreement was removed Dec 8 (v1.59.1). *(Dec 8)*
- [ ] **The contract is a PDF now** (`Nadines Design Consulting Agreement.pdf`, delivered in chat Dec 8). Claude wrote it; no lawyer has read it. Fill in the names, both sign, each keep a copy. *(Dec 8)*
- [ ] **Send her the link to her own phone or email.** With no agree screen, whoever has the link is in; Setup → New link kills an old one. *(Dec 8)*
- [ ] **Unused in the database since v1.59.1:** `design_agreements`, and `client_legal_name` / `client_address` / `client_phone` / `client_email` on `design_settings`. Drop them in some later migration if they ever bother anyone. *(Dec 8)*
- [ ] **First run on the preview:** `/nadines` → Design → Setup: type her name, check the six numbers against the signed agreement, Turn on her link, open the link in a private window. Then the Dec 7 test batch. Nothing that touches the database was run by Claude. *(Dec 7)*
- [x] ~~Confirm Eli's role is `owner` or `manager`~~ Eli, Dec 7: "im the owner". Not read from the database by Claude; if Design says "could not load" after the migration, check here first. (`select role from user_profiles where email = 'eli@paramountrecording.com'`). The design tables are owner/manager by RLS; any other role sees "could not load". *(Dec 7)*
- [x] ~~Which workflow doc is current?~~ Eli, Dec 7: Claude always gives the terminal command and Eli pushes. `CLAUDE.md` → Commands corrected. Still stale: the comment block at the top of `scripts/push.sh`. *(Dec 7)*
- [ ] **Not built, ask if wanted:** a photo per item · a receiving check (arrived damaged / wrong) and punch list · a printable item schedule (PDF) · her hours as a monthly invoice summary. *(Dec 7)*
- [ ] **Delete `.dt-test.mts`** from the repo root if it is still there (a scratch test file Claude could not remove; it is in the Dec 7 hand-off line). *(Dec 7)*

## Room lock (Nov 19, v1.58.0)

- [ ] **Run the migration** `20261119150000_room_locks.sql` before the push; expect `rooms_ready = 11`. *(Nov 19)*
- [ ] **Build and install the Studio A agent** — Room lock → Studio A → Set up this room → paste the line on Eli's Mac → AirDrop the Desktop folder to the room → README. Try it on Eli's own Mac first. *(Nov 19)*
- [ ] **Test list for Studio A:** dot goes green · 30-min warning shows the banner · Lock now covers every screen · **press spacebar while locked — does Pro Tools play?** · blind PIN + Return clears it · Unlock from PRSFlo clears it · restart the Mac while locked — does it come back locked? · pull the network cable while locked — PIN still works? *(Nov 19)*
- [ ] **Turn `testEscape` off** on a room once it is trusted (rebuild with it false). *(Nov 19)*
- [x] ~~Lock-screen wording~~ — look B picked and built, v1.58.4. *(Nov 19)*
- [ ] **Real logo file** — the lock screen draws a redraw of the wave lockup. Put Eli's file at `scripts/room-lock/logo.png` (dark on clear), rebuild, reinstall. *(Nov 19)*
- [ ] **Warning banner wording** — still "Session ends in … see the front desk to add time"; match it to the lock screen? *(Nov 19)*
- [ ] **Next round:** start the warning automatically 30 minutes before the booked end on the work order. *(Nov 19)*
- [ ] **Phase 2 (Eli):** QuickBooks merchant-services payment link on the lock screen. *(Nov 19)*
- [ ] **Parked:** speaker / headphone cut (mute relay after the console; power relay on the headphone amp). Until then a client's own laptop and the aux cord still make sound. *(Nov 19)*
- [ ] **Hardening before real use:** room sessions on a non-admin macOS account; SOP page for staff. *(Nov 19)*

## Wrap-up, Nov 18 — the open threads in one place

- [ ] **Invoice quick view on the billing hub** — mocked (`docs/design-refs/invoice-quick-view-options.html`: A popover under a PDF chip beside the WO number, B right-hand drawer that steps through rows). Claude's lean: B. **Eli's pick owed**, then build. *(Nov 18)*
- [ ] **TV walls — the real path is the WordPress plugin.** The Nov 11 diagnosis was wrong in one respect: there is no display machine in the buildings and `scripts/display-proxy.mjs` is not what the panels use — they reach PRSFlo through the `prsflow-display` plugin on paramountrecordingla.com (`wordpress/prsflow-display-proxy.php`). The Nov 11 outage was that site's `nav-forge` plugin fatal-erroring (host log), not the Vercel firewall. **Still to do:** move the shared `/display/probe` poll and the don't-park-on-5xx retry into the PHP plugin; retire the Node script (or mark it dev-only in its header). *(Nov 18)*
- [ ] **Calendar ↔ CRM linked string (v1.57.0) — tell the front desk**: a hold now needs a client on file before it saves; Start Booking on a lead with a hold reads Open Hold. *(Nov 18)*
- [ ] **Business registration (v1.56.0) — send one real link** (see the group below). *(Nov 18)*
- [ ] **Billing SOP walkthrough** is now four versions behind (Deleted WOs tab, Total + Balance, Notes button, × delete day / + Add room, PO requested, bounced COD → Needs review). One redraw pass. *(Nov 18)*
- [ ] **"To run" groups from Oct 13–28 below** — Eli to confirm which of those migrations actually ran (`select * from pg_policies` / `\d` the tables) and strike them; the list has grown past what anyone will read. *(Nov 18)*

## Business registration (Nov 16, v1.56.0)

- [ ] **Send one real business link and read it back** — pick a Billing lead, Send Reg → Business, fill it as the label would, then check the client: contacts on the profile, AP card on a work order says PO / send method, Registration Record shows the business block. *(Nov 16)*
- [x] ~~**Campaign lists and `email_opt_in`**~~ Closed Dec 28 (v1.65.0): opt-out model, `email_suppressions` is the live list. `clients.email_opt_in` is recorded at registration and not used to gate a send.
- [ ] **Registration page skin** — kept the old Syne/lime look on purpose ("old ui but info is good"). Reskin to the app's look when there is a quiet day. *(Nov 16)*

## Duplicate day rows (Nov 11, v1.52.0)

- [x] ~~Run the sweep, then the migration, BEFORE the push~~ done Nov 11 14:30, including the widened (… + from_time) index. *(Nov 11)*
- [ ] **If the sweep lists any WO other than #35040**, open each and remove the Duplicate row from the card after the push — or tell Claude the list and get a delete box. *(Nov 11)*

## Idea, parked (Nov 12) — bill changes on a completed WO

- [ ] **Eli's idea, not yet a plan:** a completed work order stays editable; if a Save changes anything that feeds the bill (days, rooms, times, rates, OT, rentals, discount, food), confirm "this reopens it and removes the invoice", then reopen. Non-bill fields (payments, PO, invoice #, notes, staff names) save without reopening. Fingerprint of the money fields taken on open, compared on Save. Revisit when Eli wants it. *(Nov 12)*

## RLS per-row policies (Nov 11, v1.53.3)

- [ ] **Audit the other `get_my_role()` policies** for the same per-row shape and wrap the ones on tables that could grow large (`wo_activity`, `myday_note_posts`, `myday_duty_log`, `leads`). Query: `select tablename, policyname, qual from pg_policies where qual like '%get_my_role()%' and qual not like '%(select%'`. *(Nov 11)*

## Resolved on retest (Nov 11)

- [x] ~~Sept 25 note: "adding assistants to an existing session adds an additional card with no times, same date"~~ — Eli retested Nov 11 on a live session: no extra card. Not fixed by name; no longer reproduces. *(Nov 11)*

## Billing SOP walkthrough is behind (Nov 11)

- [ ] **Redraw `public/billing-sop.html` hub screens** for: Deleted WOs tab (v1.51.1), Total + Balance due on approval rows (v1.52.2), the Notes button replacing ✎ + dot (v1.53.0), × delete day / × delete row / + Add room / time (v1.52.x). One pass. *(Nov 11)*

## Deleted WOs tab (Nov 9, v1.51.1)

- [ ] **Redraw the Billing SOP walkthrough** (`public/billing-sop.html`, `pm-deleted` step and the modal mock) for the Deleted WOs tab; then delete `DeletedLogModal` from `components/billing/DeletedLog.tsx`. *(Nov 9)*

## Nav memory follow-ups (Nov 9, v1.51.0)

- [ ] **Spread `useAddress` to the other pages with a position** — Daily Ops (already has `?tab=`), Memos, Punches, SRS month. Each is a few lines once the pattern is in. *(Nov 9)*
- [ ] **Ask staff after a week** whether the peek (▤ Calendar) gets used or the pill alone did it. If unused, it can go. *(Nov 9)*

## $0 COD rows in the approval bin (Nov 6, v1.50.1)

- [ ] **Open WO-1294, WO-1214, WO-1079** before approving — all three show a $0 total. If a session was really worked, the charges are missing on the work order (a separate problem from the bin fix). *(Nov 6)*

## Day-rate open deleted rows (Oct 29, v1.48.1)

- [ ] **Re-add Rob on WO-1113 day 1** after the deploy, save, close, reopen — he should stay. *(Oct 29)*
- [ ] **Find other work orders that lost a staff line or second room** — compare a JSON backup's `studio_time_rows` against live (query/approach in the Oct 29 chat). *(Oct 29)*

## WO $0 hourly days (Oct 28, v1.47.9)

- [ ] **Fix WO-1113's first two days** (Sep 10, Oct 27): retype the end time, save — each should read $1,500. *(Oct 28)*
- [ ] **Find other work orders hit by the same bug** — run the query in the Oct 28 chat (hourly rows, NULL total_hours, times set). Any on a SENT invoice is Eli's call, not a silent fix. *(Oct 28)*

## To run (Oct 28) — readable backup sheet (v1.47.8)

- [ ] **After the push: GitHub → Actions → Daily Backup → Run workflow**, then open the "Readable backup (Google Sheet)" step's log. It should end "Readable backup complete". This is the first test of the Drive upload — the sandbox couldn't reach Drive or Supabase. *(Oct 28)*
- [ ] **Open "PRSFlo Backup – Latest" in Drive** (folder "PRSFlo – Readable Backup", next to the JSON backups) — check the Billing tab against the hub for two or three work orders. *(Oct 28)*
- [ ] **Share the "PRSFlo – Readable Backup" folder** with the staff who should see it — the folder, NOT the whole Shared Drive (Shared Drive members see the raw dumps and ID scans). *(Oct 28)*
- [x] ~~`npm install` once on the Mac~~ done in the v1.47.8 push. *(Oct 28)*
- [ ] **Look at `npm audit` (19: 5 moderate, 13 high, 1 critical) in its own session** — mostly exceljs's old sub-deps (dev-only, backup job only), some pre-existing. Never `npm audit fix --force` (breaking upgrades, can break the Next build). *(Oct 28)*

## To run (Oct 23)

- [x] ~~Run `20261023120000_lead_follow_rating.sql` BEFORE the v1.47.0 push~~ (pushed b831e9e) — the CRM selects `*` from leads and the list writes `follow_rating`. Result must show rating_column 1, type_checks 0. *(Oct 23)*
- [ ] **Look at the Follow-up tab after the push** (own tab since v1.47.1) — rate one lead, log one follow-up, check it shows in that lead's Activity. Not seen in a browser before shipping. *(Oct 23)*
- [x] ~~Watch: fresh leads in both Needs Action and Follow-up~~ — window moved to 30–110 days, v1.47.2. *(Oct 23)*

## To run (Oct 22)

- [ ] **Ask Flo session 2 — Monday Oct 26** (reminder set in the chat): 30-question check from `ask_log`, prompt fixes, Admin → Ask log page, bubble/⋯ check. *(Oct 22)*
- [ ] **Run `docs/sop-build/test.py` on both guides once Playwright is on the Mac** — v1.46.2 added a runner step (173) untested for layout. *(Oct 22)*
- [ ] **Install Playwright for the SOP layout test on the Mac** (`pip3 install playwright && python3 -m playwright install chromium`) — `docs/sop-build/test.py` was skipped for v1.46.1. *(Oct 22)*
- [ ] **Run `20261022120000_ask_log.sql` BEFORE the v1.46.0 push** — Ask Flo logs every question there. *(Oct 22)*
- [ ] **Ask Flo session 2:** the 30-question check (20 answer + chapter, 10 refuse) against the live route, prompt fixes from it, Admin → Ask log page, bubble nudge/hide over the hub's ⋯ column, and a phone check of the full-screen sheet. *(Oct 22)*

## To run (Oct 21)

- [ ] **Run `20261021130000_note_post_photos.sql` BEFORE the v1.45.2 push** — the shift-notes select names `photo_paths`. *(Oct 21)*
- [x] ~~Lori: sign out, log in with her own PIN~~ — not a login problem; the dashboard named the first profile of her role. Fixed v1.45.3. *(Oct 21)*
- [ ] **Decide: should Lori's Your List tile show only her own tasks?** Billing sees every non-private task by RLS; the tile adds no filter by rule. *(Oct 21)*
- [ ] **Ask Lori for the Molly Santana WO number** (TBD on the calendar / day removed but timecard stayed) and whether Tristan's actual times appear after closing and reopening the work order. *(Oct 21)*
- [ ] **Run `20261021120000_wo_reopened_stamp.sql` BEFORE the v1.45.1 push** — Complete / Reopen write the two new columns. *(Oct 21)*
- [ ] **Add the LADWP / BWP duty from the app** — Your List → recurring → add → monthly, day 1, on the Billing tab (no code). If it should carry a backlog instead of "missed is missed", say so: the add form only makes point duties. *(Oct 21)*

## To run (Oct 19)

- [ ] **Run `20261019120000_lakers_eli_and_passed_fix.sql` BEFORE the v1.45.0 push** — the page gate now matches the policy (owner OR Eli), and it repairs the Haiko row. *(Oct 19)*
- [ ] **Confirm `20261012120000_lakers_2627_schedule.sql` ran** — if the 26–27 tab shows 43 games it did. Cup knockout games get added with + Game when the NBA sets them. *(Oct 19)*
- [ ] **Look at the game sheet on the tablet** — the name dropdown hangs below the card; check it isn't clipped. *(Oct 19)*
- [ ] **Decide whether the "text at rest / fill means pressable" rule goes site-wide** — the Lakers sheet is the trial; next candidates in order: task + flag modals, lead profile, client card, WO session-info. *(Oct 19)*

## To run (Oct 13)

- [ ] **Delete `public/favicon-16x16-v2.png` and `public/favicon-32x32-v2.png`** (unused, left by a same-day experiment; the Cowork mount can't delete files). *(Oct 13)*
- [ ] **Open WO-1326 and press Save** after v1.44.1 deploys, to clear the stale SL / N/A on its calendar cards. *(Oct 13)*
- [x] ~~Run migration `20261013120000_all_stars.sql`~~ Run by Eli Oct 13; verified live (4,206 leads + 750 clients carry `all_star`, all false). *(Oct 13)*

## Billing hub (Oct 13)

- [x] ~~WO card view: REVIEWED chip overlaps the status pills~~ Fixed in v1.43.11: the chip shared a line with edit/× in the fixed 120px column and overflowed; it now has its own line. *(Oct 13)*

## SOPs: walkthrough editions (Oct 7)

- [x] ~~Runner guide~~ Shipped in v1.43.10 (walkthrough edition, phone layout, a Why on every step). *(Oct 12)*
- [ ] **Studio Manager SOP, Owner's page, then the main App guide** - same pattern: `docs/sop-build/` (drawn screens from the code, step copy in a content file, same engine), then an independent fact-check before Eli sees it. *(Oct 7)*
- [ ] **Runner guide: check it on a real iPhone in Safari.** Only tested in a phone-sized Chromium. *(Oct 12)*
- [ ] **Runner guide: the food-receipts sheet is not drawn** - one step describes it in words. *(Oct 12)*

## Found while fact-checking the runner guide (Oct 8) - not fixed, Eli's call

- [ ] **Petty cash "Counted — no change" with an empty count box records "not counted"**, though the button says it "records tonight's count". The hub tile stays "Opened · count at close" and the office sees no closing count.
- [ ] **Missed punch goes by the calendar day**: at 1 AM "Tonight" files under the new date. The time box needs a colon ("6pm" is refused) and reads "6:00" as AM. It also files with no studio (reads the retired remembered-studio key).
- [ ] **Late submit leaves a night out silently**: on a session that is also on tonight, an earlier unsent night with no Arrived/Left is skipped by Submit with no message.
- [ ] **Studio page date header** shows the new calendar date after midnight while the page is still on last night (until 8:50 AM).
- [ ] **A red equipment pill raises no flag** for the office. Only the Needs Attention box does (and only from its words, on Save/Submit - a photo alone raises nothing).
- [ ] **The studio page hint says "Everything here saves as you tap — no save button"**, which is not true for petty cash, stock or the work order.
- [ ] **Not locked for runners**: the room dropdown in the day sheet, the food Budget amount and the food service fee %. The guide says leave them alone.
- [ ] **"waive" (3% card fee) has no role limit** - any runner can waive it. The guide says only when the office says so.
- [x] ~~Tenants: the Incidentals line reads "Late" in red until it is marked paid~~ Fixed in v1.43.9.
- [x] ~~Paid rows in the hub keep showing a Balance and a growing Age~~ Fixed in v1.43.9.
- [x] ~~Petty Cash page: studio / CSV / Print buttons may be near-invisible in dark~~ Fixed in v1.43.9.
- [ ] **Billing SOP on a phone**: the drawn screens scroll sideways inside themselves. Readable, not great. Billing works on a desktop, so left as is. *(Oct 7)*

## Parked from Remove hold (Oct 7)

- [ ] **Remove hold is desktop only** - hidden on the phone layout, like the block Delete. Say so if holds need dropping from a phone. *(Oct 7)*
- [ ] **Recovering a removed day does not check the room is still free.** A day is often removed so someone else can have it, and the entry stays recoverable. Same for a whole hold. *(Oct 7)*
- [ ] **A lead that became a hold stays "booked"** after the hold is removed (pre-existing: the hub Delete does the same). *(Oct 7)*
- [x] ~~The Billing SOP rebuild must cover Remove hold, the Removed holds tab, and the approval strip on every tab.~~ Done in the walkthrough edition (v1.43.8). *(Oct 7)*

## Eli's hands (settings, SQL, data — not code)

- [ ] **Run `20261007120000_remove_hold.sql` BEFORE the v1.43.7 push** - Remove hold and the Removed holds tab call it; the hub's own Delete is replaced by it too. Needs the Oct 5 and Oct 6 files run first. *(Oct 7)*
- [ ] **Try Remove hold on a throwaway hold** (Testing → the Oct 5 batch, the four "hold" items). The SQL has only run on a local copy with a made-up schema, never against the live tables. *(Oct 7)*
- [ ] **Run `20261006120000_st_rows_submitted_for_runner.sql` BEFORE the v1.43.6 push** - Mark reviewed's rescue and Cancel's restore both name the new column; it also replaces `recover_deleted_work_order`. *(Oct 6)*
- [x] ~~Can Lori pull an invoice back?~~ Answered Oct 8: Pull it back stays owners-only and is hidden from everyone else; billing got Undo Mark sent / Undo Mark paid instead (v1.43.9).
- [ ] **Run `20261005190000_st_rows_no_show.sql` BEFORE the No show push** - every work order save sends the new column and fails without it. *(Oct 5)*
- [ ] **Confirm WO-1240 is back** (Epic / Molly Santana, Ameraycan B, Sep 23–29) in the billing hub and on the calendar — restored from the Oct 2 backup with `restore-WO-1240.sql`. **Bill Oct 3 once:** QuickBooks invoice 34828 lists it, and that night now lives on the newer October work order. *(Oct 5)*
- [ ] **Test delete → recover on a throwaway work order** as Lori or Fernando (Testing → the Oct 5 batch, last four items). The SQL was only ever run against a copy of the Oct 2 backup. *(Oct 5)*
- [x] ~~Run `20261005180000_deleted_work_orders.sql`~~ — Eli confirmed at wrap-up Oct 5; the code that depends on it is on `main`. *(Oct 5)*
- [x] ~~Run `20261005120000_daily_ops_reviews_billing.sql`~~ — ran Oct 5; `dor_ins` and `dor_del` both list `billing` (Eli's screenshot of pg_policies). The Billing role can check items off on Daily Ops. *(Oct 5)*

- [x] ~~Run `20261001150000_lakers_games.sql`; paste the 26–27 schedule when it drops~~ — 26–27 arrived as `20261012120000_lakers_2627_schedule.sql` (Oct 12, from the team PDF); see Oct 19 to confirm it ran. *(Oct 19)*

- [ ] **Run the SRS migrations** `20261001120000_srs_payouts.sql`, `…130000_srs_backfill_wo_flag.sql`, `…140000_srs_history.sql`. *(Oct 1)*
- [ ] **SRS on a lease** (AG Cook was 10% of a $5,000/mo lockout) isn't modelled — build a % on the lease if it ever comes back. *(Oct 1)*

- [ ] **Hand Cris Martinez his PIN** (from `set-pins.mjs --only`). *(Sep 18)*

- [ ] **Vercel: turn off Observability Plus** — Settings → Billing → Observability Plus → toggle off. It was on by default and is the $9.88 "Observability Events" line; the free tier covers everything we use. *(Sep 17)*
- [x] ~~Tenant cleanup SQL (v1.40.0)~~ — ran Sep 28: Camper's three lockouts are `tenant` blocks with no WO, Mustard's 61 rows at $0 room. MBA's calendar block is Eli's to add (status Tenant, Track South, from Sep 16). *(Sep 28)*
- [ ] **Roomless holds:** WO-1161 / WO-1160 / WO-1132 — set the studio or Close; **WO-1131** is the Havelange duplicate — Delete WO from the billing hub ⋯ menu. *(Sep 16)*
- [ ] **Send the runner update memo** (`docs/staff/runner-update-2026-09-15.html`) with the Email toggle on, now that memo email is live. *(Sep 15)*

## Infrastructure

- [x] ~~**TV walls: one shared probe instead of eleven.**~~ Built Nov 11 (v1.54.0) in the Node script — **but that script is not the live path; see the Nov 18 wrap-up item at the top.** The Vercel firewall bypass for `/display/*` is still worth adding as belt-and-braces. *(Nov 11)* Original note: *(Oct 6: `POLL_MS` 5s → 15s as a stopgap - usage was $16.38 in ten days, ~240k calls/day. Check the next Vercel export: calls should sit near 80k/day. Still open: the shared probe, and/or remembering the probe answer in memory for a few seconds.)* Every panel polls its own `/display/<room>?probe=1` every 5 s with a cache-buster — 11 panels ≈ 190k function calls/day, and that's the Sep 8 step in the Vercel bill (invocations, CPU, memory). Fix: a single `/display/version` hash all panels hit, `s-maxage=5` so the CDN answers once per 5 s for the building; any booking edit refreshes every panel (harmless). **The catch, and why it's parked:** the panels reach Vercel through the WordPress proxy, which only forwards the `/display/<room>` paths — so a new path means touching the proxy and re-entering the URL on 11 signage panels, which Eli does by hand: "updating the TV URLs is such a bitch." Do it the next time the panels have to be touched anyway. Until then the cost is a few dollars a month. *(Sep 17)*
- [ ] **Flo cron JSON** — the 8:50 briefing cron's schedule file. *(Sep 16)*

## Features parked

- [ ] **Runner note photos upload in the background** — Send posts the note at once; photos shrink on the phone (lib/receiptFile normaliseReceipt), queue in IndexedDB, retry until they land, note shows "📷 2 photos uploading…" (needs a `photos_pending` column). Elie's photos "bugged out" on Nov 3. *(Nov 4)*

- [ ] **Hiring part 2 — the letters:** offer letter + job description form on the case (title, effective date, pay, hours/week, vacation with the prorate shown), send via Resend, sign at `/sign/<token>` (typed name + intent box), PDF to `hr-documents`, Documents rows tick themselves. JD seeds: Asst. Manager and Billing Coordinator from the real docs; Studio Manager drafted from Asst. Manager (no paper JD exists). *(Sep 21)*
- [ ] **Hiring: one-tap case actions** — "role changed in PRSFlo" and "deactivate + void PIN + reassign" call the real thing instead of being ticks. *(Sep 21)*
- [ ] **Positions → profiles:** the "role and position changed in PRSFlo" step should set `user_profiles.role` + `position_title` from the case's position in one tap; until then set the position on the profile by hand (SQL) so the next promotion knows whether they already supervise. Also: a way to set `position_title` for everyone currently on staff (one-time). *(Sep 21)*
- [ ] **Studio Manager JD** is a draft written from the Asst. Manager JD + PRG-P01 — Eli to read it on Admin → Positions and mark Final. *(Sep 21)*

- [x] ~~Per-day status + TBD buttons on the WO~~ — shipped v1.35.1 / v1.36.0–v1.36.2. *(Sep 19)*

- [x] ~~Tenants out of the billing hub~~ — ruled the other way Sep 28: stays a tab. Rework shipped v1.40.0 (leases table, ledger, `tenant` booking status). *(Sep 28)*
- [ ] **Tenants follow-ups:** drop `tenant_rent_months.room_id` once old stamps don't matter; the 25th/10th rent email as a cron off `leases.anchor_day`; real start dates on the seeded leases (placeholder 2025-01-01). *(Sep 28)*

- [ ] **Unsubmitted WOs, later layers:** a push to the closer at the booked end time ("Havelange is done — submit the work order"), and a 9:05 AM email to the office. Both are one call on `lib/unsubmitted.fetchUnsubmittedSessions`; waiting on push (below) and the cron. Also possible: an "Unsubmitted" filter chip in the billing hub if the row flag isn't enough. *(Sep 17)*
- [ ] **Push notifications for the notes room** — a mention, a task assigned to you, a memo. The second half of "you asked for Slack." *(Sep 15)*
- [ ] **Office-side mention badge on the rail** — the office gets tagged from runner notes but has no "you were mentioned" signal outside the room. *(Sep 15)*
- [ ] **Admin stock-list editor** — runners can't add items anymore (they file "Missing an item?" to the dev bin); the office edits stock lists in SQL until this exists. *(Sep 15)*

- [ ] **Billing hub Mark paid takes a date** — same as the Tenants tab now does: a small pop-up, date received, defaults to today. Today it stamps "now". COD is fine (its payment rows carry their own date). *(Sep 28)*

- [ ] **Texting: the sending side** — provider (Twilio/etc.), 10DLC brand + campaign registration (needs a public privacy-policy URL on the website), STOP/HELP webhook → `sms_consent_log` source `sms`, quiet hours 8am–9pm. The list and consent record exist (v1.40.1). *(Sep 29)*

- [ ] **"Delete day" leaves no trace if the WO is closed without saving** — the rows go at once, the history entry is only written on save. Either log it at the moment of delete or stage it until save. Same family as WO-1240. *(Oct 5)*
- [ ] **Two routines in WorkOrderPopup delete rows by themselves** — the "live date range sync" effect (looks dead) and the day-rate "dedup by date" reconcile. Read both, remove or log. *(Oct 5)*
- [ ] **Billing hub line-item loads are unpaginated** (`fetchInvoices`: studio time, rentals, payments, expenses `.in(ids)`) — they will meet the 1,000-row cap and under-total quietly. Paginate like Top clients does. *(Oct 5)*
- [ ] **Tighten RLS so nothing but `delete_with_archive()` can delete a work order or a card** — check how `save_work_order_atomic` removes projection cards first. Today the guarantee is the code path only. *(Oct 5)*
- [ ] **Assistant managers can no longer delete a Tour / Tech block** (the RPC is owner / manager / billing). Add `asst_manager` for blocks only if Sam or Isaac need it. *(Oct 5)*
- [ ] `lib/dailyOps.loadNight` still builds the "Needs you" queue nobody renders — remove once the new page has had a week. *(Oct 5)*

- [ ] **Rewrite the other manuals the same way as Billing (v1.43.5):** Runner app guide, Studio Manager SOP, Owner's page, and the older CRM / Clients / Tasks / Flags sections of the main SOP. Facts from the code, then an independent fact-check pass. *(Oct 6)*
- [x] ~~Found writing the Billing SOP: Mark reviewed lost its submit-in-your-name; COLLECT ignored food~~ - fixed v1.43.6. *(Oct 6)*
- [x] ~~Seven more gaps from the SOP fact-check (wrong-row drops, package-window edits lost, paid stamp after Pull it back, Flo counting closed COD, COD "Built, not sent", Reopen, Cancel on a deleted day)~~ - each verified in code, then fixed v1.43.6. *(Oct 6)*

- [ ] **Seed reloads every day from the database** and drops unsaved edits to existing days; the x on a room's staff line clears it in the database at once and Cancel does not restore it. Both noted by the v1.43.6 review, not fixed. *(Oct 6)*
- [ ] **The runner's Submit never clears `submitted_for_runner`** - only matters if a runner submits from a stale phone after an office rescue. Add `submitted_for_runner: false` to `handleRunnerSubmit`'s stamp once the column has been live a while. *(Oct 6)*

## Small / maybe

- [ ] Delete Admin's dead SRS Log section (`app/(main)/admin/page.tsx`) and, once nothing writes it, `srs_log`. Ask Eli whether a WO discount should reduce the SRS fee (today it doesn't). *(Oct 1)*

- [ ] **Phone day card / synopsis for per-day status:** the phone grid keeps separate chips per status (no spine); the tap synopsis could list the days with their status. *(Sep 19)*

- [ ] **Old "just a name" sessions:** a one-time dashboard list of work orders with a client name but no profile, so they can be put on file in one sitting (the WO card already offers "Put on file →" one at a time). *(Sep 18)*

- [ ] Drop the − / + from the WO day-date chip if Eli finds it too much; keep the picker. *(Sep 16)*
- [ ] Runner WO page studio-time scroll cap (~5 days visible, Eli wants ~8). *(Aug)*
