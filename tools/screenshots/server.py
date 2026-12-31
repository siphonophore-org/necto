#!/usr/bin/env python3
"""Necto screenshot server: a throwaway Jellyfin in Docker with the plugin built from this checkout and demo data.

Usage:
  python3 -I server.py up      build the plugin, start the container, run the wizard and seed the demo data
  python3 -I server.py seed    seed the demo data again on a running container
  python3 -I server.py down    remove the container and its state

The container is necto-shots, on a free port from 8190 up. It never touches ports 8096 to 8098. The address, the admin
token and the ids the shots need go in .state/server.json, which shots.mjs reads. Only the standard library is used.
"""
import json
import os
import secrets
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
STATE = os.path.join(HERE, '.state')
STATE_FILE = os.path.join(STATE, 'server.json')
NAME = os.environ.get('NECTO_SHOTS_NAME', 'necto-shots')
IMAGE = os.environ.get('JELLYFIN_IMAGE', 'jellyfin/jellyfin:12.4')
PLUGIN_ID = 'a8b5ecb0-fc00-428b-85e8-74b85820166d'
OWNER_PORTS = range(8096, 8099)


def log(text):
    print(text, flush=True)


def version():
    """The plugin version from build.yaml."""
    for line in open(os.path.join(REPO, 'build.yaml'), encoding='utf-8'):
        if line.startswith('version:'):
            return line.split(':', 1)[1].strip().strip('"')
    sys.exit('No version in build.yaml')


def free_port():
    """The first port from 8190 up that nothing listens on."""
    for port in range(8190, 8300):
        if port in OWNER_PORTS:
            continue
        with socket.socket() as s:
            try:
                s.bind(('127.0.0.1', port))
                return port
            except OSError:
                continue
    sys.exit('No free port from 8190 to 8299')


def docker(*args, check=True, capture=True):
    return subprocess.run(['docker', *args], check=check, capture_output=capture, text=True)


class Api:
    """A small Jellyfin client over urllib."""

    def __init__(self, base, token=None, device=('Necto shots', 'kit', 'necto-shots-kit')):
        self.base = base
        self.token = token
        self.device = device

    def headers(self):
        auth = 'MediaBrowser Client="%s", Device="%s", DeviceId="%s", Version="1.0"' % self.device
        if self.token:
            auth += ', Token="%s"' % self.token
        return {'Authorization': auth, 'Content-Type': 'application/json', 'Accept': 'application/json'}

    def call(self, method, path, body=None, ok=(200, 204)):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=self.headers())
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                status, content = resp.status, resp.read()
        except urllib.error.HTTPError as e:
            status, content = e.code, e.read()
        if ok and status not in ok:
            raise RuntimeError('%s %s returned %s: %s' % (method, path, status, content[:400]))
        if not content:
            return None
        try:
            return json.loads(content)
        except ValueError:
            return content

    def get(self, path, **kw):
        return self.call('GET', path, **kw)

    def post(self, path, body=None, **kw):
        return self.call('POST', path, body if body is not None else {}, **kw)

    def put(self, path, body=None, **kw):
        return self.call('PUT', path, body if body is not None else {}, **kw)

    def wait(self, path='/System/Info/Public', timeout=180):
        end = time.time() + timeout
        while time.time() < end:
            try:
                return self.get(path)
            except (urllib.error.URLError, ConnectionError, OSError, RuntimeError):
                time.sleep(2)
        sys.exit('Jellyfin did not answer at %s' % self.base)


def read_state():
    if not os.path.isfile(STATE_FILE):
        sys.exit('No server. Run python3 -I server.py up first.')
    return json.load(open(STATE_FILE, encoding='utf-8'))


def write_state(state):
    os.makedirs(STATE, exist_ok=True)
    with open(STATE_FILE, 'w', encoding='utf-8') as f:
        json.dump(state, f, indent=2)


def build():
    """Runs build.sh and returns the zip it writes."""
    log('== building the plugin')
    subprocess.run(['./build.sh'], cwd=REPO, check=True, stdout=subprocess.DEVNULL)
    path = os.path.join(REPO, 'dist', 'necto-%s.zip' % version())
    if not os.path.isfile(path):
        sys.exit('No zip at %s' % path)
    return path


def media(state):
    """Short test films and an episode, made with the image's ffmpeg, so Issues has items to point at."""
    films = ['Harbor Lights (2019)', 'The Quiet Orchard (2021)', 'Northern Line (2017)', 'Paper Kites (2022)']
    script = ['set -e']
    for film in films:
        script.append('mkdir -p "/media/movies/%s"' % film)
        script.append('[ -f "/media/movies/%s/%s.mkv" ] || /usr/lib/jellyfin-ffmpeg/ffmpeg -loglevel error -f lavfi -i testsrc=size=320x180:rate=24 -t 3 -c:v libx264 "/media/movies/%s/%s.mkv"' % (film, film, film, film))
    for ep in ('S01E01', 'S01E02'):
        script.append('mkdir -p "/media/shows/Fieldnotes/Season 01"')
        script.append('[ -f "/media/shows/Fieldnotes/Season 01/Fieldnotes %s.mkv" ] || /usr/lib/jellyfin-ffmpeg/ffmpeg -loglevel error -f lavfi -i testsrc=size=320x180:rate=24 -t 3 -c:v libx264 "/media/shows/Fieldnotes/Season 01/Fieldnotes %s.mkv"' % (ep, ep))
    docker('exec', NAME, 'sh', '-c', '\n'.join(script))
    book(state)


def book(state):
    """One book of flowing text, written for the kit, so the reader has something to open."""
    lines = ['The lamp was lit at half past four, an hour before the fog came in over the reef.', 'I heard the first bell from the harbor and answered it with ours.',
             'No boat passed the point until morning, though twice I thought I saw one.', 'The keeper before me wrote that the sea is loudest when it is nearly still. I did not believe it until tonight.']
    chapters = ['The lamp', 'Fog', 'A boat at dawn']
    page = lambda title, body: '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>%s</title></head><body>%s</body></html>' % (title, body)
    path = os.path.join(STATE, 'The Lighthouse Log.epub')
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('mimetype', 'application/epub+zip')
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        for i, name in enumerate(chapters):
            text = ''.join('<p>%s</p>' % ' '.join(lines[(n + k + i) % 4] for k in range(3)) for n in range(12))
            z.writestr('c%d.xhtml' % i, page(name, '<h1>%s</h1>%s' % (name, text)))
        z.writestr('nav.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>%s</ol></nav></body></html>'
                   % ''.join('<li><a href="c%d.xhtml">%s</a></li>' % (i, name) for i, name in enumerate(chapters)))
        z.writestr('book.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">necto-shots-book</dc:identifier>'
                   '<dc:title>The Lighthouse Log</dc:title><dc:creator>Mara Quill</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>%s</manifest><spine>%s</spine></package>'
                   % (''.join('<item id="c%d" href="c%d.xhtml" media-type="application/xhtml+xml"/>' % (i, i) for i in range(3)), ''.join('<itemref idref="c%d"/>' % i for i in range(3))))
    docker('exec', NAME, 'mkdir', '-p', '/media/books/The Lighthouse Log')
    docker('cp', path, '%s:/media/books/The Lighthouse Log/The Lighthouse Log.epub' % NAME)


def up():
    if docker('ps', '-a', '-q', '-f', 'name=^%s$' % NAME).stdout.strip():
        log('== removing the old container')
        docker('rm', '-f', NAME)
    zip_path = build()
    staged = os.path.join(STATE, 'plugins')
    subprocess.run(['rm', '-rf', staged], check=True)
    folder = os.path.join(staged, 'Necto_%s' % version())
    os.makedirs(folder)
    zipfile.ZipFile(zip_path).extractall(folder)
    # The address lookups point at example.com before the first start, so the server's real public address is never
    # looked up or shown. seed.ddns_status gives it the demo address instead.
    configs = os.path.join(staged, 'configurations')
    os.makedirs(configs)
    with open(os.path.join(configs, 'Jellyfin.Plugin.Necto.xml'), 'w', encoding='utf-8') as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<PluginConfiguration><Ddns>'
                '<IPv4DetectionUrl>https://ip.example.com</IPv4DetectionUrl><IPv6DetectionUrl>https://ip.example.com</IPv6DetectionUrl>'
                '</Ddns></PluginConfiguration>\n')

    port = free_port()
    log('== starting %s on port %s' % (NAME, port))
    # The seed's stand-in Radarr and Sonarr run on the host, which the container reaches by this name.
    docker('create', '--name', NAME, '--add-host=host.docker.internal:host-gateway', '-p', '127.0.0.1:%s:8096' % port, IMAGE)
    docker('cp', staged, '%s:/config/' % NAME)
    docker('start', NAME)

    api = Api('http://127.0.0.1:%s' % port)
    info = api.wait()
    password = secrets.token_urlsafe(18)
    if not info.get('StartupWizardCompleted'):
        log('== running the startup wizard')
        api.wait('/Startup/Configuration')
        api.post('/Startup/Configuration', {'UICulture': 'en-US', 'MetadataCountryCode': 'US', 'PreferredMetadataLanguage': 'en', 'ServerName': 'Living Room'})
        api.get('/Startup/User')
        api.post('/Startup/User', {'Name': 'alex', 'Password': password})
        api.post('/Startup/RemoteAccess', {'EnableRemoteAccess': True, 'EnableAutomaticPortMapping': False})
        api.post('/Startup/Complete')
        time.sleep(2)
    auth = api.post('/Users/AuthenticateByName', {'Username': 'alex', 'Pw': password})
    state = {'port': port, 'url': api.base, 'password': password, 'token': auth['AccessToken'], 'userId': auth['User']['Id'],
             'serverId': auth['ServerId'], 'serverName': 'Living Room'}
    write_state(state)
    import seed
    seed.run(Api(api.base, state['token']), state, media)
    write_state(state)
    settle(api, state)
    log('== ready at %s' % api.base)


def settle(api, state):
    """Writes the DDNS status while Jellyfin is stopped, then starts it again and waits for it."""
    import seed
    log('== writing the DDNS status and restarting')
    path = os.path.join(STATE, 'Jellyfin.Plugin.Necto.Ddns.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(seed.ddns_status(state['ddnsRecords']), f, indent=2)
    docker('stop', NAME)
    docker('cp', path, '%s:/config/plugins/configurations/Jellyfin.Plugin.Necto.Ddns.json' % NAME)
    docker('start', NAME)
    api.wait()
    Api(api.base, state['token']).wait('/System/Info')
    time.sleep(5)


def reseed():
    state = read_state()
    import seed
    seed.run(Api(state['url'], state['token']), state, media)
    write_state(state)
    settle(Api(state['url']), state)


def down():
    docker('rm', '-f', NAME, check=False)
    subprocess.run(['rm', '-rf', STATE], check=True)
    log('== removed %s' % NAME)


if __name__ == '__main__':
    sys.path.insert(0, HERE)
    command = sys.argv[1] if len(sys.argv) > 1 else 'up'
    {'up': up, 'seed': reseed, 'down': down}.get(command, lambda: sys.exit(__doc__))()
