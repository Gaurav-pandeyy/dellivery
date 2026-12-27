"""Prepare Vosk once or decode one bounded demo turn from stdin, entirely offline."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1] / '.asr' / 'hi'
MODEL = 'vosk-model-small-hi-0.22'
DIGEST = '7c50a10866889f0ac21d912c20537a055a597ed09fc1d3e5bcd798f9f0017e48'
READY = ROOT / '.ready'


def prepare():
    ROOT.mkdir(parents=True, exist_ok=True)
    READY.unlink(missing_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / 'model.zip'
        subprocess.run(['curl', '-fsSL', '--proto', '=https', '--retry', '3', '--max-time', '300',
                        '-o', str(archive), 'https://alphacephei.com/vosk/models/' + MODEL + '.zip'],
                       check=True)
        with archive.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != DIGEST:
                raise ValueError('Invalid Hindi model download')
        with zipfile.ZipFile(archive) as weights:
            weights.extractall(ROOT)
    subprocess.run([sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check',
                    '--upgrade', '--target', str(ROOT / 'lib'), 'vosk==0.3.45'], check=True)


def main():
    building = sys.argv[1:] == ['--prepare']
    if building:
        prepare()
    sys.path.insert(0, str(ROOT / 'lib'))
    from vosk import Model, KaldiRecognizer, SetLogLevel
    SetLogLevel(-1)
    model = Model(str(ROOT / MODEL))
    if building:
        READY.write_text(DIGEST)
        print('Offline Hindi recognizer ready')
        return
    rec = KaldiRecognizer(model, 16000)
    rec.SetWords(True)
    data = sys.stdin.buffer.read(384001)
    if not 6400 <= len(data) <= 384000 or len(data) % 2:
        raise ValueError('Invalid audio length')
    rec.AcceptWaveform(data)
    result = json.loads(rec.FinalResult())
    print(json.dumps(result.get('result', []), ensure_ascii=False))


if __name__ == '__main__':
    main()
