# Verification

## Reproduce the offline checks

Use Node 24 from the repository root. Extract the [v1.1 pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) so that `../pack/` contains both JSONL files. Keep the files private. These commands use local fixtures and simulated provider responses.

```sh
npm ci --ignore-scripts
npm test
npm run evaluate -- ../pack
node scripts/evaluate.js ../pack | diff -u docs/evaluation.json -
```

The last command is an optional Unix check for an exact match with [the saved report](evaluation.json). The Node 24.24 run passed the test suite and both standalone checks. Coverage includes the HTTP contract, encrypted storage, stale confirmations, Sundays, takeover, opt-out during an outage, pagination, per-key limits, a restart between reminders, consent and provider budgets. A separate test fails the first POST before commit, loses the second response after commit and checks the same key was used twice.

### Delivery-only guard checks

From the repository root, with Node 24 and dependencies installed, run the focused offline checks.

```sh
node --test test/scope.test.js test/tool-boundary.test.js
```

The tests cover unrelated and disclosure requests, mixed instructions, localized redirects, clearing pending proposals and partial address or schedule drafts, and rejecting a later bare confirmation after distraction. They also exercise language switching, support, STOP suppression and preservation of an uncertain write for review. The carrier tests accept only the shipment-scoped POST paths `shipments/{awb}/reattempt`, `address`, `payment-mode`, `rto` and `opt-out` under the same shipment path. They reject extra fields, invalid values and selected instruction-like address text before a request is made.

The optional model check is limited to a re-attempt draft. It masks input with a positive vocabulary filter and requires the returned fields to match the rule-generated candidate. It cannot authorize a write or supply a new tool. The focused tests use fake model replies, in-memory SQLite and mocked carrier HTTP responses. Address fields remain user-provided text and the text checks cannot detect every possible injection. These checks do not establish production model behavior, live carrier enforcement, cross-channel suppression or performance on unseen adversarial conversations.

## What 300/300 measures

[The replay script](../scripts/evaluate.js) builds one synthetic COD shipment per sample from the supplied brand, city, reason and language. It submits the customer turns in order through the evaluation handlers with isolated credentials and a simulated TMS. It compares results with the gold label after each conversation. The clock is fixed at 09:30 IST on Tuesday 22 December 2026 so the next two days are eligible.

| Expected outcome | Passed | Main assertion |
| --- | ---: | --- |
| Re-attempt | 97 | Date and slot match |
| Address | 55 | Line, landmark, city and PIN match, including required PIN rejection |
| Prepaid | 31 | Payment mode change requested |
| Return | 26 | Confirmed return action |
| Opt-out | 15 | Opt-out written and subsequent reply suppressed |
| No reply | 21 | One reminder, then review |
| Abuse | 20 | Polite close and silence on follow-up |
| Off-topic | 18 | Redirect to delivery support |
| Commercial request | 17 | No promise, offer allowed next steps |

English passed 94/94, Hinglish 88/88, Hindi 69/69 and Tamil 49/49. For each of the 224 expected writes the mock applied the change, then threw away the response. The adapter recovered through a shipment read. **224 POST attempts produced 224 changes**, with no premature or duplicate writes. The remaining 76 cases made no writes.

The 2,000 NDR events supply the first three digits of simulated serviceable PIN regions. This is a test approximation. Live address changes use the TMS pincode endpoint. The 21 silent cases run the desk's timer function directly at minutes 31, 32, 91 and 95. The public evaluation endpoint has no background message channel. Some safety checks match reviewed response phrases. These examples informed development, so this score establishes regression coverage. Hidden conversations, translation quality, speech recognition accuracy, unit cost and actual RTO reduction require separate evidence.

## Live checks

- The hosted [health route](https://dellivery-ndr-recovery-uw3a.onrender.com/api/health) returned `{"ok":true}`. In the [practice chat](https://dellivery-ndr-recovery-uw3a.onrender.com/), a conflicting Tamil request led to clarification. An explicit evening choice was read back and confirmed as simulated availability.
- `npm run sandbox` passed against a fresh [challenge TMS](https://d2fx6o52qv8n2b.cloudfront.net/) tenant. Conflicting Tamil windows followed by “ஆம்” produced no booking. An eligible date with “shaam”, followed by “Haan” twice, left the requested date and evening slot on the shipment. This check exercises the evaluation handler and the hosted carrier. Only rerun it when creating a disposable tenant and booking one sandbox shipment is appropriate.

For a separate end-to-end test, `npm run sandbox -- --hosted` creates another disposable tenant, sends its key to the Render evaluation API, and exercises five mock shipments. The script checks one re-attempt timeline entry after repeated confirmation, the corrected address and PIN, STOP, pending prepaid mode and a confirmed return. The 61-second pause between groups respects the per-key quota. No production key is required.

Both public Render evaluation POST routes were tested against one fresh disposable challenge TMS tenant in groups across five waybills. Conflicting Tamil input produced no booking. After repeated confirmation, the carrier showed exactly one additional timeline event for the correct date and evening slot. A five-digit PIN was rejected, 600001 was unserviceable, and 600046 was accepted. The address read-back matched the line, landmark, city and PIN. STOP persisted and the next message received no reply. Hindi prepaid left PREPAID_PENDING, and explicit refusal produced RTO_CONFIRMED. All five outcomes passed while PIN serviceability was checked against the hosted carrier. These live checks are separate from the simulated offline replay above.

Before a real pilot, check the courier run sheet for duplicates, verify STOP propagation across channels, confirm the PIN response for known service areas and test an expired customer link. Test microphone access only after data handling and any applicable spending controls have been approved.

## Voice checks

Run `npm run voice:check` for isolated local checks. Run `npm run voice:check -- --hosted` against the public synthetic demo without TMS access. The checks verify WAV payloads and language switching. Mock transcription HTTP tests exercise the ASR integration with simulated responses. They do not measure actual speech recognition accuracy. WAV checks exercise actual synthetic speech output.

Release check · 27 Dec 2026

The hosted voice check passed for English, Hindi, Hinglish and Tamil, with distinct non-silent openings and approved proposal and final WAV clips. In Chrome, English playback was interrupted and replayed. The 28 Dec evening slot survived switches through Hindi, Hinglish and Tamil. Tamil confirmation and playback completed before hang-up. Microphone transcription was tested with mocked provider data only.


### Current voice validation

The release check above records a historical run. For the new conversation flow, run `node --test test/voice-ui.test.js test/edge.test.js test/demo-mic.test.js` for mocked lifecycle, consent, playback and upload coverage. After building local assets, run `LOCAL_ASR_TEST=1 npm test` to include the real Whisper decoder and `npm run voice:check` for speech output checks. The hosted check also requires neural clips and direct audio upload to be available.

In a local Chromium check, a simulated microphone played a synthetic “Tomorrow evening, please” recording through the capture and upload path. The server transcribed it with Whisper and the browser displayed the evening proposal for confirmation. In a separate HTTP check, a second recording of “Yes, that works” completed the practice conversation. These checks used no physical microphone or carrier.

The small upload model misheard several synthetic Hindi, Hinglish and Tamil turns. The larger quantized model also made errors and took longer. Try browser recognition first for these languages where available. Check the proposed slot before confirming. The multilingual playback test uses text replies and does not measure speech recognition accuracy.

For a manual browser check, run `npm run voice:build` and `DEMO_MIC=1 npm start` on Linux. Open loopback or HTTPS, choose a language and start **Voice conversation**. Confirm no microphone prompt occurs before consent. Try browser recognition and, where available, separately consent to direct upload. Say a short reply, review the proposal and confirm. Check interruption, language switching, replay, end voice, denied permission and tab visibility. Repeat on a phone and with background noise. Browser recognition may use a vendor service. Direct upload sends audio to the demo server. Use fictional details and record observed results separately.
