"""Build short, reviewed demo responses once. No customer text or audio is used."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("PIPER_CACHE", ROOT / ".voice-models"))
OUTPUT = ROOT / ".voices"
PIPER = "https://huggingface.co/rhasspy/piper-voices/resolve/6992629d6fdfcf57cbf19cae34e747a532a390f6/"
TAMIL = "https://huggingface.co/tinisoft/piper-ta_IN-rasa_male-medium/resolve/0b041f8e882b1e6f41f427169be25bcb0e94f352/"
# URL, model SHA256, accompanying config SHA256, supported demo languages.
MODELS = [
    (PIPER + "en/en_US/lessac/medium/en_US-lessac-medium.onnx",
     "5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f",
     "efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0", ["en"]),
    (PIPER + "hi/hi_IN/pratham/medium/hi_IN-pratham-medium.onnx",
     "169964b0871667f6793416d4b35e97357a68ba1ad01df8580c28048989ee7693",
     "b68edd2cd7950dd436314013b7cd12e9699e5a3f6fe5af5af94294cf6aa7b9fd", ["hi", "hinglish"]),
    (TAMIL + "ta_IN-rasa_male-medium.onnx",
     "0df057808d684ce59e3fd1cb02d6bfd5ef860d14a9e3c515c65ca5c61062ce39",
     "b4e9c2b637d80f4a6de1be6ffd6c7ae1bc97a1420698e2bf9df7fedc352488d1", ["ta"]),
]


def verified_file(url, expected):
    target = CACHE / url.rsplit("/", 1)[1]
    if not target.exists():
        tmp = target.with_suffix(target.suffix + ".part")
        subprocess.run(["curl", "--fail", "--location", "--silent", "--show-error",
                        "--proto", "=https", "--retry", "3", "--max-time", "300",
                        "--output", str(tmp), url], check=True)
        if digest(tmp) != expected:
            tmp.unlink()
            raise ValueError("Invalid model download: " + target.name)
        tmp.replace(target)
    if digest(target) != expected:
        raise ValueError("Invalid cached model: " + target.name)
    return target


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def build():
    import onnxruntime as ort
    from piper import PiperVoice
    from piper.config import PiperConfig, SynthesisConfig
    inventory = json.loads(subprocess.check_output([
        "node", "--input-type=module", "-e",
        "import { demoLines } from './voice-copy.js'; "
        "console.log(JSON.stringify(Object.fromEntries(['en','hi','hinglish','ta'].map(l=>[l,demoLines(l)]))))"
    ], cwd=ROOT))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.enable_cpu_mem_arena = False
    for url, weights, config, langs in MODELS:
        model = verified_file(url, weights)
        settings = verified_file(url + ".json", config)
        voice = PiperVoice(config=PiperConfig.from_dict(json.loads(settings.read_text())),
                           session=ort.InferenceSession(str(model), sess_options=options,
                                                       providers=["CPUExecutionProvider"]))
        for lang in langs:
            for key, line in inventory[lang].items():
                clip = hashlib.sha256((lang + chr(0) + line).encode()).hexdigest()
                target = OUTPUT / (clip + ".wav")
                tmp = target.with_suffix(".tmp")
                with wave.open(str(tmp), "wb") as out:
                    voice.synthesize_wav(line, out, syn_config=SynthesisConfig(
                        length_scale=1.0, noise_scale=0.55, noise_w_scale=0.55))
                with wave.open(str(tmp), "rb") as sample:
                    duration = sample.getnframes() / sample.getframerate()
                    if sample.getsampwidth() != 2 or sample.getnchannels() != 1 or not 0.5 < duration < 20:
                        raise ValueError("Invalid voice clip " + lang + " " + key)
                tmp.replace(target)
            print(f"{lang}: {len(inventory[lang])} approved speech clips ready", flush=True)
        del voice


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    OUTPUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as deps:
        try:
            import piper
        except ImportError:
            subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                            "--only-binary=:all:", "--target", deps, "piper-tts==1.4.2"], check=True)
            sys.path.insert(0, deps)
        build()
