// /api/unsubscribe?r=<recipient id> — the link in every campaign's footer.
// PUBLIC: no login, by design. The id is a random uuid that exists only in
// that one person's email.
//
// GET shows a page with one button. It does NOT unsubscribe by itself, because
// mail scanners open every link in an email before the person ever sees it,
// and a GET that unsubscribes would take people off the list who never asked.
// POST does it: from the button on that page, or from a mail app's own
// one-tap unsubscribe (the List-Unsubscribe-Post header, RFC 8058), which
// posts here directly.
//
// Unsubscribing writes the address to email_suppressions and stamps the
// recipient row. lib/contacts leaves a suppressed address out of every list
// from then on. r=test is the link in a test email: it shows the page and
// changes nothing. An unknown id gets the same quiet page as a used one, so
// the link cannot be used to find out who is on the list.
import { NextRequest } from 'next/server'
import { adminClient, cancelPendingFor, suppress } from '@/lib/server/campaigns'
import { esc, STUDIO_POSTAL } from '@/lib/campaignEmail'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function page(title: string, inner: string): Response {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;background:#f3f1ec;color:#1b1a17;font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif}
.card{max-width:440px;margin:12vh auto 0;background:#fff;border-radius:14px;padding:32px 28px;text-align:center;box-shadow:0 2px 14px rgba(0,0,0,.06)}
h1{font-size:22px;margin:0 0 10px}p{margin:0 0 18px;color:#55524b}
button{font:inherit;font-weight:700;background:#1b1a17;color:#fff;border:0;border-radius:99px;padding:13px 26px;cursor:pointer}
small{display:block;margin-top:22px;color:#8a867d;font-size:12px}</style></head>
<body><div class="card">${inner}<small>${esc(STUDIO_POSTAL)}</small></div></body></html>`
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}

const done = () => page('Unsubscribed', '<h1>You are unsubscribed</h1><p>You will not get any more emails from Paramount Recording Studios.</p>')

export async function GET(req: NextRequest) {
  const r = req.nextUrl.searchParams.get('r') || ''
  if (r === 'test') return page('Unsubscribe', '<h1>This is a test email</h1><p>In a real email this page has one button that takes the person off the list.</p>')
  if (!UUID.test(r)) return done()
  return page('Unsubscribe', `<h1>Unsubscribe?</h1><p>Stop getting emails from Paramount Recording Studios.</p><form method="post" action="/api/unsubscribe?r=${esc(r)}"><button type="submit">Unsubscribe</button></form>`)
}

export async function POST(req: NextRequest) {
  const r = req.nextUrl.searchParams.get('r') || ''
  if (r === 'test' || !UUID.test(r)) return done()
  const db = adminClient()
  const { data } = await db.from('email_campaign_recipients').select('id, email, campaign_id, unsubscribed_at').eq('id', r).limit(1)
  const row = data?.[0]
  if (row) {
    await suppress(db, String(row.email), 'unsubscribed', String(row.campaign_id))
    // And pull back anything already scheduled to them.
    await cancelPendingFor(db, String(row.email))
    if (!row.unsubscribed_at) await db.from('email_campaign_recipients').update({ unsubscribed_at: new Date().toISOString() }).eq('id', r)
  }
  return done()
}
