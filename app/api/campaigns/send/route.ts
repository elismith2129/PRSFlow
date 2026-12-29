// POST /api/campaigns/send { id, expected, audience, scheduled_for } — queue the list, then send it.
//
// FIRST CALL (a draft):
//   · refuses a draft that was never test-sent, or that still names a picture
//     the app is not hosting
//   · builds the list HERE (lib/server/campaigns loadContacts) from the
//     audience the page posted: any of the nine lists, plus people added by
//     hand, minus people taken off (lib/contacts audienceOf). Nobody
//     unsubscribed, bounced or complained is on it
//   · refuses if the count differs from `expected`, the number the person saw
//     and confirmed. It answers 409 with the real count and sends nothing
//   · writes one email_campaign_recipients row per person (status queued)
// EVERY CALL: mails queued people in batches through Resend's batch endpoint
// (up to 100 emails a call) until none are left or the time budget runs out,
// and answers with how many remain. The page calls again while any remain. If
// the tab is closed mid-send the rest stay queued and "Finish sending" in the
// archive picks them up; nothing is lost and nobody is mailed twice.
//
// NOBODY TWICE: a person leaves the queue only when Resend has answered for
// their batch, and each batch carries an Idempotency-Key made from the campaign
// and its first queued person, so a repeated call for the same batch within a
// day is dropped by Resend instead of sent again.
//
// SENDING LATER (Eli, 2026-12-29: "a scheduler would be dope"). With
// scheduled_for set, every email is still handed to Resend NOW, each carrying
// scheduled_at; Resend holds them and sends at that time (up to 30 days out).
// Nothing in this app has to wake up later, which matters because the app's
// own timers only run once a day. The people are the ones on the list at the
// moment of scheduling: the number confirmed is the number that goes. A
// recipient row reads 'scheduled' until Resend reports it sent; the campaign
// can be cancelled until then (/api/campaigns/cancel).
//
// Each email carries its own unsubscribe link (the recipient row's id) in the
// footer and in the List-Unsubscribe headers mail apps use for their own
// one-tap unsubscribe.
import { NextRequest, NextResponse } from 'next/server'
import { adminClient, appOrigin, loadContacts, mailFrom, requireOwner, resendPost } from '@/lib/server/campaigns'
import { audienceOf, cleanAudience } from '@/lib/contacts'
import { byteLength, personalize, renderFor, toText, unresolvedImages } from '@/lib/campaignEmail'

export const maxDuration = 60
const TIME_BUDGET_MS = 42_000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

type Recipient = { id: string; campaign_id: string; email: string; name: string }

export async function POST(req: NextRequest) {
  const started = Date.now()
  const db = adminClient()
  const auth = await requireOwner(req, db)
  if ('res' in auth) return auth.res
  let body: { id?: string; expected?: number; audience?: unknown; scheduled_for?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid request body' }, { status: 400 }) }
  const id = String(body.id || '')

  const { data } = await db.from('email_campaigns').select('id, subject, html, status, list_key, test_sent_at, scheduled_for').eq('id', id).limit(1)
  const c = data?.[0]
  if (!c || !c.html) return NextResponse.json({ error: 'That campaign was not found.' }, { status: 404 })
  if (c.status !== 'draft' && c.status !== 'sending') return NextResponse.json({ error: 'That campaign has already been sent.' }, { status: 400 })
  if (!process.env.RESEND_API_KEY) return NextResponse.json({ error: 'Email is not set up on the server (RESEND_API_KEY).' }, { status: 503 })
  const template = String(c.html)

  if (c.status === 'draft') {
    if (!c.test_sent_at) return NextResponse.json({ error: 'Send yourself a test first.' }, { status: 400 })
    const broken = unresolvedImages(template)
    if (broken.length) return NextResponse.json({ error: `These pictures are not uploaded: ${broken.slice(0, 5).join(', ')}` }, { status: 400 })
    // Who gets it is decided at send time, not when the email was built, so
    // changing the audience does not mean rebuilding and retesting the email.
    const audience = cleanAudience(body.audience)
    if (audience.lists.length === 0 && audience.add.length === 0) return NextResponse.json({ error: 'Pick who gets it.' }, { status: 400 })

    // A send time, if there is one: at least five minutes out (so the hand-off
    // finishes first) and inside Resend's 30-day window.
    let when: string | null = null
    if (body.scheduled_for) {
      const t = new Date(body.scheduled_for).getTime()
      if (!Number.isFinite(t)) return NextResponse.json({ error: 'That send time could not be read.' }, { status: 400 })
      if (t < Date.now() + 5 * 60_000) return NextResponse.json({ error: 'Pick a send time at least five minutes from now.' }, { status: 400 })
      if (t > Date.now() + 29 * 86_400_000) return NextResponse.json({ error: 'A send can be scheduled up to 29 days ahead.' }, { status: 400 })
      when = new Date(t).toISOString()
    }

    let people
    let label: string
    try {
      const who = audienceOf((await loadContacts(db)).contacts, audience)
      people = who.people
      label = who.label
    }
    catch (e: unknown) { return NextResponse.json({ error: `Could not build the list: ${e instanceof Error ? e.message : 'unknown error'}` }, { status: 500 }) }
    if (people.length === 0) return NextResponse.json({ error: 'Nobody on that list can be emailed.' }, { status: 400 })
    if (people.length !== Number(body.expected)) {
      return NextResponse.json({ error: `The list changed: it is ${people.length} people now.`, count: people.length }, { status: 409 })
    }

    // Claim the draft first, so a second click cannot queue the list twice.
    const { data: claimed, error: claimErr } = await db.from('email_campaigns')
      .update({
        status: 'sending', recipient_count: people.length, sent_at: new Date().toISOString(), sent_by: auth.owner.name,
        // list_key keeps 'nudge' when the nudge list is part of it (the monthly
        // reminder looks for that), one key for a single plain list, else 'custom'.
        list_key: audience.lists.includes('nudge') ? 'nudge' : audience.lists.length === 1 && !audience.add.length && !audience.remove.length ? audience.lists[0] : 'custom',
        list_label: label, audience, scheduled_for: when,
      })
      .eq('id', id).eq('status', 'draft').select('id')
    if (claimErr) return NextResponse.json({ error: `Could not start: ${claimErr.message}` }, { status: 500 })
    if (!claimed?.length) return NextResponse.json({ error: 'This send has already been started.' }, { status: 409 })

    for (let i = 0; i < people.length; i += 500) {
      const { error } = await db.from('email_campaign_recipients').upsert(
        people.slice(i, i + 500).map(p => ({ campaign_id: id, email: p.email, name: p.name })),
        { onConflict: 'campaign_id,email', ignoreDuplicates: true },
      )
      if (error) {
        // Put it back exactly as it was: no half-queued list, still a draft.
        await db.from('email_campaign_recipients').delete().eq('campaign_id', id)
        await db.from('email_campaigns').update({ status: 'draft', recipient_count: 0, scheduled_for: null }).eq('id', id)
        return NextResponse.json({ error: `Could not queue the list: ${error.message}. Nothing has been sent.` }, { status: 500 })
      }
    }
    c.scheduled_for = when
  }

  // ── Send whoever is queued ───────────────────────────────────────────────
  // A send time that has already gone by (a resumed run) means: send now.
  const sendAt = c.scheduled_for && new Date(String(c.scheduled_for)).getTime() > Date.now() + 60_000
    ? new Date(String(c.scheduled_for)).toISOString() : null
  const origin = appOrigin(req.nextUrl.origin)
  const from = mailFrom()
  const batchSize = byteLength(template) > 40_000 ? 40 : 100
  let sentNow = 0
  let failedNow = 0
  let stuck = ''

  while (Date.now() - started < TIME_BUDGET_MS) {
    const { data: queued, error: qErr } = await db.from('email_campaign_recipients')
      .select('id, campaign_id, email, name').eq('campaign_id', id).eq('status', 'queued')
      .order('id').limit(batchSize)
    if (qErr) { stuck = qErr.message; break }
    const batch = (queued || []) as Recipient[]
    if (batch.length === 0) break

    const emails = batch.map(r => {
      const unsub = `${origin}/api/unsubscribe?r=${r.id}`
      const html = renderFor(template, r.name, unsub)
      return {
        from, to: [r.email],
        subject: personalize(String(c.subject), r.name),
        html, text: toText(html),
        headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        tags: [{ name: 'campaign', value: id }],
        ...(sendAt ? { scheduled_at: sendAt } : {}),
      }
    })

    let res = await resendPost('/emails/batch', emails, `${id}-${batch[0].id}`)
    for (let attempt = 0; !res.ok && (res.status === 429 || res.status >= 500 || res.status === 0) && attempt < 3; attempt++) {
      await sleep(1500 * (attempt + 1))
      res = await resendPost('/emails/batch', emails, `${id}-${batch[0].id}`)
    }
    // Out of quota, or the service is down: stop and leave them queued. Marking
    // a whole list "failed" for a problem that clears tomorrow would be wrong.
    if (!res.ok && (res.status === 429 || res.status >= 500 || res.status === 0)) { stuck = `Resend answered ${res.status || 'nothing'}: ${res.text}`; break }

    const now = new Date().toISOString()
    const ids = res.ok ? ((res.json as { data?: { id?: string }[] } | null)?.data ?? []) : []
    const rows = batch.map((r, i) => res.ok
      ? { ...r, status: sendAt ? 'scheduled' : 'sent', resend_id: (ids[i]?.id ?? null) as string | null, sent_at: (sendAt ? null : now) as string | null, error: null as string | null }
      : { ...r, status: 'failed', resend_id: null as string | null, sent_at: null as string | null, error: `Resend ${res.status}: ${res.text}`.slice(0, 300) })
    const { error: upErr } = await db.from('email_campaign_recipients').upsert(rows, { onConflict: 'id' })
    if (upErr) { stuck = `Sent, but could not be recorded: ${upErr.message}`; break }
    if (res.ok) sentNow += batch.length; else failedNow += batch.length
    await sleep(350)
  }

  const { count: remaining } = await db.from('email_campaign_recipients')
    .select('id', { count: 'exact', head: true }).eq('campaign_id', id).eq('status', 'queued')
  const left = remaining ?? 0
  if (left === 0 && !stuck) await db.from('email_campaigns').update({ status: sendAt ? 'scheduled' : 'sent' }).eq('id', id).eq('status', 'sending')
  return NextResponse.json({ sent: sentNow, failed: failedNow, remaining: left, stuck: stuck || null, scheduled_for: sendAt })
}
