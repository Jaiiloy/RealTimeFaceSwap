"""Local-only, fixed-size RGBA crops. The browser owns each identity vector."""
import threading
import zipfile
from neural_models import ROOT, FILES, verify

lock = threading.Lock()
engine = None


class Engine:
    def __init__(self):
        import onnx
        import onnxruntime as ort
        ort.disable_telemetry_events()
        for name, digest in FILES.items():
            verify(ROOT / name, digest)
        path = ROOT / 'inswapper_128.onnx'
        model = onnx.load(path, load_external_data=False)
        self.projection = onnx.numpy_helper.to_array(model.graph.initializer[-1]).copy()
        del model
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        options.enable_mem_pattern = False
        options.log_severity_level = 3
        with zipfile.ZipFile(ROOT / 'buffalo_l.zip') as pack:
            self.encoder = ort.InferenceSession(pack.read('w600k_r50.onnx'), options,
                                                providers=['CPUExecutionProvider'])
        providers = ['CPUExecutionProvider']
        if 'DmlExecutionProvider' in ort.get_available_providers():
            providers.insert(0, 'DmlExecutionProvider')
        try:
            self.swap = ort.InferenceSession(str(path), options, providers=providers)
        except RuntimeError:
            self.swap = ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])

    def run(self, data, encode):
        import numpy as np
        size = 112 if encode else 128
        pixels = np.frombuffer(data, np.uint8, size*size*4).reshape(size, size, 4)
        rgb = pixels[:, :, :3].transpose(2, 0, 1)[None].astype(np.float32)
        if encode:
            key = self.encoder.get_inputs()[0].name
            vector = self.encoder.run(None, {key: (rgb-127.5)/127.5})[0]
            vector = vector @ self.projection
            return (vector / max(1e-8, np.linalg.norm(vector))).astype('<f4').tobytes()
        vector = np.frombuffer(data, '<f4', 512, size*size*4).reshape(1, 512)
        norm = np.linalg.norm(vector)
        if not 0.01 < norm < 2:
            raise ValueError('Invalid vector')
        image, identity = self.swap.get_inputs()
        result = self.swap.run(None, {image.name: rgb/255., identity.name: vector/norm})[0]
        rgba = np.full((size, size, 4), 255, np.uint8)
        rgba[:, :, :3] = np.clip(result[0].transpose(1, 2, 0)*255, 0, 255)
        return rgba.tobytes()


def infer(data, encode):
    global engine
    with lock:
        if engine is None:
            engine = Engine()
        return engine.run(data, encode)
