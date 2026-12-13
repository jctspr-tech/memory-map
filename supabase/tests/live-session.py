"""Loopback-only admin bridge for an explicitly authorized isolated live test.

Not the application. Never serves credentials. No dependencies or request logs.
Temporary credentials stay in ignored work/ with mode 0600, never in test evidence.
Run from repository root; stop it when the live test session is finished.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import hashlib
import html
import json
import os
import secrets
import urllib.parse

ROOT = Path.cwd()
assert (ROOT / 'supabase/functions/memory-media/protocol.mjs').is_file()
WORK = ROOT / 'work/supabase-live'
WORK.mkdir(parents=True, exist_ok=True)
os.chmod(WORK, 0o700)
PROJECT = 'ggjumoklbfiqssvabewt'
ORIGIN = 'http://127.0.0.1:8766'
CSRF = secrets.token_urlsafe(32)
SOURCES = {
    '/source/migration': ROOT / 'supabase/migrations/202612120001_memory_map.sql',
    '/source/protocol': ROOT / 'supabase/functions/memory-media/protocol.mjs',
    '/source/entrypoint': ROOT / 'supabase/functions/memory-media/index.ts',
    '/source/upgrade': ROOT / 'supabase/migrations/202612120002_finalize_alias.sql',
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, body, status=200):
        data = body.encode()
        self.send_response(status)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'; script-src 'nonce-" + CSRF + "'; connect-src 'self'; media-src blob: 'self'")
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(data)

    def valid_host(self):
        return self.headers.get('Host') == '127.0.0.1:8766'

    def do_GET(self):
        if not self.valid_host():
            return self.reply('Forbidden', 403)
        if self.path in SOURCES:
            raw = SOURCES[self.path].read_bytes()
            text = raw.decode()
            return self.reply('<h1>Local authorized source</h1><p>SHA256: ' + hashlib.sha256(raw).hexdigest()
                + '</p><label>Source<textarea readonly rows="30" cols="120">' + html.escape(text) + '</textarea></label>')
        if self.path == '/credentials':
            return self.reply('<h1>Isolated Supabase test credentials</h1><p>Only project ' + PROJECT + '</p>'
                '<p>Stored only in ignored work/supabase-live with restricted file permissions. Never returned or logged.</p>'
                '<form method="post" action="/credentials"><input type="hidden" name="csrf" value="' + CSRF + '">'
                '<label>Publishable or anon key<input name="public_key" type="password" autocomplete="off" required></label>'
                '<label>Service role key<input name="service_key" type="password" autocomplete="off" required></label>'
                '<button type="submit">Save to trusted local test environment</button></form>')
        if self.path == '/saved':
            return self.reply('<h1>Credentials stored</h1><p>Values are never returned. Continue server-side tests.</p>')
        if self.path == '/fixture':
            return self.reply('''<h1>Synthetic video fixture</h1><button id="generate">Generate synthetic WebM</button><canvas id="canvas" width="320" height="180"></canvas><video id="video" controls></video><p id="result">Not generated</p><script nonce="''' + CSRF + '''">
document.getElementById('generate').onclick=async()=>{try{
const c=document.getElementById('canvas'),x=c.getContext('2d');x.fillStyle='#191628';x.fillRect(0,0,320,180);x.fillStyle='#b9a0ff';x.fillRect(40,40,80,80);
const stream=c.captureStream(5),chunks=[],rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'});
const done=new Promise(resolve=>rec.onstop=resolve);rec.ondataavailable=e=>chunks.push(e.data);rec.start();
await new Promise(resolve=>setTimeout(resolve,1100));rec.stop();await done;stream.getTracks().forEach(t=>t.stop());
const blob=new Blob(chunks,{type:'video/webm'}),v=document.getElementById('video');v.src=URL.createObjectURL(blob);
await new Promise((resolve,reject)=>{v.onloadedmetadata=resolve;v.onerror=reject;});
const r=await fetch('/fixture',{method:'POST',headers:{'Content-Type':'video/webm','X-Test-CSRF':'%CSRF%'},body:blob});
document.getElementById('result').textContent=r.ok?'Saved synthetic WebM: '+blob.size+' bytes, decoded '+v.videoWidth+'x'+v.videoHeight:'Fixture save failed';
}catch{document.getElementById('result').textContent='Fixture generation failed';}};
</script>'''.replace('%CSRF%', CSRF))
        return self.reply('Not found', 404)

    def do_POST(self):
        if self.valid_host() and self.path == '/fixture' and self.headers.get('Origin') == ORIGIN and secrets.compare_digest(self.headers.get('X-Test-CSRF',''), CSRF):
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length < 5000000 or self.headers.get('Content-Type') != 'video/webm':
                return self.reply('Invalid fixture', 400)
            fd = os.open(WORK / 'synthetic.webm', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, 'wb') as out:
                out.write(self.rfile.read(length))
            return self.reply('Fixture saved')
        if not self.valid_host() or self.path != '/credentials' or self.headers.get('Origin') != ORIGIN:
            return self.reply('Forbidden', 403)
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length < 12000:
                raise ValueError()
            data = urllib.parse.parse_qs(self.rfile.read(length).decode(), strict_parsing=True)
            if set(data) != {'csrf', 'public_key', 'service_key'} or any(len(v) != 1 for v in data.values()):
                raise ValueError()
            if not secrets.compare_digest(data['csrf'][0], CSRF):
                raise ValueError()
            public_key = data['public_key'][0].strip()
            service_key = data['service_key'][0].strip()
            if not 20 < len(public_key) < 5000 or not 20 < len(service_key) < 5000:
                raise ValueError()
            target = WORK / '.env.json'
            fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, 'w') as out:
                json.dump({'project_ref': PROJECT, 'url': 'https://' + PROJECT + '.supabase.co',
                           'public_key': public_key, 'service_key': service_key, 'origin': ORIGIN}, out)
            self.send_response(303)
            self.send_header('Location', '/saved')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
        except (ValueError, KeyError):
            self.reply('Invalid request', 400)


if __name__ == '__main__':
    print('Loopback admin bridge: ' + ORIGIN + ' (no credentials in output)', flush=True)
    try:
        ThreadingHTTPServer(('127.0.0.1', 8766), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
