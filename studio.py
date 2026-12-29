import ctypes
import json
import os
import secrets
import sys
import threading
import time
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from virtual_camera import VirtualCamera

ROOT = Path(__file__).resolve().parent
KEY = ROOT / '.studio-key'
ADDR = ('127.0.0.1', 8765)
HOST = '%s:%d' % ADDR
URL = 'http://' + HOST
assets = {'/' + p.name: p for p in (ROOT/'web').glob('*') if p.is_file()}
assets.update({'/vendor/' + p.name: p for p in (ROOT/'vendor').glob('*.*') if p.suffix in ('.task','.mjs','.wasm','.js')})
assets['/'] = ROOT/'web/index.html'
assets['/obs'] = ROOT/'web/obs.html'
types = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm'}
condition = threading.Condition()
frame = b''
serial = 0
last_frame = 0
last_viewer = -100
secret = secrets.token_hex(24)
gpu = None
camera = VirtualCamera()


def monitor_gpu():
    global gpu
    # Windows GPU engine counters are per process. Sum by physical engine.
    pdh = ctypes.WinDLL('pdh')
    query, counter = ctypes.c_void_p(), ctypes.c_void_p()
    if pdh.PdhOpenQueryW(None, 0, ctypes.byref(query)):
        return
    try:
        if pdh.PdhAddEnglishCounterW(query, r'\GPU Engine(*)\Utilization Percentage', 0, ctypes.byref(counter)):
            return

        class Item(ctypes.Structure):
            _fields_ = [('name', ctypes.c_wchar_p), ('status', ctypes.c_uint32), ('value', ctypes.c_double)]

        while True:
            expire_frame()
            pdh.PdhCollectQueryData(query)
            size, count = ctypes.c_uint32(), ctypes.c_uint32()
            def read(buf):
                return pdh.PdhGetFormattedCounterArrayW(counter, 0x200, ctypes.byref(size), ctypes.byref(count), buf)
            read(None)
            buf = ctypes.create_string_buffer(size.value)
            if size.value and not read(buf):
                engines = {}
                for entry in (Item * count.value).from_buffer(buf):
                    if entry.status <= 1:
                        name = entry.name.split('luid_')[-1]
                        engines[name] = engines.get(name, 0) + entry.value
                gpu = min(100, round(max(engines.values()))) if engines else None
            time.sleep(2)
    finally:
        pdh.PdhCloseQuery(query)


def expire_frame():
    global frame
    with condition:
        if time.monotonic() - last_frame > 2:
            frame = b''


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 5
    disable_nagle_algorithm = True

    def handle(self):
        try:
            super().handle()
        except (ConnectionError, TimeoutError):
            # Closing an OBS tab cancels its outstanding frame request.
            self.close_connection = True

    def log_message(self, *args):
        pass

    def reply(self, data=b'', mime='text/plain', code=200, seq=None):
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'")
        if seq is not None:
            self.send_header('X-Sequence', str(seq))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        return self.headers.get('Host') == HOST and self.headers.get('Sec-Fetch-Site') in (None,'same-origin','none')

    def do_GET(self):
        global last_viewer, frame
        if not self.allowed():
            return self.reply(code=403)
        if self.path in assets:
            p = assets[self.path]
            return self.reply(p.read_bytes(), types.get(p.suffix,'application/octet-stream'))
        if self.path == '/status':
            ram = (ctypes.c_uint32 * 16)(64)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ram)
            expire_frame()
            return self.reply(json.dumps(dict(ram=ram[1],gpu=gpu,viewer=time.monotonic()-last_viewer<3)).encode(),'application/json')
        if self.path.startswith('/frame?') and self.headers.get('X-Studio') == 'obs':
            with condition:
                last_viewer = time.monotonic()
                condition.wait_for(lambda: str(serial) != self.path.split('?')[1], timeout=1)
                data, seq = frame if time.monotonic()-last_frame < 1.5 else b'', serial
            return self.reply(data, 'image/jpeg', seq=seq)
        self.reply(code=404)

    def do_POST(self):
        global frame, serial, last_frame
        if self.allowed() and self.path == '/stop' and self.headers.get('X-Key') == secret:
            self.reply()
            return self.server.shutdown()
        neural = self.path in ('/neural/encode', '/neural/swap')
        if not (self.allowed() and (neural or self.path in ('/frame','/virtual/start','/virtual/stop')) and self.headers.get('Origin') == URL and self.headers.get('X-Studio') == 'publish'):
            self.close_connection = True
            return self.reply(code=403)
        size = self.headers.get('Content-Length','')
        if not size.isdecimal() or len(size)>7 or int(size)>4000000:
            self.close_connection = True
            return self.reply(code=413)
        if neural:
            encode = self.path == '/neural/encode'
            expected = 112*112*4 if encode else 128*128*4+2048
            if int(size) != expected:
                self.close_connection = True
                return self.reply(code=400)
            data = self.rfile.read(expected)
            if len(data) != expected:
                return self.reply(code=400)
            try:
                from neural import infer
                result = infer(data, encode)
            except Exception as exc:
                print('Neural inference failed:', type(exc).__name__)
                return self.reply(b'Run setup-neural.bat and restart Facet.', code=503)
            return self.reply(result, 'application/octet-stream')
        data = self.rfile.read(int(size))
        token = self.headers.get('X-Camera','')
        if self.path.startswith('/virtual/'):
            if len(token) != 36 or data:
                return self.reply(code=400)
            try:
                if self.path == '/virtual/start':
                    camera.start(token, int(self.headers.get('X-Height','0')), int(self.headers.get('X-Fps','0')))
                else:
                    camera.stop(token)
            except (RuntimeError, ValueError) as exc:
                return self.reply(str(exc).encode(), code=409)
            return self.reply()
        if data and not data.startswith(b'\xff\xd8'):
            return self.reply(code=400)
        with condition:
            serial += 1
            frame = data
            last_frame = time.monotonic()
            condition.notify_all()
        if token and data:
            try:
                camera.send(token, data)
            except RuntimeError as exc:
                return self.reply(str(exc).encode(), code=409)
        self.reply()


def launch():
    for base in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'):
        for path in ('Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'):
            browser = Path(os.environ.get(base,'')) / path
            if browser.is_file():
                import subprocess
                subprocess.Popen([str(browser), URL])
                return
    webbrowser.open(URL)


if __name__ == '__main__':
    if 'stop' in sys.argv:
        if KEY.exists():
            req = urllib.request.Request(URL+'/stop', data=b'', headers={'X-Key':KEY.read_text()})
            try:
                urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=4).close()
            except urllib.error.URLError:
                print('No responding studio instance. Check the server window.')
        sys.exit()
    if KEY.exists():
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(URL+'/status',timeout=2) as check:
                if 'viewer' in json.load(check):
                    launch()
                    sys.exit()
        except (OSError, ValueError):
            pass
    with ThreadingHTTPServer(ADDR, Handler) as server:
        KEY.write_text(secret)
        threading.Thread(target=monitor_gpu,daemon=True).start()
        threading.Thread(target=camera.watchdog,daemon=True).start()
        print('Face Studio running at', URL, flush=True)
        try:
            if '--no-browser' not in sys.argv:
                launch()
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            camera.stop()
            KEY.unlink(missing_ok=True)
