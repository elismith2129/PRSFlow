// POST /api/campaigns/test { id } — send the draft to the person building it.
//
// One email, to the signed-in owner's own address, exactly as a recipient
// would get it (their first name in, a working-looking footer) with "[TEST]"
// on the subject. Its unsubscribe link goes to a page that does nothing.
// Success stamps test_sent_at, which is what unlocks the real send.
import { NextRequest, NextResponse } from 'next/server'
import { adminClient, appOrigin, mailFrom, requireOwner, resendPost } from '@/lib/server/campaigns'
import { personalize, renderFor, toText } from '@/lib/campaignEmail'

export const maxDuration = 30

export async function POST(req: NextRequest) {
  const db = adminClient()
  const auth = await requireOwner(req, db)
  if ('res' in auth) return auth.res
  let body: { id?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid request body' }, { status: 400 }) }
  const id = String(body.id || '')
  const { data } = await db.from('email_campaigns').select('id, subject, html, status').eq('id', id).limit(1)
  const c = data?.[0]
  if (!c || c.status !== 'draft' || !c.html) return NextResponse.json({ error: 'Build the email first.' }, { status: 400 })
  if (!auth.owner.email) return NextResponse.json({ error: 'Your login has no email address to send the test to.' }, { status: 400 })

  const unsub = `${appOrigin(req.nextUrl.origin)}/api/unsubscribe?r=test`
  const html = renderFor(String(c.html), auth.owner.name, unsub)
  const sent = await resendPost('/emails', {
    from: mailFrom(),
    to: [auth.owner.email],
    subject: `[TEST] ${personalize(String(c.subject), auth.owner.name)}`,
    html,
    text: toText(html),
  })
  if (!sent.ok) return NextResponse.json({ error: `The test did not send (${sent.status || 'network'}): ${sent.text}` }, { status: 502 })

  const { error } = await db.from('email_campaigns').update({ test_sent_at: new Date().toISOString() }).eq('id', id).eq('status', 'draft')
  if (error) return NextResponse.json({ error: `The test sent, but it could not be recorded: ${error.message}` }, { status: 500 })
  return NextResponse.json({ ok: true, to: auth.owner.email })
}
