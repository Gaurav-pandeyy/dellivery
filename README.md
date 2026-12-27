# Dellivery · NDR recovery desk

A failed cash-on-delivery attempt opens a conversation in English, Hindi, Hinglish or Tamil. A customer can correct the issue, review the proposed change, and confirm it. The rule-based agent checks the carrier receipt or reads the shipment back before reporting success. Browser voice conversations are available for synthetic practice when microphone processing is enabled. Private transcription and model review remain gated.

[Try the operations demo](https://dellivery-ndr-recovery-uw3a.onrender.com/review) · [Practice chat](https://dellivery-ndr-recovery-uw3a.onrender.com/) · [Operator sign-in](https://dellivery-ndr-recovery-uw3a.onrender.com/ops) · [Health](https://dellivery-ndr-recovery-uw3a.onrender.com/api/health)

[Discovery](docs/discovery.md) · [Architecture and gap audit](docs/architecture.md) · [Evaluation results](docs/testing.md) · [Walkthrough and incident response](docs/walkthrough.md)

| Surface | What changes |
| --- | --- |
| Public operations demo | Explore 15 synthetic shipments, launch a customer chat and take over. Each browser session has an isolated desk. No login required. |
| Public practice chat | Records simulated availability for one session. No carrier requests or desk records. |
| Private operator inbox | Uses 15 synthetic cases by default. The desk polls and writes to the challenge sandbox only when configured with a dedicated tenant. |
| Evaluation API | Uses the caller’s sandbox key for that conversation. These cases remain separate from the operator inbox. |

## Run the pilot

Use Node 24 or Node 22.14+. Install the locked dependencies first. Node provides HTTP, Web Crypto and SQLite. An experimental SQLite warning is expected on some versions.

```sh
npm ci --ignore-scripts
npm test
npm start
```

Open the [operations demo](http://127.0.0.1:3000/review), [practice chat](http://127.0.0.1:3000/) or [operator inbox](http://127.0.0.1:3000/ops). Local defaults use loopback, 15 synthetic examples and in-memory state. Use fictional information.

1. Filter the desk for Unreachable. Choose **Open customer chat** and then **Launch secure chat in a new tab**. Leave both tabs open.
2. Request a valid window. Try “Kal shaam delivery kar do” if tomorrow is not Sunday. Check the date, period and reference to the current address before replying “Haan”. Inspect the timeline. Use **Simulate delivery** to count a rescue in local mode.
3. In an address case, submit the house number, street, landmark, city and PIN through the form. Review and confirm. Take over, send a reviewed response, then resume automation.
4. Choose **Voice conversation** in the browser. Select the language, review the microphone processor disclosure and agree to enable listening. Short turns resume automatically after the agent speaks. Use **Interrupt**, **Replay** or **End voice** at any time. Type or tap a reply as an alternative. No telephone call or WhatsApp message is placed.

For local synthetic voice input on Linux, prepare the assets before starting the server.

```sh
npm run voice:build
DEMO_MIC=1 npm start
```

The build uses Python 3.12, pip, curl, tar, a C/C++ toolchain and CMake (or pip-installed CMake). It downloads pinned, SHA-256-verified Piper voices, multilingual Whisper weights and a Hindi Vosk model and builds whisper.cpp. Downloads require network access. Generated clips and model caches are ignored by Git. See [voice licenses and privacy](docs/architecture.md#voice-processing-and-licenses). Microphone access requires HTTPS or loopback.

The browser can use its own speech recognition service, which may send audio to the browser vendor. Where enabled, **Direct audio upload** sends short recordings to the demo server. The default Linux build uses Whisper tiny for English, Whisper small for Tamil and Vosk for Hindi and Hinglish. The choice and consent are shown before capture. Browser support, recognition quality, and voice availability vary. Private desk sessions retain the separately approved Cloudflare gate.

## Reproduce the evaluation

Extract the private [v1.1 pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) outside Git or into the ignored pack directory. Never commit its contents.

```sh
npm run evaluate -- ../pack
```

The [result file](docs/evaluation.json) reports 300/300 checks on the supplied development examples. See [scope and limitations](docs/testing.md) before interpreting this number. The mock deliberately loses every successful write response. For a full local inbox set `PACK_PATH=../pack/ndr_events.jsonl` in a local .env file. Use a fresh database for every data source. The local simulator accepts six-digit PINs starting with 1–8 except 111111. Actual serviceability comes from the carrier only.

## Evaluation API

The public base is `https://dellivery-ndr-recovery-uw3a.onrender.com`. The deployment blueprint sets ENABLE_EVAL=1 and generates EVAL_SECRET. With the flag off the routes return 404. POST JSON and preserve conversation_id privately.

| Method and path | Body | Result |
| --- | --- | --- |
| POST /api/eval/conversations | `{"awb":"<sandbox awb>","tms_api_key":"<sandbox key>"}` | `{"conversation_id":"…","messages":[{"text":"…"}]}` |
| POST /api/eval/conversations/{id}/messages | `{"text":"…"}` | `{"messages":[{"text":"…"}]}` after any write and verification |
| GET /api/health | None | Liveness, independent of TMS availability |
| POST /api/wake | JSON and configured bearer credential | Wake the authenticated poller. A notification cannot write a shipment. |

An empty messages array means silence. A busy turn may return 409. After a transient 503 retry the same input. The evaluator uses only the caller's sandbox key and encrypted state. Sessions expire after 24 hours or earlier if the ephemeral preview restarts.

## Hosting and operator access

[Render configuration](render.yaml) · [Deploy another preview](https://render.com/deploy?repo=https://github.com/Gaurav-pandeyy/dellivery) · [Render Free limits](https://render.com/docs/free)

The free preview runs tests during build and generates separate random credentials. For the private inbox at `/ops`, use username **ops** with the generated OPS_PASSWORD from the service's Environment settings. Never publish these values. The preview has synthetic desk data and a separate evaluator. It can sleep, restart and lose local state. Keep it active during a walkthrough. The blueprint disables automatic deployments. Deploy a tested commit intentionally. Check the commit in Render and compare it with the `X-Release-Commit` header from `GET /api/health` when Render supplies a Git SHA. The health body alone only checks liveness.

For a private sandbox run, copy .env.example to .env. Configure independent random secrets of at least 32 characters for STATE_SECRET, EVAL_SECRET and OPS_PASSWORD. Configure TLS, redacted proxy logs, request limits and one Node process per tenant. Use HOST=0.0.0.0 behind a reverse proxy and set DB_FILE on a protected persistent volume. A Dockerfile is included. Do not put secrets into the image.

The adapter targets the [challenge TMS](https://d2fx6o52qv8n2b.cloudfront.net/). Run `npm run sandbox` only for an intentional check. This creates a fresh mock tenant, exercises a Tamil correction, books one test shipment, repeats confirmation and checks the final window. For an intentional test of all five outcomes through Render, see [live checks](docs/testing.md#live-checks). Both commands keep credentials and waybills out of their output.

For ongoing polling, provision a dedicated mock tenant via POST /v1/sandbox/tenants with a JSON name. Put its api_key in PILOT_TOKEN in the hosting secret manager. The service polls open and closed reports at startup and every five minutes. Verify identity through a trusted channel before granting a customer the 15-minute shipment link. Never send the link to an unverified recipient.

External inference is disabled by default. [Provider approval, billing limits and privacy controls](docs/architecture.md) describe enabling it safely. Set COHORT_COST_INR only for the same cohort and time period as the dashboard.

## Voice checks

The demo prefers pre-rendered Piper clips for reviewed speech. A matching browser voice or server espeak-ng can be used when a clip is unavailable. Hinglish stays Roman on screen and uses curated Hindi phonetics for speech. Private addresses are excluded from speech. Run `npm run voice:check` for isolated local checks or `npm run voice:check -- --hosted` for the public synthetic demo. These checks verify WAV payloads and language switching without contacting the TMS.

Use [the microphone test guide](docs/testing.md#microphone-validation) for actual decoder comparisons and a Chromium conversation with synthetic microphone input. Recognition varies, particularly on short confirmations and spoken opt-outs. Verify the day and window before confirming. Use the **STOP** button if speech does not register. The practice conversation never modifies a carrier shipment.
