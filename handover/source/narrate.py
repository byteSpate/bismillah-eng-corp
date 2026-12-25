"""Makes the Bangla narration for one film: reads its captions, writes voice/<app>/NN.mp3 and voice/<app>.json.
Usage: python narrate.py inventory|engineering   (needs edge-tts and imageio-ffmpeg; sends the caption text to Microsoft's voice service)"""
import asyncio, hashlib, json, re, subprocess, sys
from pathlib import Path
import edge_tts, imageio_ffmpeg

VOICE = 'bn-BD-PradeepNeural'
here = Path(__file__).parent
app = sys.argv[1]
src = (here / f'{app}.demo.ts').read_text(encoding='utf8')
out = here / 'voice' / app
out.mkdir(parents=True, exist_ok=True)


def lines():
    """(key the film looks up, text) for every caption and title card, in order."""
    for m in re.finditer(r"d\.(say|card)\('([^']*)'(?:, '([^']*)')?|d\.as\([^']*(?:'\d+', \w+|\w+, \w+), '([^']*)', '([^']*)'", src):
        if m[1] == 'say':
            yield m[2], m[2]
        else:
            a, b = (m[2], m[3]) if m[1] else (m[4], m[5])
            yield f'{a}|{b}', f'{a}। {b}'


def spoken(t):
    t = t.replace('বিসমিল্লাহ ইঞ্জিনিয়ারিং কর্পোরেশনের ', '')  # the company name is never sent
    t = re.sub(r'^[০-৯]+\. ', '', t)
    t = re.sub(r'(?<=[০-৯]),(?=[০-৯])', '', t)
    return t.replace('%', ' শতাংশ').replace(': ', ', ')


async def main():
    todo = list(dict(lines()).items())
    assert not any('বিসমিল্লাহ' in spoken(t) for _, t in todo)

    async def one(i, key, text):
        """One line at a time, with a pause: the service closes the connection when it is rushed."""
        # Named by its text, so a rerun only makes the lines that are new or were refused.
        f = out / (hashlib.sha256(f'{VOICE}|{spoken(text)}'.encode()).hexdigest()[:12] + '.mp3')
        for wait in (5, 20, None):
            if f.exists():
                break
            try:
                part = f.with_suffix('.part')
                await edge_tts.Communicate(spoken(text), VOICE).save(str(part))
                part.replace(f)
                await asyncio.sleep(0.5)
            except edge_tts.exceptions.EdgeTTSException as e:
                print('line', i, type(e).__name__, flush=True)
                if wait is None:
                    raise SystemExit(f'the voice service refused line {i} three times') from e
                await asyncio.sleep(wait)
        log = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-i', str(f), '-f', 'null', '-'], capture_output=True, text=True, encoding='utf8').stderr
        h, m, s = re.findall(r'time=(\d+):(\d+):([\d.]+)', log)[-1]
        return key, {'file': f.name, 'ms': round((int(h) * 3600 + int(m) * 60 + float(s)) * 1000)}

    made = dict([await one(i, k, t) for i, (k, t) in enumerate(todo)])
    (here / 'voice' / f'{app}.json').write_text(json.dumps(made, ensure_ascii=False, indent=1), encoding='utf8')
    print(app, len(made), 'lines', round(sum(v['ms'] for v in made.values()) / 1000), 's')


asyncio.run(main())
