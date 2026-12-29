// CAMPAIGN EMAIL — turning what Eli uploads into what a mailbox receives
// (v1.65.0, 2026-12-28; mock docs/design-refs/campaigns-options.html, section 3).
//
// Pure on purpose (no Supabase, no Node, no React): every rule here was run
// against sample input before it shipped, because the routes that call it
// cannot be tested from the device shell.
//
// TWO WAYS IN, ONE WAY OUT (Eli: "sure give me both options"):
//   · HTML: a file made elsewhere, plus its picture files.
//   · FLYER: one picture, a headline, a few lines and a button, laid out here.
// Either way the result is one HTML template stored on the campaign, ending in
// the studio's postal address and an unsubscribe link. Those two are added by
// the app and cannot be left off: CAN-SPAM needs both on every commercial email.
//
// WHY NOT A PDF, AND WHY NOT ONE BIG PICTURE (the answer Eli asked for). A PDF
// arrives as an attachment nobody opens on a phone, gets filtered more, and
// cannot report a click. A picture-only email is blank wherever pictures are
// blocked. Real text plus hosted pictures is the stable shape.
//
// PICTURES ARE HOSTED BY THE APP. An uploaded HTML file points at its pictures
// by file name; rewriteImages() swaps each name for the public address the app
// stored it at. A picture linked from somewhere else is left alone and listed,
// so Eli can see what the email depends on.

/** Printed in every footer. One place to change it. */
export const STUDIO_POSTAL = 'Paramount Recording Studios · 6245 Santa Monica Blvd, Los Angeles, CA 90038'
/** Stands in for each person's own unsubscribe address until send time. */
export const UNSUB_TOKEN = '%%UNSUB%%'
/** Gmail cuts an email off ("message clipped") a little past this. */
export const MAX_HTML_BYTES = 100_000
const FIRST_NAME = /\[first name\]/gi

export function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function firstNameOf(name: string | null | undefined): string {
  const first = (name || '').trim().split(/\s+/)[0] || ''
  // An address or a company-looking word is not a first name.
  return /@/.test(first) ? '' : first
}

/** "[First Name]" becomes the person's first name, or "there". */
export function personalize(text: string, name: string | null | undefined): string {
  return text.replace(FIRST_NAME, firstNameOf(name) || 'there')
}

function baseName(ref: string): string {
  let clean = ref.split(/[?#]/)[0]
  try { clean = decodeURIComponent(clean) } catch { /* keep as written */ }
  return (clean.split(/[\\/]/).pop() || '').trim().toLowerCase()
}

/** Every picture address the HTML uses: <img src>, background="", and url(...) in styles. */
export function imageRefs(html: string): string[] {
  const out: string[] = []
  const add = (v: string | undefined) => { const r = (v || '').trim(); if (r && !out.includes(r)) out.push(r) }
  for (const m of html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) add(m[1] ?? m[2] ?? m[3])
  for (const m of html.matchAll(/\bbackground\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) add(m[1] ?? m[2])
  for (const m of html.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi)) add(m[1] ?? m[2] ?? m[3])
  return out
}

/** Point each picture at where the app stored it.
 *  `hosted` maps a lower-case file name to its public address.
 *  missing  = named in the HTML but not uploaded (the email would show a hole)
 *  external = already a web address; left as it is
 *  embedded = pasted into the file as data; most mail apps will not show it */
export function rewriteImages(html: string, hosted: Record<string, string>): {
  html: string; missing: string[]; external: string[]; embedded: number
} {
  const missing: string[] = []
  const external: string[] = []
  let embedded = 0
  let out = html
  for (const ref of imageRefs(html)) {
    if (/^https?:\/\//i.test(ref) || ref.startsWith('//')) { external.push(ref); continue }
    if (/^data:/i.test(ref)) { embedded += 1; continue }
    const url = hosted[baseName(ref)]
    if (!url) { missing.push(ref); continue }
    out = out.split(ref).join(url)
  }
  return { html: out, missing, external, embedded }
}

/** Picture addresses that are still not web addresses. A campaign with any of
 *  these is refused at send time. */
export function unresolvedImages(html: string): string[] {
  return imageRefs(html).filter(r => !/^https?:\/\//i.test(r) && !r.startsWith('//'))
}

/** Scripts never run in a mailbox and get mail flagged; <base> would repoint
 *  every link. Nothing else is touched: the design is Eli's. */
export function stripUnsafe(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*>/gi, '')
    .replace(/<base\b[^>]*>/gi, '')
}

// CAN-SPAM asks a commercial email to say it is an ad. One footer line does it
// (Eli, Dec 29: add the line, leave the Unsubscribe link as it is).
export const AD_NOTICE = "You're receiving this promotional email because you've been in touch with Paramount Recording Studios."
const FOOTER = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px"><tr><td align="center" style="padding:16px 12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#777777">${esc(AD_NOTICE)}<br>${esc(STUDIO_POSTAL)}<br><a href="${UNSUB_TOKEN}" style="color:#777777;text-decoration:underline">Unsubscribe</a></td></tr></table>`

/** Add the address and the unsubscribe link, once, just before </body>. */
export function withFooter(html: string): string {
  if (html.includes(UNSUB_TOKEN)) return html
  const doc = /<html[\s>]/i.test(html)
    ? html
    : `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:0">${html}</body></html>`
  const at = doc.search(/<\/body\s*>/i)
  return at === -1 ? doc + FOOTER : doc.slice(0, at) + FOOTER + doc.slice(at)
}

/** Only http(s) and mailto links are let through a typed button link. */
export function safeLink(url: string): string {
  const u = url.trim()
  if (!u) return ''
  if (/^(https?:\/\/|mailto:)/i.test(u)) return u
  if (/^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(u)) return `https://${u}`
  return ''
}

/** The flyer layout: 600px wide, real text, one picture, one button. Tables and
 *  inline styles because that is what every mail app still agrees on. */
export function buildFlyer(f: {
  imageUrl: string; headline: string; body: string; buttonLabel: string; buttonUrl: string
}): string {
  const link = safeLink(f.buttonUrl)
  const paras = f.body.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
    .map(p => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')
  const picture = f.imageUrl
    ? `<tr><td>${link ? `<a href="${esc(link)}">` : ''}<img src="${esc(f.imageUrl)}" width="600" alt="${esc(f.headline)}" style="display:block;width:100%;max-width:600px;height:auto;border:0">${link ? '</a>' : ''}</td></tr>`
    : ''
  const button = link && f.buttonLabel.trim()
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px"><tr><td bgcolor="#1b1a17" style="border-radius:6px"><a href="${esc(link)}" style="display:inline-block;padding:13px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">${esc(f.buttonLabel.trim())}</a></td></tr></table>`
    : ''
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(f.headline)}</title></head><body style="margin:0;padding:0;background:#f3f1ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f1ec"><tr><td align="center" style="padding:24px 12px 0">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff">
${picture}
<tr><td style="padding:28px 30px 30px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#1b1a17">
<h1 style="margin:0 0 14px;font-size:26px;line-height:32px;font-weight:bold;color:#1b1a17">${esc(f.headline)}</h1>
${paras}${button}
</td></tr></table>
</td></tr></table></body></html>`
}

/** A plain-text twin of the email. Filters score HTML-only mail worse. */
export function toText(html: string): string {
  return html
    .replace(/<(style|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<a\b[^>]*?href\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, href: string, label: string) => {
      const t = label.replace(/<[^>]+>/g, '').trim()
      // A link wrapped round a picture has no words; it adds nothing in text.
      if (!t) return ''
      return t !== href ? `${t} (${href})` : href
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|li|table)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&middot;/g, '·')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function byteLength(s: string): number {
  // No Buffer or TextEncoder dependency: count UTF-8 bytes by hand.
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++ }
    else n += 3
  }
  return n
}

/** One person's copy: their name in, their own unsubscribe address in. */
export function renderFor(template: string, name: string | null | undefined, unsubUrl: string): string {
  return personalize(template, name).split(UNSUB_TOKEN).join(unsubUrl)
}

/** A storage-safe file name that keeps the extension. */
export function safeFileName(name: string): string {
  const base = (name.split(/[\\/]/).pop() || 'file').trim()
  return base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'file'
}
