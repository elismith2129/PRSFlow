// POST /api/resend-webhook — Resend reporting back what happened to an email.
// PUBLIC, and so every request is checked against RESEND_WEBHOOK_SECRET (the
// signing secret from the webhook's page in Resend) before a byte of it is
// believed. No secret set: 503, and the archive simply shows no results.
//
// Each report names an email by Resend's id, which /api/campaigns/send stored
// on the recipient row. What gets written:
//   sent       → a scheduled email has gone out: status scheduled → sent
//   delivered  → delivered_at (and the same, if 'sent' never arrived)
//   opened     → opened_at (first time) and open_count
//   clicked    → clicked_at (first time), click_count, the link
//   bounced    → bounced_at, and the address goes on the never-email list
//   complained → complained_at (marked as spam), and the same
//   failed     → status failed, with Resend's reason
// A report for an email this app did not send (a memo, an inquiry alert) is
// answered 200 and ignored, so Resend does not keep retrying it.
//
// OPENS ARE A ROUGH NUMBER. Apple Mail and some scanners load every picture
// whether or not anyone read the email. Clicks are the dependable one.
import { NextRequest, NextResponse } from 'next/server'
import { adminClient, cancelPendingFor, suppress } from '@/lib/server/campaigns'
import { verifySvix } from '@/lib/server/resendWebhook'

type Event = {
  type?: string
  created_at?: string
  data?: { email_id?: string; to?: string[]; tags?: unknown; click?: { link?: string; timestamp?: string }; bounce?: { message?: string; type?: string }; failed?: { reason?: string } }
}

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'Webhook secret not set.' }, { status: 503 })
  const raw = await req.text()
  const ok = verifySvix({
    secret, body: raw,
    id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), signature: req.headers.get('svix-signature'),
  })
  if (!ok) return NextResponse.json({ error: 'Bad signature.' }, { status: 401 })

  let ev: Event
  try { ev = JSON.parse(raw) as Event } catch { return NextResponse.json({ error: 'Bad body.' }, { status: 400 }) }
  const emailId = ev.data?.email_id
  const type = ev.type || ''
  if (!emailId || !type.startsWith('email.')) return NextResponse.json({ ok: true, ignored: true })

  const db = adminClient()
  const { data } = await db.from('email_campaign_recipients')
    .select('id, campaign_id, email, status, opened_at, open_count, clicked_at, click_count, delivered_at, bounced_at, complained_at')
    .eq('resend_id', emailId).limit(1)
  const row = data?.[0]
  if (!row) {
    // A campaign email carries a "campaign" tag. If this report is for one and
    // its row is not found, the send route has not finished writing Resend's id
    // yet (a report can beat it by a second). Answer 503 so Resend tries again
    // shortly. Anything untagged (a memo, an inquiry alert) is not ours: 200.
    const ours = JSON.stringify(ev.data?.tags ?? '').includes('campaign')
    return ours
      ? NextResponse.json({ error: 'Recipient not recorded yet.' }, { status: 503 })
      : NextResponse.json({ ok: true, ignored: true })
  }
  // Tapping Unsubscribe is a tracked link too. It is not interest in the email.
  if (type === 'email.clicked' && String(ev.data?.click?.link || '').includes('/api/unsubscribe')) return NextResponse.json({ ok: true, ignored: true })

  const at = ev.created_at || new Date().toISOString()
  let patch: Record<string, string | number | null> | null = null
  // Any sign of life from a scheduled email means Resend has sent it.
  const went = row.status === 'scheduled' ? { status: 'sent', sent_at: at } : {}
  if (type === 'email.sent') patch = row.status === 'scheduled' ? went : null
  else if (type === 'email.delivered') patch = row.delivered_at ? null : { ...went, delivered_at: at }
  else if (type === 'email.opened') patch = { opened_at: row.opened_at ?? at, open_count: Number(row.open_count || 0) + 1 }
  else if (type === 'email.clicked') patch = { clicked_at: row.clicked_at ?? at, click_count: Number(row.click_count || 0) + 1, last_link: String(ev.data?.click?.link || '').slice(0, 500) || null, opened_at: row.opened_at ?? at }
  else if (type === 'email.bounced') { patch = row.bounced_at ? null : { bounced_at: at, error: String(ev.data?.bounce?.message || 'bounced').slice(0, 300) }; await suppress(db, String(row.email), 'bounced', String(row.campaign_id)); await cancelPendingFor(db, String(row.email)) }
  else if (type === 'email.complained') { patch = row.complained_at ? null : { complained_at: at }; await suppress(db, String(row.email), 'complained', String(row.campaign_id)); await cancelPendingFor(db, String(row.email)) }
  else if (type === 'email.failed') patch = { status: 'failed', error: String(ev.data?.failed?.reason || 'failed').slice(0, 300) }

  if (patch) {
    const { error } = await db.from('email_campaign_recipients').update(patch).eq('id', row.id)
    // A 500 makes Resend try again later, which is what a failed write needs.
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
