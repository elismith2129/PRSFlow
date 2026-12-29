// Resend signs its webhooks with Svix. This is Svix's documented manual check,
// written out so the app does not take on the `svix` or `resend` package for
// one function (same reasoning as lib/sendMail.ts using plain fetch):
//   signed content = `${svix-id}.${svix-timestamp}.${raw body}`
//   key            = base64-decode of the secret after its "whsec_" prefix
//   signature      = base64( HMAC-SHA256(key, signed content) )
//   header         = space-separated list of "v1,<signature>"; any one may match
// The body MUST be the raw text exactly as received. Parse it only after this
// passes. A timestamp more than five minutes off is refused (replay guard).
import { createHmac, timingSafeEqual } from 'crypto'

const TOLERANCE_SECONDS = 5 * 60

export function verifySvix(opts: {
  secret: string; id: string | null; timestamp: string | null; signature: string | null
  body: string; nowSeconds?: number
}): boolean {
  const { secret, id, timestamp, signature, body } = opts
  if (!secret || !id || !timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) return false
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000)
  if (Math.abs(now - ts) > TOLERANCE_SECONDS) return false
  let key: Buffer
  try { key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64') } catch { return false }
  if (key.length === 0) return false
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest()
  for (const part of signature.split(' ')) {
    const [version, value] = part.split(',')
    if (version !== 'v1' || !value) continue
    let given: Buffer
    try { given = Buffer.from(value, 'base64') } catch { continue }
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true
  }
  return false
}
