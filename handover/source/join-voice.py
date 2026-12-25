"""Puts the narration on a recorded film: source/<app>.webm + voice -> handover/<App>-video.mp4.
Usage: python join-voice.py inventory|engineering"""
import json, re, subprocess, sys
from pathlib import Path
import imageio_ffmpeg

here = Path(__file__).parent
app = sys.argv[1]
ff = imageio_ffmpeg.get_ffmpeg_exe()
times = json.loads((here / 'voice' / f'{app}.times.json').read_text(encoding='utf8'))
film = here / f'{app}.webm'
log = subprocess.run([ff, '-i', str(film), '-f', 'null', '-'], capture_output=True, text=True, encoding='utf8').stderr
h, m, s = re.findall(r'time=(\d+):(\d+):([\d.]+)', log)[-1]
# The film starts a moment after the page is asked for; both clocks stop together, so the gap is the shift.
shift = round(times['total'] - (int(h) * 3600 + int(m) * 60 + float(s)) * 1000)
print(app, 'film', f'{h}:{m}:{s}', 'shift ms', shift)
args, parts = [ff, '-y', '-v', 'error', '-i', str(film)], []
for i, line in enumerate(times['lines'], 1):
    args += ['-i', str(here / 'voice' / app / line['file'])]
    parts.append(f"[{i}:a]aresample=48000,adelay={max(0, line['at'] - shift)}:all=1[a{i}]")
n = len(times['lines'])
mix = ';'.join(parts) + ';' + ''.join(f'[a{i}]' for i in range(1, n + 1)) + f'amix=inputs={n}:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5,aresample=48000,apad[a]'
out = here.parent / f'{app.capitalize()}-video.mp4'
args += ['-filter_complex', mix, '-map', '0:v', '-map', '[a]', '-shortest', '-c:v', 'libx264', '-crf', '23', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-r', '25', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', str(out)]
subprocess.run(args, check=True)
print(out.name, round(out.stat().st_size / 1e6, 1), 'MB')
