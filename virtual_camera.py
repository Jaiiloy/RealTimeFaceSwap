"""One explicitly enabled Facet tab can feed the Windows OBS camera."""
import io
import threading
import time


class VirtualCamera:
    def __init__(self):
        self.lock = threading.Lock()
        self.device = None
        self.owner = None
        self.last = 0

    def start(self, token, height, fps):
        widths = {480: 854, 720: 1280, 1080: 1920}
        if height not in widths or fps not in (15, 24, 30, 60):
            raise ValueError('Unsupported camera resolution or FPS.')
        with self.lock:
            if self.device is not None:
                raise RuntimeError('Another Facet tab is using the virtual camera.')
            try:
                import pyvirtualcam
                import numpy
                from PIL import Image
            except ImportError as exc:
                raise RuntimeError('Run setup.bat to install virtual camera support.') from exc
            try:
                self.device = pyvirtualcam.Camera(width=widths[height], height=height,
                                                  fps=fps, backend='obs')
            except Exception as exc:
                raise RuntimeError('Cannot open OBS Virtual Camera. Stop Virtual Camera in OBS and check that OBS Studio is installed.') from exc
            self.owner = token
            self.last = time.monotonic()

    def send(self, token, data):
        with self.lock:
            if not self.device or token != self.owner:
                raise RuntimeError('Virtual camera disconnected. Start it again.')
            try:
                import numpy as np
                from PIL import Image
                with Image.open(io.BytesIO(data), formats=['JPEG']) as image:
                    if image.size != (self.device.width, self.device.height):
                        raise ValueError('Unexpected video size')
                    self.device.send(np.asarray(image.convert('RGB')))
                self.last = time.monotonic()
            except Exception as exc:
                self._close()
                raise RuntimeError('Virtual camera stopped. Check OBS and restart the output.') from exc

    def _close(self):
        device, self.device, self.owner = self.device, None, None
        if device:
            device.close()

    def stop(self, token=None):
        with self.lock:
            if token is None or token == self.owner:
                self._close()

    def watchdog(self):
        while True:
            time.sleep(.5)
            with self.lock:
                if self.device and time.monotonic() - self.last > 3:
                    self._close()
