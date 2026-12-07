"""Local server for STRATA. Run from the project folder: python tools/serve.py
Serves the game at http://localhost:8080 with correct file types (Windows
sometimes reports .js as text/plain, which browsers refuse for modules),
and fetches the hand-tracking model once if it is missing."""
import http.server, socketserver, os, sys, urllib.request, webbrowser, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8080)
MODEL = os.path.join(ROOT, 'vendor', 'mediapipe', 'gesture_recognizer.task')
MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'

TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
         '.glb': 'model/gltf-binary', '.task': 'application/octet-stream', '.json': 'application/json',
         '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png'}

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def guess_type(self, path):
        return TYPES.get(os.path.splitext(path)[1].lower()) or super().guess_type(path)
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, fmt, *args):
        if args and str(args[1]).startswith(('4', '5')): super().log_message(fmt, *args)

def ensure_model():
    if os.path.exists(MODEL) and os.path.getsize(MODEL) > 1_000_000: return
    print('First run: downloading the gesture model (about 8 MB)...')
    try:
        tmp = MODEL + '.part'
        urllib.request.urlretrieve(MODEL_URL, tmp)
        os.replace(tmp, MODEL)
        print('Model saved to vendor/mediapipe/. Gestures now work offline.')
    except Exception as e:
        print('Could not download the model (%s). The page will try to load it online instead.' % e)

if __name__ == '__main__':
    if not os.path.exists(os.path.join(ROOT, 'assets', 'v01_web.glb')):
        sys.exit('assets/v01_web.glb not found. Extract the whole zip to a folder first, then run start.bat from there.')
    ensure_model()
    socketserver.TCPServer.allow_reuse_address = False
    httpd = None
    for port in range(PORT, PORT + 20):
        try:
            httpd = socketserver.ThreadingTCPServer(('127.0.0.1', port), Handler); break
        except OSError:
            print('Port %d is busy, trying %d' % (port, port + 1))
    if httpd is None:
        sys.exit('No free port between %d and %d.' % (PORT, PORT + 19))
    with httpd:
        url = 'http://localhost:%d/' % httpd.server_address[1]
        print('STRATA is running at', url, '(close this window to stop)')
        if '--no-browser' not in sys.argv: threading.Timer(0.8, lambda: webbrowser.open(url)).start()
        httpd.serve_forever()
