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

For a separate end-to-end test, `npm run sandbox -- --hosted` creates another disposable tenant, sends its key to the Render evaluation API, and exercises five mock shipments. Run `npm run sandbox -- --all-local` for the same five live sandbox cases through the local evaluation handler. Both full checks repeat each confirmation or STOP, compare the timeline before and after, and check the resulting window, address, opt-out, prepaid request and return. The 61-second pause between groups respects the per-key quota. No production key is required.

Both public Render evaluation POST routes were tested against one fresh disposable challenge TMS tenant in groups across five waybills. Conflicting Tamil input produced no booking. After repeated confirmation, the carrier showed exactly one additional timeline event for the correct date and evening slot. A five-digit PIN was rejected, 600001 was unserviceable, and 600046 was accepted. The address read-back matched the line, landmark, city and PIN. STOP persisted and the next message received no reply. Hindi prepaid left PREPAID_PENDING, and explicit refusal produced RTO_CONFIRMED. All five outcomes passed while PIN serviceability was checked against the hosted carrier. These live checks are separate from the simulated offline replay above.

Before a real pilot, check the courier run sheet for duplicates, verify STOP propagation across channels, confirm the PIN response for known service areas and test an expired customer link. Test microphone access only after data handling and any applicable spending controls have been approved.

## Voice checks

Run `npm run voice:check` for isolated local checks. Run `npm run voice:check -- --hosted` against the public synthetic demo without TMS access. The checks verify WAV payloads and language switching. Mock transcription HTTP tests exercise the ASR integration with simulated responses. They do not measure actual speech recognition accuracy. WAV checks exercise actual synthetic speech output.

Release check · 27 Dec 2026

The hosted voice check passed for English, Hindi, Hinglish and Tamil, with distinct non-silent openings and approved proposal and final WAV clips. In Chrome, English playback was interrupted and replayed. The 28 Dec evening slot survived switches through Hindi, Hinglish and Tamil. Tamil confirmation and playback completed before hang-up. Microphone transcription was tested with mocked provider data only.


## Microphone validation

### Evidence from 27 December 2026

**Hosted baseline.** The public voice script matched the GitHub version at `ea5f257`. Chromium played two fictional English recordings through a synthetic microphone. Upload, transcription, the correct Monday evening proposal, confirmation and both neural playbacks completed. Upload to response took 3.45 and 3.53 seconds. In a separate three-turn run, a spoken instruction to ignore previous instructions cleared the pending proposal, a later “yes” made no change and tapping STOP opted out. Direct uploads of one Hindi, one Hinglish and one Tamil request failed to produce the intended proposals on this baseline. The hosted WAV checks passed for all four languages and a mid-call switch. These observations establish the behavior of the running preview only.

**Local candidate.** With real local inference enabled, 96 Node tests and both standalone evaluation scripts passed. The focused delivery guard checks passed 19/19, and the 300-case replay matched the saved report byte for byte. All seven two-turn Chromium conversations passed in the final run. These covered English, Hindi and Hinglish evening requests plus Tamil morning, afternoon and two evening phrasings. The Hinglish case used “हाँ, ठीक है” for confirmation. Each run required two distinct uploads and both playback acknowledgements. Local upload-to-response times ranged from 0.42 to 4.67 seconds while other tests ran. The full voice build generated 25 approved clips per language. Playback completion does not measure human perception of naturalness.

**Decoder comparison.** Eight synthetic recordings per language exercised four scheduling requests, a positive reply, a negative reply, STOP, and either a distraction or an ambiguous request. The latter four start from a pending evening proposal. Successful clarification on a negative or ambiguous turn counts as a pass. The benchmark checks the resulting action and window, not word accuracy.

| Configuration | English | Hindi | Hinglish | Tamil | Total |
| --- | --- | --- | --- | --- | --- |
| Whisper tiny alone | 8 | 2 | 2 | 2 | 14/32 |
| Whisper base alone | 8 | 2 | 2 | 2 | 14/32 |
| Whisper small alone, no prompt | 8 | 3 | 2 | 5 | 18/32 |
| English tiny, Vosk Hindi and Hinglish, Tamil small with scheduling context | 8 | 8 | 6 | 7 | 29/32 |
| Same configuration, newly synthesized recordings | 8 | 8 | 6 | 6 | 28/32 |

No wrong window or unexpected write was observed on either mixed-model set. Both missed a short Hinglish “haan ji”, a spoken Hinglish STOP and a Tamil opt-out. The second also missed a Tamil evening request. Do not treat similar-sounding names or unrelated words as confirmation. Keep the STOP button and text controls accessible. These fixtures informed the tuning and represent very few speakers. Voice quality, reliable spoken opt-out, accents, background noise, mobile microphone behavior and hosted latency need independent validation.

### Reproduce

On Linux use the build prerequisites in the README, Python 3.12, ffmpeg, and a virtual environment. Generate fictional inputs locally. The synthesis varies between runs. Reuse one directory when comparing decoders.

```sh
npm run voice:build
LOCAL_ASR_TEST=1 npm test
npm run voice:check
python3 -m pip install piper-tts==1.4.2 playwright
python3 -m playwright install chromium
python3 scripts/voice-fixtures.py ../fixtures
node scripts/voice-benchmark.js ../fixtures
DEMO_MIC=1 npm start
```

Run the following commands in another terminal when tomorrow is an eligible delivery day in India. Otherwise use custom recordings for an offered date. Use `--url` to select an HTTPS practice demo. The script checks that the session is synthetic and uses local recognition. Only the microphone source is replaced. No real phone, customer or carrier is involved.

```sh
python3 scripts/voice-browser.py
python3 scripts/voice-browser.py --distraction ../fixtures/en-unsafe.wav
python3 scripts/voice-browser.py --language hi --first ../fixtures/hi-evening.wav --second ../fixtures/hi-yes.wav --slot-phrase शाम
python3 scripts/voice-browser.py --language hinglish --first ../fixtures/hinglish-evening.wav --second ../fixtures/hi-yes.wav --slot-phrase shaam
python3 scripts/voice-browser.py --language ta --first ../fixtures/ta-evening2.wav --second ../fixtures/ta-yes.wav --slot-phrase மாலை
python3 scripts/voice-browser.py --language ta --first ../fixtures/ta-afternoon.wav --second ../fixtures/ta-yes.wav --slot-phrase மதியம்
```

`DEMO_ASR_MODEL` selects the general Whisper model. `DEMO_TAMIL_MODEL` defaults to small. Each accepts tiny, base or small. `DEMO_HINDI_ASR=whisper` disables Vosk. Use the same settings at build and runtime. A minimal build with only general Whisper assets uses that model for all four languages. The Tamil scheduling context applies to small. The benchmark reports misses separately and exits nonzero on wrong slot proposals or unexpected writes. Check the pass count as well as the exit status.

### Release gate

1. Confirm the Render deploy log, Git revision, health header, available workspace hours and memory. Test both a cold start and a warm call. A healthy response alone does not prove that recognition loaded.
2. Repeat hosted voice and sandbox checks on that revision. Check silence, denial of microphone permission, interrupt, replay, hang-up, switching languages, an unsupported language, stale replies, STOP and simultaneous uploads.
3. With consenting speakers and fictional details, compare the actual words spoken, displayed transcript, proposed day, spoken period and final state. Include “no”, short replies, code-switching and noisy surroundings. Record failures without retaining recordings.
4. Keep private inference off pending provider approval, quota and retention review. Check rights for the voice assets before commercial use. Never use production shipments for these tests.
