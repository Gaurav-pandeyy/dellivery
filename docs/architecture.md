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
| Bonus | Browser voice offer, Hindi and Tamil script and PIN serviceability. | No telephony or background push. Browser recognition requires explicit consent and may use a browser vendor. |

## Separate entry points

The public [review desk](https://dellivery-ndr-recovery-uw3a.onrender.com/review) creates an in-memory inbox of synthetic cases per browser session. Keep customer and operator tabs in the same browser profile so they share the demo cookie. Reviewers need no credentials; the private inbox is not part of the public navigation. These cases use simulated write-backs and are isolated from the password-protected `/ops` inbox, the practice chat and the evaluation API. The free preview loses session state on restart.

## Reading the dashboard

The inbox counts one current case per waybill. **Contacted** counts shipments with a customer reply, excluding a first-turn STOP. **Resolved** counts cases with a verified change or return. The median uses time from the failed attempt to the latest verified resolution on each case. Synthetic and file-based cases use ingestion as the start time. **Rescued** requires both a booking and a delivery, divided by all retained desk cases. The denominator changes as records age out. For a four-week comparison, keep an approved, de-identified cohort ledger outside the short-lived conversation store.

## Decisions and trust boundaries

1. A failed attempt enters the authenticated poller. Deduplicate NDRs, suppress STOP and check fresh carrier status before an opening or reminder. Cases are queued locally. An active or reopened session is needed to see the chat. A queued message provides no evidence of receipt.
2. The operator verifies the customer and issues a random ticket. The link uses a URL fragment that the browser removes from history. The session header never carries an arbitrary shipment field. Public practice state remains in memory, expires in 15 minutes and clears on exit. Evaluation has separate encrypted state and caller-provided credentials.
3. A proposal lives for three minutes. A change invalidates the previous choice. A language-only switch preserves it. Reject ambiguous negation, multiple periods, expired dates, Sundays and dates beyond today plus three IST days. Same-day cutoffs of noon, 17:00 and 21:00 IST are pilot assumptions. Read the address and landmark back, and check the PIN again at confirmation. A payment link request leaves payment unverified.
4. The write key binds tenant, NDR, route and payload. Read after an uncertain result before retrying. Recheck the active session before sending a delayed retry. A dispatched request cannot be recalled. Uncertain receipts enter review. A matching carrier read can reconcile them. STOP takes priority during handoff and pending synchronization.
5. Private records use authenticated AES-GCM encryption with fresh nonces and record binding. STATE_SECRET protects desk data, EVAL_SECRET protects evaluation. Private transcript retention defaults to 24 hours. Expiry removes records on the timer, except pending opt-out reconciliation. Suppression is scoped to tenant and waybill. Retired-event markers suppress reimport of an expired NDR. A new waybill for the same customer needs a verified customer-level suppression service before rollout. Agree retention, access review, deletion and handling of backups before real traffic.

The conversation enforces delivery-only scope through a bounded delivery vocabulary and a separate address check. Unusual valid phrasing can therefore receive a redirect. A distraction clears pending proposals and partial drafts, so a later confirmation cannot authorize the discarded proposal. The carrier boundary independently allowlists the five shipment actions and validates their payloads before sending a write.

## Voice processing and licenses

**Conversation.** The browser offers voice for synthetic practice and reviewer sessions. The customer chooses English, Hindi, Hinglish or Tamil, then explicitly enables the disclosed microphone processor for the conversation. Browser recognition uses the matching locale and may send audio to the browser vendor. Where direct upload is enabled, the customer can select it and consent again. Recognition failure can offer that alternative. Short turns resume after playback. Interrupt, text entry, language changes, end voice and page hiding stop capture. There is no telephone dialing. Browser support, accent handling and code-switching accuracy vary. Review the proposal before confirming.

**Direct upload.** With DEMO_MIC=1 and prepared assets, synthetic sessions send mono 16 kHz PCM16, up to 12 seconds, to the demo server. The default Linux build uses whisper.cpp with Q5_1 tiny for English and small for Tamil. Tamil gets a fixed prompt listing date and period choices without a confirmation. The Hindi and Hinglish path uses [Vosk small Hindi 0.22](https://alphacephei.com/vosk/models) (Apache 2.0) with vosk 0.3.45. Its isolated worker receives PCM through stdin, has no server credentials in its environment and exits after a single turn. Requests cannot select a file or model.

The browser clears its capture buffers after use or interruption. The server clears its PCM buffers on success and failure. Whisper uses a private temporary directory, preferring /dev/shm, and requests removal in a finally block after decoding, errors and timeout. A process or host crash can interrupt cleanup. These measures cannot guarantee erasure from browser internals, operating system caches or backups. Transcripts follow the session retention rules. Audio can contain sensitive information. Use fictional details in the public demo. Uploads require HTTPS or loopback and explicit consent. The server permits one local transcription at a time. A voiced but undecodable practice reply clears the current proposal. Digital silence makes no decision. The server checks the session, version and epoch again after decoding. Explicit STOP has priority. A missed spoken opt-out still requires the STOP button or typed STOP.

**Private desk.** The existing Cloudflare route remains off unless explicitly approved. Enabling it requires WHISPER_APPROVED=1, CF_FREE_ONLY=1, CF_ACCOUNT_ID, CF_API_TOKEN, WHISPER_DAILY_UNITS and WHISPER_CALL_BOUND, with durable budget storage. Verify current prices and rounding. Allocate a conservative per-call upper bound of at least 10 units within the shared free quota. Unmasked audio goes to [Cloudflare Whisper](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/) only after consent. The application discards audio. Missing confidence or probability below 0.8 requires clarification. Clear STOP still suppresses contact.

**Speech output.** Reviewed template speech prefers pre-rendered Piper clips when available. The browser may use a matching voice, including a network voice for public synthetic speech after disclosure. The server can synthesize approved text with espeak-ng 1.0.2, a GPL-3.0-or-later dependency. Private addresses are excluded. Hinglish uses curated Hindi phonetics for speech. Device voices and vendor processing depend on browser settings.

**Build and attribution.** `npm run voice:build` prepares the Linux local ASR and renders the fixed speech inventory. Use Python 3.12 with pip, curl, tar, a C/C++ compiler and CMake. The scripts pin source revisions and SHA-256 hashes for downloads, including model configurations. CMake can be installed temporarily with pip. Weights are downloaded into ignored local directories and are not redistributed in this repository.

| Voice | Model and attribution | Terms |
| --- | --- | --- |
| English | [Lessac medium](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/lessac/medium/MODEL_CARD), Lessac Technologies and Voice Factory International, Blizzard 2013 | [Research license](https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/license.html) for the underlying data excludes commercial use. Review rights before use. |
| Hindi and Hinglish | [Pratham medium](https://huggingface.co/rhasspy/piper-voices/blob/main/hi/hi_IN/pratham/medium/MODEL_CARD), trained by [PravalX](https://github.com/PravalX) using AI4Bharat data | Training data is [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Use this demo voice for noncommercial purposes only. |
| Tamil | [Rasa male medium](https://huggingface.co/tinisoft/piper-ta_IN-rasa_male-medium), published by tinisoft, based on AI4Bharat Rasa by Praveen Srinivasa Varadhan, Ashwin Sankar, Giri Raju and Mitesh M. Khapra | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit the authors and indicate changes. |

The voice cards and underlying data terms govern use. Obtain suitable rights and replace restricted voices before commercial deployment.

**Model review.** The Zoho India RAG adapter needs the ZOHO variables in .env.example. QUICKML_FREE_ONLY=1 means the operator has confirmed paid usage is blocked. Set QUICKML_MONTHLY_TOKENS and QUICKML_CALL_BOUND only when a conservative bound covers input, retrieval and output. Leave at zero when uncertain. The same SQLite database must back every reservation. Missing usage leaves the full amount charged. Any old deployment must be turned off or budgeted independently.

QuickML receives allowlisted scheduling words, language and a reviewed candidate. Other spans are redacted. It cannot edit identifiers, supply consent or submit a tool. One optional fence and one exact flat JSON object are allowed. Extra keys, duplicate fields, invalid actions or disagreement with the draft force clarification. The server supplies consequential wording.

## Deployment and scaling

[Render Free](https://render.com/docs/free) grants 750 instance hours per workspace per calendar month. An idle free web service spins down after 15 minutes and its local disk is ephemeral. Cold starts and the CPU cost of the larger Tamil decoder need measurement on each deployed build. The demo serializes local recognition and rejects overlapping jobs. It has no external transcription quota in direct local mode. [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) lists a shared daily free allocation of 10,000 neurons. Check actual account usage, provider approval and enforceable spending limits before enabling any private inference. Published limits do not establish an account balance.

One process owns the inbox. Shared SQLite reservations cover clients using that file. At 30 calls per minute, 40 list requests and 2,000 separate eligibility reads take at least 68 minutes without retries. That historical backfill misses the 30-minute target. Prioritise fresh failures and negotiate batch eligibility or an incremental authoritative feed.

For horizontal scaling move workflow state and reservations to a transactional shared database. Add a durable outbox, per-shipment locks, delivery callbacks, a verified messaging channel, per-operator login and a comparison cohort. Do not expand the pilot until the opt-out and lost-receipt tests pass against the carrier.
