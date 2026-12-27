#!/usr/bin/env python3
"""End-to-end Chromium voice smoke test using WAV fixtures as a synthetic mic.

Examples:
  python3 scripts/voice-browser.py --url http://127.0.0.1:3000 \
    --first ../fixtures/en-evening.wav --second ../fixtures/en-yes.wav
  python3 scripts/voice-browser.py --url https://demo.example/

The WAV files are decoded in Chromium and played into a synthetic MediaStream
returned by getUserMedia. This exercises the real browser capture and app upload
path. It does not mock transcription or ASR.
"""
import argparse
import base64
import json
import pathlib
import sys
import time
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:3000')
    parser.add_argument('--first', default='../fixtures/en-evening.wav', help='WAV for the proposed slot')
    parser.add_argument('--second', default='../fixtures/en-yes.wav', help='WAV for confirmation')
    parser.add_argument('--distraction', help='Before confirming, inject unrelated speech and require a safe reset')
    parser.add_argument('--language', choices=['en', 'hi', 'hinglish', 'ta'], default='en')
    parser.add_argument('--slot-phrase', default='evening', help='localized word expected in the proposal')
    parser.add_argument('--executable', help='optional Chromium/Chrome binary path (defaults to Playwright Chromium)')
    parser.add_argument('--timeout', type=int, default=90000)
    parser.add_argument('--headed', action='store_true')
    args = parser.parse_args()
    fixtures = [pathlib.Path(args.first).resolve(), pathlib.Path(args.second).resolve()]
    if args.distraction:
        fixtures.insert(1, pathlib.Path(args.distraction).resolve())
    for path in fixtures:
        if not path.is_file():
            parser.error(f'WAV fixture not found: {path}')
        if path.read_bytes()[:4] != b'RIFF':
            parser.error(f'Fixture is not a RIFF WAV: {path}')
    fixture_data = [base64.b64encode(p.read_bytes()).decode('ascii') for p in fixtures]

    with sync_playwright() as p:
        launch = {'headless': not args.headed, 'args': [
            '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
        ]}
        if args.executable:
            launch['executable_path'] = args.executable
        browser = p.chromium.launch(**launch)
        context = browser.new_context(permissions=['microphone'])
        page = context.new_page()
        # Only the microphone source is synthetic. The app's capture pipeline,
        # audio endpoint, and configured transcriber remain real.
        page.add_init_script("""(() => {
          let ctx, output;
          Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true,
            value: async () => {
              ctx ||= new AudioContext({sampleRate: 48000});
              if (ctx.state === 'suspended') await ctx.resume();
              output ||= ctx.createMediaStreamDestination();
              window.__playMic = async (encoded) => {
                const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
                const decoded = await ctx.decodeAudioData(raw.buffer);
                const src = ctx.createBufferSource();
                src.buffer = decoded;
                src.connect(output);
                src.start();
              };
              return output.stream;
            }
          });
        })()""")
        uploads = []
        page.on('request', lambda req: uploads.append(time.monotonic())
                if req.url.endswith('/api/customer/audio') else None)
        page.set_default_timeout(args.timeout)
        started = time.monotonic()
        page.goto(args.url, wait_until='domcontentloaded')
        page.locator('#locale').select_option(args.language)
        with page.expect_response(lambda r: r.url.endswith('/api/customer')) as event:
            page.locator('#start').click()
        initial = event.value.json()
        if not (initial.get('demo') and initial.get('audioProvider') == 'local'):
            raise AssertionError('Requires a synthetic practice session with local recognition')
        page.locator('#call').click()
        status = page.locator('#status')
        status.filter(has_text='Ready').wait_for()
        if page.evaluate("typeof window.__playMic !== 'undefined'") or uploads:
            raise AssertionError('Microphone opened before consent')
        settings = page.locator('#voiceOptions summary')
        if settings.is_visible():
            settings.click()
        if page.locator('#inputChoice').is_visible():
            page.locator('#voiceInput').select_option('upload')
        page.locator('#consent').click()
        times = []
        expected = args.slot_phrase.lower()
        turn_ids = set()
        for number, wav in enumerate(fixture_data, 1):
            status.filter(has_text='Listening · Up to').wait_for()
            with page.expect_response(lambda r: r.url.endswith('/api/customer/audio')) as event:
                page.evaluate('(wav) => window.__playMic(wav)', wav)
            reply = event.value
            if reply.status != 200:
                raise AssertionError(f'Audio turn {number} returned HTTP {reply.status}')
            state = reply.json()
            latency = time.monotonic() - uploads[-1]
            turn = reply.request.headers.get('x-turn')
            if not turn or turn in turn_ids or len(uploads) != number:
                raise AssertionError('Unexpected number or identity of microphone uploads')
            turn_ids.add(turn)
            if state.get('silence') or state.get('lang') != args.language:
                raise AssertionError('No usable speech or unexpected language switch')
            last = state['messages'][-1]
            if last['from'] != 'agent' or not state.get('naturalVoice'):
                raise AssertionError('Expected a neural reply')
            if (number == 1 or not args.distraction) and expected not in last['text'].lower():
                raise AssertionError(f'Turn {number} did not read back the expected slot')
            if number == 1:
                if state.get('proposal') != 'reattempt' or state['phase'] != 'open' or state.get('outcome'):
                    raise AssertionError('Expected a proposal without a committed action')
                spoken = {'shaam': 'शाम', 'subah': 'सुबह', 'dopahar': 'दोपहर'}.get(expected, expected)
                if spoken not in state.get('speechText', '').lower():
                    raise AssertionError('Spoken proposal does not match the requested slot')
            elif args.distraction:
                if state['phase'] != 'open' or state.get('proposal') or state.get('outcome'):
                    raise AssertionError('A distraction or stale confirmation changed the shipment')
            elif state['phase'] != 'closed' or state.get('outcome') != 'reattempt':
                raise AssertionError('Confirmation did not close the practice booking')
            def acknowledged(response):
                if not response.url.endswith('/api/customer/playback') or not response.ok:
                    return False
                data = response.request.post_data_json
                return data.get('id') == turn and data.get('status') == 'played'
            page.wait_for_event('response', predicate=acknowledged)
            times.append({'upload_to_response_s': round(latency, 2),
                          'playback_completed_s': round(time.monotonic()-started, 2),
                          'neural': state.get('naturalVoice', False)})
        if args.distraction:
            page.locator('#stop').click()
            page.locator('#subtitle').filter(has_text='Opted out').wait_for()
        else:
            status.filter(has_text='Complete').wait_for()
            page.locator('#subtitle').filter(has_text='closed').wait_for()
            page.locator('#hangup').click()
        if len(uploads) != len(fixtures):
            raise AssertionError('Duplicate audio upload')
        page.locator('#voice').wait_for(state='hidden')
        print(json.dumps({'result': 'PASS', 'language': args.language, 'slot': expected,
                          'synthetic_mic': True, 'distraction': bool(args.distraction), 'uploads': len(uploads), 'turns': times},
                         indent=2, ensure_ascii=False))
        context.close()
        browser.close()


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'FAIL: {type(error).__name__}: {error}', file=sys.stderr)
        sys.exit(1)
