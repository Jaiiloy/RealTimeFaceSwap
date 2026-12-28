import hashlib
import tarfile
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parent / 'vendor'
root.mkdir(exist_ok=True)
for file, url, digest in [
    ('hair.task', 'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite',
     '2628cf3ce5f695f604cbea2841e00befcaa3624bf80caf3664bef2656d59bf84'),
    ('face.task', 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
     '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'),
    ('vision.tgz', 'https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.32.tgz',
     'b362a2b56aafcce7857047c25dc8fd69612fd8e75018e264717d24290e7815c1')
]:
    path = root / file
    data = path.read_bytes() if path.exists() else urllib.request.urlopen(url, timeout=60).read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f'Integrity check failed for {path}. Remove the damaged file and retry setup.')
    if not path.exists():
        path.write_bytes(data)

with tarfile.open(root / 'vision.tgz') as archive:
    for member in archive:
        if member.isfile() and member.name.startswith(('package/wasm/vision_', 'package/vision_bundle.mjs')) and not member.name.endswith('.map'):
            dest = root / Path(member.name).name
            dest.write_bytes(archive.extractfile(member).read())
print('Verified model and MediaPipe runtime.')
