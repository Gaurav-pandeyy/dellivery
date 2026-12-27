# Architecture review and implementation audit

## What changed

The source archive had three paths for interpreting replies. The browser stripped non-English input, operators selected explicit tools, and the evaluator used its own multilingual rules. The evaluator missed qualified confirmation phrases and corrected PIN fragments. It could select the first of two time periods. The operator installation also expected private seed files.

This submission is a separate Node service using the supplied encrypted evaluator, SQLite adapter, QuickML integration, brand mark and TMS contract. The earlier React build and operator rules in agent.js, recovery.js and pilot-tms.js remain unchanged in the original archive. The new service does not import the old parser or require private seed files. This keeps a rejected Tamil time from being interpreted as parcel refusal. The trade-off is a smaller dashboard without the original map or simulated analytics.

| Area | Gap and implementation | Remaining boundary |
| --- | --- | --- |
| M1 Discovery | The transcript establishes users, constraints and success targets. | Confirm the RTO denominator with operations. |
| M2 Integration | carrier.js shares a sliding-window ledger across clients, follows 50-row pages, retries transient failures with jitter, applies Retry-After and supplies stable keys. | Monitor feed lag and carrier limits. |
| M3 Conversation | language.js, copy.js and flow.js share reason-specific openings, multilingual decisions, PIN corrections, one reminder and affirmative confirmation. | Optional model review is limited to scheduling drafts. Rules own all actions. |
| M4 Write-back | Persist intent, submit the change, match the receipt or read the shipment back. Timeline events record confirmations, outcomes and takeover. | External status reads are snapshots. A complete carrier event history requires an authoritative stream. |
| M5 Operations | Search by waybill or brand, filter by reason and state, review chat and events, take over and resume. | Reviewed reply templates prevent unapproved promises. No manual override of confirmation. |
| M6 Privacy | Authenticated ops, opaque expiring customer sessions, encrypted state and no transcript in operational event labels. | A trusted operator verifies identity outside the app. Add per-operator identity before wider rollout. |
| G1 Measurement | Reproducible replay with lost write receipts. Cost is cohort expense divided by confirmed rescues. | No fabricated cost when the numerator or rescue count is missing. |
| G2 Brands | settings in language.js controls greetings, allowed languages and actions. | Examples are illustrative. A brand cannot disable STOP. |
| Bonus | Browser voice offer, Hindi and Tamil script and PIN serviceability. | No telephony, background push or silent third-party recognizer. |

## Separate entry points

The public [review desk](https://dellivery-ndr-recovery-uw3a.onrender.com/review) creates an in-memory inbox of synthetic cases per browser session. Keep customer and operator tabs in the same browser profile so they share the demo cookie. These cases use simulated write-backs and are isolated from the password-protected `/ops` inbox, the practice chat and the evaluation API. The free preview loses session state on restart.

## Reading the dashboard

The inbox counts one current case per waybill. **Contacted** counts shipments with a customer reply, excluding a first-turn STOP. **Resolved** counts cases with a verified change or return. The median uses time from the failed attempt to the latest verified resolution on each case. Synthetic and file-based cases use ingestion as the start time. **Rescued** requires both a booking and a delivery, divided by all retained desk cases. The denominator changes as records age out. For a four-week comparison, keep an approved, de-identified cohort ledger outside the short-lived conversation store.

## Decisions and trust boundaries

1. A failed attempt enters the authenticated poller. Deduplicate NDRs, suppress STOP and check fresh carrier status before an opening or reminder. Cases are queued locally. An active or reopened session is needed to see the chat. A queued message provides no evidence of receipt.
2. The operator verifies the customer and issues a random ticket. The link uses a URL fragment that the browser removes from history. The session header never carries an arbitrary shipment field. Public practice state remains in memory, expires in 15 minutes and clears on exit. Evaluation has separate encrypted state and caller-provided credentials.
3. A proposal lives for three minutes. A change invalidates the previous choice. A language-only switch preserves it. Reject ambiguous negation, multiple periods, expired dates, Sundays and dates beyond today plus three IST days. Same-day cutoffs of noon, 17:00 and 21:00 IST are pilot assumptions. Read the address and landmark back, and check the PIN again at confirmation. A payment link request leaves payment unverified.
4. The write key binds tenant, NDR, route and payload. Read after an uncertain result before retrying. Recheck the active session before sending a delayed retry. A dispatched request cannot be recalled. Uncertain receipts enter review. A matching carrier read can reconcile them. STOP takes priority during handoff and pending synchronization.
5. Private records use authenticated AES-GCM encryption with fresh nonces and record binding. STATE_SECRET protects desk data, EVAL_SECRET protects evaluation. Private transcript retention defaults to 24 hours. Expiry removes records on the timer, except pending opt-out reconciliation. Suppression is scoped to tenant and waybill. Retired-event markers suppress reimport of an expired NDR. A new waybill for the same customer needs a verified customer-level suppression service before rollout. Agree retention, access review, deletion and handling of backups before real traffic.

The conversation enforces delivery-only scope through a bounded delivery vocabulary and a separate address check. Unusual valid phrasing can therefore receive a redirect. A distraction clears pending proposals and partial drafts, so a later confirmation cannot authorize the discarded proposal. The carrier boundary independently allowlists the five shipment actions and validates their payloads before sending a write.

## Optional voice providers

- The browser never uses SpeechRecognition. Explicit microphone opt-in allows Cloudflare to receive unmasked speech for synchronous [Whisper transcription](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/). Only mono 16 kHz signed PCM16, at most 12 seconds or 384,000 bytes, is accepted. The server validates size and silence and constructs the WAV header. The application discards audio. No translation, paid fallback, Groq or batch storage.
- Enable only after approval with WHISPER_APPROVED=1, CF_FREE_ONLY=1, CF_ACCOUNT_ID, CF_API_TOKEN, WHISPER_DAILY_UNITS and WHISPER_CALL_BOUND. Verify current prices and rounding. Allocate a conservative per-call upper bound of at least 10 units, within the shared account free quota. Missing confidence or probability below 0.8 requires clarification. Clear STOP still suppresses contact.
- The Zoho India RAG adapter needs the ZOHO variables in .env.example. QUICKML_FREE_ONLY=1 means the operator has confirmed paid usage is blocked. Set QUICKML_MONTHLY_TOKENS and QUICKML_CALL_BOUND only when a conservative bound covers input, retrieval and output. Leave at zero when uncertain. The same SQLite database must back every reservation. Missing usage leaves the full amount charged. Any old deployment must be turned off or budgeted independently.
- QuickML receives allowlisted scheduling words, language and a reviewed candidate. Other spans are redacted. It cannot edit identifiers, supply consent or submit a tool. One optional fence and one exact flat JSON object are allowed. Extra keys, duplicate fields, invalid actions or disagreement with the draft force clarification. The server supplies consequential wording.
- Speech prefers a matching device voice and otherwise uses server-hosted espeak-ng 1.0.2, a linked npm dependency licensed GPL-3.0-or-later. Its output is synthetic audio. Only server-approved template messages and formatted dates are spoken. Private addresses are excluded. Hinglish remains Roman on screen and uses curated Hindi phonetics with the Hindi voice. The in-call language selector, Replay and Interrupt control playback. The free demo accepts tapped or typed replies. Microphone input remains gated by provider approval, budget and consent.

## Deployment and scaling

One process owns the inbox. Shared SQLite reservations cover clients using that file. At 30 calls per minute, 40 list requests and 2,000 separate eligibility reads take at least 68 minutes without retries. That historical backfill misses the 30-minute target. Prioritise fresh failures and negotiate batch eligibility or an incremental authoritative feed.

For horizontal scaling move workflow state and reservations to a transactional shared database. Add a durable outbox, per-shipment locks, delivery callbacks, a verified messaging channel, per-operator login and a comparison cohort. Do not expand the pilot until the opt-out and lost-receipt tests pass against the carrier.
