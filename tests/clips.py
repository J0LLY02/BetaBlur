#!/usr/bin/env python3
"""Makes the safe clips the browser tests use: a NASA portrait and a cup of coffee, moving about.

pip install scikit-image pooch pillow; python3 tests/clips.py <empty folder outside this repo>
Never commit the clips."""
import json
import math
import subprocess
import sys
from pathlib import Path

import skimage.data as pictures
from PIL import Image

out = Path(sys.argv[1]).resolve()
if Path(__file__).resolve().parent.parent in [out, *out.parents]:
    sys.exit('Pick a folder outside the repo: clips are never committed.')
out.mkdir(parents=True, exist_ok=True)
woman = Image.fromarray(pictures.astronaut())
face = woman.crop((130, 0, 330, 230))
cup = Image.fromarray(pictures.coffee()).resize((720, 1280))


def ff(*args, **more):
    return subprocess.run(['ffmpeg', '-y', '-v', 'error', *map(str, args)], check=True, **more)


def film(name, frames, size, sound=True):
    beep = ['-f', 'lavfi', '-i', 'aevalsrc=0.3*sin(2*PI*(300+80*t)*t):d=600'] if sound else []
    p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '%dx%d' % size, '-r', '30', '-i', '-', *beep,
                          '-c:v', 'libx264', '-b:v', '5M', '-pix_fmt', 'yuv420p', *(['-c:a', 'aac', '-shortest'] if sound else []), str(out / name)], stdin=subprocess.PIPE)
    for f in frames:
        p.stdin.write(f.tobytes())
    p.stdin.close()
    if p.wait():
        sys.exit(f'ffmpeg could not make {name}')


def faces():  # nobody there from 3 to 4.5 seconds
    for i in range(210):
        t = i / 30
        f = cup.copy()
        if not 3 <= t < 4.5:
            w = int(300 + 60 * math.sin(t * 2))
            f.paste(face.resize((w, int(w * 1.15))), (int(210 + 190 * math.sin(t * 1.7)), int(450 + 350 * math.sin(t * 1.1))))
        yield f


def people():  # head and shoulders, for the outlines
    big = woman.crop((60, 0, 348, 512)).resize((396, 704))
    for i in range(30):
        yield big.crop((int(18 + 14 * math.sin(i / 5)), 30, int(18 + 14 * math.sin(i / 5)) + 360, 670))


film('face.mp4', faces(), (720, 1280))
film('person.mp4', people(), (360, 640))
ff('-t', 1.2, '-i', out / 'face.mp4', '-c', 'copy', out / 'short.mp4')
ff('-t', 3, '-i', out / 'face.mp4', '-c', 'copy', out / 'three.mp4')
ff('-stream_loop', 3, '-i', out / 'three.mp4', '-c', 'copy', out / 'twelve.mp4')
ff('-i', out / 'person.mp4', '-vf', 'transpose=2', '-crf', 16, out / 'side.mp4')
ff('-display_rotation', 270, '-i', out / 'side.mp4', '-c', 'copy', out / 'turned.mp4')
ff('-stream_loop', 20, '-i', out / 'face.mp4', '-t', 92, '-an', '-vf', 'scale=240:-2', '-r', 3, out / 'long.mp4')
ff('-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=200', '-f', 'lavfi', '-i', 'sine=d=200', '-g', 60, '-c:a', 'aac', out / 'trim.mp4')
ff('-i', out / 'face.mp4', '-f', 'lavfi', '-i', 'gradients=s=360x640:c0=green:c1=yellow:x0=0:y0=600:d=2:r=30', '-filter_complex',
   '[0:v]fps=30,scale=360:640,setsar=1,split[p][q];[p]trim=0:1.1,setpts=PTS-STARTPTS[a];[q]trim=1.1:2.2,setpts=PTS-STARTPTS[c];'
   '[1:v]trim=0:0.8,setsar=1,format=yuv420p[b];[a][b][c]concat=n=3:v=1[v]', '-map', '[v]', '-crf', 12, '-pix_fmt', 'yuv420p', out / 'cuts.mp4')
ff('-f', 'lavfi', '-i', "aevalsrc='0.5*sin(2*PI*440*t)*lt(mod(t,0.5),0.1)':s=44100:d=3", '-c:a', 'libmp3lame', out / 'beat.mp3')
# Where the face is at 0.2 seconds, for the test that draws round it.
turn = [i / 24 * math.tau for i in range(25)]
(out / 'show.json').write_text(json.dumps({'at': 0.2, 'loop': [[0.56 + 0.134 * math.cos(a), 0.5405 + 0.075 * math.sin(a)] for a in turn], 'tap': [0.56, 0.5405]}))
print(out)
