// ─────────────────────────────────────────────────────────────────────────────
// Test batches for DEV → Testing.
//
// Batches live HERE, in code, not in the database. That's deliberate: a batch is
// written in the same commit as the work it covers, so the checklist and the
// feature can never drift apart, and adding a batch needs no migration and no SQL.
// Only the pass/fail verdicts are data (table `test_results`).
//
// Batches are BATCHES, not one growing list — each one pairs with a release and
// gets worked through once. Newest first.
//
// Writing items: `what` is the outcome being checked, `how` is the exact steps.
// Assume the tester has never seen the feature and is reading this on a phone.
// One check per item — if an item needs "and also", split it.
// ─────────────────────────────────────────────────────────────────────────────

export type TestItem = {
  // Stable within the batch — this is half of the results key, so DON'T rename an
  // id once testing has started or its verdict is orphaned.
  id: string
  area: string
  what: string
  how: string
  // Which screen the tester performs this on. Runner work happens on a PHONE while
  // the checklist stays open on a computer, so an item needs to say which device it
  // belongs to or the tester is guessing. Optional: falls back to the area name,
  // which covers every current item without 40 duplicate declarations.
  device?: 'phone' | 'desktop'
}

// Runner areas are phone work; everything else is done at the computer.
export function deviceFor(item: TestItem): 'phone' | 'desktop' {
  return item.device ?? (item.area.startsWith('Runner') ? 'phone' : 'desktop')
}

// Does this batch need a phone? Drives the prominent setup callout — a tester who
// gets halfway down a batch before discovering they need the app on their phone
// has already wasted the trip.
export function batchNeedsPhone(batch: TestBatch): boolean {
  return batch.items.some(i => deviceFor(i) === 'phone')
}

export function phoneItemCount(batch: TestBatch): number {
  return batch.items.filter(i => deviceFor(i) === 'phone').length
}

export type TestBatch = {
  id: string
  title: string
  version: string
  date: string
  intro: string
  items: TestItem[]
}

export const TEST_BATCHES: TestBatch[] = [
  {
    id: 'dec-30-2026-phone-work-order',
    title: 'The work order on a phone',
    version: 'v1.70.1',
    date: 'Dec 30, 2026',
    intro: "Eli checks these on his phone, signed in as himself. One check at the end needs a runner's phone.",
    items: [
      {
        id: 'v1700-form', area: 'Work order', device: 'phone',
        what: 'An existing work order on a phone is unchanged at the top',
        how: "Open an existing work order on the phone. The title is Work Order and its number. The top is the read-only Session Info card, the way it was last week. Rentals and Session notes are further down.",
      },
      {
        id: 'v1700-add', area: 'Work order', device: 'phone',
        what: 'A booking added from the phone can be filled in and saved',
        how: "Calendar, Day list, + Add on a room. The title reads New booking. Then, in order: session statuses, the client box, session type, booking notes. No Invoice or PO, food budget, Rentals or Session notes. Pick a client: the title becomes their name. Set Tentative and the times on the day card. Save. The booking is on the calendar with that client and status.",
      },
      {
        id: 'v1700-cancel', area: 'Work order', device: 'phone',
        what: 'Cancel on a new phone booking leaves nothing behind',
        how: "+ Add on a room, then Cancel without saving. No hold appears on the calendar.",
      },
      {
        id: 'v1700-status', area: 'Work order', device: 'phone',
        what: 'The day status buttons stay inside the card',
        how: "On a work order, look at a day card in Studio Time. The room and Edit are on the first line. Confirmed, Tentative, Cancelled and Review are on the line under it, all inside the card.",
      },
      {
        id: 'v1700-strip', area: 'Work order', device: 'phone',
        what: 'Nothing from the page shows above the work order',
        how: "On the calendar, scroll down a little, then open a work order. Above the Work Order title there is no cut-off search box or Back button.",
      },
      {
        id: 'v1700-desktop', area: 'Work order', device: 'desktop',
        what: 'The computer work order is unchanged',
        how: "Open the same work order on a computer. It looks the way it did yesterday. In the card view of Studio Time, the status buttons sit on their own line under the room.",
      },
      {
        id: 'v1700-runner', area: 'Runner work order', device: 'phone',
        what: 'A runner still sees the locked Session Info card',
        how: "On a runner's phone, open tonight's work order. The top is the read-only Session Info card, as before. No client box to edit.",
      },
    ],
  },
  {
    id: 'dec-30-2026-billing-payment-search',
    title: 'Billing search by payment',
    version: 'v1.69.0',
    date: 'Dec 30, 2026',
    intro: "Lori or Eli checks these on the billing hub. Pick a work order you know has a card payment with a memo typed in.",
    items: [
      {
        id: 'v1690-last4', area: 'Billing',
        what: 'Searching a card last four finds the work order',
        how: "Open a work order with a card payment and note the Last 4. Go to Billing and type those four digits in the search. That work order is in the results, with a small label after the client name showing the payment.",
      },
      {
        id: 'v1690-memo', area: 'Billing',
        what: 'Searching a payment memo finds the work order',
        how: "Note a memo typed on a payment, such as a Zelle number. Type part of it in the billing search. The work order shows, and the label after the client name includes the memo.",
      },
      {
        id: 'v1690-amount', area: 'Billing',
        what: 'Searching an amount finds the payment, with or without the comma',
        how: "Note a payment amount, such as $1,250.00. Search 1250, then 1,250, then $1,250.00. The work order shows each time.",
      },
      {
        id: 'v1690-row', area: 'Billing',
        what: 'The label does not change the row',
        how: "Look at the results. Every row is the same height as before. The label sits on the same line as the client name.",
      },
      {
        id: 'v1690-old', area: 'Billing',
        what: 'Old searches still work',
        how: "Search a client name, then a WO number, then a PO number. Each finds what it found before, with no payment label unless a payment also matched.",
      },
    ],
  },
  {
    id: 'dec-30-2026-staff-logins',
    title: 'Staff logins: add, freeze, remove',
    version: 'v1.68.0',
    date: 'Dec 30, 2026',
    intro: "Eli checks these on Hiring, Staff tab. Use a made-up person so nobody real is touched. Have a phone ready for the PIN checks.",
    items: [
      {
        id: 'v1680-tab', area: 'Staff',
        what: 'Hiring has a Staff tab with everyone on it',
        how: "Open Hiring. The title reads Hiring and Staff. Click Staff. Everyone with a login is listed, owners first. Four boxes sit above the list.",
      },
      {
        id: 'v1680-add', area: 'Staff',
        what: 'Adding a person shows their PIN once',
        how: "Click + Add person. Type Test Person, an email nobody uses, leave Runner. Click Add and get a PIN. A window shows six digits. Write them down. Click Done. Test Person is in the list, tagged Active.",
      },
      {
        id: 'v1680-signin', area: 'Staff', device: 'phone',
        what: 'The new PIN signs in',
        how: "On a phone, open the app signed out. Type Test Person's PIN. The runner hub opens.",
      },
      {
        id: 'v1680-freeze', area: 'Staff',
        what: 'Freeze switches the PIN off',
        how: "On the computer, open Test Person. Click Freeze, then Freeze again to confirm. The tag reads Frozen. On the phone, reload: it goes back to the PIN pad. Type the PIN: it is refused.",
      },
      {
        id: 'v1680-unfreeze', area: 'Staff',
        what: 'Unfreeze gives the same PIN back',
        how: "Open Test Person. Click Unfreeze and confirm. On the phone, type the same PIN. It signs in.",
      },
      {
        id: 'v1680-newpin', area: 'Staff',
        what: 'New PIN replaces the old one',
        how: "Open Test Person. Click New PIN and confirm. A new six digits show. On the phone, sign out and try the OLD PIN: refused. Try the new one: it signs in.",
      },
      {
        id: 'v1680-remove', area: 'Staff',
        what: 'Remove access takes them off the list and kills the PIN',
        how: "Open Test Person. Click Remove access, then confirm. They leave the list. Click Former: they are there, tagged Removed. On the phone, reload, then try the PIN: refused.",
      },
      {
        id: 'v1680-restore', area: 'Staff',
        what: 'Restore brings a former person back with a new PIN',
        how: "In Former, open Test Person. Click Restore access and confirm. A new PIN shows. They are back under Staff. Remove them again when you are done.",
      },
      {
        id: 'v1680-self', area: 'Staff',
        what: 'You cannot freeze or remove yourself',
        how: "Open your own row. There is a New PIN button and nothing to freeze or remove. Do not press New PIN unless you want a new one.",
      },
      {
        id: 'v1680-numbers', area: 'Staff',
        what: 'The numbers look right for someone you know',
        how: "Pick a runner who worked this week. Last opened should be recent and WOs should not be a dash. Click the box Not opened in 7+ days: the list narrows to people who have not opened the app in a week.",
      },
      {
        id: 'v1680-manager', area: 'Staff',
        what: 'A manager does not see Staff',
        how: "Ask Fernando to open Hiring. It looks the way it always has, with no Staff tab.",
      },
    ],
  },
  {
    id: 'dec-30-2026-campaign-cards',
    title: 'Campaigns as cards, and the people window',
    version: 'v1.67.0',
    date: 'Dec 30, 2026',
    intro: "Eli checks these on the Campaigns tab of Contacts.",
    items: [
      {
        id: 'v1660-cards', area: 'Campaigns',
        what: 'Each campaign is a card with a picture',
        how: "Contacts, Campaigns tab. Each campaign is a card. The picture fills the card from side to side and shows about the top half of the email. Scroll inside the picture: it moves down to the address and Unsubscribe at the end. Under it: the subject, then the date, the list and how many people.",
      },
      {
        id: 'v1660-numbers', area: 'Campaigns',
        what: 'Every card has five numbers along the bottom',
        how: "Look at the bottom of each card: Delivered, Opened, Clicked, Bounced, Unsub. A sent campaign shows numbers. No card is missing the strip.",
      },
      {
        id: 'v1660-scheduled', area: 'Campaigns',
        what: 'A scheduled campaign shows its time and Cancel on the picture',
        how: "Schedule a campaign to yourself for 15 minutes from now. Its card has an outline, Goes and the time on the picture, a Cancel button, and dashes for the numbers. Tap Cancel twice: the card reads Cancelled.",
      },
      {
        id: 'v1670-window', area: 'Campaigns',
        what: 'The people window lists who is getting the email',
        how: "Contacts, Campaigns, New campaign. Pick Reached out last month. Tap See and edit the people. A window lists them all with name, email and the list they are on. Type part of a name: the list narrows.",
      },
      {
        id: 'v1670-thissend', area: 'Campaigns',
        what: 'Add and take off for this send only',
        how: "In the window, tap Take off on someone: the count at the bottom and the big number behind drop by one. Search for someone not on the send, tap Add, then This send only: they appear marked Added, this send. Start a new campaign: neither change carried over.",
      },
      {
        id: 'v1670-forgood', area: 'Campaigns',
        what: 'Add to the list for good, and undo it',
        how: "In the window, search for someone not on the send, tap Add, then On Reached out last month for good. They show marked Added for good. Close it, go to the Contacts tab: that list's number is one higher. Back in the window, tap Take off on them, then Off Reached out last month for good: the number goes back.",
      },
      {
        id: 'v1670-new', area: 'Campaigns',
        what: 'A brand-new address can be added',
        how: "In the window, type a full email address that is not in Contacts. A New address row appears. Tap Add, type a name, choose This send only. They are on the send, and on the Contacts tab they now show under Everyone.",
      },
      {
        id: 'v1660-open', area: 'Campaigns',
        what: 'Tapping a card opens the people',
        how: "Tap a sent campaign's card. The six tiles and the list of people show, as before. Back to all campaigns returns to the cards.",
      },
    ],
  },
  {
    id: 'dec-28-2026-contacts',
    title: 'Contacts, campaigns, and the menu without drop-downs',
    version: 'v1.65.1',
    date: 'Dec 28, 2026',
    intro: "Eli checks these. One Menu item needs a manager or billing login.",
    items: [
      {
        id: 'v1630-open', area: 'Contacts',
        what: 'The Contacts view opens and the Everyone number is about 2,070',
        how: "Open Contacts from the menu. It opens on the Contacts view, with no Texting view. Nine boxes show, each with a number. Everyone should read close to 2,070.",
      },
      {
        id: 'v1630-lists', area: 'Contacts',
        what: 'Tapping a box changes the list underneath',
        how: "Tap Active clients, then Never booked. The rows change each time and the count beside the list name matches the number in the box.",
      },
      {
        id: 'v1630-dnb', area: 'Contacts',
        what: 'A Did Not Book person is on Never booked',
        how: "Pick a lead you know is marked DNB and has an email. Tap Never booked and type their name in the search bar at the top. They are there.",
      },
      {
        id: 'v1630-active', area: 'Contacts',
        what: 'A client who was in last week is on Active clients',
        how: "Tap Active clients and search a client who had a session in the last week. They show with the right last session date.",
      },
      {
        id: 'v1630-missing', area: 'Contacts',
        what: 'The no-email list opens and is about 53 long',
        how: "On Contacts, tap the button on the right that says how many clients have no email. A list opens with recent clients at the top.",
      },
      {
        id: 'v1630-save', area: 'Contacts',
        what: 'Saving an email takes the client off the list',
        how: "On the no-email list, type a real email for one client and press Save. The row goes and the number drops by one. Open that client in the CRM: the email is on the account.",
      },
      {
        id: 'v1650-flyer', area: 'Campaigns',
        what: 'A flyer builds and the preview shows it',
        how: "Contacts, Campaigns tab, New campaign. Tap Flyer. Type a subject, choose a picture, type a headline and a line or two, a button and a link. Tap Build the email. The preview shows the picture, your text, the button, and the studio address with Unsubscribe at the bottom.",
      },
      {
        id: 'v1650-test', area: 'Campaigns',
        what: 'The test arrives in your inbox and looks right on your phone',
        how: "Tap Send a test. Open the email on your phone. The picture loads, your first name is where you typed [First Name], the subject starts with [TEST].",
      },
      {
        id: 'v1650-lock', area: 'Campaigns',
        what: 'The real send is locked until a test is sent, and locks again when you change the email',
        how: "Before the test, the Send to button is greyed out. After the test it lights up. Change the subject: it greys out again until you build and test again.",
      },
      {
        id: 'v1650-small', area: 'Campaigns',
        what: 'A send to a list of one or two arrives, once each',
        how: "First make a lead with a second email address of your own, created this month. Pick a list it is on that has very few people. Tap Send, then tap again. Each address gets the email exactly once.",
      },
      {
        id: 'v1650-unsub', area: 'Campaigns',
        what: 'Unsubscribe takes the address off every list',
        how: "In that email, tap Unsubscribe, then the button on the page. Back in the app, find the address on Contacts: its status reads Unsubscribed and the list count dropped by one.",
      },
      {
        id: 'v1650-archive', area: 'Campaigns',
        what: 'The campaign is in Past campaigns with its numbers',
        how: "Campaigns tab. The send is listed with People filled in. After the Resend hookup is done, open the email and tap its button: within a minute Opened and Clicked move. Tap the row to see the names.",
      },
      {
        id: 'v1650-html', area: 'Campaigns',
        what: 'An uploaded HTML email finds its pictures',
        how: "New campaign, Upload HTML. Choose the .html file and all its pictures. Build. Every picture shows in the preview and Every picture loads is ticked. Leave one picture out and build again: it names the missing one and will not unlock.",
      },
      {
        id: 'v1650-multi', area: 'Campaigns',
        what: 'Two lists add up without counting anyone twice, and one person can be added or taken off',
        how: "New campaign. Tap Active clients and Filming and events so both are lit: the big number is less than the two added together if anyone is on both. Type a name in the box under it and tap Add or Take off: the number moves by one and a small tag appears. Tap the tag to undo.",
      },
      {
        id: 'v1650-schedule', area: 'Campaigns',
        what: 'A scheduled send waits, then arrives at its time',
        how: "With a list of one or two of your own addresses and a tested email, tap Schedule, pick a time 15 minutes away, tap the button twice. Past campaigns shows it with the time and a Cancel button. Nothing arrives until that time; then it does.",
      },
      {
        id: 'v1650-cancel', area: 'Campaigns',
        what: 'Cancelling a scheduled send stops it',
        how: "Schedule another one 30 minutes away. In Past campaigns tap its Cancel button twice. It reads Cancelled, and nothing arrives at the time.",
      },
      {
        id: 'v1650-nudge', area: 'Campaigns',
        what: 'The nudge line shows and Skip clears it',
        how: "On the Campaigns tab a line says the nudge is due, with a number. Tap Start: New campaign opens with Reached out last month picked. Go back and tap Skip: the line goes away until next month.",
      },
      {
        id: 'v1651-greeting', area: 'Campaigns',
        what: 'The flyer text box starts with the greeting',
        how: "Contacts, Campaigns tab, New campaign, Flyer. The text box already reads Hi [First Name], and you can type under it. Tap Build the email with nothing under it: it asks for a few lines of text.",
      },
      {
        id: 'v1651-adline', area: 'Campaigns',
        what: 'The footer says the email is promotional',
        how: "Build any email and look at the bottom of the preview. Above the studio address one line says you are receiving this promotional email because you have been in touch with Paramount Recording Studios. Unsubscribe is still under the address.",
      },
      {
        id: 'v1640-flat', area: 'Menu',
        what: 'The menu has no drop-downs and nothing is cut off',
        how: "Look at the menu on the left. Dashboard, Calendar, Leads & clients, Contacts, Billing, Daily Ops, Shift Notes, Memos and Nadine's are all showing. More and Settings are at the bottom. Nothing scrolls.",
      },
      {
        id: 'v1640-more', area: 'Menu',
        what: 'More opens beside the menu and its pages open',
        how: "Tap More. A panel opens to the right of the menu with the other pages under Billing, Operations, People and Other. Tap Petty Cash: the page opens and the panel closes.",
      },
      {
        id: 'v1640-outline', area: 'Menu',
        what: 'The page you are on is outlined',
        how: "Open Calendar, then Billing. Each time, that row in the menu has an outline. Open Petty Cash from More: the More row is outlined.",
      },
      {
        id: 'v1640-edit', area: 'Menu',
        what: 'Edit menu moves a page into the menu and it stays',
        how: "Tap Settings, then Edit menu. Tap Petty Cash so its dot fills in. Petty Cash appears in the menu. Reload the page: it is still there. Tap it again in Edit menu to send it back to More.",
      },
      {
        id: 'v1640-other', area: 'Menu',
        what: 'Another person still sees only their own pages',
        how: "Log in as a manager or billing. They have no Contacts or Nadine's, in the menu or under More, and your menu changes did not change theirs.",
      },
      {
        id: 'v1640-phone', area: 'Menu',
        what: 'The phone menu works',
        how: "On a phone, tap the three lines. The main pages are listed. Tap More: the other pages show inside the menu. Tap one and it opens.",
      },
      {
        id: 'v1630-hint', area: 'Contacts',
        what: 'The ? explains the page and is readable',
        how: "Tap the ? beside the page title on the Contacts view. The whole tip is on the screen, not cut off at the top.",
      },
    ],
  },
  {
    id: 'dec-22-2026-quiet-statement',
    title: "Eli's dashboard drops the missed-duty lines",
    version: 'v1.62.1',
    date: 'Dec 22, 2026',
    intro: "Only Eli can check the first two. The third needs a manager or billing login.",
    items: [
      {
        id: 'v1621-gone', area: 'Dashboard',
        what: "No red 'missed' lines on Eli's dashboard",
        how: "Log in as Eli and open the dashboard. The Flo briefing at the top has no lines that say someone missed a duty.",
      },
      {
        id: 'v1621-count', area: 'Dashboard',
        what: 'The grey line under the briefing matches what is shown',
        how: "Still as Eli: the last grey line does not say '6 things need you today' when no red lines are showing. It says All clear, or names the review queue.",
      },
      {
        id: 'v1621-others', area: 'Dashboard',
        what: 'A manager still sees their own missed duties',
        how: "Log in as a manager with a duty left undone. Their dashboard briefing still shows it in red.",
      },
    ],
  },
  {
    id: 'dec-21-2026-phone-add',
    title: 'Add from the phone, and holds wait for Save',
    version: 'v1.62.0',
    date: 'Dec 21, 2026',
    intro:
      "The phone calendar has + Add on every room, and a new booking only stays if you press Save. Use a test client and remove any hold you save.",
    items: [
      {
        id: 'v162-add-button', area: 'Calendar', device: 'phone',
        what: 'Every room on the phone has + Add',
        how: "Open the calendar on your phone. In the day list, each room's header has a + Add button on the right.",
      },
      {
        id: 'v162-add-opens', area: 'Calendar', device: 'phone',
        what: '+ Add opens a work order for that room and day',
        how: "Pick a day, tap + Add on a room. The work order opens with that room and that day already on it.",
      },
      {
        id: 'v162-phone-cancel', area: 'Calendar', device: 'phone',
        what: 'Cancel on the phone leaves no hold',
        how: "Tap + Add, then Cancel without typing anything. It says 'Not booked'. The room is still empty for that day.",
      },
      {
        id: 'v162-phone-save', area: 'Calendar', device: 'phone',
        what: 'Save on the phone puts the hold on the calendar',
        how: "Tap + Add, pick a test client, set times, press Save. The hold shows in that room. Reload: still there.",
      },
      {
        id: 'v162-desk-cancel', area: 'Calendar',
        what: 'Cancel on the computer leaves no hold',
        how: "Double-click an empty day on the grid. When the work order opens, press Cancel. Nothing is left on that day.",
      },
      {
        id: 'v162-desk-clickaway', area: 'Calendar',
        what: 'Clicking away asks before it throws anything out',
        how: "Double-click an empty day, pick a client, then click outside the work order. It asks: Save booking, Don't book, or Keep editing. Choose Don't book: nothing is left on the calendar.",
      },
      {
        id: 'v162-existing', area: 'Calendar',
        what: 'An existing session closes the way it always did',
        how: "Open a session that was already saved and press Cancel. It is still on the calendar, unchanged.",
      },
      {
        id: 'v162-lead-cancel', area: 'CRM',
        what: 'Start Booking then Cancel leaves the lead alone',
        how: "On a test lead press Start Booking, then Cancel the work order. No session is on the calendar and the lead has the same status as before.",
      },
      {
        id: 'v162-removed-log', area: 'Billing',
        what: 'A cancelled new booking is listed under Removed holds',
        how: "After one of the cancels above, open the billing hub and the Removed holds tab. The cancelled one is listed there.",
      },
    ],
  },
  {
    id: 'dec-21-2026-lead-pull',
    title: 'CRM notes follow the booking',
    version: 'v1.61.0',
    date: 'Dec 21, 2026',
    intro:
      "Start a session on the calendar and the client's open CRM lead comes with it. These save for real: use a test client and test leads, and delete the holds after.",
    items: [
      {
        id: 'v161-one-lead', area: 'Calendar',
        what: 'One open lead pulls its notes without asking',
        how: "In the CRM, make a lead for a test client that has an account, with something in Booking Notes. On the calendar, start a new session and pick that client. Booking Notes fill in and a green 'From CRM lead' tag shows.",
      },
      {
        id: 'v161-one-line', area: 'CRM',
        what: 'The lead is booked, with no second line',
        how: "Confirm and save that session. In the CRM the same lead is now Booked, its notes are still there, and there is no extra 'from calendar' line for that client.",
      },
      {
        id: 'v161-list', area: 'Calendar',
        what: 'Two open leads show the list',
        how: "Give the test client two open leads with different dates. Start a session on one of those dates and pick the client. A list shows both, the matching date first and marked. Tap one: its notes fill in.",
      },
      {
        id: 'v161-none', area: 'Calendar',
        what: "'None of these' leaves it a new booking",
        how: "Same setup, tap None of these. Booking Notes stay empty. Save as confirmed: the CRM gets its own Booked line and both leads stay as they were.",
      },
      {
        id: 'v161-no-account', area: 'Calendar',
        what: 'A lead with no account fills the new-client card',
        how: "Make a lead for a brand-new name with a phone number and notes; do not confirm the client. Start a session and type the name. It shows under 'Leads · no account yet'. Pick it: the new-client card is filled in and the notes are pulled. Save the card.",
      },
      {
        id: 'v161-keeps-typed', area: 'Calendar',
        what: 'Notes already typed are kept',
        how: "Start a session, type a line in Booking Notes first, then pick a client with an open lead. Your line is still on top and the lead's notes are underneath.",
      },
      {
        id: 'v161-change-client', area: 'Calendar',
        what: 'Changing the client takes the notes back out',
        how: "After a pull, press the x on the client. The pulled notes and the green tag go away. Pick a client with no lead: nothing is pulled.",
      },
      {
        id: 'v161-start-booking', area: 'CRM',
        what: 'Start Booking still works as before',
        how: "Open a lead and press Start Booking. The work order opens with the lead's details and notes, and no list appears.",
      },
    ],
  },
  {
    id: 'dec-16-2026-nadines-calendar',
    title: "Nadine's on the calendar and the TV",
    version: 'v1.60.0',
    date: 'Dec 16, 2026',
    intro:
      "Nadine's is a room on the calendar now, under Paramount. These save for real, so use a test hold and delete it after.",
    items: [
      {
        id: 'v160-cal-row', area: 'Calendar',
        what: "The calendar has a Nadine's row",
        how: "Open the calendar. Under Paramount, below Studio X, there is a row named Nadine's.",
      },
      {
        id: 'v160-book', area: 'Calendar',
        what: "A booking in Nadine's saves and stays in its row",
        how: "Click an empty day in the Nadine's row and save a test Tech block. It shows in the Nadine's row. Reload the page: still there.",
      },
      {
        id: 'v160-dash', area: 'Dashboard',
        what: "The dashboard's Nadine's box shows the booking",
        how: "With the test block on today, open the dashboard. The Nadine's box is filled in. On a day with nothing booked, clicking the empty box opens a new booking with Nadine's already chosen.",
      },
      {
        id: 'v160-wall', area: 'TV displays',
        what: "The Nadine's TV calendar loads and follows a change",
        how: "In a browser open paramountrecordingla.com/prsflow-display/prs-nadines. The top says NADINE'S and the test block is on today. Delete the block in the app: it leaves the TV page within about 15 seconds, without a reload.",
      },
      {
        id: 'v160-other-walls', area: 'TV displays',
        what: 'The other TV calendars are unchanged',
        how: 'Look at any studio wall (or open paramountrecordingla.com/prsflow-display/prs-a). The header still reads PARAMOUNT STUDIO A and the sessions are as before.',
      },
    ],
  },
  {
    id: 'dec-07-2026-design-tracker',
    title: "Nadine's design tracker",
    version: 'v1.59.0',
    date: 'Dec 7, 2026',
    intro:
      "Nadine's design list and the designer's link (v1.59.1: there is no agreement step any more). Everything here saves for real, so use test items and remove them after. Have the link open in a private window (or on a phone) beside the app.",
    items: [
      {
        id: 'v159-setup-link', area: "Nadine's",
        what: 'Setup saves the deal and turns the link on',
        how: "Nadine's is its own row on the rail, under Calendar. Open it: it opens on the design list. Press Setup (bottom right, under the list). Type the designer's name, check the six numbers, Save setup. Turn on her link, Copy link, open it in a private window: it opens straight onto the design list (no sign-in, no agreement screen, no PRSFlo menu), with the same three boxes and room tabs.",
      },
      {
        id: 'v159-propose-approve', area: "Nadine's",
        what: 'An item she adds shows up in its room for Eli within a few seconds, and he can approve it',
        how: 'In the link: press the Lobby tab, then Add item to Lobby, name "Test lamp", qty 2, price each 100, Save. In the app the Lobby tab gets a count and the item is there without a refresh, its Status box reading Proposed. Change the box to Approved: the number under Lobby and the budget box both go up by $200.00, and within about 10 seconds the link shows it as Approved.',
      },
      {
        id: 'v159-locked-after-approval', area: "Nadine's",
        what: 'Once approved, she can change only the note',
        how: 'In the link, open "Test lamp". The fields are greyed and a line says its details are locked. Type a note, Save: the note saves. There is no Withdraw.',
      },
      {
        id: 'v159-paid-wins', area: "Nadine's",
        what: 'What was paid replaces the estimate in the budget',
        how: 'In the app change the Status box on "Test lamp" to Ordered. Then open the row, type two web addresses in Links (one per line) and 231.50 in Paid, Save. The row shows the links as 1 and 2 and each opens in a new tab. The number under Lobby and the budget box now count $231.50 for it, not $200.00, and Activity shows "Approved → Ordered" with your name.',
      },
      {
        id: 'v159-hours-cap', area: "Nadine's",
        what: 'Her hours stop at what is approved',
        how: 'In the link press Hours (under the list): log 24 hours and then 1 hour for today ("test"), which uses the 25. Then try to log 1 more: it refuses and says to ask Eli to approve the next block. In the app press Hours, then Approve 10 more hours. In the link, the 1 hour now saves and the fee box reads $5,150.00.',
      },
      {
        id: 'v159-link-off', area: "Nadine's",
        what: 'Turning the link off shuts it at once',
        how: 'Setup → Turn off. Reload the link: "This link is not active." Turn it on again: the OLD address still says not active, the new one works. Then remove the test item and the test hours lines.',
      },
      {
        id: 'v159-phone', area: "Nadine's", device: 'phone',
        what: 'The link works on a phone',
        how: 'Open the link on a phone. The three boxes swipe sideways, the room tabs swipe sideways, the item list scrolls inside its own box, and Add item opens a form you can fill and save without the page jumping sideways.',
      },
    ],
  },
  {
    id: 'oct-23-2026-follow-up-list',
    title: 'Follow-up list',
    version: 'v1.47.0',
    date: 'Oct 23, 2026',
    intro:
      'The new Follow-up tab next to Needs Action. Rating a lead and logging a follow-up both save for real, so use a lead you were going to follow up anyway.',
    items: [
      {
        id: 'v147-box-shows', area: 'CRM',
        what: 'Follow-up is its own tab and lists leads that did not book',
        how: 'CRM → Leads → Follow-up (between Needs Action and All Leads). The tab shows how many are not hit up this week; the box shows a count and "N of M this week · leads 30–110 days old". Groups read Unranked (red), 3, 2, 1. No booked lead and no lead under 30 days old is on it.',
      },
      {
        id: 'v147-rate-moves', area: 'CRM',
        what: 'Rating a lead moves it to that group, and tapping it again clears it',
        how: 'On an Unranked row tap 3: the row jumps to the 3 group. Open the lead: the profile shows 3 lit next to "Rating". Tap 3 on the profile: it goes back to Unranked and "Rating" turns red.',
      },
      {
        id: 'v147-tick-popup', area: 'CRM',
        what: 'The tick opens the follow-up pop-up with history, and Save logs it',
        how: 'Tick a row. A pop-up shows the lead name, Call / Text / Email, a note line and History. Save stays dim until you pick a method. Pick Text, type "test note", Save: the row greys out, shows "today" and your initials, and the lead\'s Activity has "XX - Follow-up · Text - test note".',
      },
      {
        id: 'v147-new-lead-rating', area: 'CRM',
        what: 'The new-lead form asks "How good is this lead?" and it is optional',
        how: '+ New lead. Under Lead Temperature there is "How good is this lead?" with three buttons. Create one lead with 2 picked and one with nothing: the first lands in the 2 group, the second in Unranked.',
      },
    ],
  },
  {
    id: 'oct-22-2026-ask-flo',
    title: 'Ask Flo, first look',
    version: 'v1.46.2',
    date: 'Oct 22, 2026',
    intro:
      'The help bubble, bottom right. This batch checks it answers from the guides, refuses what it should, and opens the right chapter. Nothing here changes any data.',
    items: [
      {
        id: 'v146-bubble-shows', area: 'Dashboard',
        what: 'The Flo button is in the bottom-right corner on admin pages and opens a sheet',
        how: 'Log in as billing or manager. On the dashboard, the small wave button is bottom right. Tap it: a sheet opens above it with "Flo · Ask · from the guides" and a question box. Press Esc: it closes.',
      },
      {
        id: 'v146-answers-cites', area: 'Billing',
        what: 'A how-to question gets a short answer with a chip that opens the right chapter',
        how: 'Ask "how do I take one day off a hold". The answer mentions Remove hold and ticking days, and ends with a chip like "Billing guide · Holds →". Tap the chip: the Billing SOP opens on the holds chapter.',
      },
      {
        id: 'v146-refuses-live', area: 'Billing',
        what: 'A question about a specific record is refused and pointed at the right screen',
        how: 'Ask "where is WO-1214". Flo says it cannot see work orders and names the billing hub search. No chip.',
      },
      {
        id: 'v146-refuses-unknown', area: 'Dashboard',
        what: 'A question the guides do not cover gets "not in the guides, ask Eli"',
        how: 'Ask "how do I change the studio Wi-Fi password". Flo says that is not in the guides and to ask Eli. It does not invent steps.',
      },
      {
        id: 'v146-whats-new', area: 'Dashboard',
        what: 'A "what changed" question answers from the release notes',
        how: 'Ask "what does the Reopened tag mean". The answer explains a reopened work order and shows a "What\'s new · v1.45.x" chip.',
      },
      {
        id: 'v1462-runner-bubble', area: 'Runner hub', device: 'phone',
        what: 'Runners see the bubble on the first screen and the studio page, and it answers from the Runner guide',
        how: 'On a phone, log in with a runner PIN. The wave button is bottom right on the first screen and on a studio page. Ask "how do I submit the work order": a short answer with a "Runner guide · …" chip. Ask "how do I approve an invoice": it says that is the office\'s side.',
      },
      {
        id: 'v1462-runner-no-bubble-on-forms', area: 'Runner hub', device: 'phone',
        what: 'The bubble is NOT on pages with a Save / Submit bar',
        how: 'From a studio page open the opening checklist, then Stock, then a work order. None of them show the wave button; the Save / Submit bar at the bottom is uncovered.',
      },
    ],
  },
  {
    id: 'oct-21-2026-complete-saves-inprogress-photos',
    title: 'Complete saves the payment; reopened = In progress; note photos',
    version: 'v1.45.4',
    date: 'Oct 21, 2026',
    intro:
      'Use a THROWAWAY COD work order (made-up client) and delete it from the billing hub when done. The shift-notes item leaves a post — delete it after.',
    items: [
      {
        id: 'v1452-complete-payment', area: 'Billing',
        what: 'A payment entered and then Complete WO pressed is saved',
        how: 'Open the throwaway COD work order. Add a payment row: Cash, $100. Do NOT press Save. Press Complete WO (confirm if asked). Reopen the work order from the billing hub: the $100 Cash payment is there with today\'s date in small text after the memo.',
      },
      {
        id: 'v1454-queue-intact', area: 'Billing',
        what: 'Invoiced, sent and paid work orders are in their normal buckets, not In progress',
        how: 'Open the billing hub. Look at Needs approval, Sent and Paid: the rows you expect are there. In progress holds only work orders that are genuinely still running or were reopened (those carry a Reopened tag).',
      },
      {
        id: 'v1452-reopened-progress', area: 'Billing',
        what: 'Reopening an invoiced work order moves it to In progress with the Reopened tag',
        how: 'With the throwaway completed, drop any PDF on its hub row as the invoice (row goes to Needs approval). Open it, press Reopen, confirm. In the hub it is now under In progress and shows "Reopened · <your name> · recheck the invoice". Press Complete again: it returns to Needs approval.',
      },
      {
        id: 'v1452-note-photo', area: 'Shift notes',
        what: 'A photo added to shift notes survives leaving the page and posts with the note',
        how: 'Shift Notes → Manager. Press "+ Photo", pick any image: a thumbnail appears. Go to another page and come back: the thumbnail is still there. Type a word in Session notes and Submit. In the log, the post shows the photo; tap it to open full size. Delete the post.',
      },
      {
        id: 'v1453-own-name', area: 'Dashboard',
        what: 'The dashboard greets you by your own name',
        how: 'Log in as yourself (billing or manager). The greeting at the top of the dashboard and the name on the Your List box are yours, not another person with your role.',
      },
      {
        id: 'v1453-arrows-fast', area: 'Dashboard',
        what: 'The day arrows on the sessions box respond in about a second on a phone',
        how: 'On your phone, open the dashboard and tap › on the sessions box three times, then ‹ three times. Each tap changes the day within a second or two, not ten.',
      },
      {
        id: 'v1452-task-source', area: 'Dashboard',
        what: 'A runner-raised task on the dashboard says which session it is about',
        how: 'On the dashboard Your List, find a task that came from a runner (the tag says task and the text is a runner note). The line reads "<note> · <studio> · <artist / client>", not the note alone.',
      },
    ],
  },
  {
    id: 'oct-21-2026-duties-review-reopened',
    title: 'Duties, the review chip, Reopened',
    version: 'v1.45.1',
    date: 'Oct 21, 2026',
    intro:
      'Three small fixes. Use a THROWAWAY work order for the last two and put it back how you found it.',
    items: [
      {
        id: 'v1451-duty-open', area: 'Dashboard',
        what: 'Tapping a long duty in Your List shows the whole label; tapping again folds it',
        how: 'Open the dashboard, click the Your List box to open the full pop-up. Find a duty whose text is cut off with "…". Tap the words: the row grows to show the whole label. Tap the words again: it folds back to one line. Tap the checkbox: it still marks done (undo it).',
      },
      {
        id: 'v1451-review-chip', area: 'Billing',
        what: 'The day card review chip no longer overlaps the status pills',
        how: 'Open a work order with a day that has already happened. On the day card, top right under "✎ edit ×", the chip reads "REVIEW ✓" and sits clear of CONFIRMED / TENTATIVE / CANCELLED. Tap it: it turns green "✓ REVIEWED". Tap again to undo.',
      },
      {
        id: 'v1451-reopened-chip', area: 'Billing',
        what: 'Reopening a work order that has an invoice shows a Reopened chip on its hub row',
        how: 'On a throwaway work order: Complete it, drop any PDF on its billing hub row as the invoice (it goes to Needs approval). Open the work order and press Reopen, confirm. Back in the hub, the row is still under Needs approval and now shows "Reopened · <your name> · recheck the invoice". Complete the work order again: the chip is gone. Delete the throwaway from the hub.',
      },
    ],
  },
  {
    id: 'oct-19-2026-lakers-sheet',
    title: 'Lakers: the game sheet',
    version: 'v1.45.0',
    date: 'Oct 19, 2026',
    intro:
      'Owners only (CRM → Lakers). The game card is now a short sheet with names that autofill from client profiles. Use a THROWAWAY game (+ Game, any opponent, today) and delete it at the end.',
    items: [
      {
        id: 'v145-sheet-header', area: 'Lakers',
        what: 'The game card shows the game as plain text at the top, and tapping it opens the date / time / opponent fields',
        how: 'Open any game. The top shows the weekday, date and time on the left and the opponent big on the right, with the arena and season under it, no boxes. Tap the opponent: date, time and opponent become fields. Press Done: they go back to text.',
      },
      {
        id: 'v145-went-to-autofill', area: 'Lakers',
        what: 'Typing in "Went to" suggests past recipients first, then people on file, and picking one fills the company',
        how: 'Open your throwaway game. In "Went to" type "ela". A list drops down: "Had tickets before" (Ela Talu, with a count) then "On file". Click Ela Talu. The name fills in bold and "Interscope" appears in small text under it.',
      },
      {
        id: 'v145-typed-name', area: 'Lakers',
        what: 'A typed name that matches nobody is kept as typed and does not create a client',
        how: 'In "Went to" type "Zz Test Person". The only row offered is "Use … as typed · no client made". Press Enter, Save. Reopen: the name is there. Go to CRM → Clients and search "Zz Test": nothing.',
      },
      {
        id: 'v145-offered-list', area: 'Lakers',
        what: 'Offered is a plain list, one name per line, with × to remove, and Enter adds the next',
        how: 'In the "+ name" line under Offered type "Sesen", press Enter: it becomes a line with an ×, and the "+ name" line is empty again. Add a second name. Click the × on the first: it goes. No strike-through anywhere.',
      },
      {
        id: 'v145-offered-unsaved', area: 'Lakers',
        what: 'A name left in the Offered box without pressing Enter is still saved',
        how: 'Type "Gabi" in the "+ name" line and click Save straight away. Reopen the game: Gabi is in the Offered list.',
      },
      {
        id: 'v145-claimed-dots', area: 'Lakers',
        what: 'Claimed and Transferred are two dots on the card and two buttons on the row, and they agree',
        how: 'On the card click the Claimed dot: it turns green. Save. On the list the row\'s "Claimed ✓" button is lit. Click the row\'s "Transferred" button: it lights. Open the card: the Transferred dot is green.',
      },
      {
        id: 'v145-realtime', area: 'Lakers',
        what: 'A change on another screen shows up without a reload',
        how: 'Open CRM → Lakers in two browser windows. In one, click a row\'s Claimed button. In the other, within a few seconds and without reloading, the same button lights.',
      },
      {
        id: 'v145-cleanup', area: 'Lakers',
        what: 'Delete removes the throwaway game',
        how: 'Open the throwaway game, press Delete, confirm. It is gone from the list.',
      },
    ],
  },
  {
    id: 'oct-13-2026-all-stars-billing-staff',
    title: 'All-Stars, closing out a day, calendar staff',
    version: 'v1.44.2',
    date: 'Oct 13, 2026',
    intro:
      'Four things from Oct 13: the All-Stars star, reviewing a day now closes it out like a runner submission, the Reviewed chip on work order day cards, and the calendar clearing staff when the last one is removed. Use THROWAWAY leads, clients and sessions (made-up names) and undo what you change.',
    items: [
      {
        id: 'v144-star-lead', area: 'CRM',
        what: 'You can star a lead and it shows in the All-Stars pill',
        how: 'Open a throwaway lead that is NOT linked to a client. Tap the outline star next to the name: it turns solid. Go to All Leads and tap the "All-Stars" pill. The lead is in the list, with a small star before its name.',
      },
      {
        id: 'v144-star-client', area: 'Clients',
        what: 'Starring a client stars its leads too',
        how: 'Open a throwaway client that has at least one lead. Tap the star next to its name. Go to All Leads, tap "All-Stars": every lead for that client is there with a star. Back on Clients, tap the "All-Stars" tab: the client is there.',
      },
      {
        id: 'v144-unstar-lead', area: 'CRM',
        what: 'Unstarring a linked lead unstars the client',
        how: 'Open one of the starred leads from the item above. Tap its solid star to take it off. Open the client: its star is off too, and its other leads are no longer in All-Stars.',
      },
      {
        id: 'v1441-staff-clear', area: 'Calendar',
        what: 'Removing the only assistant from a session clears it from the calendar',
        how: 'On a throwaway session with one assistant, open the work order, remove the assistant from that day, and Save. Look at the calendar card (and a TV display if you can): the 2ND initials are gone. Then open WO-1326 (Katie Vinten), press Save without changing anything, and check its Oct 12 card no longer shows SL.',
      },
      {
        id: 'v144-pills', area: 'CRM',
        what: 'Leaving All-Stars by tapping a status pill shows that status',
        how: 'With "All-Stars" lit on All Leads, tap "Hot". The All-Stars pill goes dark and the list shows only Hot leads.',
      },
      {
        id: 'v14311-noshow-invoiced', area: 'Billing',
        what: 'A same-day no-show shows Invoiced as soon as it is reviewed and the invoice is attached',
        how: 'Open the throwaway work order. On today\'s day, press No show, then mark the day Reviewed, then Save. In the billing hub, drop any PDF on that line as its invoice. The line should read Invoiced right away, not In progress.',
      },
      {
        id: 'v14311-early-closeout', area: 'Billing',
        what: 'Billing can close out today\'s session before the runner submits',
        how: 'Use a throwaway session for today that the runner has NOT submitted. Enter the times, mark the day Reviewed, Save. In the billing hub the line should move out of In progress (to Needs invoice) without waiting for the runner or for midnight.',
      },
      {
        id: 'v14311-review-chip', area: 'Work order',
        what: 'The Reviewed chip on a day card does not cover the status pills',
        how: 'Open any work order with a day that has already happened, in the CARDS view, on a computer. Look at the top right of that day card: the edit label and the x sit on one line, and the Reviewed (or Mark reviewed) chip sits on its own line just under them. Nothing should be on top of Confirmed / Tentative / Cancelled. Tap the chip to mark the day reviewed and check again.',
      },
      {
        id: 'v14311-alarm-kept', area: 'Daily Ops',
        what: 'A reviewed day the runner never submitted still shows "WO not submitted" the next morning',
        how: 'Tomorrow morning, look at Daily Ops for the throwaway session from the item above. It should still show the red "WO not submitted" badge, because the runner never submitted it. Reviewing it does not hide that.',
      },
      {
        id: 'v1442-tenant-aqua', area: 'Dashboard',
        what: 'Tenant rooms (MBA, Camper) are light blue on the dashboard, not green',
        how: 'Open the dashboard on a day MBA or Camper has its tenant booking. In Today\'s Sessions, that room card is the same light blue as on the calendar. Booked sessions in other rooms are still green.',
      },
      {
        id: 'v14311-inquiry-cookie', area: 'Website',
        what: 'The public inquiry page shows the cookie in the browser tab; the app keeps the green wave',
        how: 'In a private browser window, open prsflow.paramountrecording.com/inquiry. The tab icon is the chocolate-chip cookie (same as paramountrecording.com). Then log in to PRSFlo: every app tab still shows the green wave.',
      },
    ],
  },
  {
    id: 'oct-5-2026-daily-ops-late-submit-deletes',
    title: 'Daily Ops cards, late submit, deleted work orders',
    version: 'v1.43',
    date: 'Oct 5, 2026',
    intro:
      'Three things. The new Daily Ops page with Flags as a tab, the runner being able to submit after 8:50 AM (phone), and deleting / recovering a work order from the billing hub. For the delete items make a THROWAWAY session first (any room, a made-up client) and use only that one.',
    items: [
      {
        id: 'v143-ops-cards', area: 'Daily Ops',
        what: 'The four studio cards are exactly the same size',
        how: 'Open Daily Ops. There is one card per studio. All four should be the same height, even if one has more in it than another. If a card has a lot on its right side, that side scrolls inside the card. No card should be taller than the others or push them around.',
      },
      {
        id: 'v143-ops-badge', area: 'Daily Ops',
        what: 'A work order that was not submitted shows as a red badge with initials',
        how: 'Look at a studio that had a session last night whose work order the runner did not submit. On the right of its card there should be a red badge reading "WO not submitted", with the room, the client and a small circle with the runner initials (or a ? if nobody touched it). Tap the badge: the work order opens.',
      },
      {
        id: 'v143-ops-badge-check', area: 'Daily Ops',
        what: 'Billing can tick a badge and it stays ticked',
        how: 'Signed in as Billing, tick the check on a "WO not submitted" badge. Refresh the page. It should still be ticked. Untick it again.',
      },
      {
        id: 'v143-ops-task-add', area: 'Daily Ops',
        what: 'A task added to a studio card shows inside that card',
        how: 'On one studio card, add a task (for example "Test task - ignore"). It should appear in that card only, under any badges.',
      },
      {
        id: 'v143-runner-task-tick', area: 'Runner hub', device: 'phone',
        what: 'A runner ticks the task and their initials show in the office',
        how: 'On a phone, sign in as a runner at the same studio. Find the test task and tick it. Back on the computer, the task on the Daily Ops card should show as done with the runner initials.',
      },
      {
        id: 'v143-flags-tab', area: 'Daily Ops',
        what: 'Flags is a tab on Daily Ops and old links still work',
        how: 'At the top of Daily Ops press the Flags title. The usual Flags page shows. Press Daily Ops to go back. Then type /flags on the end of the site address: you should land on the Flags tab. The left rail should no longer have a separate Flags item.',
      },
      {
        id: 'v143-runner-late-submit', area: 'Runner hub', device: 'phone',
        what: 'A runner can submit the work order from last night after 8:50 AM',
        how: 'After 8:50 AM, sign in as a runner at a studio that had a session last night that was NOT submitted. That session should still be at the top of the list. Open it, fill Arrived and Left if empty, and press Submit. It should submit normally. On the computer, its red badge on Daily Ops should be gone after a refresh.',
      },
      {
        id: 'v143-runner-signature', area: 'Runner work order', device: 'phone',
        what: 'The signature is visible while signing',
        how: 'On a phone open a work order as a runner and sign in the signature box. You should see the line as you draw it (light ink on the dark screen). Save. Then on the computer download the work order PDF: the signature should be dark on the white page.',
      },
      {
        id: 'v143-runner-no-show', area: 'Runner work order', device: 'phone',
        what: 'A runner can mark a no show and still submit',
        how: 'On a phone, as a runner, open a session for tonight on a THROWAWAY work order. Leave Arrived and Left empty and press Submit: it stops you and mentions No show. Close that, tap the "No show" chip beside Arrived and Left (it turns red), and press Submit again. It should go through. Then type an Arrived time: the chip should switch itself off.',
      },
      {
        id: 'v143-drop-guard', area: 'Billing',
        what: 'A PDF cannot be dropped onto an invoice that was already sent',
        how: 'In the billing hub open the Awaiting payment tab. Drag any PDF from your computer onto one of the rows and let go. Nothing should attach: a red message says the invoice was already sent and points to Pull it back.',
      },
      {
        id: 'v143-drop-replace', area: 'Billing',
        what: 'Replacing an invoice asks first, and a wrong drop can be removed',
        how: 'On a THROWAWAY row that says Needs invoice, drag a PDF onto it: it attaches straight away and the row reads Needs approval. Drag a second PDF onto the same row: a box asks "Replace the invoice on WO-...?" Press "Cancel - wrong row". Then press the three dots on the row and choose "Remove the attached invoice": the row goes back to Needs invoice.',
      },
      {
        id: 'v143-pkg-unsaved', area: 'Billing',
        what: 'The package window will not throw away work order changes',
        how: 'Click a row that has an invoice so the package window opens. Go to its Work order tab and change something small (for example the session notes). Now press Close at the top right of the window. It should stop you and tell you to use Save or Cancel on the work order. Press "Back to the work order", then Cancel on the work order itself.',
      },
      {
        id: 'v143-review-rescue', area: 'Work order',
        what: 'Reviewing a night nobody submitted puts your name on it',
        how: 'Open a work order with a past day that reads "Not submitted" in red (use a throwaway, or one you really are reviewing). Press "Mark reviewed" on that day. The day should now read "Submitted" with your name and the time, beside "Reviewed". On Daily Ops, that night keeps its red "WO not submitted" badge.',
      },
      {
        id: 'v143-cancel-restores-day', area: 'Work order',
        what: 'Cancel brings a deleted day back with everything on it',
        how: 'On a THROWAWAY work order with a day the runner submitted (it shows Submitted and has Arrived / Left filled in), delete that day with the x on its card. Then press Cancel at the top. Reopen the work order: the day is back, still reading Submitted with the same name, and Arrived / Left are still there.',
      },
      {
        id: 'v143-approve-next', area: 'Billing',
        what: 'Approving a package opens the next one waiting',
        how: 'Owners only, and only when at least two invoices are waiting under "Ready for your approval" in the billing hub. Click the first row to open its package, then press Approve at the bottom. The window should switch straight to the next package waiting (different client / WO number in the top left) without showing the hub in between. Approve the last one: the window closes and a message says you are all caught up.',
      },
      {
        id: 'v143-pay-card-amount', area: 'Work order',
        what: 'Typing the card amount into Toward balance is caught',
        how: 'Open a THROWAWAY COD work order that owes money (say $410). Under Payments press "+ Add payment", pick Credit Card, and in the small "Toward balance" box type the CARD amount instead ($422.30), then click out of the box. A red line should appear under that payment saying it is more than the balance, with a "Use $410.00" link. Press the link: the box becomes $410.00, the big number reads $422.30 and the red line goes away. Do NOT save.',
      },
      {
        id: 'v143-runner-petty-history', area: 'Runner petty cash', device: 'phone',
        what: 'Runners can see earlier petty cash counts',
        how: 'On a phone, as a runner, open Petty cash. Below tonight there is a box listing earlier days (up to 14). Each day shows the opening amount, what went in and out, what was counted and any over or short. The box scrolls inside itself. Nothing in it can be edited.',
      },
      {
        id: 'v143-hold-some-days', area: 'Calendar',
        what: 'Remove hold takes off only the days you tick',
        how: 'Make a THROWAWAY tentative hold of 3 days and save it. Open it: a red "Remove hold" button is at the top left, beside Cancel. Press it. A window lists the 3 days with nothing ticked and the Remove button greyed out. Tick the middle day: the button reads "Remove 1 day". Press it. The window closes, the work order now shows 2 days, and on the calendar the hold is two separate bars with the middle day empty.',
      },
      {
        id: 'v143-hold-whole', area: 'Calendar',
        what: 'The whole hold only goes when every day is ticked',
        how: 'Open the same throwaway hold and press Remove hold. Press "Select all": a red line says the whole hold comes off, and the button reads "Remove whole hold". Press it. The work order closes and the hold is gone from the calendar. Also try a ONE-day throwaway hold: the window just asks to remove it, with no ticking.',
      },
      {
        id: 'v143-hold-tab', area: 'Billing',
        what: 'Removed holds are listed in the billing hub and can be recovered',
        how: 'In the billing hub click the "Removed holds" tab, after Closed. Both removals are there: one says "1 day", one says "Whole hold", each with your name and the time. Press Recover on the whole hold, then "Put it back": it is back on the calendar. Then Recover the 1 day: the middle day is back on the calendar as its own bar.',
      },
      {
        id: 'v143-approval-every-tab', area: 'Billing', device: 'desktop',
        what: 'The approval strip stays put on every tab',
        how: 'As an owner, with at least one invoice waiting for approval, open the billing hub. The green "Ready for your approval" strip is at the top. Click Awaiting payment, Paid, Closed and Removed holds in turn: the strip stays on all of them.',
      },
      {
        id: 'v143-undo-sent', area: 'Billing',
        what: 'Undo Mark sent puts the row back without an owner',
        how: 'Signed in as Lori or Fernando, on a THROWAWAY row in Ready to send that has been downloaded, press Mark sent. It moves to Awaiting payment. Press the three dots on it, then "Undo Mark sent". The row is back in In progress as Ready to send, its button says Mark sent, and the invoice is still attached. There should be NO "Pull it back" in that menu for you.',
      },
      {
        id: 'v143-undo-paid', area: 'Billing',
        what: 'Undo Mark paid, and a paid row stops aging',
        how: 'On a THROWAWAY row in Awaiting payment press Mark paid. In the Paid tab its amount is dimmed (hover: "Paid in full") and Age is the days between sent and paid, not a number that keeps growing. Press the three dots, then "Undo Mark paid": it is back in Awaiting payment with the same Age it had before.',
      },
      {
        id: 'v143-owner-pullback', area: 'Billing',
        what: 'Owners still have Pull it back',
        how: 'Signed in as Eli or Adam-Mike, open the three dots on an approved or sent THROWAWAY row. "Pull it back" is there. Do not press it unless the row is a throwaway: it removes the invoice and the approval.',
      },
      {
        id: 'v143-incidentals-clock', area: 'Billing',
        what: 'Tenant incidentals are not Late the moment they appear',
        how: 'Billing hub, Tenants. Find the Incidentals line under the tenant marked "WO + incidentals". If it has not been sent it reads "Not sent" with "send by" the 3rd (red "was due" if the 3rd has passed). Press Mark sent: it reads "Sent", not "Late". Tap the word Sent to undo.',
      },
      {
        id: 'v143-petty-buttons', area: 'Billing',
        what: 'Petty Cash buttons can be read in dark mode',
        how: 'In dark mode open Billing, Petty Cash. The four studio buttons, Download CSV and Print are all readable, and the studio you are looking at is highlighted. Click another studio: the highlight moves.',
      },
      {
        id: 'v143-sop-walkthrough', area: 'Training',
        what: 'The Billing SOP is a click-through walkthrough',
        how: 'Open Training, then Billing SOP. Each chapter shows a drawn copy of the real screen with a step box above it. Press Next: one part of the screen lights up and the rest dims, with a line or two explaining it. Press Back. Click any part of a picture: it jumps to the step about that part. Try chapter 03 (the work order) and chapter 07 (Holds). Switch "View light" at the top right and check it still reads.',
      },
      {
        id: 'v143-dash-day-arrows', area: 'Dashboard',
        what: 'The dashboard sessions box can step between days',
        how: 'On the dashboard, find "Today\'s sessions". Press the little arrow on the right of the title: the title becomes tomorrow\'s date and the rooms show tomorrow\'s sessions. The PRS / ERS / ARS / TRS counts change with it. Press the left arrow twice: yesterday. A "Today" button appears whenever you are off today: press it. Click the arrows fast five or six times: the rooms must match the date in the title when it settles.',
      },
      {
        id: 'v143-runner-guide', area: 'Training',
        what: 'The Runner App Guide is a walkthrough on the phone',
        how: 'ON AN IPHONE, sign in as a runner (or open /runner/sop). The first screen\'s "App guide" row opens it. The drawn phone screen fills the width; a box pinned to the bottom has the step, an orange WHY line, and a big Next button. Press Next ten times in "The work order": each time one part lights up and the page scrolls to it by itself. The box must stay pinned to the bottom the whole time and never cover the lit part. Swipe the chapter chips at the top and open "COD: take the payment" and "Petty cash". Then open the same page on a computer: the phone stands on the left, the steps beside it.',
      },
      {
        id: 'v143-wo-no-delete', area: 'Calendar',
        what: 'A session work order has no Delete button',
        how: 'Open any CONFIRMED session from the calendar. Look along the bottom of the work order. There should be NO Delete button and NO Remove hold button. Do the same from the dashboard.',
      },
      {
        id: 'v143-block-delete', area: 'Calendar',
        what: 'A Tour / Tech / Open Hours block can still be deleted',
        how: 'Make a throwaway Tour block on the calendar. Open it: a Delete button is at the top left, beside Cancel. Press it, then confirm "Delete block?". The block disappears from the calendar.',
      },
      {
        id: 'v143-hub-delete', area: 'Billing',
        what: 'Fernando or Lori can delete a work order from the billing hub',
        how: 'Signed in as Fernando or Lori, find your THROWAWAY work order in the billing hub. Press the three dots on its row, then "Delete this work order". Read the message, type the WO number shown, press Delete it. The row disappears and it is gone from the calendar.',
      },
      {
        id: 'v143-hub-log', area: 'Billing',
        what: 'The deleted work order and the deleted block are both in the log',
        how: 'In the billing hub click the "Deleted WOs" tab at the end of the bin row (beside Removed holds). The throwaway work order and the Tour block should both be listed with the name of who deleted them and the time.',
      },
      {
        id: 'v143-hub-recover', area: 'Billing',
        what: 'Recover puts the work order back exactly as it was',
        how: 'In that list press Recover on the throwaway work order, then "Put it back". It should now read Recovered. Close the list: the work order is back in the hub with the same WO number, and back on the calendar on the same day. Open it: its details are intact and the history has a line saying it was recovered. (Now delete it again to clean up.)',
      },
    ],
  },
  {
    id: 'sep-14-2026-collect-blanket',
    title: 'COLLECT display, roomless alarm, whole-building rate',
    version: 'v1.28.0',
    date: 'Sep 14, 2026',
    intro:
      'Three things. The COLLECT box on payments (test it on a phone as a runner would), the dashboard alarm for a booking with no room, and the whole-building rate on a multi-room day. Use a work order you can safely edit; undo any test bundle or test payment before you leave.',
    items: [
      {
        id: 'v128-collect-both', area: 'Work order', device: 'phone',
        what: 'Both amounts are visible, same size, BEFORE any payment type is picked',
        how: 'Open a COD work order that still has a balance (runner app or admin). Look at the top of the Payments section. You should see a COLLECT box with two big red numbers: the cash/Zelle/check amount, and the card amount which is 3% more. Neither should be smaller or greyer than the other. There should be NO "If paying by card" line under Balance Due any more.',
      },
      {
        id: 'v128-collect-fill', area: 'Work order', device: 'phone',
        what: 'Picking a payment type fills in the matching amount',
        how: 'Press "+ Add payment" and open the type dropdown. Each type shows an amount next to it (card types show the higher one). Pick Credit Card: the amount box fills with the card amount and a line under it says "includes $x card fee". Change the type to Zelle: the amount changes to the cash amount and the fee line disappears. Do NOT save.',
      },
      {
        id: 'v128-collect-typed', area: 'Work order', device: 'desktop',
        what: 'A typed amount is left alone when the type changes',
        how: 'On a new payment row, type 100 in the amount first, THEN pick Credit Card. The amount must stay 100.00 (fee line says includes $2.91). Now pick Cash — still 100.00. Remove the row.',
      },
      {
        id: 'v128-collect-history', area: 'Work order', device: 'desktop',
        what: 'Fees already collected show as history, not in the collect number',
        how: 'Open a COD work order that already has a saved card payment. Under the two numbers in the COLLECT box there is an "Already collected" line with the total paid and "card fees $x". The card fee from that old payment must NOT be added into the two collect numbers — the cash number should equal Balance Due exactly.',
      },
      {
        id: 'v128-roomless-flo', area: 'Dashboard', device: 'desktop',
        what: 'A booking with no room is called out on the dashboard by WO number',
        how: 'Ask Eli whether any roomless booking exists right now (the SQL in the session notes lists them). If one does, the dashboard’s Flo line shows a RED bullet: "1 booking with no room — on no calendar… WO-#### (client, date). Open it and set the studio." If none exist, no such line appears. Not testable by creating one — the app no longer lets you.',
      },
      {
        id: 'v128-bundle-toggle', area: 'Work order', device: 'desktop',
        what: 'A multi-room day can be switched to one whole-building price',
        how: 'Open a work order and switch to LIST view (or open a day card — the same button is in its Billing box). On the first row of any day there is a small BLANKET RATE button. Press it: a Rate / day box appears. Type 6670 and tab out. The readout shows the room count, "% off rack" and "shares $6,670.00 ✓". Each room row’s Total now says SHARE with a number smaller than its rate, and the Day/Hr toggle on those rows is frozen. All the shares add up to exactly $6,670.00 and Studio Total reflects it.',
      },
      {
        id: 'v128-bundle-rack', area: 'Work order', device: 'desktop',
        what: 'The rate column stays the room’s normal rate, and OT is a typed amount shared across the rooms',
        how: 'On a bundled day, the Rate column still shows each room’s own day rate (e.g. $1,950) — it is NOT replaced by the share. Type 500 in the OT box next to the rate: the OT Chg column fills across the rooms (bigger rooms take more) and adds to exactly $500.00; OT Hrs stays blank. Extending a room’s end time must NOT change the OT. Turn BLANKET RATE off: every room goes back to its own rate, and OT goes back to the clock rule.',
      },
      {
        id: 'v128-bundle-save', area: 'Work order', device: 'desktop',
        what: 'A whole-building day survives Save and reopen, and the card reads it',
        how: 'Set up a bundled day, Save, close, reopen. The list view shows the BLANKET RATE button on with the same rate and the same shares; the Close button must NOT ask about unsaved changes if you touched nothing. Switch to CARDS view: the day card reads "Blanket rate $6,670/day". Open the day sheet: Billing shows "Blanket rate · one price" with the rate, then each room’s share. Clean up: turn it off and Save.',
      },
      {
        id: 'v128-rates-admin', area: 'Admin', device: 'desktop',
        what: 'Room rates are editable in Admin → Rates (the rail’s Admin group, /rates) and the change is live',
        how: 'Admin → Rates (the rail’s Admin group, /rates). Every room at every venue is listed with a Day rate, an Hourly (always the day ÷ 10) and a minimum. As an owner/manager/billing user, click a day rate, change it, press Enter — it saves, the hourly updates. Change it back. Nothing on any existing work order should change.',
      },
      {
        id: 'v128-rates-adddates', area: 'Work order', device: 'desktop',
        what: 'Adding a DIFFERENT room arrives at that room’s own rate',
        how: 'Open a work order in Studio A. + Add studio time → pick Studio B. Before pressing, the line under the fields says "PRS B at $1,550/day" (the rate from Admin → Rates (the rail’s Admin group, /rates)). Press Add day: the new row’s Rate is $1,550, not Studio A’s rate. Now add another day of the SAME room: its rate copies from the row above, as before.',
      },
      {
        id: 'v128-seed-rooms', area: 'Work order', device: 'desktop',
        what: 'The Seed panel builds five rooms × two days with a blanket in one press',
        how: 'Open a test work order → "+ Seed — add multiple days". Tap rooms PRS A, B, C, E, X (each shows its rate from the table; you can edit one). Start and end dates two days apart, times 10 AM–10 PM. Type 6670 in Blanket rate / day. The button reads "Add · 2 days · 10 rows · 2 blanket days". Press it. List view shows two days, each with a Blanket rate strip at $6,670, five rows per day with SHARE totals adding to $6,670.00, and ONE staff line per day (not five). Close WITHOUT saving and reopen: everything is still there — the Seed saves as it goes.',
      },
      {
        id: 'v128-billing-po-tab', area: 'Billing', device: 'desktop',
        what: 'Approved invoices with no PO live in an Awaiting PO tab, not In progress',
        how: 'Billing → the Billing side. There is a new tab, Awaiting PO, between Not started and Awaiting payment, with a count. Open it: every row is Approved with no PO, oldest approval first, and the button on each is Add PO. Go back to In progress: no row there says Awaiting PO any more.',
      },
      {
        id: 'v128-billing-queue', area: 'Billing', device: 'desktop',
        what: 'In progress opens with Needs review at the top, in named groups',
        how: 'Billing → In progress. The first heading is "Needs review · N" (if any exist), then "Needs invoice", "Needs approval", "Not approved", "Approved", each with its count — the count is for the whole tab, even if some rows are on page 2. Nothing dated newer should appear above a Needs-review row. Click the Date column header: the list flips to the old dated order with day headings. Click another tab and back: it opens in the queue order again.',
      },
      {
        id: 'v128-billing-pager', area: 'Billing', device: 'desktop',
        what: 'The page strip stays on screen and says how many more',
        how: 'Open a tab with more than 15 rows. Scroll the list: the strip at the bottom stays pinned to the screen and reads "Page 1 of N · 1–15 of X · Y more". Click 2 — it updates. On a tab with 15 rows or fewer the strip is not pinned and just shows the count.',
      },
      {
        id: 'v129-fix-name', area: 'Work order', device: 'desktop',
        what: 'A misspelled client name is fixed on the WO and everywhere it is used',
        how: 'Open WO-1184 (or any WO whose client card shows a wrong name). Next to the big name there is a small ✎. Click it, correct the spelling, Save. The card updates. Save the WO. Now check: the calendar card for that session, the Billing hub row, the client in CRM → Clients, and the WO PDF all show the corrected name. If the client had no profile before, CRM → Clients now has one with the corrected name.',
      },
      {
        id: 'v129-label-anr', area: 'Work order', device: 'desktop',
        what: 'Picking a label fills in its A&R’s email and phone',
        how: 'On a new booking (or a WO with the client cleared), search "BMG". The row reads "BMG" with "A&R · Julia Calvo-Junkin" under it — not Julia’s name on its own. Pick it: the card shows BMG as the hero, Julia as the A&R, and her email and phone are filled from her A&R card. Email/Call/Text are live.',
      },
      {
        id: 'v129-anr-artist', area: 'CRM', device: 'desktop',
        what: 'An artist added to an A&R card is saved the moment it is added',
        how: 'CRM → Clients → BMG (or any label) → expand an A&R card. Type an artist in the Artists box and press + Add (or Enter). Do NOT press Save. Reload the page: the artist is still on the card. Now on a new booking, search that artist’s name: it comes up as "Artist · Label" and picking it fills the A&R.',
      },
      {
        id: 'v129-display-today', area: 'Displays', device: 'desktop',
        what: 'The wall display’s today square is today in Los Angeles after 5 PM',
        how: 'After 5 PM Pacific, open a display URL (/display/<room>) in a browser. The highlighted today square is today’s date, not tomorrow’s, and the clock at the foot shows the correct Pacific time.',
      },
      {
        id: 'v129-memo-send', area: 'Memos', device: 'desktop',
        what: 'An owner can send a typed memo and a designed page memo',
        how: 'Rail → Operations → Memos. + New memo. Title, To = Runners, Must acknowledge, Typed note — type two lines, bold one. Preview shows it as the runner will see it. Send. It appears in the sent list as "0 / N". Now + New memo again, Kind = Designed page, choose the file docs/staff/wo-one-sheet-2026-09.html, To = Admin, Send. Open the sent row: the scoreboard lists every admin user as "Hasn’t opened the app" or "Opened".',
      },
      {
        id: 'v129-memo-popup', area: 'Runner', device: 'phone',
        what: 'A runner gets the memo as a full-screen pop-up on the hub, and can put it off once',
        how: 'Log in as a runner and open a studio hub. The memo fills the screen: title, body, "I’ve read this" with your initials, Sign & continue, and "I’ll read it later". Tap later: the hub shows a "1 memo waiting" strip and the Memos tile reads "1 unread". Leave and come back (reload): the memo pops again, the link now says "Not now" and a line says when it needs a signature by.',
      },
      {
        id: 'v129-memo-sign', area: 'Runner', device: 'phone',
        what: 'Signing records the initials and clears the memo everywhere',
        how: 'On the pop-up (or from the Memos tile → the memo), tap Sign & continue. The pop-up closes, the strip disappears, the tile reads "All read". On the owner’s Memos page the scoreboard row for that runner now says "Signed XX" with the time, and the count moved 0 / N → 1 / N without a refresh.',
      },
      {
        id: 'v129-memo-page', area: 'Memos', device: 'phone',
        what: 'A designed page memo reads inline on a phone — no attachment, no link',
        how: 'As an admin user on a phone, open the dashboard: the one-sheet memo pops up with the page itself scrolling inside it, one column. There is nothing to download or open. Sign it.',
      },
      {
        id: 'v129-memo-audience', area: 'Memos', device: 'desktop',
        what: 'Runner-only memos never reach admin, and admin memos never reach runners',
        how: 'The runner memo from the first item must NOT pop up on the owner’s dashboard and must not be on the owner’s "my board" (it is on the sent list). Log in as a runner: the admin one-sheet memo is not on the runner’s Memos page.',
      },
      {
        id: 'v128-bundle-pdf', area: 'Billing', device: 'desktop',
        what: 'The PDF prints a whole-building day as ONE line with the rooms named',
        how: 'On a work order with a bundled day, download the work order PDF. The Studio time table shows one line for that day — "PRS ALL", "Paramount — whole building · Studios A, B…", Day, the blanket rate as both Rate and Total. There must be NO per-room dollar amounts for that day. The Studio total at the bottom still equals the blanket rate (plus any OT, which prints as its own room line).',
      },
    ],
  },
  {
    id: 'sep-14-2026-billing-math',
    title: 'Billing maths, cancelled sessions, and adding days',
    version: 'v1.27.0',
    date: 'Sep 14, 2026',
    intro:
      'Four work orders were charging the wrong amount and none of it looked wrong on screen. These checks are mostly arithmetic — read the numbers, not the layout. Test on the live site. Use a real work order you can safely edit, or make one, and DO NOT leave a test discount saved on a client\u2019s invoice.',
    items: [
      {
        id: 'v127-hourly-no-ot', area: 'Work order', device: 'desktop',
        what: 'An hourly session that runs long bills the extra hours once, not twice',
        how: 'Open a work order with an HOURLY day row (the /HR toggle). Note the hours and rate. Change the END time to make the session an hour longer. The hours and the Studio Total should go up by exactly one hour of the rate. In the OT Hrs column you should see "n/a", NOT an input box. Nothing should appear as overtime.',
      },
      {
        id: 'v127-day-included-hours', area: 'Work order', device: 'desktop',
        what: 'A day rate can include something other than 12 hours, and overtime starts after it',
        how: 'Open a day card (click a day on a work order using a DAY rate). Beside "Room rate / day" there are now two more boxes: "Hours included" and "OT rate / hr". Leave Hours included blank and set the room times to an 11-hour day \u2014 no overtime. Now type 9 into Hours included. The line underneath should read "9h included, then $X/hr overtime", the OVERTIME box should say it ran 2h past the agreed 9h, and BILLING at the bottom should show OT 2h with a real dollar figure \u2014 not $0.00.',
      },
      {
        id: 'v127-ot-charge-matches', area: 'Work order', device: 'desktop',
        what: 'The overtime hours and the overtime money agree',
        how: 'On that same day card, look at the BILLING block. If it says "OT 2h x 325/hr" the amount on that line must be 650.00, and the Day total must include it. If the hours show but the money reads $0.00, that is the bug \u2014 report it.',
      },
      {
        id: 'v127-hub-balance-matches', area: 'Billing', device: 'desktop',
        what: 'The Billing list balance matches the work order balance on card payments',
        how: 'Find an invoice that has a Credit Card or Debit payment recorded. Note the Balance Due on the Billing row. Open the work order and compare it to Balance Due in the totals. They must be identical. Before this fix the list was lower by the 3% card fee.',
      },
      {
        id: 'v127-cancelled-in-billing', area: 'Billing', device: 'desktop',
        what: 'A cancelled session still appears in Billing',
        how: 'Take a test session, open its work order and set the session status to Cancelled. Save. Go to Billing \u2014 it should still be listed for review, not gone. (Before, cancelling made it vanish.)',
      },
      {
        id: 'v127-discount', area: 'Work order', device: 'desktop',
        what: 'A kill-fee discount halves the total and says so',
        how: 'On that cancelled work order, find the Discount line in the totals. Press %, type 50, and type a reason like "Cancellation \u2014 50% kill fee". The Subtotal should appear, the discount should show as a red minus figure, and Grand Total should drop by half. Clear it afterwards \u2014 set the value back to blank.',
      },
      {
        id: 'v127-closed-reason', area: 'Billing', device: 'desktop',
        what: 'Closing an invoice asks why and lets you leave a message',
        how: 'On a test invoice in Billing, choose Close. You should get a dropdown of reasons (written off, voided, duplicate, billing error, settled, other) and a note box. Pick "Other" \u2014 the button should stay greyed until you type a note. Pick a normal reason, add a note, close it. The reason and your note should show on the Closed row. Then reopen it.',
      },
      {
        id: 'v127-add-dates', area: 'Work order', device: 'desktop',
        what: 'Adding days asks for the dates and the room first',
        how: 'Open a work order and press "+ Add studio time". You should get First day, Last day and Studio \u2014 not a blank row. Leave Last day as-is for one day, or set it later for a range. It should tell you how many days it will add and whether they join the existing run. There should be no "+ Add Engineer" or "+ Add Assistant" buttons at the bottom any more.',
      },
      {
        id: 'v127-one-bar-per-room', area: 'Calendar', device: 'desktop',
        what: 'A multi-day session in two rooms draws one bar per room, not one per day',
        how: 'Make a test session with two different rooms across two days (four day-rows total), save it, then look at the calendar. You should see TWO bars, each spanning both days \u2014 one per room. Four separate one-day blocks is the bug.',
      },
      {
        id: 'v127-start-booking-gate', area: 'CRM', device: 'desktop',
        what: 'Start Booking will not create a session with no room',
        how: 'In CRM, open a lead with no studio set. The Start Booking button should look faded. Click it \u2014 it should tell you what is missing (room, date, rate) rather than doing nothing or creating a session. Add all three and it should go through. Also check a client profile in CRM \u2192 Clients: there should be NO Start Booking button there any more.',
      },
    ],
  },
  {
    id: 'sep-8-2026-ap-protocols',
    title: 'Client AP Protocols, studio names, and the invoice package',
    version: 'v1.26.0',
    date: 'Sep 8, 2026',
    intro:
      'Every label now carries its own invoice-submission instructions, reachable from the Billing row. Plus a fix for booking cards that saved but appeared in no calendar column, and a work-order PDF crash. Test on the live site.',
    items: [
      {
        id: 'v126-ap-chip', area: 'Billing', device: 'desktop',
        what: 'The AP button appears on rows for labels that have a procedure linked',
        how: 'Open Billing. Find an invoice for a label you have linked (Atlantic, Def Jam, or check Billing → Client AP Protocols for one showing clients). Next to the client name there should be a small AP button. COD rows and unlinked labels should show nothing there.',
      },
      {
        id: 'v126-ap-panel', area: 'Billing', device: 'desktop',
        what: 'The AP button opens the instructions panel on the right',
        how: 'Press AP. A panel slides in from the right. Check it names the right label at the top, shows pills for how it is submitted / whether a PO is needed / how they pay, and lists numbered steps. Press "Show detail" on a step — it should expand. Escape or clicking outside should close it.',
      },
      {
        id: 'v126-ap-ticks', area: 'Billing', device: 'desktop',
        what: 'Checklist ticks save and are visible to everyone',
        how: 'In the AP panel, tick two items. Your name and the time should appear under each. Refresh the page and reopen it — the ticks are still there. Have someone else open the same invoice: they see YOUR ticks with your name. Nothing should be blocked by leaving items unticked.',
      },
      {
        id: 'v126-ap-menu', area: 'Billing', device: 'desktop',
        what: 'The same instructions are in the ⋯ menu',
        how: 'On the same row press ⋯. There should be a "How to send this to [client]" entry that opens the same panel.',
      },
      {
        id: 'v126-ap-page', area: 'Billing', device: 'desktop',
        what: 'Billing opens to reveal Billing Hub and Client AP Protocols',
        how: 'In the left rail press Billing. It should EXPAND (not navigate) showing "Billing Hub" and "Client AP Protocols". Press it again to close. On an iPad, the same tap should work — nothing should require hovering.',
      },
      {
        id: 'v126-ap-layout', area: 'Billing', device: 'desktop',
        what: 'Client AP Protocols reads as majors, then independents',
        how: 'Open Billing → Client AP Protocols. Universal, Warner and Sony should each be a card holding their procedures, with the clients on each listed underneath. Independents are a grid below. Universal should show ONE procedure; Sony should show four. Nothing should overlap.',
      },
      {
        id: 'v126-ap-link', area: 'Billing', device: 'desktop',
        what: 'You can link a client to a procedure without leaving the page',
        how: 'On any procedure press "+ add client", search a label client, click it. It should appear as a chip immediately. Go to Billing and find one of that client\'s invoices — the AP button should now be there. Come back and press × on the chip to unlink.',
      },
      {
        id: 'v126-ap-nopassword', area: 'Billing', device: 'desktop',
        what: 'No procedure shows an actual password',
        how: 'Open several procedures that use a portal (Gamma, MNRK, Redbull, Cecil Park). Each should show the portal and a login email, and where the password lives — never a password itself. If you see one, report it immediately.',
      },
      {
        id: 'v126-studio-multi', area: 'Work Order', device: 'desktop',
        what: 'A session in more than one room shows on the calendar in EVERY room',
        how: 'Create a work order, use Seed to add days in Studio C, then add more days in a different room. Save. Open the calendar: the session should appear on every one of those days, in the correct room. This is the WO-1140 bug — three cards previously saved and appeared nowhere.',
      },
      {
        id: 'v126-studio-picker', area: 'Work Order', device: 'desktop',
        what: 'The room is always a dropdown, never typed',
        how: 'In the Seed panel, the Studio field should be a dropdown listing every room at every venue (PRS A, ARS B, TRS North…). You should not be able to type into it. Same for the room cell on each studio-time row.',
      },
      {
        id: 'v126-studio-venue', area: 'Work Order', device: 'desktop',
        what: 'Work order cards name the venue with the room',
        how: 'Open a work order with studio time. The day cards should read "PRS A" or "ARS B", not a bare "Studio A" — every building has a Studio A.',
      },
      {
        id: 'v126-pdf-package', area: 'Billing', device: 'desktop',
        what: 'The invoice package builds on older work orders',
        how: 'Open WO-1081 and build the package preview. It should build. Then try two or three other older work orders. Any "WinAnsi cannot encode" error means a character got through — screenshot the exact message.',
      },
      {
        id: 'v126-payments', area: 'Work Order', device: 'desktop',
        what: 'Wire and ACH are available as payment types',
        how: 'On a work order, add a payment row and open the type dropdown: Cash, Zelle, Venmo, Wire, ACH, Credit Card, Debit Card, Check, Other. Choose Wire — it should NOT add a 3% card fee. Choose Credit Card — it should.',
      },
    ],
  },
  {
    id: 'sep-7-2026-flo-briefing',
    title: "Flo's AI briefing + the duplicate-session guard",
    version: 'v1.25.0',
    date: 'Sep 7, 2026',
    intro:
      'Flo now writes a real morning briefing from the notes, flags, holds and duty record, and the app warns before creating a duplicate session. Test on the live site, desktop.',
    items: [
      {
        id: 'v125-briefing-auto', area: 'Dashboard', device: 'desktop',
        what: "The morning briefing writes itself at 8:50 and appears without a refresh",
        how: 'With the dashboard open across 8:50 AM (or first load after), "Full briefing →" appears under Flo\'s statement on its own. Open it: the shared lines should reference things that actually happened — real notes, real flags, real holds. If any line names something that does not exist, screenshot it and report it.',
      },
      {
        id: 'v125-brief-now', area: 'Dashboard', device: 'desktop',
        what: 'Brief me now regenerates on demand (owners, Fernando, Billing)',
        how: 'Press "Brief me now →" (or "Re-brief ↻"). It should read "Flo is reading the room…" for ~10 seconds and then open a fresh briefing. Asst managers and techs should NOT see the button.',
      },
      {
        id: 'v125-slices', area: 'Dashboard', device: 'desktop',
        what: 'Each person sees only their own "For you" section; owners see every seat',
        how: 'Have Fernando open the briefing: he sees the shared part plus HIS section only — no Billing section, no cross-seat list. Eli/Adam-Mike see every seat plus "Across the seats".',
      },
      {
        id: 'v125-dup-guard', area: 'Calendar / CRM', device: 'desktop',
        what: 'Starting a booking for someone who already has a session that day warns first',
        how: 'Pick a client with a session this week. From their lead, press Start Booking for the same date. A warning should name the existing session; Cancel should open the EXISTING work order (no new session created — check the calendar), OK should create a second one.',
      },
      {
        id: 'v125-no-dupes', area: 'Calendar / CRM', device: 'desktop',
        what: 'Start Booking creates exactly ONE session, even when clicked impatiently',
        how: 'From a lead, click Start Booking and wait for the work order to open. Then check the calendar and the Billing list: exactly one session and one WO for that client and date. (Five duplicates was the old failure.)',
      },
      {
        id: 'v125-holds-span', area: 'Dashboard', device: 'desktop',
        what: 'A hold that already started still shows in "Holds to check", and long lists scroll',
        how: 'Find (or make) a tentative hold whose first day is in the past but which runs into this week. It should appear in the Landed & in the air box. With 7+ holds, the list scrolls instead of stopping at six.',
      },
      {
        id: 'v125-rooms-fill', area: 'Dashboard', device: 'desktop',
        what: "Today's sessions fills its box — no dead band at the bottom",
        how: 'Look at the room grid: the cards stretch so the last row ends at the bottom of the box, and the artist/time text is slightly larger than before.',
      },
    ],
  },
  {
    id: 'sep-6-2026-noir-dashboard',
    title: 'The Noir dashboard + Shift Notes page',
    version: 'v1.24.0',
    date: 'Sep 6–7, 2026',
    intro:
      'The Dashboard and My Day merged into one dark, high-contrast page, and Shift Notes moved to its own menu item. Test on the preview URL until the branch merges, then on the live site. Desktop unless noted. The big thing to feel for: nothing on the dashboard should ever overlap, shift size, or leave a hollow box.',
    items: [
      {
        id: 'v124-geometry', area: 'Dashboard', device: 'desktop',
        what: 'The dashboard boxes never move or resize — no overlaps, no hollow gaps',
        how: 'Open the dashboard. Resize the browser window, switch the view-as toggle through all three people, and revisit at different times of day. The five boxes keep exactly the same size and position every time; empty lists say something like "no holds" instead of leaving blank space.',
      },
      {
        id: 'v124-statement', area: 'Dashboard', device: 'desktop',
        what: 'Flo reads real numbers — reds first, landed names when we landed someone',
        how: 'Compare Flo\'s lines to reality: any red line should match an actual overdue duty; on a day a booking was created, the green line should name the client. The dim line at the end is the summary.',
      },
      {
        id: 'v124-yourlist', area: 'Dashboard', device: 'desktop',
        what: 'Your List merges duties, tasks and approvals — ticking a duty works, tasks/approvals click through',
        how: 'Tick a duty row: it strikes through and the progress count updates (and the change survives a reload). Click a task row: you land on /tasks. Click an approve row (owners): you land on Billing. On Eli\'s view, the Mine/Fernando/Billing tabs swap the list without the box changing size.',
      },
      {
        id: 'v124-stage-colours', area: 'Billing', device: 'desktop',
        what: 'The stage badges speak one colour language — grey dormant, ORANGE review, BLUE approval',
        how: 'Open Billing. In progress and Not started rows wear grey badges; Needs review is orange; Needs approval is blue; Approved/Paid green; Balance due red. Then look at the dashboard money box: the "need review" tile is orange and "wait on approval" is blue — the same colours as the badges.',
      },
      {
        id: 'v124-cod-sweep', area: 'Billing — COD', device: 'desktop',
        what: 'The COD page works like the Billing page now — badges, buttons, Not started tab, Add a PO',
        how: 'Switch to COD. Rows wear stage badges (no more three little lights); a Not started tab holds future sessions; an approved COD row shows a Download button; the ⋯ menu on an in-progress COD row offers "Add a PO number". A paid COD session that was never reviewed should NOT look finished — its badge says where it really is.',
      },
      {
        id: 'v124-page2', area: 'Billing', device: 'desktop',
        what: 'Page 2 holds still — no more one-row-at-a-time',
        how: 'On a bucket with more than 15 rows, go to page 2. It shows ALL the rows after 15 at once, and the footer (e.g. "16–22 of 22") agrees. Work a few rows (review, attach, approve): the rows around them stay put — nothing shuffles between pages while you work.',
      },
      {
        id: 'v124-billing-name', area: 'Whole app', device: 'desktop',
        what: 'The billing seat says "Billing" everywhere — Aaron\'s name is gone',
        how: 'Check the dashboard view-as toggle and Your List tabs, the Tasks page tabs, the assign-to dropdown, Shift Notes\' card, and Flo\'s briefing. Every one should say "Billing" — if you find "Aaron" anywhere, report where.',
      },
      {
        id: 'v124-inq-blue', area: 'Dashboard', device: 'desktop',
        what: 'New web inquiries glow BLUE, not red',
        how: 'With at least one new web inquiry outstanding, the inquiry block in the CRM box breathes blue and names the person. With none, it sits quiet and grey. Nothing on the dashboard should glow red except an actual overdue/owed line in Flo.',
      },
      {
        id: 'v124-money', area: 'Dashboard', device: 'desktop',
        what: 'The money box agrees with the Billing page',
        how: 'Note the four numbers (COD out, need review, wait on approval, ready to go out), then open Billing and check each against its tab/strip. They must match exactly — same data, same math.',
      },
      {
        id: 'v124-shiftnotes', area: 'Shift Notes', device: 'desktop',
        what: 'Shift Notes works from its new menu item — posting, editing, drafts, and the Runner tab',
        how: 'Open Shift Notes from the menu. Type into the composer, leave the page, come back: your draft is still there. Post it: it appears in the log signed with your name. Switch to the Runner notes tab: pick a studio, see the runners\' channel, post an office note. Check the log\'s "Load more days" button appears once there are more than 7 days of notes.',
      },
      {
        id: 'v124-myday-redirect', area: 'Navigation', device: 'desktop',
        what: 'Old /my-day bookmarks land on the dashboard',
        how: 'Type /my-day into the address bar. You should arrive at the dashboard with no error. My Day is gone from the menu; Shift Notes is there instead.',
      },
      {
        id: 'v124-noir-walk', area: 'Whole app', device: 'desktop',
        what: 'The dark high-contrast look holds up on every page — nothing unreadable, nothing still old-grey',
        how: 'Walk every page in the menu (CRM, Calendar, Billing, a work order popup, Daily Ops, Mic Inventory, Tasks, Flags, Punches). Everything should sit on the near-black ground with bright text. Flag anything that looks washed out, unreadable, or like it kept the old grey look.',
      },
      {
        id: 'v124-runner-phone', area: 'Runner', device: 'phone',
        what: 'Runner pages still work and read well in the new dark look',
        how: 'On the phone, open the runner hub, a checklist, and the stock page. Everything readable, nothing broken by the color change. The runner notes tile still opens the channel.',
      },
    ],
  },
  {
    id: 'sep-5-2026-activity-notes',
    title: 'CRM activity notes — the log gets a pen',
    version: 'v1.23.0',
    date: 'Sep 5, 2026',
    intro:
      'Leads gained a "Log Activity" box under Notes that stamps entries with your initials and the time, and the Activity list now starts open. The old Notes box should behave exactly as before — that is itself a check. All desktop CRM work; one item needs a second browser or a teammate.',
    items: [
      {
        id: 'v123-log-note', area: 'CRM', device: 'desktop',
        what: 'Logging an activity note stamps it with initials + time and it appears at the top of Activity',
        how: 'Open any lead. In the Log Activity box (under Notes), type "test rate update" — a small preview of your initials and the current time appears next to a Log button. Press Log. The box clears and the entry shows at the top of the Activity list below, reading like "XX - test rate update" with the timestamp.',
      },
      {
        id: 'v123-fold-open', area: 'CRM', device: 'desktop',
        what: 'The Activity list is open by default on every lead',
        how: 'Click through three different leads. On each, the Activity section is already expanded — you can see the entries without clicking the fold. Collapse it, switch to another lead: it may open again (that is fine — open is the default).',
      },
      {
        id: 'v123-static-notes', area: 'CRM', device: 'desktop',
        what: 'The regular Notes box still saves exactly as before',
        how: 'On a lead, add a line to the Notes box (the one above Log Activity) and click somewhere else on the page. Reload the page and reopen the lead: your line is still there. Nothing about it got a timestamp or initials — it is the same plain notes box as before.',
      },
      {
        id: 'v123-not-a-touch', area: 'CRM', device: 'desktop',
        what: 'Logging an activity note does NOT count as a contact',
        how: 'Find a lead showing the Needs Contact state (or note a lead\'s "last contact" info). Log an activity note on it. The Needs Contact state and last-contact date must NOT change — only the Contact button clears those.',
      },
      {
        id: 'v123-realtime', area: 'CRM', device: 'desktop',
        what: 'A note logged elsewhere appears in the open Activity list without a refresh',
        how: 'Open the same lead in two browser windows (or have a teammate open it). Log a note in one window. Within a couple of seconds the entry appears in the other window\'s Activity list without touching the page. (If this fails, tell Eli — it means the realtime SQL step needs re-checking, not that the feature is broken.)',
      },
    ],
  },
  {
    id: 'sep-3-2026-billing',
    title: 'Billing badges, the button ladder, and the late PO',
    version: 'v1.22.0',
    date: 'Sep 3, 2026',
    intro:
      'The billing list now wears COD-style stage badges (the three dots are gone), rows carry at most one of four buttons, POs added after approval happen in a strip under the row, and future sessions moved to a Not started tab. Everything here is on the desktop Billing page; two items need an owner login. The COD side should look completely unchanged — that is itself a check.',
    items: [
      {
        id: 'v122-badges', area: 'Billing', device: 'desktop',
        what: 'Every billing row leads with a colored stage badge and the Reviewed/Invoiced/Approved dots are gone',
        how: 'Open Billing → In progress. Each row starts with one badge — Needs review, Needs invoice, Needs approval, Awaiting PO (light blue), Approved (green), or Not approved (red). Nowhere on the billing side should you still see the three little progress dots. Check both dark and light themes.',
      },
      {
        id: 'v122-buttons', area: 'Billing', device: 'desktop',
        what: 'Row buttons are only ever Add PO, Download, Mark sent, or Mark paid — and none are green or greyed',
        how: 'Scan the In progress and Awaiting payment tabs. No row shows "Attach invoice", "Approve", or "Send for approval" as its button, no button is filled green, and no button sits greyed-out/disabled. Rows that have nothing actionable show no button at all.',
      },
      {
        id: 'v122-attach-click', area: 'Billing', device: 'desktop',
        what: 'Clicking "Drop invoice here · or click" opens the file picker and attaches',
        how: 'Find a Needs invoice row. Click the "Drop invoice here · or click" text (not the row around it). A file picker opens; choose a PDF. The row should flip to Needs approval without opening the work order behind it.',
      },
      {
        id: 'v122-notstarted-tab', area: 'Billing', device: 'desktop',
        what: 'Future sessions live in the Not started tab, not In progress',
        how: 'In progress should contain no session whose first day is after today (the Mustard/DJ Camper monthlies covering today still count as started). Click the Not started tab: only future sessions, soonest first, each wearing a dimmed blue Not started badge.',
      },
      {
        id: 'v122-sort', area: 'Billing', device: 'desktop',
        what: 'Header click sorts, second click reverses, third returns to date order — and day headers only show in date order',
        how: 'On In progress, click the Balance header: biggest balance first, ▼ beside Balance, and the little day headers (like "Wed, Sep 3") disappear. Click Balance again: smallest first, ▲. Click a third time: back to date order with the day headers back.',
      },
      {
        id: 'v122-pagesize', area: 'Billing', device: 'desktop',
        what: 'Lists page at 15 rows',
        how: 'On any billing tab with more than 15 rows, the pager at the bottom should read "1–15 of …". (If no tab has 16+ rows, check the count on In progress + Not started combined and mark this pass if neither pages early.)',
      },
      {
        id: 'v122-addpo', area: 'Billing', device: 'desktop',
        what: 'Add PO on an approved row runs the whole flow in a strip under the row',
        how: 'Find an approved row with the light-blue Awaiting PO badge (its button says Add PO). Press it: a strip unfolds under the row with a PO number field and an invoice drop. Type a PO, choose a replacement PDF, press Save & download. The package downloads, the badge becomes Approved, and the button now says Mark sent. Open the work order: the PO number is on it.',
      },
      {
        id: 'v122-addpo-noapproval', area: 'Billing', device: 'desktop',
        what: 'Adding a PO does NOT send the row back for approval',
        how: 'After the previous item, confirm the row did not return to Needs approval and it does not appear in the "Ready for your approval" strip. The approval date on the package window header is unchanged.',
      },
      {
        id: 'v122-drift-guard', area: 'Billing', device: 'desktop',
        what: 'Editing money after approval demotes the row — and attaching a new PDF does NOT sneak it back to Approved',
        how: 'Open an approved work order, change a rate, save. The row should drop to Needs approval with the red "Changed since invoiced" flag. Now drop a new PDF on that row. It must STAY at Needs approval (this used to silently re-approve). Owner then approves from the strip to restore it — which also clears the drift flag.',
      },
      {
        id: 'v122-requeue', area: 'Billing', device: 'desktop',
        what: 'A Not approved row goes back to the owner when the corrected invoice is dropped on it',
        how: 'OWNER: open a Needs approval row\'s package and press "Don\'t approve…" with a note. The row turns red Not approved with no button. Now drop any PDF onto that row: the badge returns to Needs approval and the row reappears in the "Ready for your approval" strip.',
      },
      {
        id: 'v122-assent-frozen', area: 'Billing', device: 'desktop',
        what: 'A sent package always re-opens exactly as it went out, even after edits',
        how: 'On a row in Awaiting payment (already sent), open it and look at the "As sent" tab — note the total on the PDF. Close, open the work order, change a rate, save. Re-open the row\'s "As sent" tab: the PDF still shows the ORIGINAL figures, not the edit.',
      },
      {
        id: 'v122-cod-unchanged', area: 'COD', device: 'desktop',
        what: 'The COD side is completely untouched',
        how: 'Switch to COD. The latching tabs, the bin badges when 2+ tabs are on, the three progress dots on rows, and the Approve buttons on paid+reviewed rows all still look and work exactly as before.',
      },
    ],
  },
  {
    id: 'sep-3-2026',
    title: 'Tenants, the Mustard exception, and the stale-page fixes',
    version: 'v1.21.0',
    date: 'Sep 3, 2026',
    intro:
      'A new Tenants section in Billing, lockouts as the designated exception on work orders, a save gate on confirming, and fixes for two bugs where the screen appeared to lose work. Billing items need an owner or billing login; runner items need the phone. The Mustard month sheet only shows numbers once his runner hours are typed on his lockout WO — check the empty state honestly if they are not in yet.',
    items: [
      {
        id: 'v121-ten-tab', area: 'Tenants', device: 'desktop',
        what: 'Tenants is the third word in the Billing heading and lists every monthly room',
        how: 'Open Billing. Beside "Billing" and "COD" there is "Tenants" — click it. You should see a month at the top and every tenant room grouped by venue: Paramount (Studio D empty, Studio F, Treehouse), Ameraycan (Studio C), Track (PR1 empty, PR2, PR3, North), Encore (Studio B). Empty rooms show a dashed outline and the word "empty".',
      },
      {
        id: 'v121-ten-ladder', area: 'Tenants', device: 'desktop',
        what: 'A row moves Mark sent → Mark paid → In QB, one button at a time',
        how: 'On any tenant row press "Mark sent". The chip becomes "Open" and the button becomes "Mark paid". Press that — the chip becomes "Paid" with today\'s date and the button becomes "In QB". Press that — the chip reads "In QB" with the date and there is no button left.',
      },
      {
        id: 'v121-ten-undo', area: 'Tenants', device: 'desktop',
        what: 'The ↩ arrow undoes the last stamp only',
        how: 'On a row you just marked "In QB", press the small ↩ next to the chip. It should drop back to "Paid" (not all the way to Not sent). Press ↩ again — back to "Open". Refresh the page and the state you left it in is still there.',
      },
      {
        id: 'v121-ten-figures', area: 'Tenants', device: 'desktop',
        what: 'The four figures at the top agree with the rows underneath',
        how: 'Note "Collected" before marking a row paid, then mark one paid. Collected should increase by exactly that room\'s rent and "Still open" should drop by the same amount. "Rooms occupied" should read 7 / 9.',
      },
      {
        id: 'v121-mus-sheet', area: 'Tenants', device: 'desktop',
        what: 'The Mustard month sheet opens and shows the day-by-day split',
        how: 'On the Encore Studio B row, the incidentals sub-line says "Month sheet →". Click it. You get four figures (Runner hrs, Solo, Shared, Billable) and one row per day showing his runner times, the ERS·A session times, and the solo/shared hours for that day. Billable should equal solo + half of shared.',
      },
      {
        id: 'v121-mus-gap', area: 'Tenants', device: 'desktop',
        what: 'A day with ERS·A sessions but no runner hours shows as a dashed empty row',
        how: 'In the month sheet, look for any day where Encore A ran but nothing was typed on Mustard\'s work order. It must render with a dashed outline and the words "no hours on Mustard\'s WO" — never as a 0. If every day has hours, skip this item.',
      },
      {
        id: 'v121-lock-banner', area: 'Work orders', device: 'phone',
        what: 'A lockout work order shows NO missing-times banner',
        how: 'On the phone, open Mustard\'s work order (WO-1083) from the Encore runner hub. There must be no red "rows are missing times" bar at the top, even though most days have no times yet.',
      },
      {
        id: 'v121-lock-hub', area: 'Runner hub', device: 'phone',
        what: 'A lockout session appears on the runner hub',
        how: 'On the phone, open the Encore studio hub on a day Mustard\'s lockout covers. His session card should be listed with the other sessions so the runner can open the WO and type the day\'s hours.',
      },
      {
        id: 'v121-confirm-gate', area: 'Work orders', device: 'desktop',
        what: 'A Confirmed work order will not save while a day is missing times',
        how: 'Open any normal (non-lockout) work order, clear the From time on one dated studio day, make sure the status is CONFIRMED, and press Save. It must refuse, name the day, and highlight that row. Now switch the status to TENTATIVE and press Save — it saves.',
      },
      {
        id: 'v121-banner-cap', area: 'Work orders', device: 'phone',
        what: 'The missing-times banner never lists more than four days',
        how: 'On a long session with several blank days, the red banner should name at most four of them and then say "+ N more" rather than filling the screen.',
      },
      {
        id: 'v121-status-pills', area: 'Work orders', device: 'desktop',
        what: 'All seven session-status buttons fit on one line',
        how: 'Open any work order on a laptop. The status row must show CONFIRMED · TENTATIVE · CANCELLED · TOUR · TECH · OPEN HRS · LOCKOUT all at once, on one line, with none cut off and no sideways scrolling. Check it in a narrow window too.',
      },
      {
        id: 'v121-monthly-staff', area: 'Work orders', device: 'desktop',
        what: 'The monthly lockout modal has its own Staff choice',
        how: 'Open a work order, start the Monthly split panel. Under the times there is a Staff row with "No staff" and "Assistant". Pick No staff and apply to a fresh date range — the created days must have no staff line at all. Pick Assistant instead and each created day gets a 2ND line with an empty name.',
      },
      {
        id: 'v121-myday-keep', area: 'My Day', device: 'desktop',
        what: 'Duty checkboxes survive leaving the page and coming back',
        how: 'Tick two or three duties on My Day. Go to the calendar, wait a few seconds, come back. They must still be ticked. Lock the laptop for ten minutes and come back — still ticked, and no red "not saved" toast.',
      },
      {
        id: 'v121-mics-fresh', area: 'Runner mics', device: 'phone',
        what: 'Another person\'s mic submission appears without force-quitting',
        how: 'Have someone submit mic inventory for a studio while you have that studio\'s mics page open (or open on another phone). Switch away from the app and back. Their submission should be showing — no need to close and reopen the app repeatedly.',
      },
      {
        id: 'v121-runner-home', area: 'Runner hub', device: 'phone',
        what: 'The app always opens on the studio picker',
        how: 'Open a studio, then fully close the runner app and reopen it. It must land on the "Where are you tonight?" picker every time — never jump straight into the studio you used last.',
      },
      {
        id: 'v121-runner-register', area: 'Runner hub', device: 'phone',
        what: 'Punch, guide, manual and report-a-bug are on the first screen',
        how: 'On the runner home page, scroll down. "Missed a punch?", "App guide", "Runners manual" and "Report a bug or an idea" are all there, plus Runner notes with a studio tab row (PRS / ARS / ERS / TRS) that starts with none selected.',
      },
      {
        id: 'v121-mics-soon', area: 'Runner hub', device: 'phone',
        what: 'Mic inventory is greyed out and says Coming soon',
        how: 'On a studio hub, the Mic inventory tile should be dimmed, read "Coming soon" instead of "Not started", and do nothing when tapped. The other four tiles work normally.',
      },
      {
        id: 'v121-petty-same', area: 'Petty cash', device: 'phone',
        what: '"Counted — no change" records the count',
        how: 'Open petty cash for a studio and type nothing. Above Save there is a "Counted — no change" button — tap it. It should record and return you to the hub, and the studio\'s petty cash should show as done for the night on the office side.',
      },
      {
        id: 'v121-receipt-thumb', area: 'Work orders', device: 'phone',
        what: 'A receipt photo becomes a thumbnail on the expense line',
        how: 'On a work order with a food budget, add an expense and attach a receipt photo. The camera button on that line should turn into a small picture of the receipt with a teal ring. Tap it to see the full photo.',
      },
      {
        id: 'v121-notes-popover', area: 'Work orders', device: 'desktop',
        what: 'The session-notes popover is solid, not see-through',
        how: 'In the work order\'s Studio Time list view, click a Session Info cell. The little notes panel that opens must be a solid card — you should not be able to read the table rows through it.',
      },
      {
        id: 'v121-daysheet-footer', area: 'Work orders', device: 'phone',
        what: 'The day sheet\'s Cancel / Save buttons are fully visible',
        how: 'On the phone, open a work order and tap a day card to open the day sheet. Scroll to the bottom — the Cancel and Save buttons must sit fully above the home indicator, not clipped by the bottom edge.',
      },
    ],
  },
  {
    id: 'sep-1-2026',
    title: 'WO history, the approvals queue, the runner notes channel, actual vs billed',
    version: 'v1.20.0',
    date: 'Sep 1, 2026',
    intro:
      'One big session: work-order history, the owner approvals queue (billing AND COD), the runner notes channel on the studio hub, actual-vs-billed times, and the Daily Ops Opener/Closer split. Owner items need an owner login; runner items need the phone. Several checks are about what must NOT change — read those twice.',
    items: [
      {
        id: 'v120-appr-badge', area: 'Billing approvals', device: 'desktop',
        what: 'Owners see a green count on Billing in the side menu',
        how: 'Sign in as an owner with at least one invoice attached but not yet approved. The Billing item in the left menu shows a small green number. Sign in as Fernando or an assistant manager — no green number for them.',
      },
      {
        id: 'v120-appr-banner', area: 'Billing approvals', device: 'desktop',
        what: 'The dashboard banner counts the same invoices and opens Billing',
        how: 'As an owner, open the dashboard. A banner reads "Invoices ready for approval" with the same count as the menu badge and a dollar total. Click it — you land on Billing.',
      },
      {
        id: 'v120-appr-strip', area: 'Billing approvals', device: 'desktop',
        what: 'The approval strip approves in one tap and everything counts down together',
        how: 'On Billing, the "Ready for your approval" list sits above the rows. Press Approve on one. It leaves the strip, the menu badge and dashboard banner both drop by one, and the row\'s third light turns on.',
      },
      {
        id: 'v120-cod-approve', area: 'Billing approvals', device: 'desktop',
        what: 'A paid, reviewed COD session still asks for owner approval',
        how: 'Switch to COD. A session that is paid with an invoice attached shows three lights (Approved unlit) and an Approve button in the Paid bin. Approve it — the button disappears and the third light turns on.',
      },
      {
        id: 'v120-hist-entry', area: 'WO history', device: 'desktop',
        what: 'A saved change appears in History with your name and both values',
        how: 'Open any work order, change a rate or a time, Save. Press the ⟲ HISTORY button top-right. The newest entry shows your name, the time, and the change as "old → new".',
      },
      {
        id: 'v120-hist-original', area: 'WO history', device: 'desktop',
        what: 'A new session\'s History holds the Original card and the compare view',
        how: 'Create a fresh booking, open its WO, then ⟲ History. The bottom card reads "Original" with the created details. Change a time, save, reopen History, press "Compare to now" — the changed line is tinted on both sides.',
      },
      {
        id: 'v120-hist-runner', area: 'WO history', device: 'desktop',
        what: 'Runner submits and admin reviews show up as their own entries',
        how: 'After a runner submits a day (or you toggle a day\'s review lock as admin), open that WO\'s History. You should see "Submitted the day" with an amber Runner chip, and "Reviewed the day" with the admin\'s name.',
      },
      {
        id: 'v120-midnight-submit', area: 'Runner WO', device: 'phone',
        what: 'Submitting after midnight still finds tonight\'s session',
        how: 'After midnight (before 8:50 AM), open tonight\'s work order on the runner phone. The button must read "Submit today" / "Update submission" and pressing it must mark tonight\'s rows — the footer must NOT say "No rows dated today".',
      },
      {
        id: 'v120-notes-channel', area: 'Runner notes', device: 'phone',
        what: 'The channel lives on the studio hub with all history, newest first',
        how: 'Open your studio\'s hub page and scroll down to Runner notes. Old shift notes appear as messages with names and times, newest at the top. There is no separate Shift notes tile anymore.',
      },
      {
        id: 'v120-notes-draft', area: 'Runner notes', device: 'phone',
        what: 'Typed text AND an attached photo survive leaving the app before Send',
        how: 'Type a few words, attach a photo with the 📷 button, wait for the thumbnail. Switch to another app, then come back. Words, photo and your shift chip are all still in the composer. Send — the note posts with the photo.',
      },
      {
        id: 'v120-notes-admin', area: 'Daily Ops', device: 'desktop',
        what: 'The office reads and posts into the channel from Daily Ops',
        how: 'Daily Ops → Runner notes at the bottom. Pick a studio tab — same messages as the phone. Post one; it appears with an "Office" badge, and shows up on the runner phone without a refresh.',
      },
      {
        id: 'v120-notes-night', area: 'Daily Ops', device: 'desktop',
        what: 'A post-midnight note files under the night it belongs to',
        how: 'In the sweep, open a studio\'s shift-notes popup for a given night. A note posted at 1–2 AM after that night\'s session should appear with THAT night, not the next day.',
      },
      {
        id: 'v120-actual-wells', area: 'Work order', device: 'desktop',
        what: 'Arrived/Left record without touching the money',
        how: 'Open a WO day sheet. Under the room\'s times, dashed "Client actually here" boxes. Type 12p and 8p, Save. The booked times, hours and charge must not change AT ALL. The day card now shows a quiet "Actually here 12:00 PM – 8:00 PM" line.',
      },
      {
        id: 'v120-actual-pdf', area: 'Work order', device: 'desktop',
        what: 'Actual times never appear on the client PDF',
        how: 'On that same WO press Save & download. Open the PDF: the times shown are the BOOKED times only — no arrived/left anywhere on the document.',
      },
      {
        id: 'v120-flags-name', area: 'Daily Ops', device: 'desktop',
        what: 'A new flag shows who raised it',
        how: 'Have a runner submit a checklist with Needs Attention (initials filled in). On Daily Ops, the flag\'s sub-line ends with those initials. Flags from before today show no name — that\'s expected.',
      },
      {
        id: 'v120-sweep-split', area: 'Daily Ops', device: 'desktop',
        what: 'Each studio card splits Opener / Closer with the right person on each',
        how: 'In the sweep, each card shows OPENER (Opening · Petty cash · Stock) then CLOSER (Closing · Petty cash · Mic inventory), with initials on each header from that shift\'s own submissions. Petty cash appears under both — one duty, both shifts touch the box.',
      },
      {
        id: 'v120-sheet-studio', area: 'Work order', device: 'desktop',
        what: 'The day sheet can change the room',
        how: 'Open a WO in card view, tap a day. The STUDIO heading is a dropdown — change PRS B to PRS A and Save. List view shows the same room, and History logs "Studio: PRS B → PRS A".',
      },
      {
        id: 'v120-asst-invoice', area: 'Billing approvals', device: 'desktop',
        what: 'An assistant manager can attach an invoice',
        how: 'Signed in as Sam or Isaac, drop a PDF onto a Needs-review COD row (or use Attach invoice). It attaches with no red "row-level security" error, and the row advances.',
      },
      {
        id: 'v120-sam-tasks', area: 'Tasks', device: 'desktop',
        what: 'The Asst Mgr tab belongs to Sam now and nothing vanished',
        how: 'Dashboard → Tasks → Asst Mgr tab. Tasks that were assigned to Quinn are still listed (now on Sam). Assign a new task to "Asst Mgr" — both Sam and Isaac can see it when signed in.',
      },
    ],
  },
  {
    id: 'aug-31-2026-second',
    title: 'Notes that survive, Billing Ops, the phone calendar, stock by location',
    version: 'v1.19.1',
    date: 'Aug 31, 2026',
    intro:
      'One session\'s worth of fixes, most of them from things people hit in real use this week. Four areas: My Day notes, billing approval, the runner stock list, and the calendar on a phone. The runner items need a phone; the billing items need an owner login.',
    items: [
      {
        id: 'v191-notes-survive', area: 'My Day notes', device: 'desktop',
        what: 'Unsubmitted notes survive leaving the page',
        how: 'My Day → Shift notes. Type a few lines and do NOT submit. Go to the Calendar, come back. Your text should still be there, and the line above the boxes should say "kept — safe to leave this page".',
      },
      {
        id: 'v191-notes-device', area: 'My Day notes', device: 'desktop',
        what: 'The unfinished note follows you to another device',
        how: 'With unsubmitted text on your computer, open My Day on your phone or iPad signed in as yourself. The same unfinished text should be waiting.',
      },
      {
        id: 'v191-notes-submit', area: 'My Day notes', device: 'desktop',
        what: 'Submit clears the boxes and they STAY clear',
        how: 'Submit your notes. The boxes empty and the post appears in the log. Now leave the page and come back — the boxes must still be empty. Text reappearing after a submit is the bug this checks for.',
      },
      {
        id: 'v191-approve-no-po', area: 'Billing', device: 'desktop',
        what: 'An invoice can be approved with no PO number',
        how: 'Sign in as an owner. Billing → find a billing (not COD) row at the Approve step whose work order has no PO and is not marked "Not req\'d" — it should show an "Awaiting PO" chip. Press Approve. It must go through.',
      },
      {
        id: 'v191-send-blocked-no-po', area: 'Billing', device: 'desktop',
        what: 'That same invoice still cannot be SENT without a PO',
        how: 'On the row you just approved, the button should now read Download and be greyed out, with a tooltip saying it needs a PO before it can be sent. Open the work order, type a PO number (or press Not req\'d), save, and the button should come alive.',
      },
      {
        id: 'v191-billing-ops-toggle', area: 'My Day', device: 'desktop',
        what: 'The card is called Billing Ops, and Fernando can open it',
        how: 'On /my-day the switch top-right should read your name and "Billing Ops" — not "Aaron". Have Fernando sign in and check he sees the same switch and can open the Billing Ops card.',
      },
      {
        id: 'v191-dailyops-today', area: 'Daily ops', device: 'desktop',
        what: 'Daily Ops pages forward to Today, and today is not all red',
        how: 'Daily Ops → press the › arrow past Yesterday. The heading should say "Today · still coming in". Duties not turned in yet should be grey dots reading "not yet", NOT red "never submitted" — and the Needs You queue should not fill with rows about tonight.',
      },
      {
        id: 'v191-track-dormant', area: 'Daily ops', device: 'desktop',
        what: 'Track is greyed out and raises no alarms',
        how: 'On the same page, the Track card should be dimmed and say "Long-term lease · not staffed", with grey duty dots. No Track rows should appear in Needs You.',
      },
      {
        id: 'v191-runner-report', area: 'Runner hub',
        what: 'You can report a bug or an idea from the hub',
        how: 'Runner → your studio. Near the bottom, past "App guide", tap "Report a bug or an idea". Pick Something broken or An idea, type a sentence, optionally add a photo, Submit. It should say Sent.',
      },
      {
        id: 'v191-runner-report-draft', area: 'Runner hub',
        what: 'A half-typed report is still there after you leave',
        how: 'Start a report, type a few words, do NOT submit. Leave the page (or lock the phone), come back to the hub. The card should be open with your text still in it.',
      },
      {
        id: 'v191-runner-report-office', area: 'DEV', device: 'desktop',
        what: 'The office sees it',
        how: 'On a computer go to DEV → Runner. The report you just sent should be listed with the studio, your name, the time, and the photo if you added one. Mark resolved and confirm it moves to the Resolved tab.',
      },
      {
        id: 'v191-stock-keypad', area: 'Runner stock',
        what: 'The number keypad opens for counts',
        how: 'Runner → Stock → PRS Stock. Tap any Qty box. The numeric keypad should appear straight away — not the letter keyboard. Check you can still switch to ABC and type a word like OK.',
      },
      {
        id: 'v191-stock-last-count', area: 'Runner stock',
        what: 'The previous day\'s count shows next to the box',
        how: 'On an item that was counted on an earlier day, there should be a dim number to the LEFT of the Qty box with a date under it (like 12 over 8/29). It must be a previous day, never something typed today.',
      },
      {
        id: 'v191-stock-location', area: 'Runner stock',
        what: 'The list is grouped by location, and the toggle works',
        how: 'PRS Stock should open in groups like Kitchen Fridge, Kitchen Closet, Stock Closet, Tea & Coffee Bin, Bagel/Condiment Bin. Tap "Group by · Type" and it should switch back to Cleaning / Food / Coffee & Tea. Leave the page and return — it should remember your choice.',
      },
      {
        id: 'v191-stock-office-location', area: 'Runner stock',
        what: 'The Wednesday office list groups too',
        how: 'Runner → Stock → Office. In Location mode everything should sit under one "Office Cabinet" group rather than a flat list.',
      },
      {
        id: 'v191-grid-all-rooms', area: 'Calendar', device: 'phone',
        what: 'The phone grid shows all eleven rooms at once',
        how: 'On your phone open Calendar → Grid. You should see every room — PRS A through TRK South — without scrolling. Each session chip shows just the artist name.',
      },
      {
        id: 'v191-grid-synopsis', area: 'Calendar', device: 'phone',
        what: 'Tapping a chip gives a summary card with Expand',
        how: 'Tap any session chip. A card should slide up from the bottom with the name, room, date and time, staff and invoice number. Press Expand ↗ — the work order should open. Press Close on another one and confirm nothing was changed.',
      },
      {
        id: 'v191-day-picker', area: 'Calendar', device: 'phone',
        what: 'The day view has a pinned month calendar with dots',
        how: 'Calendar → Day on your phone. A month grid should sit above the rooms and stay there while you scroll. Days with sessions carry a small green dot. Tap a date — the rooms below should change to that day.',
      },
      {
        id: 'v191-centred', area: 'Calendar', device: 'phone',
        what: 'The page is evenly centred',
        how: 'On the phone calendar, look at the left and right edges of the cards. The gap should be the same on both sides — this used to sit hard against the left with a gap down the right.',
      },
      {
        id: 'v191-bullets', area: 'Notes', device: 'phone',
        what: 'Bullets show a bullet, and the buttons show their state',
        how: 'Open a shift note or My Day note. Tap the • button — you should get a visible dot, not a blank indent. The • button should fill in while the caret is inside the list, and empty when you move out of it. Same for B inside bold text.',
      },
    ],
  },
  {
    id: 'week-of-aug-26-2026',
    title: 'Notes that survive, the 8:50 night, monthly money, the 2026 import',
    version: 'v1.19.0',
    date: 'Aug 31, 2026',
    intro:
      'Six days of work in one batch (Aug 26–31 ran without wrap-ups). Four areas: notes that no longer disappear, the runner day rolling at 8:50 AM instead of midnight, the money rules on work orders (monthly split, day-rate law, 3% card fee), and the imported 2026 calendar. The 8:50 item needs someone working past midnight — leave it until a real night shift rather than faking it.',
    items: [
      {
        id: 'myday-notes-survive', area: 'My Day notes', device: 'desktop',
        what: 'Typed notes are still there after leaving the page',
        how: 'My Day → Shift notes. Type a few lines into Session notes WITHOUT submitting. The line above the boxes should change to "kept — safe to leave this page". Now go to the Calendar, then come back to My Day. Your text must still be in the box, exactly as you left it.',
      },
      {
        id: 'myday-notes-reload', area: 'My Day notes', device: 'desktop',
        what: 'They survive a full reload and a second device',
        how: 'With unsubmitted text in the boxes, reload the page (⌘R). The text should come back. Then open My Day on your phone or iPad signed in as yourself — the same unfinished text should be waiting there too.',
      },
      {
        id: 'myday-notes-submit-clears', area: 'My Day notes', device: 'desktop',
        what: 'Submit posts the note and leaves the boxes empty — and it stays empty',
        how: 'Type something, hit Submit shift notes. The boxes should clear and the post should appear in the log below. Now go to the Calendar and come back: the boxes must STILL be empty. (If your submitted text reappears in the box, that is the bug this item exists to catch — report it.)',
      },
      {
        id: 'myday-notes-edit-resume', area: 'My Day notes', device: 'desktop',
        what: 'Editing your own post and wandering off does not create a duplicate',
        how: 'In the log below, hit Edit on one of your own posts — it loads into the boxes and the header says "editing your post". Change a word, do NOT submit, go to the Calendar and come back. It should still say you are editing that post. Now Submit: the original post should be UPDATED. Check the log has no second copy.',
      },
      {
        id: 'runner-shift-note-autosave', area: 'Runner shift notes',
        what: 'The shift note saves itself while you type',
        how: 'Runner → Shift notes. Type a couple of lines, wait two seconds, then close the app entirely and reopen it. Your text should be there. Nothing to submit.',
      },
      {
        id: 'richnote-formatting', area: 'Runner shift notes',
        what: 'Bold and bullets work in notes',
        how: 'In a shift note, tap the B and type — the text should be bold. Tap the • button (or just start typing, which auto-bullets) and press return: you should get a second bullet, not a new paragraph. On a keyboard, Tab should indent a bullet.',
      },
      {
        id: 'ops-day-midnight', area: 'Runner hub',
        what: 'A night does not reset at midnight',
        how: 'DO THIS ON A REAL NIGHT SHIFT, past 12am. Around 11:50pm note which sessions and work orders your hub shows. After midnight, refresh. The same sessions and WOs should still be listed, and any checklist you started should still be the same one — nothing should have rolled over to a new day. (The day rolls at 8:50 AM instead.)',
      },
      {
        id: 'section-notes', area: 'Runner stock',
        what: 'The stock list has a notes box for the whole list',
        how: 'Runner → Stock → PRS Stock. Find the general notes box (not the per-item notes). Type something like "office run already done". Leave the page and come back — it should still be there. Ask the office to confirm they can see it in the Daily Ops notes popup.',
      },
      {
        id: 'runner-no-logout-typing', area: 'Runner stock',
        what: 'You do not get logged out mid-count',
        how: 'Start a long stock count and keep typing on and off for a while without leaving the page. You should stay signed in the whole time. (Previously a long count could hit the session expiry and dump you at the login screen.)',
      },
      {
        id: 'wo-day-hourly-twin', area: 'Work order', device: 'desktop',
        what: 'Day rate and hourly rate move together, 10 to 1',
        how: 'Open any work order with a studio row. Set the hourly rate to 75 — the day rate should become 750. Now type 900 into the day rate — hourly should become 90, and that row\'s OT rate should follow to 90 as well.',
      },
      {
        id: 'wo-monthly-split', area: 'Work order', device: 'desktop',
        what: 'A monthly amount splits across the days exactly',
        how: 'Open a lockout/monthly WO with a full month of dated rows. Open the Monthly popup, type the monthly figure (e.g. 19500) and apply. Add up the day rows: they must total EXACTLY 19,500 — some days will be a cent higher than others, which is correct. Add a day and re-run it; it should re-split, not double up.',
      },
      {
        id: 'wo-card-fee', area: 'Work order', device: 'desktop',
        what: 'The 3% card figure is calculated for you',
        how: 'Open a COD work order with a balance. Under Balance Due there should be a line "If paying by card (incl. 3%)" showing the balance × 1.03. Add a Credit Card payment for that exact charged amount: the balance should drop by the BASE amount (the pre-fee figure), not by the full charged amount, and it should land at zero.',
      },
      {
        id: 'lockout-status', area: 'Calendar', device: 'desktop',
        what: 'A lockout room shows as occupied but stays out of daily ops',
        how: 'Find a monthly lockout booking on the calendar (e.g. Track North). It should read green like a booked room and have a real work order. Then check the runner hub and daily ops for that studio on the same date — the lockout must NOT appear as a session to run, with no checklist or approval attached to it.',
      },
      {
        id: 'imported-history-readonly', area: 'Calendar', device: 'desktop',
        what: 'Imported past bookings are look-only',
        how: 'Scroll the calendar back to an earlier month of 2026 and open an imported session. It should open as a compact read-only card — not the editable work order — and it should have no invoice number. Confirm it is not in daily ops or the WO hub.',
      },
      {
        id: 'imported-future-promotes', area: 'Calendar', device: 'desktop',
        what: 'An imported booking in the future still becomes a real session',
        how: 'Find an imported booking dated today or later. Open it: it should open the work order editor, and saving should create a proper WO with an invoice number. It should then behave like any other session everywhere.',
      },
      {
        id: 'registration-confirm-sticks', area: 'Registration', device: 'desktop',
        what: 'Create profile stays done after a refresh',
        how: 'On the registration banner, hit Create profile for a pending registration. The row should clear. Now reload the page: it must NOT come back. (It used to reappear every refresh as if you had never confirmed it.)',
      },
      {
        id: 'leasing-status', area: 'CRM', device: 'desktop',
        what: 'Leasing is a lead status and stays out of Needs Action',
        how: 'CRM → open a lead → set its status to Leasing (purple). It should show under the Leasing tab in All Leads. Then check the dashboard Needs Action panel and CRM Needs Action: that lead must NOT be listed there.',
      },
      {
        id: 'iphone-calendar-rows', area: 'Calendar', device: 'phone',
        what: 'Stacked sessions on the phone calendar each get their own slot',
        how: 'On your phone, open the calendar on a day where one room has two or three sessions. Each session chip should be fully visible in its own slot — the room row should be taller to fit them, not overlapping them on top of each other.',
      },
    ],
  },
  {
    id: 'runner-feedback-mic-sheet-2026-08-25',
    title: 'Runner feedback fixes + the new mic Sheet',
    version: 'v1.18.0 (mic Sheet merged to main Aug 26 — the "PREVIEW LINK" items below are now live)',
    date: 'Aug 25, 2026',
    intro:
      'Two things at once: the fixes from the Aug 24 runner test pass (stock list corrections, add-item bug, initials, help tips), and the mic inventory page rebuilt as a tap-grid "sheet". The mic items run on the PREVIEW link until Eli merges — everything else is live. This batch also stands in for Aug 24\'s unwritten batch: the expense report, Reopen and shift-notes items at the bottom cover that session\'s settled work.',
    items: [
      {
        id: 'stock-categories', area: 'Runner stock',
        what: 'Cleaning supplies are grouped under Cleaning',
        how: 'Runner → Stock → PRS Stock. Open the Cleaning group: Finish "Powerball", Hand Soap Refill, Gain detergent, dryer sheets, RAID Bug Spray and Distilled Water should all be in there — not under Kitchen, Batteries or Water.',
      },
      {
        id: 'stock-x-items', area: 'Runner stock',
        what: 'The X (check-daily) items are the three dairy ones',
        how: 'In PRS Stock, find the items marked (PRS-X). They should be exactly: Chobani Sweet Cream Creamer, Mini Half n Half, 1/2 Gallon 2% Milk. The two individual creamer-packet items should NOT carry the marker anymore.',
      },
      {
        id: 'stock-bagels-kcups', area: 'Runner stock',
        what: 'Bagels read Plain, Everything, Cinnamon — and Pike Place replaced French Vanilla K-Cups',
        how: 'In the Food group, the three bagel lines should appear in that order top to bottom. In Coffee & Tea, there should be a Keurig Starbucks Pike Place line and no French Vanilla K-Cups.',
      },
      {
        id: 'stock-add-item', area: 'Runner stock',
        what: 'Adding a new stock item lets you type the whole name — and back out',
        how: 'In any group tap + Add item. Type a full made-up name (every letter should land in the box — this used to lock after one letter). Then tap the × on that row to remove it WITHOUT saving. Reload: the item should not exist.',
      },
      {
        id: 'initials-autofill', area: 'Runner checklist',
        what: 'Your initials fill themselves in from your login',
        how: 'Sign in as yourself (not the shared runner login) and open a checklist. The Initials box at the bottom should already show your initials without typing. Same on the mic page.',
      },
      {
        id: 'checklist-wednesday', area: 'Runner checklist',
        what: 'The opening checklist says the office run is Wednesdays',
        how: 'Open the PRS opening checklist and find the office-run line under Runs. It should say "(Wednesdays)" — it used to say Thursdays.',
      },
      {
        id: 'hint-solid', area: 'Help tips',
        what: 'The "?" help tips are solid, not see-through',
        how: 'With hints on, tap any small "?" bubble (the runner hub has them next to the section titles). The tip that pops up must be fully solid and readable — not faded or transparent.',
      },
      {
        id: 'mic-tabs', area: 'Runner mics',
        what: 'Every studio has its own mic tab with a progress counter',
        how: 'PREVIEW LINK. Runner → Mic Inventory. Across the top: your studio first, then the other three, Floating, Odds — each with a count like 0/86. Tap through them; each shows that studio\'s own list.',
      },
      {
        id: 'mic-tap-here', area: 'Runner mics',
        what: 'One tap marks a mic HERE; a second tap offers Room / Missing / Clear',
        how: 'PREVIEW LINK. Tap any mic square once — it turns green and says HERE, and the tab counter goes up. Tap the same square again — a small menu appears with the rooms, MISSING and Clear. Pick a room; the square turns blue with the room name.',
      },
      {
        id: 'mic-no-jump', area: 'Runner mics',
        what: 'The list stays where you are when you tap',
        how: 'PREVIEW LINK. Scroll halfway down a long tab (PRS) and tap a few squares. The page must stay exactly where you are — it used to jump back to the top on every tap.',
      },
      {
        id: 'mic-search-refs', area: 'Runner mics',
        what: 'Search stays pinned while you scroll, and each mic shows where it was last seen',
        how: 'PREVIEW LINK. Scroll deep into a tab — the search box should still be visible at the top. Type "C800" — the grid filters as you type. Each square\'s small grey line should read like "last: HERE · 8/24" once a night or two of checks exist.',
      },
      {
        id: 'mic-draft', area: 'Runner mics',
        what: 'Half-finished mic checks survive leaving the page',
        how: 'PREVIEW LINK. Mark a few mics, then go back to the hub WITHOUT saving and reopen Mic Inventory. Your marks should still be there. Save, reopen — still there, now from the server.',
      },
      {
        id: 'wo-expenses', area: 'Runner work order',
        what: 'Food expenses and receipt photos save instantly on the work order',
        how: 'Open a session\'s work order from the runner hub. In the expense section add a row (date / place / amount) and attach a receipt photo. Leave the page WITHOUT tapping Save and come back — the row and photo must still be there.',
      },
      {
        id: 'wo-reopen', area: 'Work orders',
        what: 'A completed work order can be reopened',
        how: 'On a completed WO, the Complete button should now read Reopen. Tap it — it asks first, then the WO is OPEN again and editable.',
        device: 'desktop',
      },
      {
        id: 'wo-cod-balance', area: 'Work orders',
        what: 'The red "Balance due" only shows on COD sessions',
        how: 'Open one COD work order with money owed (balance shows red) and one Billing/label work order (the balance line shows plain, no red). Red = collect at the desk.',
        device: 'desktop',
      },
    ],
  },
  {
    id: 'ribbon-mark-2026-08-22',
    title: 'The Ribbon — new logo and app icon',
    version: 'v1.16.1 (production)',
    date: 'Aug 22, 2026',
    intro:
      'The PRSFlo logo is now one solid sea-green ribbon (it used to be three faint grey lines), and the phone app icon matches it. This batch is all looking, no doing — anyone can run it.',
    items: [
      {
        id: 'ribbon-login', area: 'Login',
        what: 'The login screen shows the solid sea-green ribbon above the name',
        how: 'Sign out, then look at the login screen. Above the PIN pad you should see ONE solid green wave-ribbon shape — not three separate grey lines, and no glow around it.',
      },
      {
        id: 'ribbon-rail', area: 'Side rail',
        what: 'The little logo at the top of the side rail is the same green ribbon',
        how: 'Sign in at a computer and look at the top of the left rail. The small mark next to "PRSFlo" should be the same solid green ribbon, clearly readable even at that small size.',
        device: 'desktop',
      },
      {
        id: 'ribbon-wordmark', area: 'Wordmark',
        what: 'The name reads "PRSFlo" — capital F, small l-o',
        how: 'Anywhere the name appears (login, side rail), check the second half says "Flo", not "FLO". PRS stays all caps and solid; Flo sits next to it slightly faded.',
      },
      {
        id: 'ribbon-both-themes', area: 'Themes',
        what: 'The ribbon stays the SAME green in light and dark mode',
        how: 'Toggle the theme in Settings. The ribbon must stay the same sea green in both — it should NOT turn grey, white or blue in either theme.',
        device: 'desktop',
      },
      {
        id: 'ribbon-app-icon', area: 'Phone icon',
        what: 'A freshly added home-screen app shows the new icon',
        how: 'On your phone, remove PRSFlo from your home screen if you have it, then re-add it from the browser (Share → Add to Home Screen). The icon should be the green ribbon on a dark rounded square. If you keep the OLD icon without re-adding, that is expected, not a fail.',
        device: 'phone',
      },
      {
        id: 'ribbon-runner-icon', area: 'Phone icon',
        what: 'The Runner app icon is the same ribbon in orange',
        how: 'On a phone, remove and re-add the Runner app (from /runner → Add to Home Screen). Its icon should be the same ribbon shape but ORANGE on the dark square, so the two apps are easy to tell apart.',
        device: 'phone',
      },
    ],
  },
  {
    id: 'financials-2026-08-20',
    title: 'Financials — the revenue graph in the Billing hub',
    version: 'v1.16.0 (production)',
    date: 'Aug 20, 2026',
    intro:
      'A new owner-only screen holding every dollar Paramount has billed since 2017, plus what the app records now. OWNERS ONLY — if you are not an owner, the word "Financials" should not appear for you at all, and item 1 is the only thing you can check. Do this at a computer.',
    items: [
      {
        id: 'fin-visible', area: 'Financials',
        what: 'Financials appears in the Billing hub — and only for owners',
        how: 'Open Billing from the side rail. Along the top you should see "Billing", "COD" and "Financials". If you are NOT an owner, "Financials" must not be there — that is a pass, and you are done with this batch.',
      },
      {
        id: 'fin-history', area: 'Financials',
        what: 'The old years are actually there',
        how: 'Click Financials. Drag the LEFT handle of the bar under the graph all the way to the left. The line should run from 2017 to now — roughly $200k to $650k a month, not a flat line and not one bump.',
      },
      {
        id: 'fin-metric', area: 'Financials',
        what: 'The line changes subject',
        how: 'Click ENGINEERING in the row of buttons at the top left. The whole graph should redraw showing engineering only, with much smaller numbers up the left side. Click TOTAL to go back.',
      },
      {
        id: 'fin-room', area: 'Financials',
        what: 'One room can be picked out',
        how: 'From the "All rooms" dropdown choose any single room. The line should drop to that room\'s share alone. Choose a "— all rooms" option for a whole building and it should rise again. Set it back to All rooms.',
      },
      {
        id: 'fin-hover', area: 'Financials',
        what: 'Hovering answers "how does this month compare to last year"',
        how: 'Move the mouse across the graph. The bar above it should follow, showing the month, its figure, the same month a year earlier with a green or red percentage, and the change from the month before.',
      },
      {
        id: 'fin-compare', area: 'Financials',
        what: 'The dashed line can be pinned to a chosen year',
        how: 'In the "Compare to" dropdown pick 2019. The dashed line should redraw against 2019, and the hover bar should now say "vs 2019". Choose "Nothing" and the dashed line should disappear entirely.',
      },
      {
        id: 'fin-years', area: 'Financials',
        what: 'Years mode stacks the years on one Jan–Dec axis',
        how: 'Click YEARS at the top right. The bottom of the graph should read Jan through Dec, with one line per year labelled at its right-hand end and the newest drawn brightest. Click a year button underneath to add or remove it.',
      },
      {
        id: 'fin-partial', area: 'Financials',
        what: 'This month is marked unfinished, not shown as a crash',
        how: 'Back in TIMELINE, look at the far right of the line. The last stretch should be DASHED with a hollow dot, and the readout should say something like "Aug 1–20, partial month". Its comparison should say "same days" — it must NOT look like revenue fell off a cliff.',
      },
      {
        id: 'fin-zoom', area: 'Financials',
        what: 'Zooming and sliding behave',
        how: 'Drag the handles at each end of the bar under the graph to squeeze the range, then drag the MIDDLE of the lit section to slide it along. The graph should follow smoothly and the months along the bottom should stay in order.',
      },
      {
        id: 'fin-export', area: 'Financials',
        what: 'Export gives you a file you can open',
        how: 'Click EXPORT CSV. A file should download. Open it in Excel or Numbers — it should have a row per month with columns for each stream.',
      },
    ],
  },
  {
    id: 'launch-night-2026-08-20b',
    title: 'Launch night — PIN login, building a session, equipment, registrations',
    version: 'v1.15.1 (production)',
    date: 'Aug 20, 2026',
    intro:
      'Everything here was found by using the app on launch day and fixed the same night. Most of it is about BUILDING a session — the rate and the engineer are now on the day itself. Do this at a computer with one throwaway session you can delete afterwards. You will need your own 6-digit PIN.',
    items: [
      {
        id: 'ln-pin', area: 'Login',
        what: 'Your six-digit PIN logs you in',
        how: 'Sign out. Tap your 6-digit PIN on the number pad. It should log you straight in. (If it was refusing earlier today, that was the app, not your PIN — same PIN.)',
      },
      {
        id: 'ln-pin-error', area: 'Login',
        what: 'A wrong PIN says "incorrect", not something vague',
        how: 'On the login screen tap six WRONG digits. The pad should shake and say incorrect — not "something went wrong". Then log in properly with your real PIN.',
      },
      {
        id: 'ln-room-rate', area: 'Work order',
        what: 'The room rate is under the room times when you open a day',
        how: 'Make a new booking for a throwaway session, open its work order, and click the day card. In the panel, under STUDIO and its Start/End times, there should be a /HR · /DAY switch and a rate box. Type a rate. You should NOT have to scroll to the bottom to find it.',
      },
      {
        id: 'ln-staff-line', area: 'Work order',
        what: 'A staff line is already there — no need to add one',
        how: 'In that same day panel, below the studio block there should already be a staff block with a 2ND tag, a name box and a rate box. Tap 2ND — it should flip to 1ST. Type a name and a rate.',
      },
      {
        id: 'ln-staff-times', area: 'Work order',
        what: 'Staff times fill in from the room times, even if you set the room times afterwards',
        how: 'On a day where the room has no times yet, look at the staff block — its Start/End should be empty. Now type the ROOM Start and End at the top. The staff line should show those same times without you typing them again.',
      },
      {
        id: 'ln-rate-warn', area: 'Work order',
        what: 'A named engineer with no rate is flagged in orange',
        how: 'On a staff line, set it to 1ST, type a name, and leave the rate blank. The rate box should tint orange. Close the panel — the day card should show "rate?" in orange next to that person. Type a rate and both should go back to normal.',
      },
      {
        id: 'ln-card-rates', area: 'Work order',
        what: 'The day card shows the rates behind its total',
        how: 'Close the day panel and look at the day card. Next to the times you should see the room rate ("Day $1,400" or "$150/hr"), and next to the staff member their rate. Check the day total looks right for those numbers.',
      },
      {
        id: 'ln-staff-x', area: 'Work order',
        what: 'An accidentally added second engineer can be removed',
        how: 'In the day panel click "+ Add engineer" to add a second staff block. Now click the small × at the top right of that block — it should disappear. The original staff line should still be there.',
      },
      {
        id: 'ln-tab', area: 'Work order',
        what: 'Tab goes straight from Start to End',
        how: 'Click into a Start time box and type a time, then press Tab ONCE. The cursor should land in the End box — not on the little arrow next to it.',
      },
      {
        id: 'ln-equip-clear', area: 'Work order',
        what: 'Equipment pills can be cleared back to not-checked',
        how: 'On a day, tap an equipment pill once (goes green/OK), again (goes red/Not OK), and a third time. It should go back to plain grey — not checked. Tap it to red again and check any note you wrote is still there.',
      },
      {
        id: 'ln-equip-runner', area: 'Runner (phone)',
        what: 'Same clearing works on the runner side',
        how: 'On the tablet, open tonight\'s work order and tap an equipment pill three times. It should end up grey/not-checked, same as on the computer.', device: 'phone',
      },
      {
        id: 'ln-reg-banner', area: 'CRM',
        what: 'A returned registration shows the person\'s name with a Create profile button',
        how: 'When a client completes a registration, open the CRM. Above the tabs you should see a teal-edged block with a pulsing dot, "REGISTRATIONS BACK", and a row per person — initials, name, how long ago, and a Create profile button. Click Create profile: it should take you to that client\'s profile and the row should go.',
      },
      {
        id: 'ln-newlead-dd', area: 'CRM',
        what: 'The New Lead search list is solid, not see-through',
        how: 'Click + New Lead and start typing a client name in the first box. The suggestions list that drops down should be solid — you should NOT be able to read the form fields through it.',
      },
      {
        id: 'ln-cleanup', area: 'Work order',
        what: 'Delete the throwaway session',
        how: 'Open the throwaway session\'s work order and use Delete at the bottom left, or delete the booking from the calendar. Confirm it is gone from the calendar and from Billing.',
      },
    ],
  },
  {
    id: 'launch-day-2026-08-20',
    title: 'Launch day — PINs, names everywhere, shift notes, billing tabs',
    version: 'v1.15.0 (production)',
    date: 'Aug 20, 2026',
    intro:
      'The app is LIVE now, so this batch runs on the real site, not a preview. It covers the launch-day wave: six-digit PIN login, your name showing wherever work is filed, editable shift notes that seal at 8:50 AM, the reorganized billing tabs, and the work order polish. You will need your own PIN (Eli hands those out), a computer, and one of the runner tablets. One item can only be checked the MORNING AFTER a shift note is written — leave it open until then.',
    items: [
      {
        id: 'ld-pin-login', area: 'Login',
        what: 'The number pad takes your six-digit PIN and logs you in as YOU',
        how: 'Sign out, then on the login screen tap your six-digit PIN on the number pad. It should log you in without asking for anything else. Check the dashboard greets you with YOUR name. A wrong PIN should shake and say incorrect.',
      },
      {
        id: 'ld-runner-gate', area: 'Runner (phone)',
        what: 'The runner app demands a login when nobody is signed in',
        how: 'On a tablet or phone that is signed out, go to the runner app address. It must land you on the LOGIN screen, not an empty-looking runner app. PIN in as a runner and it should go straight to the runner hub.', device: 'phone',
      },
      {
        id: 'ld-runner-name', area: 'Runner (phone)',
        what: 'The runner app shows whose session the tablet is',
        how: 'Signed in as a runner, look at the studio-picker screen: it should greet by first name and say "signed in as [full name]" under the date. Pick a studio: the hub header should also show the name next to the date.', device: 'phone',
      },
      {
        id: 'ld-punch-as', area: 'Runner (phone)',
        what: 'The missed-punch form names who it files under, on the button itself',
        how: 'From the runner hub open Missed a punch. Under the title it should say "Filing as [name]", and the submit button should read "Submit as [name]". Confirm the name is the person actually signed in.', device: 'phone',
      },
      {
        id: 'ld-shift-edit', area: 'Runner (phone)',
        what: 'A shift note can be tapped and fixed, and shows an "edited" tag after',
        how: 'Open Shift notes, add an entry with a deliberate typo, then tap the entry text. It should turn into a text box. Fix the typo, tap Save fix. The entry should show the fixed text with a small "· edited" next to the initials and time.', device: 'phone',
      },
      {
        id: 'ld-shift-seal', area: 'Runner (phone)',
        what: 'After 8:50 AM, yesterday\'s shift note refuses to be edited',
        how: 'THE MORNING AFTER writing a shift note (any time after 8:50 AM): open Shift notes — the log should be a fresh empty page. Ask the office to open Daily Ops and find last night\'s note there. If you can still edit last night\'s entry from anywhere after 8:50, report it.', device: 'phone',
      },
      {
        id: 'ld-upcoming-gone', area: 'Billing',
        what: 'There is no Upcoming list — future sessions sit in In progress with a "Not started" tag',
        how: 'On a computer open Billing. There should be NO "Upcoming sessions" bar anywhere. Book a throwaway session for next week, come back to Billing: the new work order should appear at the BOTTOM of In progress with a "Not started" tag on the row. Delete the throwaway after.',
      },
      {
        id: 'ld-cod-latch', area: 'Billing',
        what: 'COD tabs latch — two on at once shows one combined list with colored tags',
        how: 'In Billing switch to COD. Click Balance due and In progress so BOTH look pressed. The list should show rows from both, Balance due rows first, each row carrying a small colored tag naming its bin. Click one tab off — the tags disappear when only one bin is shown. The last lit tab should refuse to turn off.',
      },
      {
        id: 'ld-wo-top', area: 'Work order',
        what: 'The work order opens at the top of the screen with big Cancel / Complete / Save buttons',
        how: 'Open any work order on a computer. It should start just under the top of the window — no "Work Order · WO-x" bar above the letterhead — with the three buttons top right, comfortably large. The status pills (Confirmed / Tentative / …) should fit on ONE row in the left column.',
      },
      {
        id: 'ld-wo-delete-day', area: 'Work order',
        what: 'A day card can be deleted with the × (with a confirm), and Cancel brings it back',
        how: 'On a multi-day work order in card view, click the small × next to "✎ edit" on one day. It should ask "Delete day?" — click Delete. The card disappears. Now click Cancel on the work order and re-open it: the day should be BACK (cancel undoes the delete). Repeat and press Save instead: the day should stay gone. Use a test session.',
      },
      {
        id: 'ld-crm-density', area: 'CRM',
        what: 'The CRM fits comfortably on screen — nothing important cut off',
        how: 'Open the CRM on a computer at normal (100%) browser zoom. The lead list and the detail panel should both fit without things overlapping or getting clipped, matching how it used to look at 90% zoom. Scan the detail panel: session fields, notes and buttons all visible.',
      },
      {
        id: 'ld-training', area: 'Training',
        what: 'Training holds all three guides and the hints switch',
        how: 'Open Training in the sidebar. There should be cards for App guide (SOP), Billing SOP and Studio Manager SOP — each opens its guide — plus the Helpful hints on/off switch. The app guide should be in the new dark look with the version history at the end showing v1.15.0 on top.',
      },
      {
        id: 'ld-reg-preview', area: 'CRM',
        what: 'A texted registration link previews as "Paramount Client Registration"',
        how: 'Send YOURSELF a registration link by text (or paste one into iMessage). The link preview should say "Paramount Client Registration" with our paramountrecording.com address — not "PRSFlo" and not a vercel address. New links only; an old thread may show a cached preview.',
      },
    ],
  },
  {
    id: 'wo-two-column-2026-08-18',
    title: 'The work order in two columns — words left, numbers right',
    version: 'v1.14.0 (preview branch)',
    date: 'Aug 18, 2026',
    intro:
      'The work order was rearranged on a computer into two halves: the client and the notes on the left, every number on the right. Nothing was removed and nothing became read-only, so most of this batch is checking that things you could type into before you still can. The phone version was not touched at all — the last two items check exactly that. Do items 1–12 at a computer with a MULTI-DAY label session open (3 days is ideal); you will need a one-day COD session for two of them.',
    items: [
      {
        id: 'wo2c-two-columns', area: 'Work order',
        what: 'The work order opens in two columns, not one long page',
        how: 'On a computer, open the calendar and click a session that has 3 days. The work order should open WIDE, with the client details down the left side and the studio days, rentals and payments down the right. If it is one single column top to bottom, stop and report it.',
      },
      {
        id: 'wo2c-letterhead', area: 'Work order',
        what: 'The top left is a letterhead with the WO number large on the right',
        how: 'Look at the very top of the left column. You should see "Paramount Recording" with our address and phone under it, and on the right of that block the work order number (like WO-1032) in large type, with "Invoice #…" underneath and an OPEN or COMPLETED tag under that. Check the WO number matches the one in the window title bar.',
      },
      {
        id: 'wo2c-label-hero', area: 'Work order',
        what: 'On a label job the LABEL is the big name on the client card',
        how: 'On that same label session, look at the client card under the letterhead. The big bold name should be the LABEL (e.g. Interscope), not the A&R person. There should be a LABEL/BILLING tag beside it. Report it if the person\'s name is the big one.',
      },
      {
        id: 'wo2c-anr-admin', area: 'Work order',
        what: 'A&R and Admin sit side by side and neither one wraps onto extra lines',
        how: 'On the client card, A&R should be on the left and Admin on the right, each with a name, an email and a phone. Long emails should be cut off with "…" rather than wrapping. Beside each name there should be three small icons — an envelope, a phone and a speech bubble. Nothing should be spilling outside the card.',
      },
      {
        id: 'wo2c-contact-actions', area: 'Work order',
        what: 'The ✉ ☎ 💬 icons still open mail, phone and text',
        how: 'On the A&R line, hover the envelope — a tooltip should show the email address. Click it; your mail app should open a new message to that address. Do the same with the phone icon. If a contact has no email or phone, that icon should look faded and do nothing when clicked.',
      },
      {
        id: 'wo2c-everything-editable', area: 'Work order',
        what: 'Every field on the left column still accepts typing',
        how: 'Working down the left column, type into each of these and confirm the text appears: Artist, A&R name, A&R email, A&R phone, Admin name, Admin email, Admin phone, Invoice #, PO #, Food $, and Booking Notes. Then press Cancel so nothing is saved. If any of them refuses to take text, report which one.',
      },
      {
        id: 'wo2c-needs-attention', area: 'Work order',
        what: 'Needs attention is a slim strip that opens when you click + Add',
        how: 'Look at the very bottom of the LEFT column. On a session with no attention notes you should see one slim strip reading "Needs attention · Internal" with "+ Add" on the right — not a big empty box. Click + Add: a text box and "+ Add photo" should appear. Type something, then click Hide and Show again — your text must still be there.',
      },
      {
        id: 'wo2c-scroll-hint', area: 'Work order',
        what: 'The days list says how many more days are below, and stops saying it at the bottom',
        how: 'You need a session with at least 5 days for this (add days with + Seed if you have none). Look at the bottom of the studio days area: it should fade out and show a small tag like "↓ 2 more days". Scroll that list to the very bottom — the fade and the tag must BOTH disappear. Scroll back up and they should come back.',
      },
      {
        id: 'wo2c-two-bins', area: 'Work order',
        what: 'Days and rentals scroll separately',
        how: 'On a multi-day session, add 5 or 6 rental rows with + Add row. Scroll inside the studio days list — the rentals list below must NOT move. Then scroll inside the rentals list — the days list must not move. Each one should scroll on its own.',
      },
      {
        id: 'wo2c-itemized-total', area: 'Work order',
        what: 'The running total under the days is itemized and adds up',
        how: 'Under the studio days list, find the total panel. It should list "Studio" with an amount, then a separate line for each engineer/assistant by name with their own amount, then the big total. Add the Studio line and every staff line together on a calculator — it must equal the big total exactly. Then check that big total matches "Studio Total" + "Eng Total" in the Payments box on the bottom right.',
      },
      {
        id: 'wo2c-song-notes', area: 'Work order',
        what: 'Each day card shows that day\'s song / session notes in its middle',
        how: 'Switch the studio days to card view (the ▦ button beside "Studio Time"). Each day card should have three parts: the room and times on the left, "Song / session notes · <date>" in the middle, and the day total on the right. Click a card, type a song title into the day sheet, press Save — that title should now show in the middle of that card and NOT on any other day\'s card.',
      },
      {
        id: 'wo2c-pdf-unchanged', area: 'Work order',
        what: 'The PDF is exactly what it was before this change',
        how: 'Open /billing, find a work order you have a previously-downloaded PDF for, and download the package again. Open both PDFs side by side — every page must be identical. If ANYTHING differs, stop and report it; this change was not supposed to touch the PDF at all.',
      },
      {
        id: 'wo2c-phone-unchanged', area: 'Runner', device: 'phone',
        what: 'The runner work order on a phone looks exactly as it did',
        how: 'On your phone, open a runner studio and tap into a session\'s work order. It should look and behave exactly as it did yesterday — session info card at the top, day cards, notes, then the Submit button at the bottom. Anything that looks rearranged, out of order, or squashed is a bug.',
      },
      {
        id: 'wo2c-phone-order', area: 'Runner', device: 'phone',
        what: 'The sections on the phone are still in the right order',
        how: 'On that same phone work order, scroll from top to bottom and check the order is: Session Info → Studio Time → Rentals → Session Notes → Payments/Totals → Needs Attention. If Session Notes or Needs Attention has jumped to the top, report it.',
      },
    ],
  },
  {
    id: 'launch-prep-2026-08-17',
    title: 'Launch prep — guides, hints, Settings, Engineers, Daily Ops paging',
    version: 'v1.13.0 (preview branch)',
    date: 'Aug 17, 2026',
    intro:
      'Pre-launch housekeeping: runners get an in-app App Guide, small helpful-hint markers appear across the app (toggleable), the rail\'s rarely-used items moved into a Settings disclosure, Engineers got its own page, and Daily Ops gained queue paging plus browse-any-day on the sweep. Admin checks on a computer; the two runner checks on a phone.',
    items: [
      {
        id: 'lp-hints-visible', area: 'Hints',
        what: 'Blue ? markers appear and show a tip when tapped',
        how: 'Open the dashboard. You should see a small pulsing blue ? next to the Flo box header and next to "My day — duties". Click one — a dark tip bubble should appear; click anywhere else and it closes. Clicking the ? must NOT trigger anything behind it.',
      },
      {
        id: 'lp-hints-toggle', area: 'Hints',
        what: 'Hints turn off from Settings and stay off after a reload',
        how: 'Bottom of the left menu → Settings → "Hints: on". Click it. Every blue ? should vanish immediately. Reload the page — they must STAY gone. Turn them back on the same way.',
      },
      {
        id: 'lp-settings', area: 'Rail',
        what: 'Settings holds SOP, DEV, hints, theme and Sign Out; Admin is gone from the menu',
        how: 'Click ⚙ Settings at the bottom of the left menu. It should expand to show SOP, DEV, Hints, Light/Dark mode and Sign Out. Confirm "Admin" appears NOWHERE in the menu (typing /admin in the address bar should still load the old page).',
      },
      {
        id: 'lp-engineers', area: 'Engineers',
        what: 'The Engineers page lists the roster and edits save',
        how: 'Left menu → Operations → Engineers. The roster should load with initials, role tags and contact info. Edit someone, change their phone, Save — the row should update without a reload. Deactivate then Reactivate someone and confirm the INACTIVE tag comes and goes ("Show inactive" reveals hidden people).',
      },
      {
        id: 'lp-ops-paging', area: 'Daily Ops',
        what: 'The queue pages at 10 and the studio tasks card stays visible',
        how: 'Open Daily Ops. If "Needs you" has more than 10 items, page arrows with "Page 1 of N" appear at its foot and the Studio tasks card below stays on screen. Fewer than 10 items = no pager at all.',
      },
      {
        id: 'lp-ops-swipe', area: 'Daily Ops',
        what: 'The sweep leads with the date and browses previous days',
        how: 'On Daily Ops, the right side should say "Yesterday" big, with the date beside it. Click ‹ a few times — the heading becomes the actual date and the four studio cards change to that day. › returns; it stops at Yesterday. On a touch screen, swiping the sweep area left/right should do the same.',
      },
      {
        id: 'lp-runner-guide', area: 'Runner hub', device: 'phone',
        what: 'The App Guide opens from the studio page and reads on a phone',
        how: 'On the runner studio page, scroll to the bottom register and tap "App guide". A guide with chapter pills across the top should open; tap through two chapters, then ← back to the hub. "Runners manual" should still say Coming soon.',
      },
      {
        id: 'lp-runner-hints', area: 'Runner hub', device: 'phone',
        what: 'The 💡 on the hub toggles hints for runners',
        how: 'On the studio page header, tap the 💡 to the right of the studio pills. Blue ? markers should appear next to "Today" and the duties heading; tap one for the tip. Tap 💡 again to turn them off.',
      },
      {
        id: 'lp-venue-guard', area: 'Work order',
        what: 'A session cannot be saved without a venue on each studio day',
        how: 'Calendar → + New Booking. Pick a client, add a studio time row with a date and times but leave the studio dropdown on a bare letter (no venue). Press Save. A red banner should appear telling you to pick a venue, and the row should be highlighted — the popup must NOT close. Pick "Paramount · A" and Save again — now it should save and the chip should appear on the calendar.',
      },
      {
        id: 'lp-desktop-sheet', area: 'Work order',
        what: 'Editing a day from card view on desktop opens a centered window',
        how: 'On a computer, open a work order, switch Studio Time to the cards view (grid icon), and click a day card. The editor should open as a centered window with a dark background — not a phone-style sheet stuck to the bottom or anything overlapping the left menu. Esc/clicking outside closes it.',
      },
      {
        id: 'lp-day-words', area: 'Wording',
        what: 'Daily Ops says "Yesterday", not "Last night"',
        how: 'Open Daily Ops on the most recent day. The sweep heading must read "Yesterday". A missing-checklist item in the queue should say "find out why before the next shift" — no "tonight".',
      },
    ],
  },
  {
    id: 'runner-wo-2026-08-16',
    title: 'The runner work order — one work order, two views',
    version: 'v1.11.0–v1.12.0 (preview branch)',
    date: 'Aug 16, 2026',
    intro:
      'The runner work order is now the same work order the office uses, with the office\'s parts locked. Runners land on day cards, tap one for a big-input day sheet, swipe between days, and Submit without penalty. Overtime now calculates itself from the times. And the open work order is LIVE — office edits appear on the runner\'s screen while they have it open. Most of this is phone work; the admin checks are on a computer. You will need one session on the calendar for today, with booked start and end times.',
    items: [
      {
        id: 'rwo-locked-top', area: 'Runner WO', device: 'phone',
        what: 'The client info at the top is locked, and the phone number dials',
        how: 'From the studio hub, open today\'s session. The top card should say "Set by the office" with a lock, and none of it should be editable. If the client has a phone number, tap the phone pill — your phone should offer to call it.',
      },
      {
        id: 'rwo-cards-default', area: 'Runner WO', device: 'phone',
        what: 'Every session opens as cards; the toggle switches to the list and back',
        how: 'Open any session. Studio Time should show one card per day, never the wide table. Find the small toggle above the cards (two icons: lines and blocks), tap the lines icon for the compact table, then tap back.',
      },
      {
        id: 'rwo-sheet', area: 'Runner WO', device: 'phone',
        what: 'The day sheet: studio and staff each get matching big time blocks',
        how: 'Tap today\'s card (or its ✎ Edit pill). A sheet slides up: the studio with two large Start/End boxes and an hours chip, then each engineer/assistant in an identical block right below with their own times. Change the studio End time, tap Done, and check the card shows the new time.',
      },
      {
        id: 'rwo-dropdown', area: 'Runner WO', device: 'phone',
        what: 'The time dropdown opens on the current time, and typing works too',
        how: 'In the day sheet, tap the small ▾ on a time box. The list should appear already scrolled to the time that was showing, with it highlighted — not at 12:00 AM. Pick a time a couple of slots away. Then try typing directly into the box: "930p" should become 9:30 PM.',
      },
      {
        id: 'rwo-ot-auto', area: 'Runner WO', device: 'phone',
        what: 'Overtime fills itself in when the session runs past the booked end',
        how: 'On an hourly session booked 12P–8P, set the End time to 11:00 PM in the day sheet. Without typing anything else, the Overtime box should say it ran 3h past the agreed end, and the billing list below should show an OT line with the amount. Set End back to 8:00 PM and the OT line should disappear.',
      },
      {
        id: 'rwo-ampm', area: 'Runner WO', device: 'phone',
        what: 'A wrong AM/PM gets flagged, not blocked',
        how: 'In the day sheet, set a Start of 12:00 PM and an End of 8:00 AM (next morning). A small red note should appear under the times warning it is a very long day and to double-check AM/PM. It should NOT stop you from saving.',
      },
      {
        id: 'rwo-swipe', area: 'Runner WO', device: 'phone',
        what: 'You can swipe between days inside the day sheet',
        how: 'On a multi-day session, open a day sheet and swipe left — the next day should slide in (the header date changes, with a "2/3" style counter). Swipe right to go back. The ‹ › arrows next to the date do the same.',
      },
      {
        id: 'rwo-rates-locked', area: 'Runner WO', device: 'phone',
        what: 'You can see every rate but cannot change any of them',
        how: 'Look at the rates in the list view, the day sheet\'s Billing box, and the totals at the bottom. All the dollar amounts should be visible but none of the rate fields should let you type. If any rate accepts typing, report it.',
      },
      {
        id: 'rwo-equip', area: 'Runner WO', device: 'phone',
        what: 'Equipment pills cycle OK → Not OK and never go back to blank',
        how: 'On a day card, tap the Speakers pill: it goes OK (green). Tap again: Not OK (red) and a note box opens. Keep tapping — it should only ever switch between OK and Not OK, never back to grey. Write a note in the box and tap Done.',
      },
      {
        id: 'rwo-payment', area: 'Runner WO', device: 'phone',
        what: 'You can record a payment taken at the desk',
        how: 'Scroll to Payments, tap + Add payment, pick Cash, enter 100, then press Save at the top. Reopen the work order — the payment should still be there and the Balance Due at the bottom should be $100 lower.',
      },
      {
        id: 'rwo-submit', area: 'Runner WO', device: 'phone',
        what: 'Submit sends today and the button changes to "Update submission"',
        how: 'Press the green "Submit today" button at the bottom. You should land back on the studio hub. Reopen the same work order — the bottom button should now say "Update submission", and today\'s date should show a small orange dot.',
      },
      {
        id: 'rwo-resubmit', area: 'Runner WO', device: 'phone',
        what: 'You can still edit after submitting — no penalty, no warning',
        how: 'After submitting, open today\'s card and change the End time. Press "Update submission". It should save and close like normal — no error, no warning, nothing asking you to justify it.',
      },
      {
        id: 'rwo-flag', area: 'Runner WO', device: 'phone',
        what: 'A needs-attention note raises a flag the office can see',
        how: 'In "Needs Attention / Runner Notes", type "test flag from runner WO" and add a photo with + Add photo. Press Save. On a computer, check the dashboard Flags panel — the flag should be there with your note. (Resolve it after.)',
      },
      {
        id: 'rwo-locked-day', area: 'Runner WO', device: 'phone',
        what: 'A day the office approved is greyed out and cannot be edited',
        how: 'On a computer, open the same work order from the calendar and click the ✓ lock pill on one day\'s row so it shows 🔒. On the phone, reopen the work order — that day\'s card should be dimmed, say "Approved by the office — locked", and tapping it should do nothing.',
      },
      {
        id: 'awo-regression', area: 'Work Orders', device: 'desktop',
        what: 'The office work order still works exactly as before',
        how: 'Open any work order from the calendar. Check the table looks normal and Batch edit, Seed, + Add Studio Time, rate typing, the lock pills, and Complete WO are all still there and working. This is the most important check in the batch — the runner build must not have changed the office side.',
      },
      {
        id: 'rwo-live', area: 'Runner WO', device: 'phone',
        what: 'THE BIG ONE — office edits appear live while the runner has the work order open',
        how: 'Two screens: the work order open on the phone (day sheet open), the SAME work order open on a computer from the calendar. On the computer, change the room rate and press Save. Within a second or two the phone\'s billing numbers should update by themselves — no refresh, no closing the sheet. Then on the phone change a time and press Update submission, and watch the computer\'s table update.',
      },
      {
        id: 'rn-pill', area: 'Runner', device: 'phone',
        what: 'The session pill on the hub answers "have I turned in today?"',
        how: 'On the studio hub, a session you have not submitted should show a grey "Not submitted" pill. Press Submit today inside its work order, come back — it should say "Submitted" in amber, live. When the office approves the day, it turns green "Approved".',
      },
      {
        id: 'awo-cards', area: 'Work Orders', device: 'desktop',
        what: 'The office also gets the card view, with editable rates in the sheet',
        how: 'On a work order, find the same list/cards toggle above Studio Time and switch to cards. Click a day card — in the sheet\'s Billing box you SHOULD be able to type rates (unlike the runner). Change one, press Done, then Save, and confirm it stuck.',
      },
      {
        id: 'run-daypart', area: 'Runner', device: 'phone',
        what: 'The app greets you by time of day, not always "tonight"',
        how: 'Open the runner app and look at the studio picker heading and the duties section on the hub. Before noon they should say "this morning"; midday through late afternoon "today"; evening "tonight". Check whichever applies right now.',
      },
    ],
  },
  {
    id: 'runner-dailyops-2026-08-14',
    title: 'The runner app, missed punches, and the new Daily Ops page',
    version: 'v1.10.0 (preview branch)',
    date: 'Aug 14, 2026',
    intro:
      'A lot changed for runners: the app remembers which studio you are at, the office can leave tasks, shift notes move off Slack, and you can report a missed punch. Managers get a new Daily Ops page for reviewing last night. Nothing here emails anybody or charges anything. Phone items are best done on an actual phone.',
    items: [
      {
        id: 'rn-remember', area: 'Runner', device: 'phone',
        what: 'The app remembers your studio instead of asking every time',
        how: 'Open the runner app. If it asks where you are, tap a studio. Now close the app fully and open it again — it should go straight into that studio, no picker. Report it if it asks again.',
      },
      {
        id: 'rn-switch', area: 'Runner', device: 'phone',
        what: 'You can switch studios from the top of the hub',
        how: 'On the studio hub, look top right for four small buttons: PRS, ARS, ERS, TRK. Tap a different one. You should land on that studio straight away, with its own sessions.',
      },
      {
        id: 'rn-back-picker', area: 'Runner', device: 'phone',
        what: 'The back arrow returns you to the studio picker',
        how: 'On the studio hub, tap the ← arrow at the top left. You should get the "Where are you tonight?" screen. Pick a studio again to carry on.',
      },
      {
        id: 'rn-task', area: 'Runner', device: 'phone',
        what: 'A task left by the office appears at the top of the hub, and can be checked off',
        how: 'First, on a computer, open Daily Ops and use the "Studio tasks" box at the bottom left to add a task for your studio. Then on the phone, open that studio hub — the task should be at the very top, above the sessions. Tap the circle beside it. It should tick green and cross out.',
      },
      {
        id: 'rn-session-card', area: 'Runner', device: 'phone',
        what: 'Session cards look like the calendar cards',
        how: 'On a studio hub with a session today, look at the card. It should be coloured like the calendar (green for confirmed, amber for a hold), with the artist or client name, the times, and a red COD strip along the bottom if the session is COD. Report it if a COD session shows no red strip.',
      },
      {
        id: 'rn-shift-log', area: 'Runner', device: 'phone',
        what: 'Shift notes save as a log, and a second person can add to the same night',
        how: 'On the hub, tap "Shift notes". Type a few lines, put your initials in the small box, and tap "Add to log". It should appear below with your initials and the time. Now add a SECOND entry with different initials. Both should be listed, oldest first.',
      },
      {
        id: 'rn-checklist-look', area: 'Runner', device: 'phone',
        what: 'The checklists still work after the redesign',
        how: 'Open the opening or closing checklist. Tap a few items — each should turn green immediately with no save button. Type something in the notes box at the bottom. Leave the page and come back: your ticks and your note should still be there.',
      },
      {
        id: 'rn-mics', area: 'Runner', device: 'phone',
        what: 'Mic inventory Here / Room / Missing still works',
        how: 'Open Mic inventory, open a section, and tap HERE on a mic (it fills green), then ROOM on another (it fills blue and offers rooms — pick one), then MISS on a third (it fills red). Add your initials and Submit. Report anything that will not change colour when tapped.',
      },
      {
        id: 'pn-submit', area: 'Punches', device: 'phone',
        what: 'A missed punch can be reported from the runner hub',
        how: 'On the studio hub, scroll to the bottom and tap "Missed a punch?". Pick the shift, pick what was missed (clock in / clock out / meal out / meal in), type a time like 6:00 PM, and submit. You should see a confirmation, and the report should appear in "Your last 90 days" underneath. NOTE: if this device is on the shared runner login it will say personal logins are coming — that is correct, report it only if you are on your own login.',
      },
      {
        id: 'pn-queue', area: 'Punches', device: 'desktop',
        what: 'A submitted punch reaches the manager queue and can be approved',
        how: 'On a computer, open Punches in the HR section of the left menu. The report from the previous step should be at the top under "Punch queue". Press Approve. It should move down to "Enter in ADP" with a sentence ready to copy.',
      },
      {
        id: 'pn-record', area: 'Punches', device: 'desktop',
        what: 'The record shows counts per person, colour-coded',
        how: 'On the Punches page, scroll to "The record · last 90 days". Every staff member should be listed with a coloured dot — green if they have no misses, amber for one or two, red for three or more. Report anyone showing a percentage; there should not be one.',
      },
      {
        id: 'do-queue', area: 'Daily Ops', device: 'desktop',
        what: 'Last night\'s problems are listed, and clearing one sticks',
        how: 'Open Daily Ops from the Operations section of the left menu. The left column lists anything that needs you from last night. Click an item — it should tick green and cross out. Now reload the page: it should STILL be crossed out. Report it if it comes back.',
      },
      {
        id: 'do-missing', area: 'Daily Ops', device: 'desktop',
        what: 'A checklist that was never submitted shows up as a problem',
        how: 'On Daily Ops, look for any red item saying a checklist "never submitted". Cross-check one against the studio card on the right — that duty should have a red dot and say "never submitted". This is the main thing the page exists for, so report it if a studio that clearly did nothing last night looks clean.',
      },
      {
        id: 'do-sweep', area: 'Daily Ops', device: 'desktop',
        what: 'Each studio card shows last night, and the shift log opens',
        how: 'On the right of Daily Ops there are four studio cards. Each lists opening, closing, mic inventory, petty cash and stock with a coloured dot and a time or a note. If a studio has shift notes, click the grey shift-log box on its card — a window should open with the full night, each entry showing who wrote it and when.',
      },
      {
        id: 'do-add-task', area: 'Daily Ops', device: 'desktop',
        what: 'You can leave a task for tonight\'s opener',
        how: 'Bottom left of Daily Ops, choose a studio from the small dropdown, type a task, press Add. It should appear in the list immediately — and on that studio\'s runner hub on a phone.',
      },
      {
        id: 'ui-cards', area: 'Dashboard', device: 'desktop',
        what: 'Room cards are all the same size whether or not there is a session',
        how: 'On the dashboard, look at "Today\'s sessions". Every room card should be exactly the same height — a row with a booking in it must not be taller than the rows around it. Also check the date arrows sit on the same line as the "TODAY\'S SESSIONS" heading.',
      },
      {
        id: 'ui-lead-dates', area: 'CRM', device: 'desktop',
        what: 'Session dates on a lead are fully visible',
        how: 'Open CRM, click any lead, and look at the Session box. The session date should read in full (like 08/16/2026), not cut off part way. Everything should be in the same place it was before.',
      },
      {
        id: 'sec-access', area: 'Security', device: 'desktop',
        what: 'Everything you normally do still saves after the permissions clean-up',
        how: 'IMPORTANT — this is the highest-risk item in the batch. Do your ordinary work for a few minutes: open a lead and change something, open a work order and save it, tick a task, open Billing. Everything should save silently. If you see a red "NOT saved" message anywhere, stop and report exactly which screen and which action.',
      },
    ],
  },
  {
    id: 'wo-pdf-2026-08-13',
    title: 'The work order PDF, and buttons that used to do nothing',
    version: 'v1.9.1 (preview branch)',
    date: 'Aug 13, 2026',
    intro:
      'Downloading a work order now produces a document that looks like the work order. Several controls that appeared to work but quietly did nothing have also been fixed. Downloading is safe — it saves a file to your own computer and emails nobody. Do all of this on a work order you do not mind editing.',
    items: [
      {
        id: 'wp-looks', area: 'Billing',
        what: 'A downloaded work order looks like the work order on screen',
        how: 'Open Billing, find any line with an invoice attached, and use Download (or open a work order and press Save & download). Open the file. It should have the Paramount letterhead, then the client details, then a Studio Time table with the same columns as the screen — Studio, Date, Session Info, From, To, Hrs, Type, Rate, OT, Total — then rentals, notes, payments and the totals. Report it if it looks like a plain invoice instead.',
      },
      {
        id: 'wp-session-info', area: 'Billing',
        what: 'A long Session Info prints in full, not cut off',
        how: 'Open a work order. In Studio Time, click a Session Info cell and type several song names — enough that it is clearly too long for the box. Save, then download. On the PDF that line should be fully readable, wrapped onto as many lines as it needs. Report ANY text that is cut off.',
      },
      {
        id: 'wp-internal', area: 'Billing',
        what: 'Internal notes never appear on the PDF',
        how: 'On the same work order type something obvious like "INTERNAL TEST" into Booking Notes AND into Needs Attention / Runner Notes. Save and download. Search the PDF for that text. It must not appear anywhere. This one matters — clients receive this file.',
      },
      {
        id: 'wp-blank', area: 'Billing',
        what: 'Generate WO makes a blank form you can type into',
        how: 'On the Billing page click the ⋯ at the top right, beside the Billing / COD switch. Choose "Generate WO". A blank work order downloads. Open it and try clicking into the Client box and typing — it should accept text. Then check the calendar: NOTHING new should have appeared on it.',
      },
      {
        id: 'wp-studio-code', area: 'Billing',
        what: 'The PDF names the venue, not just the room letter',
        how: 'On any downloaded work order look at the Studio column in Studio Time. It should read like "PRS A", "ARS B" or "TRS North" — never a bare "A".',
      },
      {
        id: 'wp-approve', area: 'Billing',
        what: 'Approve works on an invoice that was edited after invoicing',
        how: 'Find a line on In progress showing "Changed since invoiced" in the flag column (or make one: attach an invoice, then open the work order and change a rate). Press Approve. The line should move on. Report it if you press Approve and absolutely nothing happens.',
      },
      {
        id: 'wp-complete', area: 'Work order',
        what: 'Complete WO saves and closes in one press',
        how: 'Open a work order, change something small — a session note is fine — and press Complete WO. It should save AND close, without asking you anything and without you needing to press Close afterwards.',
      },
      {
        id: 'wp-dirty', area: 'Work order',
        what: 'Editing notes un-greys Complete WO',
        how: 'Open a work order that is already completed. Complete WO should be greyed out. Now type into Session Notes. It should become pressable. Try the same with Print Name and with Needs Attention.',
      },
      {
        id: 'wp-equipment', area: 'Work order',
        what: 'Equipment can be set on every day, not just the first',
        how: 'Open a work order covering more than one day (add a second day in Studio Time if you need to, and save). Each day now has its own EQUIPMENT line. Tap an item on the SECOND day, and the third. Every day must respond. Report any day where tapping does nothing — that was a real bug: days added after the work order was created had no equipment behind them.',
      },
      {
        id: 'wp-dblclick', area: 'Billing',
        what: 'Double-clicking a button does not also open the work order',
        how: 'On the Billing list, double-click directly on a row button — Approve, Mark sent or Attach invoice. The button should do its job and the work order should NOT open behind it. Double-clicking empty space on the row should still open it.',
      },
      {
        id: 'wp-warn-rate', area: 'Work order',
        what: 'A warning appears when an engineer has hours but no rate',
        how: 'Open a work order with a 1ST engineer line. Clear the rate on that line. A red bar should appear near the top saying the line will bill $0. Now switch that line to 2ND (assistant) — the warning should disappear, because assistants are never rated.',
      },
      {
        id: 'wp-warn-dupe', area: 'Work order',
        what: 'A warning appears when the same person is on two lines for one day',
        how: 'Open a work order, note who is on the engineer line for a day, then press "+ Add Engineer" and give the new line the SAME name and the same times. A red bar should appear at the top saying they will be charged twice. Delete the extra line and it should go away.',
      },
      {
        id: 'wp-top-buttons', area: 'Work order',
        what: 'The buttons and the warning bar are at the TOP',
        how: 'Open any work order. Cancel, Complete WO, Close, Save & download and Delete should all be near the title at the top, and stay visible as you scroll down the work order. Report it if they are still at the bottom.',
      },
      {
        id: 'wp-grouping', area: 'Work order',
        what: 'Studio Time groups each day with its engineer or assistant',
        how: 'Open a work order with a few days on it. Each day and the staff line under it should sit together in one shaded block, with a clear gap before the next day. There should be no stripey alternating rows, and no square corners meeting rounded ones.',
      },
      {
        id: 'wp-eq-day', area: 'Work order',
        what: 'Equipment is now a line inside each day, and tapping changes its colour',
        how: 'Open a work order with a few days on it. Under each day\'s staff line there is an EQUIPMENT line with Speakers, Microphone and Console. Tap Speakers once — it should turn GREEN. Tap it again — RED, and a box should open asking what was wrong. Tap once more — back to green. Report it if tapping only moves a small dot and the pill does not change colour.',
      },
      {
        id: 'wp-eq-blank', area: 'Work order',
        what: 'An untouched equipment item cannot be put back to blank',
        how: 'Find a day where an item has never been tapped — it looks grey and faded. Tap it a few times. It should move between green and red only, and never return to the faded state. That is deliberate: faded means nobody has checked it.',
      },
      {
        id: 'wp-eq-note', area: 'Work order',
        what: 'A Not OK note saves and is still there when you come back',
        how: 'Set an item to Not OK, type a sentence in the box, press Done, then close the work order and re-open it. The item should still be red and the note still there. If you have the runner app open on that session, check the same note appears there too.',
      },
      {
        id: 'wp-po-chip', area: 'Work order',
        what: 'The PO box has a "Not req\'d" button inside it',
        how: 'Look at the PO # box at the top. At its right-hand end is a small "Not req\'d" button. Press it — it should fill in and the PO field should stop accepting typing. Press again to undo. There should be no separate PO Yes/No switch anywhere.',
      },
      {
        id: 'wp-header-sticky', area: 'Work order',
        what: 'The title and buttons stay on screen while you scroll',
        how: 'Open a work order long enough to scroll. Scroll to the bottom. The title and the Cancel / Complete WO / Save buttons should stay visible the whole way down.',
      },
      {
        id: 'wp-billing-title', area: 'Billing',
        what: 'Billing and COD are both in the page title, each with a count',
        how: 'Open Billing. The big heading should read "Billing" and "COD" side by side, each followed by a number, with the one you are on at full strength. Click COD — they swap. If any COD session has money outstanding, COD\'s number should be red.',
      },
      {
        id: 'wp-runner-hub', area: 'Runner', device: 'phone',
        what: 'The runner studio page has the new look and still works',
        how: 'On a phone, open the Runner hub and pick a studio. The room name should be large at the top of each session card, cards should be soft rounded blocks with no outlines, and the tiles below (Opening, Closing, Mic inventory, Petty cash, Stock) should show "Submitted" or "Not started". Tap a session — it must still open its work order.',
      },
    ],
  },
  {
    id: 'billing-2026-08-12',
    title: 'Billing — the new hub, and the work order buttons',
    version: 'v1.9.0 (preview branch)',
    date: 'Aug 12, 2026',
    intro:
      'The old WO Hub is gone and Billing has taken its place in the left menu. This is where every work order and invoice now lives — it replaces the Dropbox folders entirely. Nothing you do here emails a client; the furthest anything goes is downloading a PDF to your own computer. NOTE: do NOT use the Download button on a real invoice yet — the PDF layout is still being rebuilt, and pressing Download saves a copy of it.',
    items: [
      {
        id: 'bh-tabs', area: 'Billing',
        what: 'The Billing page opens on In progress, with a Billing / COD switch at the top right',
        how: 'Click Billing in the left menu. You should land on a tab called "In progress". Top right, beside the Billing heading, there is a two-part switch: Billing and COD. Click COD — the tabs below should change to Balance due, Needs review, Paid.',
      },
      {
        id: 'bh-lights', area: 'Billing',
        what: 'Each line shows three lights — Reviewed, Invoiced, Approved — with one amber',
        how: 'On the In progress tab, look at any line in the Progress column. You should see three small labels in a row. Green means done, amber means that is the step being waited on, grey means not yet. Report it if a line shows no lights at all.',
      },
      {
        id: 'bh-dblclick', area: 'Billing',
        what: 'Double-clicking a line opens the work order',
        how: 'Double-click anywhere on a line that has an amber REVIEWED light. The work order should open. Close it again.',
      },
      {
        id: 'bh-meta', area: 'Billing',
        what: 'Each line shows the real date range and room, not a raw date',
        how: 'Look at the client column. After the artist name you should see something like "Aug 5–8 · B". Find a session you know ran more than one day and check the range covers all of it. Report anything showing a date like 2026-08-05.',
      },
      {
        id: 'bh-attach', area: 'Billing',
        what: 'Dragging a PDF onto a line attaches it as the invoice',
        how: 'Find a line whose flag column says "Drop invoice here". Drag any PDF from your computer onto that line and release. The line should turn green while you hover, and afterwards the INVOICED light should go green.',
      },
      {
        id: 'bh-approve-block', area: 'Billing',
        what: 'Approve is greyed out until the PO is answered',
        how: 'On a billing line that has just had an invoice attached, look at the far right. If the flag column says AWAITING PO, the Approve button should be there but greyed and unclickable. Hover it — a message should explain that the PO goes on the work order.',
      },
      {
        id: 'bh-no-po', area: 'Work order', device: 'desktop',
        what: 'The work order has a "PO req\'d — Yes / No" switch beside the PO number',
        how: 'Double-click that same line to open the work order. Near the top, beside "Inv #" and "PO #", there should be a small Yes / No switch labelled PO req\'d. Press No, then Complete WO. Back on the Billing page the AWAITING PO flag should be gone and Approve should now be clickable.',
      },
      {
        id: 'bh-approve', area: 'Billing',
        what: 'Approving moves the line on and turns the third light green',
        how: 'Click Approve on that line. The APPROVED light should go green and the button should change to Download. (Only Eli and Adam-Mike will see an Approve button at all — if you are anyone else, check that you do NOT see one and report if you do.)',
      },
      {
        id: 'bh-package', area: 'Billing',
        what: 'Double-clicking an invoiced line opens the package window with tabs',
        how: 'Double-click a line that has an invoice attached. A wide window should open with a Work order / Invoice switch at the top. Click Invoice — the PDF you attached should appear. Click Work order — the work order should appear. Close it.',
      },
      {
        id: 'bh-more', area: 'Billing',
        what: 'The ⋯ at the end of a line opens a menu that actually does something',
        how: 'Find a line with an invoice attached and click the ⋯ at the far right edge. A small menu should open listing "Open the attached invoice PDF" and, further along the process, "Pull it back". If clicking ⋯ does nothing at all, report it.',
      },
      {
        id: 'bh-search', area: 'Billing',
        what: 'Search finds things in every tab, not just the one you are on',
        how: 'Type a client name into the search box. Results should appear even for invoices that are Paid or in another tab, and each result should say which bucket it lives in. Clear the search and you should be back where you were.',
      },
      {
        id: 'bh-paging', area: 'Billing',
        what: 'In progress shows 20 per page, the other tabs show 10',
        how: 'Look at the bottom left of the list on In progress — it should read something like "1–20 of 24". Switch to Paid and it should count in tens.',
      },
      {
        id: 'bh-buttons-flat', area: 'Billing',
        what: 'The buttons on the lines are small and flat, not big floating bubbles',
        how: 'Look at any Approve, Download or Mark paid button on a line. It should be a small flat pill sitting neatly in the last column, level with the rest of the row. Report anything that looks raised, oversized, or floating between two rows.',
      },
      {
        id: 'wo-close-quiet', area: 'Work order', device: 'desktop',
        what: 'Closing a work order you did not change just closes it',
        how: 'Open any work order, change nothing, and press Close. It should close immediately with no questions asked.',
      },
      {
        id: 'wo-close-prompt', area: 'Work order', device: 'desktop',
        what: 'Closing a work order you DID change asks what to do',
        how: 'Open a work order, change something (a rate, a time, the notes), then press Close. You should be asked: save changes and close / discard my changes / keep editing. Press "Discard my changes", reopen it, and check your change is gone.',
      },
      {
        id: 'wo-complete-grey', area: 'Work order', device: 'desktop',
        what: 'On a completed work order, Complete WO is greyed until you change something',
        how: 'Open a work order that has already been completed. The Complete WO button should be greyed out. Change any field — it should become clickable. Press it: it should save AND close in one go, with no follow-up question.',
      },
      {
        id: 'wo-no-print', area: 'Work order', device: 'desktop',
        what: 'The Print button is gone and Export PDF is now Save & download',
        how: 'Open any work order and look at the bottom row of buttons. There should be no Print button. Where Export PDF used to be it should now say "Save & download".',
      },
      {
        id: 'bh-nav', area: 'Billing',
        what: 'The old WO Hub is no longer in the menu',
        how: 'Look down the left menu. There should be a Billing item and no WO Hub item.',
      },
    ],
  },
  {
    id: 'my-day-2026-08-10',
    title: 'My Day — your daily checklist',
    version: 'v1.8.0 (preview branch)',
    date: 'Aug 10, 2026',
    intro:
      'New: a daily checklist of the things your role is responsible for. It shows on the dashboard (short list) and on a new "My Day" page in the left menu (the full version, with holds, balances and shift notes). The Flo box at the top of the dashboard now writes a real briefing from it instead of the made-up example text. Only Fernando, Aaron and Eli have this. Ticking things is safe — nothing is sent anywhere and you can untick.',
    items: [
      {
        id: 'md-dash-list', area: 'Dashboard', device: 'desktop',
        what: 'The "My day — duties" box on the dashboard lists real duties, not the old example ones',
        how: 'Open the dashboard. The My Day box should list your actual duties (studio check-ins, timecards, and so on). If you still see "Morning briefing reviewed" or "Sign vendor invoices", that is the OLD placeholder text — report it.',
      },
      {
        id: 'md-tick', area: 'Dashboard', device: 'desktop',
        what: 'Ticking a duty sticks after a refresh',
        how: 'Click a duty so it goes green and crosses out. Refresh the page. It should still be ticked. Click it again to untick, refresh again, and it should stay unticked.',
      },
      {
        id: 'md-count', area: 'Dashboard', device: 'desktop',
        what: 'The little count next to "My day — duties" matches what you ticked',
        how: 'Note the count (like "2 of 8"). Tick one more duty. The first number should go up by one straight away.',
      },
      {
        id: 'md-number', area: 'Dashboard', device: 'desktop',
        what: 'Duties that ask for a number show a small box once ticked, and it saves',
        how: 'Tick "ADP runner timecards" (Fernando) or "Approve Ramp transactions" (Aaron). A small number box appears. Type a number, click elsewhere, then refresh. The number should still be there.',
      },
      {
        id: 'md-page', area: 'My Day page', device: 'desktop',
        what: 'The "My Day" item in the left menu opens the full page',
        how: 'Click "My Day" in the left menu, just under Dashboard. You should get a page headed My Day with your duties on the left and holds, notes and other boxes on the right.',
      },
      {
        id: 'md-sync', area: 'My Day page', device: 'desktop',
        what: 'Ticking on one screen shows on the other without refreshing',
        how: 'Open the dashboard in one browser tab and My Day in another. Tick a duty on the My Day page, then look at the dashboard tab WITHOUT refreshing it. It should tick itself within a few seconds.',
      },
      {
        id: 'md-weekly', area: 'My Day page', device: 'desktop',
        what: 'Weekly duties only appear on their own day',
        how: 'Fernando: Valley checks should ONLY appear on Tuesdays and Fridays, Office stock ONLY on Wednesdays. On any other day they should not be in the list at all. Report if they show up on the wrong day.',
      },
      {
        id: 'md-notes', area: 'My Day page', device: 'desktop',
        what: 'Shift notes save on their own',
        how: 'Type something into Session notes on the My Day page. Wait about two seconds, then refresh. Your text should still be there. You should not have to press save.',
      },
      {
        id: 'md-billing-peek', area: 'My Day page', device: 'desktop',
        what: 'Fernando sees a read-only billing summary; Aaron does not',
        how: 'On My Day as Fernando (or use the Manager/Billing switch if you are Eli), there should be a "Billing — this period" box with four numbers and no buttons. Switch to Billing — that box should be replaced by a Balances list. Report if the numbers look obviously wrong.',
      },
      {
        id: 'md-flo', area: 'Dashboard', device: 'desktop',
        what: 'The Flo briefing describes real things, not the old sample sentences',
        how: 'Read the Flo box at the top of the dashboard. It should mention real counts. If it still says "Aaron missed the AR follow-up queue again" or mentions Kestrel and Harbor, that is the OLD example text — report it.',
      },
      {
        id: 'md-grid', area: 'Dashboard', device: 'desktop',
        what: 'The 14-day staff grid is not a wall of red',
        how: 'Eli only. Look at the "Staff — 14 days" grid. Because this is brand new, most squares should be blank or green — NOT a block of red. A wall of red means it is counting days before My Day existed. Report it.',
      },
      {
        id: 'md-wo-times', area: 'Work orders', device: 'desktop',
        what: 'A work order will not complete while a time is blank',
        how: 'Open any work order. Clear the To time on a studio time row. Click Complete WO. It should refuse, show a red message naming the row, and tint that row. Put the time back and Complete should work normally.',
      },
      {
        id: 'md-wo-runner', area: 'Runner', device: 'phone',
        what: 'The runner is warned about blank times but can still save',
        how: 'On your phone, open a work order from the runner hub. Clear a From or To time. A red message should appear above the buttons naming the row. Save should STILL work — report it if Save is blocked.',
      },
      {
        id: 'md-wo-totals', area: 'Work orders', device: 'desktop',
        what: 'Work order totals are unchanged',
        how: 'IMPORTANT — this is the regression check. Open a work order that has an engineer and a rental. Check Studio Total, Engineer Total, Rentals, Grand Total and Balance Due are the same figures you would expect. The code behind these moved; the numbers should not have.',
      },
      {
        id: 'md-themes', area: 'My Day page', device: 'desktop',
        what: 'The My Day page looks right in both light and dark mode',
        how: 'On the My Day page, switch theme with the sun/moon at the bottom of the left menu. Check nothing is unreadable, invisible, or a strange colour in either mode.',
      },
    ],
  },
  {
    id: 'soft-rail-dash-2026-08-10',
    title: 'New look — side menu, dashboard, softer style',
    version: 'v1.7.0 (preview branch)',
    date: 'Aug 10, 2026',
    intro:
      'Big visual update: the menu moved from the top to the LEFT side, the dashboard is rebuilt, and the whole app has a softer, flatter look. How things WORK has not changed — if something stops saving or a number is wrong, shout. The "My Day" checklist and the Flo briefing on the dashboard are PREVIEW content — the items in them are not real yet. Do every item in light AND dark mode (toggle is at the bottom of the left menu now).',
    items: [
      {
        id: 'rail-links', area: 'Menu', device: 'desktop',
        what: 'Every item in the left menu opens a page (some say "Coming soon" — that is expected for Daily Ops, Punches, Hiring, Training)',
        how: 'Click every item in the left menu top to bottom. Report any that error, or land somewhere that looks broken rather than a page or a "Coming soon" card.',
      },
      {
        id: 'rail-mobile', area: 'Menu', device: 'phone',
        what: 'On a phone there is a top bar with a ≡ button that slides the menu in from the left',
        how: 'Open the app on your phone. Tap ≡ top right. The menu should slide in; tapping a link should close it and go there. Report if the menu will not open or will not close.',
      },
      {
        id: 'dash-pipeline', area: 'Dashboard', device: 'desktop',
        what: 'The big PIPELINE number matches how many leads need action in the CRM, and clicking it opens the CRM',
        how: 'Note the Pipeline number on the dashboard, then open CRM → Needs Action and compare the count. Click the Pipeline block — it should land you in the CRM.',
      },
      {
        id: 'dash-inqbar', area: 'Dashboard', device: 'desktop',
        what: 'A new web inquiry makes a red pulsing "NEW INQUIRY" bar appear in the Pipeline block without refreshing',
        how: 'Have someone submit the public inquiry form while you watch the dashboard. The red bar should appear on its own. Open the lead in the CRM; the bar should clear once the lead is moved off uncontacted.',
      },
      {
        id: 'dash-studios', area: 'Dashboard', device: 'desktop',
        what: 'The four studio cards (PRS/ARS/ERS/TRK) show the right session counts for today',
        how: 'Compare each card’s number against the calendar for today. Flip the little ‹ › day arrows in Today’s Sessions — the room grid changes day; the studio cards follow the same viewed day.',
      },
      {
        id: 'dash-tasks-personal', area: 'Dashboard', device: 'desktop',
        what: 'My Tasks shows only YOUR tasks; adding a task assigned to someone else makes it appear on THEIR dashboard, not yours',
        how: 'Log in as yourself and read the My Tasks list — everything should be assigned to you. Add a task assigned to a teammate, then check with them (or log in as them) that it shows on their dashboard.',
      },
      {
        id: 'dash-rooms', area: 'Dashboard', device: 'desktop',
        what: 'Booked room cards open the Work Order; empty rooms start a new booking; the PRS · Nadine’s card does nothing',
        how: 'Click a booked room card (should open the WO), an empty one (should open the calendar’s new-booking flow for that room and day), and Nadine’s (should do nothing — it is display-only for now).',
      },
      {
        id: 'soft-wo', area: 'Work Order', device: 'desktop',
        what: 'The WO popup looks softer (no sunken/embossed fields) and an empty rentals or payments row shows obvious separate boxes to fill in',
        how: 'Open any WO. Add a rentals row and a payment row without typing — each should show clearly separated field chips (Qty / Item / Supplier… and type / amount / memo). Report any field you cannot tell is a field.',
      },
      {
        id: 'soft-crm', area: 'CRM', device: 'desktop',
        what: 'A lead profile fits on one screen — status, contact, session, notes, Activity, Tags and Delete all visible without scrolling',
        how: 'Open a normal lead (not one with a novel in the notes). Everything from the status pill to the Delete button should be in view. Shrink the window narrower — the session fields should stack instead of clipping.',
      },
      {
        id: 'cal-no-slab', area: 'Calendar', device: 'desktop',
        what: 'The calendar ends right after the TRACK rows — no big black empty area beneath',
        how: 'Open the calendar and scroll the grid to the bottom. The page should end at the last studio row. Report any large dead space below it.',
      },
    ],
  },
  {
    id: 'carved-cal-wo-2026-08-06',
    title: 'New look — calendar and work orders',
    version: 'v1.6.0 (preview branch)',
    date: 'Aug 6, 2026',
    intro:
      'The calendar and the work order have both been rebuilt to match the new look. Nothing about how they WORK has changed — so if something stops saving, or a number comes out wrong, that is a real bug and worth shouting about. Admin, the WO list and the runner still look the old way; that is expected. Please do every item TWICE — once in light mode and once in dark (sun/moon icon, top right).',
    items: [
      {
        id: 'cal-card-full', area: 'Calendar', device: 'desktop',
        what: 'A normal session card shows the artist, the client, the times, and a bottom strip with the invoice number and staff initials',
        how: 'Open the calendar on a day with a booked session. Read the card top to bottom. Report anything cut off mid-word, or any field you expected and cannot see.',
      },
      {
        id: 'cal-cod-bar', area: 'Calendar', device: 'desktop',
        what: 'COD sessions have a red bar across the bottom of the card; billing sessions have nothing',
        how: 'Find a COD session and a billing session. The COD one should have a red strip at the very bottom naming the payment method. The billing one should have no payment marking at all. Report a red bar on a billing session immediately.',
      },
      {
        id: 'cal-block-no-cod', area: 'Calendar', device: 'desktop',
        what: 'Tech work, tour and open-hours blocks have no red bar',
        how: 'Find a Tech Work, Tour or Open Hours block on the calendar. It must have no red strip and no payment text. A red bar there would mean money to collect that does not exist.',
      },
      {
        id: 'cal-status-colours', area: 'Calendar', device: 'desktop',
        what: 'Each status is its own colour',
        how: 'Check one of each you can find: Confirmed = green, Tentative = amber, Cancelled = red, Tour = light blue, Tech Work = light purple, Open Hours = grey. Report any two that look the same, and especially anything green that is not confirmed.',
      },
      {
        id: 'dash-matches-cal', area: 'Dashboard', device: 'desktop',
        what: 'The room cards on the dashboard look the same as the calendar cards',
        how: 'Open the dashboard, note a booked room card, then open the calendar and find the same session. Apart from the room name at the top of the dashboard card, they should be identical — same colour, same layout, same strip at the bottom.',
      },
      {
        id: 'cal-two-sessions', area: 'Calendar', device: 'desktop',
        what: 'Two sessions in one room on one day both stay readable and the row does not get taller',
        how: 'Find (or make) a day where one room has two sessions. Both cards should share the normal row height, both should still show the name and times, and the row should be the same height as every other row. Report a row that has grown taller than its neighbours.',
      },
      {
        id: 'cal-pinch-zoom', area: 'Calendar', device: 'desktop',
        what: 'Pinching on the trackpad spreads the days apart and squeezes them together',
        how: 'On the calendar, pinch out and in on the trackpad. Days should get wider and narrower smoothly. The leftmost day should stay put rather than the grid sliding sideways. Report drifting.',
      },
      {
        id: 'cal-month-rail', area: 'Calendar', device: 'desktop',
        what: 'The month name stays stuck to the left edge while you scroll through that month',
        how: 'Scroll the calendar sideways across a month boundary. The month name in the thin band at the top should stay pinned at the left, then get pushed off by the next month. Report it scrolling away immediately.',
      },
      {
        id: 'wo-open-save', area: 'Work order', device: 'desktop',
        what: 'A work order opens, edits and saves normally',
        how: 'Open a work order from the calendar. Change something small — a note, a rate. Press Close & Save. Re-open it and confirm the change stuck. This is the most important item on the list.',
      },
      {
        id: 'wo-studio-table', area: 'Work order', device: 'desktop',
        what: 'The studio time table lines up and nothing is cut off',
        how: 'Look at the Studio Time table. Every column heading should sit directly above its values. Times should read in full ("10:00 AM", not "10:00 A"). Staff names should not be chopped. Report any column where the heading and the values do not line up.',
      },
      {
        id: 'wo-table-typing', area: 'Work order', device: 'desktop',
        what: 'Typing in a table cell works and the cell highlights while you are in it',
        how: 'Click into a rate or a time in the Studio Time table. The cell should shade slightly while hovered and a shade more while you are typing in it. At rest it should be plain text with no box around it. Report any resting cell that has a box or bubble.',
      },
      {
        id: 'wo-meta-row', area: 'Work order', device: 'desktop',
        what: 'Invoice #, PO # and Food sit on one line and all work',
        how: 'Near the top left, find the row with Inv #, PO # and Food. Type in each. Switch Food to Yes — a dollar box should appear beside it. Type a number, switch back to No, then to Yes again. The number should still be there.',
      },
      {
        id: 'wo-status-colour', area: 'Work order', device: 'desktop',
        what: 'The status buttons sit in one rounded housing and the selected one fills with its colour',
        how: 'At the top of the work order, click through Confirmed, Tentative and Cancelled. They should all sit inside a single rounded strip, and the selected one should press IN and fill with its own colour (green, amber, red). Report separate floating buttons.',
      },
      {
        id: 'wo-buttons', area: 'Work order', device: 'desktop',
        what: 'Close & Save is at the top right; Export PDF, Print and Delete are at the bottom',
        how: 'Look at the top right of the work order — it should have Cancel and a large white Close & Save. Scroll to the bottom — Export PDF, Print and Delete should be there. Report either one appearing in both places.',
      },
      {
        id: 'wo-print', area: 'Work order', device: 'desktop',
        what: 'Printing a work order produces a plain document, not a screenshot of the app',
        how: 'Open a work order and press Export PDF. In the print preview: the page should not be blank, there should be no coloured pills or shadows, and Open/Completed should not appear anywhere. Report a blank preview immediately.',
      },
      {
        id: 'wo-block-buttons', area: 'Work order', device: 'desktop',
        what: 'Tech work, tour and open-hours blocks have no Complete WO and no Export PDF',
        how: 'Open a Tech Work, Tour or Open Hours block from the calendar. The footer should have no Complete WO button and no Export PDF — there is no work order to complete or print.',
      },
      {
        id: 'theme-default-dark', area: 'Whole app', device: 'desktop',
        what: 'A device that has never been used opens in dark mode',
        how: 'Open the app in a private/incognito window. It should be dark. Then in your normal window, if you had picked light before, it should still be light — your choice is not overridden.',
      },
      {
        id: 'splash-light', area: 'Login', device: 'desktop',
        what: 'The welcome screen after login matches the app, in both themes',
        how: 'Switch to light mode, sign out, sign back in. The full-screen welcome should be the same warm paper colour as the app. Report any blue or pink tint — that is the old design showing through.',
      },
      {
        id: 'inquiry-email', area: 'Inquiry', device: 'desktop',
        what: 'A new web inquiry emails info@paramountrecording.com',
        how: 'Open the public inquiry form and submit a test with your own name. Within a minute an email titled "New inquiry — [name]" should arrive at info@. Check spam if not. Then confirm the same lead is in the CRM under Needs Action — BOTH must happen.',
      },
      {
        id: 'inquiry-reply', area: 'Inquiry', device: 'desktop',
        what: 'Replying to that email goes to the customer, not to ourselves',
        how: 'Open the inquiry email and press Reply. The To field should be the address the person typed into the form, not info@paramountrecording.com.',
      },
      {
        id: 'runner-signout', area: 'Runner', device: 'phone',
        what: 'You can sign out of the runner app',
        how: 'Open the Runner app on a phone. On the studio-picker screen, scroll to the bottom — there should be a Sign out button under the four studios. Press it. You should land on the login screen.',
      },
      {
        id: 'light-mode-wo', area: 'Work order', device: 'desktop',
        what: 'In light mode, no field is a white box with a border',
        how: 'Switch to light mode (sun icon, top right) and open a work order. Every field should look pressed INTO the page, the same shape as in dark mode. Report any field that looks like a plain white box with a grey outline.',
      },
    ],
  },
  {
    id: 'carved-redesign-2026-07-30',
    title: 'New look — dashboard, daily ops, login',
    version: 'v1.6.0 (preview branch)',
    date: 'Jul 30, 2026',
    intro:
      'The app has a new look: warm paper instead of dark blue-grey, and everything is either pressed INTO the page (things that hold information) or raised OUT of it (things you press). Nothing about how the app WORKS has changed — so if a button stops doing its job, that is a real bug and worth reporting loudly. Only the dashboard, the daily-ops pop-ups, the top bar and the login screen have been done so far; CRM, the calendar, admin and the runner still look the old way. That is expected, not a fault. Please do every item TWICE — once in light mode and once in dark (sun/moon icon, top right).',
    items: [
      {
        id: 'carved-no-blue-frame', area: 'Dashboard', device: 'desktop',
        what: 'The page background matches the panels, with no leftover blue edge',
        how: 'Open the dashboard. Look at the very edges of the screen and down the right-hand side while you scroll. The background should be one continuous colour. Report any blue or grey strip, especially a thin vertical one.',
      },
      {
        id: 'carved-press', area: 'Dashboard', device: 'desktop',
        what: 'Buttons visibly sink when you hold them down',
        how: 'Press and HOLD the "+ new lead" button without letting go. It should look like it sinks into the page, and pop back out when you release. Try the same on "+ add task".',
      },
      {
        id: 'carved-room-cards', area: 'Dashboard', device: 'desktop',
        what: 'Booked rooms are coloured, empty rooms are not, and each card names the right room',
        how: 'Look at the room grid. Rooms with a session should be filled green (or purple if the session is only tentative); empty rooms should be plain and dim. Check that the room name on each coloured card matches the session you expect in that room.',
      },
      {
        id: 'carved-card-text-whole', area: 'Dashboard', device: 'desktop',
        what: 'No text is cut off on a booked room card',
        how: 'Find the busiest room card — one showing artist, client, times and 1ST/2ND initials. Check the bottom of every line of text is fully visible. Letters that hang below the line (g, y, p) must not look sliced off.',
      },
      {
        id: 'carved-nav-active', area: 'Top bar', device: 'desktop',
        what: 'The page you are on is marked in the top bar',
        how: 'Look at the top bar. The current page should sit inside a filled oval pill. Click through to CRM and back and check the pill moves with you.',
      },
      {
        id: 'carved-ops-session-card', area: 'Daily ops', device: 'desktop',
        what: 'Session blocks in the daily-ops pop-up look like the dashboard room cards',
        how: 'On the dashboard click a studio name at the top (Paramount, Encore, Ameraycan or Track) to open the daily-ops pop-up. A session in there should be a filled green block with the room name, the artist in the big heavy font, and the times underneath — the same style as the dashboard room cards.',
      },
      {
        id: 'carved-ops-signoff', area: 'Daily ops', device: 'desktop',
        what: 'RUNNER / ADMIN sign-off buttons look raised when unsigned and pressed-in when signed',
        how: 'In the same pop-up, look at the RUNNER and ADMIN buttons beside each checklist row. An unsigned one should look raised with an empty circle. A signed one should look pushed into the page and filled in. Find one of each and compare.',
      },
      {
        id: 'carved-ops-opens', area: 'Daily ops', device: 'desktop',
        what: 'Clicking a checklist row still opens it',
        how: 'Click the "Opening Checklist" row in the daily-ops pop-up. The checklist detail should open as before, with its items readable. Close it with the arrow at the top left.',
      },
      {
        id: 'carved-modals-work', area: 'Dashboard', device: 'desktop',
        what: 'Adding a task still works end to end',
        how: 'Click "+ add task", type a short task, assign it to yourself and save. It must appear in the Tasks list. Then open it and delete it. This is checking the pop-ups still FUNCTION, not how they look.',
      },
      {
        id: 'carved-flag-modal', area: 'Dashboard', device: 'desktop',
        what: 'Adding a flag still works end to end',
        how: 'Click "+ add flag", pick a studio and a category, type a short note and save. It should appear in the Flags panel. Open it and delete it afterwards.',
      },
      {
        id: 'carved-login', area: 'Login', device: 'desktop',
        what: 'The login screen matches the new look and still signs you in',
        how: 'Sign out. The login screen should be warm paper with the PRSFLO wordmark in a heavy black font, all one colour (no green or blue). Sign back in with your email and password.',
      },
      {
        id: 'carved-login-error', area: 'Login', device: 'desktop',
        what: 'A wrong password shows a red badge, not plain red writing',
        how: 'Sign out and deliberately enter the wrong password. The message should appear as a small filled red badge. Then sign in properly.',
      },
      {
        id: 'carved-dark-not-glaring', area: 'Whole app', device: 'desktop',
        what: 'Dark mode has no big bright white areas',
        how: 'Switch to dark mode (moon icon, top right) and look over the dashboard and the daily-ops pop-up. Large areas should be dark. Only small things — buttons, the count bubble, the current-page pill — may be bright cream. Report any large pale slab.',
      },
      {
        id: 'carved-mobile', area: 'Whole app', device: 'phone',
        what: 'The dashboard is still usable on a phone',
        how: 'Open the dashboard on your phone. Scroll the whole way down. Nothing should be cut off at the sides, and you should not be able to scroll sideways. Open the menu (≡) and check the links work.',
      },
      {
        id: 'carved-old-pages-ok', area: 'Whole app', device: 'desktop',
        what: 'The not-yet-updated pages still work normally',
        how: 'Visit CRM, Calendar, Admin and WO Hub. They will still look the OLD way — that is expected. You are only checking they still load and work. Report anything broken or unreadable, not the fact that they look different.',
      },
    ],
  },
  {
    id: 'auth-runner-wo-2026-07-30',
    title: 'Email login + runner work order fixes',
    version: 'v1.5.0 – v1.5.1',
    date: 'Jul 30, 2026',
    intro:
      'Two things: PIN login is gone and everyone signs in with email and password now, and the runner could not open work orders on sessions that ran more than one day. The runner items need a PHONE. Before you start, ask for a multi-day session (or one that uses two rooms in a day) to test against — a normal one-day session always worked and will not prove anything.',
    items: [
      {
        id: 'auth-no-pin-pad', area: 'Login', device: 'desktop',
        what: 'The login screen opens on email and password, with no number pad',
        how: 'Sign out. The login screen should show email and password boxes straight away. There should be no number pad and no "use PIN instead" link anywhere on it.',
      },
      {
        id: 'auth-email-login', area: 'Login', device: 'desktop',
        what: 'You can sign in with your own email and password',
        how: 'Enter your email address and your password, and sign in. You should land on the dashboard.',
      },
      {
        id: 'auth-wrong-password', area: 'Login', device: 'desktop',
        what: 'A wrong password is refused clearly',
        how: 'Sign out, then deliberately type the wrong password. It should say "Invalid email or password" and stay on the login screen. Then sign back in properly.',
      },
      {
        id: 'auth-change-password', area: 'Login', device: 'desktop',
        what: 'You can change your own password while signed in',
        how: 'While signed in, type prsflow.paramountrecording.com/reset-password into the address bar. Enter a new password twice and submit. You should land on the dashboard. Sign out and back in with the NEW password to confirm it took.',
      },
      {
        id: 'auth-runner-lands-right', area: 'Login', device: 'phone',
        what: 'A runner account lands on the runner hub, not the dashboard',
        how: 'On a phone, sign in with the runner account. It should go straight to the runner studio-select screen, not the office dashboard.',
      },
      {
        id: 'runner-wo-multiday-opens', area: 'Runner WO', device: 'phone',
        what: 'A multi-day session opens its work order from any day',
        how: 'On the phone, open the runner hub for the studio holding a multi-day session. Tap the session. The work order should open. THIS IS THE MAIN ONE — if it says "Work order not yet created — contact office", mark it Broken and write down the studio and date.',
      },
      {
        id: 'runner-wo-two-rooms', area: 'Runner WO', device: 'phone',
        what: 'A session using two rooms in one day opens from either room',
        how: 'Find a day where one booking uses two different rooms. Tap the card for each room in turn. Both should open a work order. If only one works, note which room failed.',
      },
      {
        id: 'runner-wo-right-order', area: 'Runner WO', device: 'phone',
        what: 'The work order that opens is the correct one',
        how: 'After it opens, check the client name, artist and date at the top match the session you tapped. Opening the wrong work order would be worse than opening none.',
      },
      {
        id: 'wo-mobile-nav-clear', area: 'WO on phone', device: 'phone',
        what: 'The top menu no longer covers the work order',
        how: 'On a phone, open a session from the calendar so the work order fills the screen. The PRSFlo menu bar should sit ABOVE it, not across the middle of it. Scroll down — the menu should never overlap the content.',
      },
      {
        id: 'wo-mobile-buttons-reachable', area: 'WO on phone', device: 'phone',
        what: 'Cancel and Close & Save are both fully visible at the bottom',
        how: 'Same screen. Look at the very bottom — both buttons should be completely on-screen and tappable, not cut off by the edge of the phone.',
      },
      {
        id: 'wo-mobile-no-red-line', area: 'WO on phone', device: 'phone',
        what: 'There is no red line under the work order heading',
        how: 'Open a work order for an AMERAYCAN session on a phone. Under the "Work Order · WO-xxxx" heading there should be a thin grey line, not a red one. Check a Paramount session too — both should look the same.',
      },
      {
        id: 'wo-desktop-unchanged', area: 'WO on desktop', device: 'desktop',
        what: 'The work order on a computer looks and behaves exactly as before',
        how: 'Open any work order on the computer. It should be unchanged — same size, same position, same header. This is a check that the phone fixes did not leak onto desktop.',
      },
    ],
  },
  {
    id: 'dev-tooling-2026-07',
    title: 'DEV tab + Testing tools',
    version: 'v1.4.0 – v1.4.3',
    date: 'Jul 29, 2026',
    intro:
      'The testing tools themselves, plus the DEV tab. Slightly odd to test the checklist with the checklist — that is fine, and if the tool is broken you will find out immediately. All desktop. If the floating panel misbehaves badly, mark the item Broken from the Testing page instead of the panel.',
    items: [
      {
        id: 'dev-nav', area: 'DEV tab', device: 'desktop',
        what: 'The nav item says DEV and opens with a sidebar',
        how: 'Look at the top menu — the old "Feedback" item should read DEV. Open it. There should be a list down the left: Feedback, Testing, and (on Eli\'s account only) Errors.',
      },
      {
        id: 'dev-feedback-unchanged', area: 'DEV tab', device: 'desktop',
        what: 'The feedback board still works exactly as before',
        how: 'DEV → Feedback. Submit a test entry of each type (bug, suggestion, question). It should appear in the list below immediately.',
      },
      {
        id: 'dev-errors-eli-only', area: 'DEV tab', device: 'desktop',
        what: 'Errors is visible only on Eli\'s account',
        how: 'On Eli\'s account, DEV should show an Errors section. Sign in as any other staff member — Errors should not be in the sidebar at all. Also check Admin no longer has an Errors tab.',
      },
      {
        id: 'dev-errors-copy', area: 'DEV tab', device: 'desktop',
        what: 'Errors can be copied out as text',
        how: 'DEV → Errors → click "Copy for Claude" in the header, then paste into any text box. You should get timestamps, messages, page URLs and stack traces as plain text.',
      },
      {
        id: 'test-pin', area: 'Testing', device: 'desktop',
        what: 'The Testing section is PIN-gated',
        how: 'DEV → Testing. It should ask for a PIN. Type a wrong one — it should clear and say incorrect. Type 4321 — it should open.',
      },
      {
        id: 'test-batch-cards', area: 'Testing', device: 'desktop',
        what: 'Batches show as cards with progress',
        how: 'You should see a card per batch, each with a title, a check count, and a status such as "Not started" or "12/38 tested". Not one long list of items.',
      },
      {
        id: 'test-panel-opens', area: 'Testing', device: 'desktop',
        what: 'Starting a batch opens the floating panel',
        how: 'Click "Start testing" on a batch. A small window should appear in the bottom-right showing one item at a time.',
      },
      {
        id: 'test-panel-drag', area: 'Testing', device: 'desktop',
        what: 'The panel can be dragged and stays where you put it',
        how: 'Drag the panel by the ⠿ handle at its top to a different corner. Navigate to CRM. It should still be there, in the position you left it. Try dragging it off the edge of the screen — it should stop at the edge, not disappear.',
      },
      {
        id: 'test-panel-minimise', area: 'Testing', device: 'desktop',
        what: 'The panel minimises out of the way',
        how: 'Click the ▾ on the panel. It should shrink to a small bar. Click ▴ to bring it back.',
      },
      {
        id: 'test-panel-follows', area: 'Testing', device: 'desktop',
        what: 'The panel follows you around the office app',
        how: 'With the panel open, visit Dashboard, CRM, Calendar and Admin. It should stay visible on all of them. It should NOT appear on the runner pages, and not on the login screen if you sign out.',
      },
      {
        id: 'test-next-blocked', area: 'Testing', device: 'desktop',
        what: 'Next is blocked until you pick Works or Broken',
        how: 'On a fresh item, try clicking "Next →" without picking anything. It should be greyed out and do nothing, with a line telling you to pick one. Pick Works — Next should light up.',
      },
      {
        id: 'test-prev-works', area: 'Testing', device: 'desktop',
        what: 'You can go back and change an answer',
        how: 'Click "← Prev" to return to an item you already answered. Change it from Works to Broken. Go forward and back again — the change should have stuck.',
      },
      {
        id: 'test-note-no-default', area: 'Testing', device: 'desktop',
        what: 'Typing a note does not secretly mark the item',
        how: 'On an unanswered item, type something in the notes box but do NOT click Works or Broken. Click Prev then Next to come back. The item should still be unanswered — not marked Broken.',
      },
      {
        id: 'test-counters', area: 'Testing', device: 'desktop',
        what: 'The two counters mean what they say',
        how: 'Look at the panel header: "Item N of 38" should change every time you press Prev/Next. "N done" should only change when you record a verdict.',
      },
      {
        id: 'test-resume', area: 'Testing', device: 'desktop',
        what: 'Reopening a part-finished batch resumes where you left off',
        how: 'Answer the first few items, close the panel with ×, then click "Continue" on that batch card. It should open on the first UNANSWERED item — not back at item 1.',
      },
      {
        id: 'test-review-copy', area: 'Testing', device: 'desktop',
        what: 'Failures can be copied out for a fix',
        how: 'Mark something Broken with a note. Go to the batch card → "Review results". Failures should be listed first, with your note. Click "Copy failures + notes" and paste it somewhere to check it came through.',
      },
      {
        id: 'test-live-update', area: 'Testing', device: 'desktop',
        what: 'Results appear live on another screen',
        how: 'If two people can look at once: have one record a verdict in the panel while the other watches the batch card on another computer. The progress should move without a refresh.',
      },
      {
        id: 'runner-save-offline', area: 'Runner safety', device: 'phone',
        what: 'A failed save on the runner tells you instead of pretending',
        how: 'On the phone, open a runner work order. Turn on Airplane Mode. Change a time and tap Save. You should get a red message saying NOT saved, and you should STAY on the work order — not be returned to the studio screen. Turn Airplane Mode off and save again.',
      },
      {
        id: 'sop-version-history', area: 'SOP', device: 'desktop',
        what: 'Version history shows dev notes on a click',
        how: 'Open the SOP tab → Version History. Open the newest version. At the bottom there should be a small "Dev notes — under the hood" line. Click it — it should expand without the card cutting the text off at the bottom.',
      },
    ],
  },
  {
    id: 'wo-runner-2026-07',
    title: 'Work Order + Runner App',
    version: 'v1.1.0 – v1.3.2',
    date: 'Jul 29, 2026',
    intro:
      'Everything shipped across the CRM, the Work Order and the Runner app over the last two days. Keep this checklist open on a computer. Items marked PHONE are done on your phone — do the step there, then mark it here. Items marked DESKTOP are done on the computer, in this browser. Work top to bottom: the sections build on each other, so an early failure can explain a later one. If something fails, write what you actually saw in the note, not just that it broke.',
    items: [
      // ── Runner access ──
      {
        id: 'runner-pin',
        area: 'Runner access',
        what: 'The shared runner PIN logs in and lands on studio select',
        how: 'Open the app in a private/incognito window so you are not signed in as yourself. Enter PIN 6245. You should land on the runner studio-select screen, NOT the dashboard.',
      },
      {
        id: 'runner-locked-out',
        area: 'Runner access',
        what: 'A runner cannot get into the office side of the app',
        how: 'Still signed in as the runner, type /crm on the end of the web address and press go. You should be sent straight back to the runner screens, and there should be no menu across the top.',
      },
      {
        id: 'own-login-still-works',
        area: 'Runner access',
        what: 'Normal staff login is unaffected',
        how: 'In your normal browser window, sign in with your own PIN. You should land on the dashboard and see the welcome screen as usual.',
      },

      // ── Runner work order ──
      {
        id: 'runner-wo-open',
        area: 'Runner work order',
        what: 'A session opens from the runner hub',
        how: 'Pick a studio, then tap today\'s session card. The Work Order should open. Check the card showed the STUDIO NAME as the big heading, with the artist underneath.',
      },
      {
        id: 'runner-today-toggle',
        area: 'Runner work order',
        what: 'A multi-day work order opens on today only',
        how: 'Open a work order that covers more than one day. The Studio Time table should show only today, with a button top-right reading "Today only". Tap it — it should switch to "All N days" and show every day. Tap again to go back.',
      },
      {
        id: 'runner-frozen-columns',
        area: 'Runner work order',
        what: 'Date and Studio stay visible when scrolling sideways',
        how: 'In the Studio Time table, drag the table to the left to see the far columns. The Date and Studio columns should stay put on the left. Nothing should show through or overlap them.',
      },
      {
        id: 'runner-readable',
        area: 'Runner work order',
        what: 'The table is readable at arm\'s length',
        how: 'Hold the phone normally and read a row without squinting or zooming. Numbers should be bright, not grey. Say in the note if anything is still too small.',
      },
      {
        id: 'runner-notes-sheet',
        area: 'Runner work order',
        what: 'Session notes open in front of the keyboard',
        how: 'Tap the Notes button on any row. The notes screen should fill the phone, with the title and a Save button visible at the top while the keyboard is up. Type something, tap Save, reopen it and confirm the text is there.',
      },
      {
        id: 'runner-staff-change',
        area: 'Runner work order',
        what: 'The engineer or assistant can be changed',
        how: 'Tap the initials on a staff line, then tap Change. You should see a list of staff names as tappable buttons. Tap one, then Save. The initials on the row should update.',
      },
      {
        id: 'runner-staff-typed',
        area: 'Runner work order',
        what: 'A name that isn\'t in the list can be typed',
        how: 'Open Change again and type a name that isn\'t on the list, e.g. Test Person. Save. The row should show its initials. There should be NO grey bubble floating in the middle of the screen while you type.',
      },
      {
        id: 'runner-staff-single-day',
        area: 'Runner work order',
        what: 'Changing staff affects only that day',
        how: 'On a multi-day work order, change the engineer on ONE day. Tap "All days" and check the other days kept their original engineer. There should be no option to change all days from the runner.',
      },
      {
        id: 'runner-no-duplicates',
        area: 'Runner work order',
        what: 'No duplicated rows after changing staff',
        how: 'After changing an engineer, look at each date. Each day should show its session row and at most one line per staff member. Report it if you see the same person listed twice on one date.',
      },
      {
        id: 'runner-asst-no-rate',
        area: 'Runner work order',
        what: 'Assistants show no rate or charge',
        how: 'Find a row where the staff line shows 2ND (orange). The Rate and Total cells on that staff line should be empty — not a dash, not a zero.',
      },
      {
        id: 'runner-save-works',
        area: 'Runner work order',
        what: 'Saving works and returns to the hub',
        how: 'Change a start or end time, tap Save. You should be returned to the studio screen. Reopen the work order and confirm the time stuck.',
      },
      {
        id: 'runner-save-fails-loudly',
        area: 'Runner work order',
        what: 'A failed save tells you instead of pretending',
        how: 'Turn on Airplane Mode. Change a time and tap Save. You should get a red message saying it was NOT saved, and you should STAY on the work order — not be sent back to the studio screen. Turn Airplane Mode off and save again.',
      },

      // ── Admin work order ──
      {
        id: 'admin-batch-open',
        area: 'Admin work order',
        what: 'Batch Edit opens on a multi-day work order',
        how: 'On a computer, open a work order covering several days from the calendar. In the Studio Time section header, click "Batch edit". A panel should open above the table.',
      },
      {
        id: 'admin-batch-room',
        area: 'Admin work order',
        what: 'Batch Edit changes one field across all days',
        how: 'In Batch Edit, tick ONLY Room and pick a different room. The button should read "Apply to N days". Click it. Every day should change room, and the times and rates should be untouched.',
      },
      {
        id: 'admin-batch-blank-safe',
        area: 'Admin work order',
        what: 'An unticked field is never written',
        how: 'Open Batch Edit and tick Start time but leave the time box empty. Apply. Your existing start times should NOT be wiped. Report it immediately if they are.',
      },
      {
        id: 'admin-batch-range',
        area: 'Admin work order',
        what: 'A date range limits the change',
        how: 'In Batch Edit, choose "Date range" and set From/To covering only two of the days. The count should drop to 2. Apply a room change and confirm only those two days changed.',
      },
      {
        id: 'admin-batch-cancel',
        area: 'Admin work order',
        what: 'Cancel undoes a batch change',
        how: 'Apply any batch change, then click Cancel at the bottom of the whole Work Order (not Save). Reopen the work order — the batch change should be gone.',
      },
      {
        id: 'admin-eng-follows-time',
        area: 'Admin work order',
        what: 'The engineer\'s time follows the session time',
        how: 'On a row with a staff line, change the session Start time. The staff line\'s start time should move with it.',
      },
      {
        id: 'admin-eng-independent',
        area: 'Admin work order',
        what: 'A deliberately different engineer time is kept',
        how: 'Set the staff line\'s start an hour EARLIER than the session. Now change the session start again. The staff line should keep your earlier time, not jump to match.',
      },

      // ── CRM ──
      {
        id: 'crm-registrations-tab',
        area: 'CRM',
        what: 'The Registrations tab lists completed registrations',
        how: 'Open CRM. There should be a REGISTRATIONS tab. It should list clients who have registered, newest first. Check an older one you know about appears.',
      },
      {
        id: 'crm-registrations-search',
        area: 'CRM',
        what: 'Search and paging work on registrations',
        how: 'Type part of a name, then an email, then a phone number — the list should filter each time. If there are more than 25, use Next at the bottom and confirm page 2 loads.',
      },
      {
        id: 'crm-copy-address',
        area: 'CRM',
        what: 'Copy Address copies a full mailing block',
        how: 'Open a registration record, click Copy Address, then paste into any text box. You should get the name, street, and "City, ST ZIP" on separate lines with no blank lines.',
      },
      {
        id: 'crm-needs-action-tabs',
        area: 'CRM',
        what: 'Needs Action has three tabs',
        how: 'On the CRM Needs Action view there should be Uncontacted, Hot and Warm only — no Incomplete tab. The count next to "Needs Action" should look lower than you remember; that is correct.',
      },
      {
        id: 'crm-lead-date-range',
        area: 'CRM',
        what: 'A lead can hold a date range',
        how: 'Create a lead and set Session Date plus the optional End Date a few days later. Save. The lead row should read as a range, e.g. "Aug 4–Aug 9".',
      },
      {
        id: 'crm-start-booking',
        area: 'CRM',
        what: 'Start Booking opens a Work Order from the lead',
        how: 'Open that lead and click Start Booking. A Work Order should open with the dates, times, rate and studio already filled in, covering the WHOLE range you set.',
      },
      {
        id: 'crm-booked-on-save',
        area: 'CRM',
        what: 'The lead only becomes Booked once the session is saved',
        how: 'From a lead, click Start Booking then close the Work Order WITHOUT saving. The lead should still be Hot or Warm. Do it again and Save — now it should read Booked.',
      },
      {
        id: 'crm-staffing-picker',
        area: 'CRM',
        what: 'Staffing on a lead carries into the Work Order',
        how: 'On a lead, set Staffing to Eng and pick a person. Click Start Booking. Every row of the Studio Time table should already show that person as 1ST.',
      },
      {
        id: 'crm-staffing-default',
        area: 'CRM',
        what: 'Sessions default to an assistant',
        how: 'Create a booking straight from the calendar (not from a lead). Its staff line should show 2ND, not 1ST.',
      },
      {
        id: 'crm-rename-propagates',
        area: 'CRM',
        what: 'Fixing a client\'s name updates it everywhere',
        how: 'Pick a client who has a booking AND a lead. Change the spelling of their name on their profile and save. You should get a message saying how many records updated. Check the calendar chip and the CRM lead list both show the new spelling.',
      },
      {
        id: 'crm-rename-keeps-artist',
        area: 'CRM',
        what: 'Renaming a client does not change the artist',
        how: 'After the rename above, check that booking\'s ARTIST is unchanged. Only the client name should have moved.',
      },
      {
        id: 'crm-label-company-only',
        area: 'CRM',
        what: 'A label can be created from a company name alone',
        how: 'CRM → Clients → New Client → Label/Billing. Type only a company name — no contact name, no email, no phone. Save should be available and should work.',
      },
      {
        id: 'crm-shared-asst-tasks',
        area: 'CRM',
        what: 'Assistant managers share tasks',
        how: 'Assign a task to "Asst Mgr". Have the OTHER assistant manager sign in on their own account — they should see it, and be able to comment and complete it.',
      },
      {
        id: 'crm-inquiry-flash',
        area: 'CRM',
        what: 'A new web enquiry flashes in the CRM list',
        how: 'Submit a test enquiry through the public enquiry form. It should pulse on the dashboard AND in the CRM lead list. Switch to light mode and confirm the pulse is blue, not green.',
      },

      // ── Dashboard ──
      {
        id: 'dash-studio-hero',
        area: 'Dashboard',
        what: 'Daily ops cards lead with the studio name',
        how: 'On the dashboard, open a studio from the top strip. The session cards should show the studio name as the big heading — and it should read "Studio X", not "Studio Studio X".',
      },
      {
        id: 'dash-reg-banner',
        area: 'Dashboard',
        what: 'The registration banner shows on every CRM tab',
        how: 'With a registration awaiting review, go to CRM. The banner should sit at the top no matter which tab you are on. Click it, confirm a profile, and you should land on that client in the Clients tab.',
      },
    ],
  },
]

export function getBatch(id: string): TestBatch | undefined {
  return TEST_BATCHES.find(b => b.id === id)
}
