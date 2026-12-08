// ─────────────────────────────────────────────────────────────────────────────
// Nadine's design tracker — THE AGREEMENT TEXT (Eli, 2026-12-07).
//
// Eli: "for the agreement just make it a regular text agreement that she agrees
// to in the app when she logs in first."
//
// So the consulting agreement is plain text, built here from the deal's numbers
// (Setup) and the client's details, and agreed to in the app:
//   1. Eli fills in the client details in Setup and signs. The exact text he
//      signed is SAVED with his signature (design_agreements.body).
//   2. The first time the designer opens her link she is shown that saved text,
//      enters her own details, ticks the box, types her name and presses I agree.
//      Her row saves the same text plus her details. Until then the link opens
//      nothing else (the route refuses, not just the page).
//
// THE SAVED TEXT IS THE AGREEMENT. This file only writes the text at the moment
// Eli signs. Changing this file, or the numbers in Setup, afterwards does not
// change what either of them agreed to; it only changes what a NEW signature
// would say. Bump AGREEMENT_VERSION when the wording changes so both are asked
// again. No Supabase import: the server route uses this too.
//
// Not legal advice, and not reviewed by a lawyer. Typed-name-and-click
// agreement is a normal way to sign in California; what makes it hold up is the
// record kept with it (the exact text, who, when, from where).
// ─────────────────────────────────────────────────────────────────────────────
import { formatCurrency } from '@/lib/format'
import type { DesignTerms } from '@/lib/designTracker'

export const AGREEMENT_VERSION = '2026-12-07'
export const AGREEMENT_TERM = '2 months'
export const VENUE_ADDRESS = '6249 W Santa Monica Blvd, Los Angeles, CA 90038'

export type Party = { legal_name: string; mailing_address: string; phone: string; email: string }
export type AgreementRow = {
  id: string
  party: 'client' | 'designer'
  version: string
  signed_name: string
  legal_name: string
  mailing_address: string
  phone: string | null
  email: string | null
  body: string
  body_sha256: string
  signed_at: string
}
/** What the tracker shows about the agreement, on either side. */
export type AgreementState = {
  client: Pick<AgreementRow, 'signed_name' | 'legal_name' | 'signed_at'> | null
  designer: Pick<AgreementRow, 'signed_name' | 'legal_name' | 'signed_at'> | null
  /** The text in force: hers once she has agreed, otherwise the one Eli signed. */
  body: string | null
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+\n/g, '\n').slice(0, max) : '')

export function checkParty(raw: Record<string, unknown>): { ok: boolean; value: Party & { signed_name: string }; error: string } {
  const value = {
    legal_name: clean(raw.legal_name, 160),
    mailing_address: clean(raw.mailing_address, 300),
    phone: clean(raw.phone, 40),
    email: clean(raw.email, 160),
    signed_name: clean(raw.signed_name, 160),
  }
  const bad = (error: string) => ({ ok: false, value, error })
  if (value.legal_name.length < 3) return bad('Enter the full legal name (yours or your business).')
  if (value.mailing_address.length < 10) return bad('Enter a full mailing address.')
  if (value.phone.replace(/\D/g, '').length < 10) return bad('Enter a phone number with area code.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) return bad('Enter an email address.')
  if (value.signed_name.length < 3) return bad('Type your full name to sign.')
  return { ok: true, value, error: '' }
}

const usd = (n: number) => formatCurrency(String(n)).replace(/\.00$/, '')

/** The agreement as plain text, as the client signs it. */
export function agreementBody(terms: DesignTerms, client: Party): string {
  const half = usd(terms.flat_fee / 2)
  const fee = usd(terms.flat_fee)
  const rate = usd(terms.hourly_rate)
  const lo = usd(terms.budget_low)
  const hi = usd(terms.budget_high)
  const H = terms.included_hours
  const B = terms.block_hours
  return `DESIGN CONSULTING AGREEMENT
Nadine's, ${VENUE_ADDRESS} (the "Venue")
Agreement version ${AGREEMENT_VERSION}

CLIENT
${client.legal_name}
${client.mailing_address}
${client.phone} · ${client.email}

DESIGNER
The person or business named in the Designer details at the end of this Agreement.

Client is fitting out the Venue and wants Designer's advice on its interior design and furnishing. Client has its own contractors and its own team for purchasing, pickup, delivery and installation. Designer's role is to consult.

1. THE DEAL
Flat fee: ${fee}, one time. It covers Designer's first ${H} hours of work (the "Included Hours").
Additional hours: ${rate} per hour, only inside a block of hours Client approved beforehand. Blocks are ${B} hours unless Client approves a different number.
Furnishings budget: ${lo} to ${hi} for everything purchased for the Venue, including tax, shipping and delivery. This is separate from Designer's fees. Client buys everything and pays vendors directly.
Length: ${AGREEMENT_TERM} from the date Designer agrees.

2. DESIGNER'S SERVICES
Designer will provide these consulting services for the Venue's interior (entrance, lobby, main room, south and north mezzanines, green room, bathrooms, and any other area Client asks her to include), on site and remotely, on a schedule the parties agree on as the work goes:
a. Design direction: an overall look that fits the building and Client's goals (palette, materials, mood, reference images), for Client's approval before sourcing starts.
b. Furniture layout: recommended furniture and decor placement for each area, from Client's measurements and plans.
c. Selections and specifications: recommended furniture, decorative lighting, rugs, drapery, art, decor and finishes, each entered in the Tracker with vendor, model, size, finish, color, quantity and price.
d. Sourcing: finding vendors and options at the budget; comparing price, lead time and return terms; requesting samples and fire-rating information.
e. On-site consulting: site visits and meetings with Client and, at Client's request, with Client's contractors and installers, to answer design questions.
f. Install direction: being on site, as approved hours allow, while Client's team places and installs items, to direct placement and styling.
g. Review: checking delivered and installed items against the approved specifications and noting anything wrong, missing or damaged in the Tracker.
Designer will do this work personally, with the care and skill of an experienced design professional, and will design toward the furnishings budget.

3. WHAT DESIGNER DOES NOT DO
No purchasing. Designer does not buy, order, pay for, receive, store, deliver or install anything and does not hold Client's money, unless Client asks in writing for a specific item (Section 6).
No contracting or supervision. Client's contractors and team are responsible for their own work, methods, schedule and site safety. Designer may point out where work does not match the design, and will tell Client. Designer does not direct, hire or supervise Client's contractors or staff and cannot commit Client to any cost or contract.
No licensed professional services. Designer is not acting as an architect, engineer or licensed contractor. The services do not include construction drawings, permit documents, structural, electrical, mechanical, plumbing, fire or life-safety design, accessibility or code review.
Code and structure are Client's to confirm. The Venue is a public assembly space. Before anything is bought or installed, Client will have its code consultant confirm that finishes, drapery, decorative materials and furniture layouts meet fire and building code requirements, including flame resistance and exit paths, and will have its structural engineer approve anything hung from or mounted to the roof trusses, walls or ceiling. Designer will ask vendors for fire-rating or flammability information for the drapery, upholstery and decorative materials she recommends and pass on what she receives.

4. FEES, HOURS AND PAYMENT
Flat fee. Client will pay ${half} within 5 business days after Designer agrees to this Agreement, and ${half} within 5 business days after the services are complete or this Agreement ends, whichever comes first.
No refunds. The flat fee is a fixed fee. If the work takes fewer than ${H} hours, no part is refunded or credited, and Included Hours not used by the end of this Agreement expire.
Additional hours need approval first. Designer will tell Client when she has logged ${Math.max(0, H - 5)} hours. Designer will not work past the Included Hours until Client approves a block of additional hours (in the Tracker, by email or by text). The same applies each time a block is nearly used. Hours worked without an approved block are not billable.
Rate. Approved additional hours are billed at ${rate} per hour, in quarter-hour increments, for time actually worked.
What counts as time. Billable: site visits, meetings and calls with Client or Client's team, design and layout work, sourcing and specifying, showroom and vendor visits, and travel between vendors or showrooms on a sourcing trip. Not billable: travel between Designer's home or office and the Venue or the first and last stop of a sourcing trip, Designer's own invoicing and bookkeeping, and time spent correcting Designer's own errors.
Invoices. Designer will invoice additional hours once a month, by the 5th day of the following month, listing the date, hours and work for each entry, matching the Tracker. Client will pay each undisputed invoice within 15 days after receiving it. If Client disputes an entry, Client will say which one and why within that time and pay the rest.
Expenses. Designer's fees include her ordinary costs of doing business. Client reimburses only expenses it approved in writing beforehand, at cost, with a receipt, within 15 days.
Payment method. Check, ACH, Zelle or another method the parties agree on. Designer will give Client a completed IRS Form W-9 before the first payment.

5. FURNISHINGS BUDGET
Client's target for all purchases is ${lo} to ${hi}, including tax, shipping and delivery. Client alone decides whether to change it. Designer will give a price for each item she recommends, will tell Client when approved items reach ${lo}, and will not recommend purchases that would take the approved total past ${hi} without first telling Client and getting its approval. The budget is a target, not a guarantee by Designer: prices, tax, freight and availability are set by vendors and can change.

6. PURCHASING
Client buys everything, directly from the vendor, and everything purchased belongs to Client.
Approval before purchase. An item is approved only when Client marks it Approved in the Tracker or approves it in writing. Client is not obligated to buy anything Designer recommends.
If Client asks Designer to buy something: only on Client's written request for that specific item and price. Client reimburses Designer's actual cost, with a receipt, within 15 days. No markup.
No markups or commissions. Designer will not add a markup to anything and will not accept a commission, referral fee, rebate, credit or gift from any vendor, showroom, maker or contractor in connection with the Venue without first telling Client in writing. Any trade or designer discount Designer can obtain goes to Client in full.
Specifications. Designer will use the measurements Client gives her. Client's team will check critical dimensions on site before ordering anything custom, oversized or non-returnable.
Vendors and goods. Designer is not responsible for a vendor's or manufacturer's delays, defects, damage in transit, discontinued items, price changes or return policies, or for the work of Client's contractors and installers.

7. THE TRACKER
Client provides a shared online tracker (the "Tracker"), which Designer uses through a private link that she keeps to herself. Between the parties it is the working record of what was recommended, what was approved, what it cost and what time was spent. If it has an obvious mistake, the parties will correct it.
Items. The Tracker is organized by room. Designer enters each recommendation for a room as Proposed, with its price. Status runs Proposed, Approved, Ordered, Delivered, Installed (or Declined / Returned). Only Client changes a status. After an item is Approved its details are fixed; a change means Client moves it back to Proposed.
Time. Designer logs each work session within two business days: date, hours in quarter hours, and what was done. The Tracker will not accept time past the hours approved so far. Client records each approved block of hours in the Tracker.
Check-in. The parties review the Tracker together about once a week while work is active.

8. CLIENT'S PART
Client will give Designer reasonable access to the Venue, the measurements, plans and photos it has, and one person who can make decisions. Client will answer requests for a decision within 3 business days where it can; time Designer spends waiting is not billable. Client will keep the Venue reasonably safe for Designer's visits and tell her about site rules and hazards, and Designer will follow them.

9. INDEPENDENT CONTRACTOR
Designer is an independent contractor, not an employee, partner or agent of Client. Designer decides how, when and where she does the work, uses her own tools and equipment, and is free to work for other clients. Designer is responsible for her own taxes, insurance, licenses and business expenses, and is not entitled to wages, benefits or workers' compensation coverage from Client.

10. DESIGN WORK, PHOTOS AND CREDIT
Designer owns the design concepts, drawings, boards and presentations she creates. Once the first half of the flat fee is paid, Client has a permanent, royalty-free right to use them to build, furnish, maintain, change and promote the Venue, including with other designers and contractors. After the Venue has opened to the public, Designer may show her work on the Venue in her portfolio, website and social media, using photos Client has approved. Client will credit Designer where it reasonably can when it publishes photos that feature her design work.

11. CONFIDENTIALITY
Designer will keep Client's non-public information confidential and use it only for this work. This includes budgets, pricing, plans, permit and engineering information, vendor terms, opening plans, the Tracker and its link, and anything about Client's other businesses and their clients. Until Client announces the Venue publicly, Designer will not post or share photos, plans or details of the Venue without Client's written approval. These duties continue after this Agreement ends.

12. LENGTH AND ENDING
This Agreement ends when the services are complete or ${AGREEMENT_TERM} after the date Designer agrees, whichever comes first, unless the parties extend it in writing. Either party may end it for any reason with 7 days' written notice, and at once if the other materially breaches it and does not fix the breach within 5 business days after written notice.
When it ends, Client will pay for approved additional hours worked through the end date. Amounts already paid are not refunded. The second half of the flat fee is due as Section 4 says, unless Designer ends this Agreement without cause, or Client ends it for Designer's uncorrected breach, before Designer has worked half of the Included Hours.
Within 5 business days after the end, Designer will make sure the Tracker is complete and give Client her specifications, drawings, any samples that belong to Client, and vendor contacts for the Venue.

13. RESPONSIBILITY
Each party is responsible for claims and losses caused by its own negligence or misconduct, and will cover the other party for third-party claims to that extent. Neither party is liable to the other for lost profits or other indirect damages. Designer's total liability under this Agreement is limited to the fees Client has paid her under it. These limits do not apply to a party's intentional misconduct, gross negligence, or breach of the no-commissions rule in Section 6 or of Section 11.

14. OTHER ROLES
This Agreement covers design consulting only. Any other role for Designer at the Venue, such as booking, talent buying or operations, will be under a separate written agreement and does not change this one.

15. GENERAL
Disputes. The parties will first try to resolve any dispute by talking in good faith, then by mediation in Los Angeles County with the cost split equally, before filing a lawsuit. Either party may go to small claims court at any time. California law governs, and any lawsuit will be filed in Los Angeles County.
Whole agreement; changes. This is the whole agreement on this subject and replaces earlier proposals and discussions. Changes must be in writing and agreed by both parties; an email exchange in which both clearly agree is enough.
Notices may be sent by email to the addresses in this Agreement. Designer may not hand off or subcontract the work without Client's written approval. If part of this Agreement cannot be enforced, the rest stays in effect.

16. SIGNING ELECTRONICALLY
The parties agree to make this Agreement electronically. Typing a name and pressing the button to sign or agree is that party's signature and has the same effect as signing on paper. The Tracker keeps the text agreed to, each party's details and the date and time each party signed. Either party can read and download the Agreement from the Tracker at any time, and Client will keep it for at least 4 years.`
}

export const clientSignatureBlock = (signedName: string, at: string) =>
  `\n\nSIGNED FOR CLIENT\n${signedName}\n${at}`

export const designerBlock = (d: Party & { signed_name: string }, at: string) =>
  `\n\nDESIGNER\n${d.legal_name}\n${d.mailing_address}\n${d.phone} · ${d.email}\n\nAGREED BY DESIGNER\n${d.signed_name}\n${at}`

/** One date format inside the saved text, so the text never depends on a browser's locale. */
export const signedStamp = (d: Date) =>
  d.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Pacific'

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}
