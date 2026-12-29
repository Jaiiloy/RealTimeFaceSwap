"""Official InsightFace release assets. Only this setup entry point downloads."""
import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent / 'models'
FILES = {
    'buffalo_l.zip': '80ffe37d8a5940d59a7384c201a2a38d4741f2f3c51eef46ebb28218a7b0ca2f',
    'inswapper_128.onnx': 'e4a3f08c753cb72d04e10aa0f7dbe3deebbf39567d4ead6dce08e98aa49e16af',
}


def verify(path, digest):
    with path.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
            raise ValueError(f'Integrity check failed for {path}')


if __name__ == '__main__':
    import shutil
    import urllib.request
    ROOT.mkdir(exist_ok=True)
    for name, digest in FILES.items():
        target = ROOT / name
        if target.exists():
            verify(target, digest)
            continue
        print('Downloading', name, flush=True)
        url = 'https://github.com/deepinsight/insightface/releases/download/model-zoo/' + name
        temp = target.with_suffix('.part')
        with urllib.request.urlopen(url, timeout=90) as response, temp.open('wb') as f:
            shutil.copyfileobj(response, f, 1024 * 1024)
        verify(temp, digest)
        temp.replace(target)
