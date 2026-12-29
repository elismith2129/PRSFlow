// POST /api/campaigns/draft — build the email from what was uploaded.
//
// Takes a form (not JSON, because it carries files):
//   mode=html   an .html file plus its picture files
//   mode=flyer  one picture, a headline, some lines, a button
// Stores the pictures in the public campaign-assets bucket, points the HTML at
// them, strips scripts, adds the address + unsubscribe footer, and saves the
// result as a DRAFT campaign. Returns the built HTML for the preview and the
// list of anything that would arrive broken.
//
// Building a draft always clears test_sent_at: a changed email has not been
// tested, and /api/campaigns/send refuses an untested one.
// A draft id is only ever reused for a row that is still a draft. A sent
// campaign's HTML is never rewritten.
//
// Vercel refuses a request body over about 4.5 MB, so the page checks the
// total before posting and this route checks each picture again.
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { adminClient, requireOwner, CAMPAIGN_BUCKET } from '@/lib/server/campaigns'
import { buildFlyer, byteLength, rewriteImages, safeFileName, stripUnsafe, toText, withFooter, MAX_HTML_BYTES } from '@/lib/campaignEmail'

export const maxDuration = 60

const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_IMAGES = 20
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

function isFile(v: FormDataEntryValue | null): v is File {
  return !!v && typeof v !== 'string' && v.size > 0
}

export async function POST(req: NextRequest) {
  const db = adminClient()
  const auth = await requireOwner(req, db)
  if ('res' in auth) return auth.res

  let form: FormData
  try { form = await req.formData() } catch { return NextResponse.json({ error: 'The upload was too large or could not be read.' }, { status: 400 }) }

  const mode = String(form.get('mode') || '')
  const subject = String(form.get('subject') || '').trim()
  const listKey = String(form.get('list_key') || '').trim() || null
  const listLabel = String(form.get('list_label') || '').trim() || null
  if (mode !== 'html' && mode !== 'flyer') return NextResponse.json({ error: 'Pick Upload HTML or Flyer.' }, { status: 400 })
  if (!subject) return NextResponse.json({ error: 'The subject line is empty.' }, { status: 400 })

  // Reuse the draft's id when there is one, so its pictures keep one folder.
  let id = String(form.get('id') || '').trim()
  if (id) {
    const { data } = await db.from('email_campaigns').select('status').eq('id', id).limit(1)
    if (data?.[0]?.status !== 'draft') id = ''
  }
  const isNew = !id
  if (isNew) id = randomUUID()

  const pictures = (mode === 'html' ? form.getAll('images') : [form.get('image')]).filter(isFile)
  if (pictures.length > MAX_IMAGES) return NextResponse.json({ error: `Too many pictures (${pictures.length}). The most is ${MAX_IMAGES}.` }, { status: 400 })

  const hosted: Record<string, string> = {}
  for (const file of pictures) {
    const ext = (file.name.split('.').pop() || '').toLowerCase()
    const type = IMAGE_TYPES[ext]
    if (!type) return NextResponse.json({ error: `${file.name}: use a JPG, PNG or GIF. Mail apps do not show other kinds.` }, { status: 400 })
    if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: `${file.name} is ${(file.size / 1048576).toFixed(1)} MB. Keep each picture under 2 MB.` }, { status: 400 })
    const path = `${id}/${safeFileName(file.name)}`
    const { error } = await db.storage.from(CAMPAIGN_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: type, upsert: true })
    if (error) return NextResponse.json({ error: `Could not store ${file.name}: ${error.message}` }, { status: 500 })
    hosted[file.name.trim().toLowerCase()] = db.storage.from(CAMPAIGN_BUCKET).getPublicUrl(path).data.publicUrl
  }

  let html: string
  let missing: string[] = []
  let external: string[] = []
  let embedded = 0
  if (mode === 'html') {
    const file = form.get('html')
    if (!isFile(file)) return NextResponse.json({ error: 'Choose the HTML file.' }, { status: 400 })
    const raw = await file.text()
    if (!/<[a-z][\s\S]*>/i.test(raw)) return NextResponse.json({ error: `${file.name} does not look like an HTML file.` }, { status: 400 })
    const rw = rewriteImages(stripUnsafe(raw), hosted)
    html = withFooter(rw.html)
    missing = rw.missing; external = rw.external; embedded = rw.embedded
  } else {
    const headline = String(form.get('headline') || '').trim()
    const body = String(form.get('body') || '').trim()
    if (!headline || !body) return NextResponse.json({ error: 'A flyer needs a headline and a few lines of text.' }, { status: 400 })
    // A rebuilt flyer may reuse the picture already stored for this draft.
    const kept = String(form.get('image_url') || '')
    const imageUrl = Object.values(hosted)[0] || (/^https:\/\//i.test(kept) ? kept : '')
    if (!imageUrl) return NextResponse.json({ error: 'Choose the flyer picture.' }, { status: 400 })
    html = withFooter(buildFlyer({
      imageUrl, headline, body,
      buttonLabel: String(form.get('button_label') || ''),
      buttonUrl: String(form.get('button_url') || ''),
    }))
  }

  const row = {
    subject, body: toText(html), kind: mode, list_key: listKey, list_label: listLabel,
    html, status: 'draft', sent_by: auth.owner.name, recipient_count: 0, test_sent_at: null as string | null,
  }
  const write = isNew
    ? await db.from('email_campaigns').insert({ id, ...row })
    : await db.from('email_campaigns').update(row).eq('id', id).eq('status', 'draft')
  if (write.error) return NextResponse.json({ error: `Could not save the draft: ${write.error.message}` }, { status: 500 })

  const bytes = byteLength(html)
  return NextResponse.json({
    id, html, missing, external, embedded, bytes, tooBig: bytes > MAX_HTML_BYTES,
    imageUrl: mode === 'flyer' ? Object.values(hosted)[0] || String(form.get('image_url') || '') || null : null,
  })
}
