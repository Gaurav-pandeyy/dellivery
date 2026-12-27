# Seven-minute walkthrough

Open the [public operations demo](https://dellivery-ndr-recovery-uw3a.onrender.com/review) without signing in. A fresh browser session gets 15 synthetic shipments. Keep both tabs in the same browser profile. To start over, open a fresh private browsing session. For an offline walkthrough, run `npm ci --ignore-scripts` then `npm start` with the defaults and open the [local public demo](http://127.0.0.1:3000/review). For each case, select the shipment, choose **Open customer chat**, then **Launch secure chat in a new tab**. Keep the desk open alongside it.

| Time | Demonstration | What to check |
| --- | --- | --- |
| 0–1 min | Show the five failure reasons and filter for **Unreachable**. Select `DEMO-4100`. | The desk shows the opening, events and current state. A queued greeting alone leaves Contacted at zero. |
| 1–2 min | Send “நாளை காலை வேண்டாம், நாளை மாலை கொண்டு வாருங்கள்.” Select one offered evening and reply “ஆம்”. | The first turn asks for one window. Check the specific date and evening in IST before confirming. Timeline shows confirmation, write and verification. |
| 2–3 min | Compare Resolved and Rescued. Click **Simulate delivery**. | One verified booking counts as resolved. Only after delivery does the rescue rate reach 1/15, or 6.7%. A missing cost stays blank. |
| 3–4 min | Open `DEMO-4101`. Use **Address form** with 12 Demo Road, Blue Gate, Pune and 111111. Send just 411001 in chat, then confirm with “हाँ”. | The local simulator rejects the first PIN. Check that the read-back preserves the house, street, landmark and city. The next step asks for a window. |
| 4–5 min | On that case choose **Take over**, send **Ask for a window**, then **Resume automation**. Send STOP from the chat. | Check both tabs and Timeline. The operator controls replies during takeover. STOP ends outreach silently. |
| 5–6 min | On `DEMO-4104` ask for a discount, then request a payment link and confirm. | No concession. The carrier simulator records a pending link request. Payment remains unverified. |
| 6–7 min | Show [test evidence](testing.md) and explain a lost write response. | Read back the shipment before retry. A matching receipt ends the operation. Escalate uncertainty before creating a competing instruction. |

For an optional administrator-only silence demo (not required for submission), use the local `/ops` inbox on a separate run with `REMINDER_MINUTES=0.5` and `HANDOFF_MINUTES=1` in `.env`. Open an untouched case immediately. One reminder and an in-browser call offer appear on the first timer check after 30 seconds. The next threshold moves the conversation to review after a minute. Reset these values afterwards. Default thresholds are 30 and 90 minutes. Customer links last 15 minutes, so a later visit needs a new verified link. Public practice sessions skip reminders and stay separate from the desk.

## Voice conversation

Open [practice chat](https://dellivery-ndr-recovery-uw3a.onrender.com/), choose a language and start **Voice conversation**. Use fictional details. Review the microphone processor and select **Direct audio upload** to exercise server transcription where available. Agree to enable listening. If tomorrow is bookable, say “Tomorrow evening, please.” Check that the spoken weekday and period match the on-screen proposal. Say “Yes, that works” only if both are correct. Practice saves a simulated choice. No carrier action or telephone call occurs.

For Hindi try “कल शाम को डिलीवरी कर दीजिए” followed by “हाँ, ठीक है”. For Tamil compare “நாளை மாலையில் வாருங்கள்” with “நாளை மதியம் கொண்டு வாருங்கள்” in separate conversations. Check that the first reads back evening and the second afternoon. If speech is unclear, repeat the whole day and window or tap the choice. Try **Interrupt**, **Replay** and **End voice**. Use **STOP** to opt out. Ending voice only stops listening. Some short spoken opt-outs are missed.

## If Ritu reports a wrong reschedule

> Ritu, I’m sorry we gave the courier the wrong window. I’ll ask dispatch to hold this attempt and protect the courier from a duplicate run. I’ll compare what the customer confirmed with the time we showed them, the carrier record and the courier’s run sheet. If they disagree, I’ll get dispatch to correct the existing instruction. If the customer’s choice is unclear, the desk will confirm it first. I’ll update you in 30 minutes with the impact and what we’ve contained.

Put any open case under human control. For a closed booking, escalate directly to dispatch. The console cannot reverse a booking. Preserve the restricted timeline, check IST conversion, stale confirmations and retries, and review similar cases by language and release. Pause the affected automation if the problem can recur. Reproduce it with synthetic data, add a regression test and verify the correction on one controlled shipment before resuming. Respect opt-outs during investigation.

## Why this scope

Five days went to safe confirmations, carrier reconciliation and operator intervention. The browser keeps the workflow demonstrable without a paid channel. It needs an active session for outreach. The rule-based agent handles a bounded vocabulary and asks for clarification when uncertain. The optional model can check a scheduling draft. Only the server can authorize an action. The [architecture audit](architecture.md) covers limits on throughput, retention and voice.

## Week one in a real rollout

1. Agree the 31% baseline denominator, final status feed and operating hours with Ritu. Assign eligible shipments within brand, region and failure reason to the pilot or the existing desk workflow. Keep assignment stable across repeat attempts. Honour STOP in both groups.
2. Each day report time to first delivered message, share reached within 30 minutes, distinct replies, median and p90 time to verified resolution, unresolved backlog and human workload. Break down by language and reason. Track feed lag, PIN failures, retries and uncertain receipts. Stop the affected workflow on any duplicate, wrong-shipment update or contact after STOP.
3. Compare both original groups once delivery outcomes mature. Report completed returns over the agreed COD denominator and deliveries over completed re-attempts. Show pending shipments separately. The four-week targets are RTO below 24%, re-attempt success above 70% and median resolution under two hours.
4. Divide channel, inference, infrastructure and allocated desk costs by verified rescued shipments. Investigate costs above ₹10 per rescue. Estimate incremental deliveries against the control rate before attributing ₹150–200 in avoided freight to each prevented return. A first-week booking count cannot establish that saving.
