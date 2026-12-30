import { NextResponse } from 'next/server'
import { CONTACT_LISTS } from '@/lib/contacts'
import { adminClient, appOrigin, laToday, loadContacts } from '@/lib/server/campaigns'
import { sendMail, esc } from '@/lib/sendMail'

// ───────────────────────────────────────────────────────────────────────────
// THE MONTHLY NUDGE REMINDER (v1.65.0, Eli 2026-12-28).
// "a regular, heres all the people that reached out that were first time or
// did not book and send them an email with discount code. once a month."
// Then, on how automatic: "maybe a reminder that goes to me to build and do
// because ill need to do a html." So this sends ONE email, to Eli, on the 1st,
// with the size of the Reached out last month list. It mails no client. He
// makes that month's email and sends it from Contacts → Campaigns, where the
// same reminder sits at the top until he sends or skips.
//
// Scheduled in vercel.json for 17:00 UTC on the 1st (9 AM Pacific in winter,
// 10 AM in summer). It checks the Los Angeles date itself, so an early or late
// run on another day does nothing.
// To: NUDGE_REMINDER_TO if set, else eli@paramountrecording.com.
// ───────────────────────────────────────────────────────────────────────────

export const maxDuration = 60

export async function GET(request: Request) {
  if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const today = laToday()
  if (today.slice(8, 10) !== '01') return NextResponse.json({ ok: true, skipped: 'not the 1st in Los Angeles' })

  const db = adminClient()
  let count: number
  let lastMonth: string
  try {
    const built = await loadContacts(db)
    // The same rule the page uses: the nudge list, plus anyone put on it by hand for good (v1.67.0).
    const onNudge = CONTACT_LISTS.find(l => l.key === 'nudge')
    count = built.contacts.filter(c => !!onNudge && onNudge.is(c) && !c.unsubscribed).length
    lastMonth = built.monthLabel
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'could not build the list' }, { status: 500 })
  }
  const thisMonth = new Date(today + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
  const link = `${appOrigin(new URL(request.url).origin)}/texting`
  const to = process.env.NUDGE_REMINDER_TO || 'eli@paramountrecording.com'

  const result = await sendMail({
    to,
    subject: `Time for the ${thisMonth} nudge: ${count} people`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#1b1a17;max-width:520px">
<p style="margin:0 0 14px"><b>${count} people reached out in ${esc(lastMonth)}</b> and are on the nudge list: first-timers, and anyone who did not book.</p>
<p style="margin:0 0 20px">Make this month's email, then upload it.</p>
<p style="margin:0"><a href="${esc(link)}" style="display:inline-block;background:#1b1a17;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:6px">Open Contacts</a></p></div>`,
    text: `${count} people reached out in ${lastMonth} and are on the nudge list: first-timers, and anyone who did not book.\n\nMake this month's email, then upload it: ${link}`,
  })
  const reason = 'reason' in result ? result.reason : null
  return NextResponse.json({ ok: result.ok, count, to, reason })
}
