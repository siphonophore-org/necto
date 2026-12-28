"""The demo data for the Necto screenshots, seeded through Necto's own routes. server.py runs it.

The server is Living Room, run by alex. Its people are jordan, sam, riley, casey and morgan, in the Family, Friends
and Kids groups. Every address is under example.com, and every webhook points at example.com.
"""
import base64
import json
import secrets
import threading
import time
import urllib.parse
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PLUGIN_ID = 'a8b5ecb0-fc00-428b-85e8-74b85820166d'
EVERYONE_ID = '5a1f0c7e-0000-4000-8000-000000000001'
USERS = ['jordan', 'sam', 'riley', 'casey', 'morgan']

# Titles TMDb knows, requested by the people above. Old films, so the posters are ones anyone may show.
REQUESTS = [
    ('riley', 'Movie', 'Metropolis', 1927, '19', 'A city of the future splits into those who plan and those who toil.'),
    ('jordan', 'Movie', 'Nosferatu', 1922, '653', 'An estate agent travels to the castle of a strange count.'),
    ('casey', 'Movie', 'The General', 1926, '961', 'A train engineer chases his stolen locomotive across enemy lines.'),
    ('sam', 'Movie', 'Sherlock Jr.', 1924, '992', 'A projectionist dreams himself into the film he is showing.'),
    ('riley', 'Movie', 'The Kid', 1921, '10098', 'A tramp takes in an abandoned child.'),
]


def log(text):
    print(text, flush=True)


def config(api):
    return api.get('/Plugins/%s/Configuration' % PLUGIN_ID)


def save_config(api, cfg):
    api.post('/Plugins/%s/Configuration' % PLUGIN_ID, cfg)


def libraries(api):
    """Movies and Shows, scanned so Issues has items."""
    have = {f['Name'] for f in api.get('/Library/VirtualFolders')}
    for name, kind, path in (('Movies', 'movies', '/media/movies'), ('Shows', 'tvshows', '/media/shows')):
        if name in have:
            continue
        query = urllib.parse.urlencode({'name': name, 'collectionType': kind, 'paths': path, 'refreshLibrary': 'true'})
        api.post('/Library/VirtualFolders?' + query, {'LibraryOptions': {'EnableRealtimeMonitor': False, 'MetadataSavers': [], 'TypeOptions': []}})
    end = time.time() + 120
    while time.time() < end:
        items = api.get('/Items?Recursive=true&IncludeItemTypes=Movie,Episode')['Items']
        if len(items) >= 6:
            return items
        time.sleep(3)
    return api.get('/Items?Recursive=true&IncludeItemTypes=Movie,Episode')['Items']


def users(api, state):
    """The people, each with a password kept in the state so the shots can sign in as one."""
    found = {u['Name']: u for u in api.get('/Users')}
    state.setdefault('users', {})
    for name in USERS:
        entry = state['users'].get(name) or {'password': secrets.token_urlsafe(12)}
        if name not in found:
            found[name] = api.post('/Users/New', {'Name': name, 'Password': entry['password']})
        else:
            api.post('/Users/%s/Password' % found[name]['Id'], {'NewPw': entry['password']})
        entry['id'] = found[name]['Id']
        state['users'][name] = entry
    return {n: state['users'][n]['id'] for n in USERS}


def sign_in(api_class, base, state, name):
    api = api_class(base, device=('Jellyfin Web', 'Chrome', 'necto-shots-' + name))
    auth = api.post('/Users/AuthenticateByName', {'Username': name, 'Pw': state['users'][name]['password']})
    api.token = auth['AccessToken']
    state['users'][name]['token'] = auth['AccessToken']
    return api


def enable_tools(api):
    """Every tool with a switch is off until turned on. The proxy turns on with its routes, and DDNS with its records."""
    cfg = config(api)
    for key in ('Requests', 'Issues', 'InviteSettings', 'Scripts', 'CustomPages', 'Storage', 'Apps'):
        cfg.setdefault(key, {})['Enabled'] = True
    cfg['WireGuard']['Enabled'] = True
    cfg['WireGuard']['HostEnabled'] = True
    cfg['WireGuard']['PublicEndpoint'] = 'vpn.example.com'
    cfg['WireGuard']['DnsEnabled'] = True
    cfg['InviteSettings']['LinkUrl'] = 'https://media.example.com'
    save_config(api, cfg)


def groups(api, ids):
    have = {g['Name']: g for g in api.get('/Groups')}
    made = {}

    def perms(requests, issues, invites, wireguard, pages=False, events=None):
        return {
            'Requests': requests, 'Issues': issues, 'Invites': invites, 'WireGuard': wireguard,
            'CustomPages': {'AllPages': pages, 'PageIds': []},
            'Notifications': {'ByMethod': True, 'BrowserEventKeys': events or [], 'MessageEventKeys': events or []},
        }

    plans = [
        ('Family', ['jordan', 'sam'], perms(
            {'MayRequest': True, 'Movies': True, 'Series': True, 'Unreleased': True, 'AutoApproveMovies': True, 'AutoApproveSeries': False,
             'MaxOpenRequests': 20, 'MovieQuota': 0, 'SeriesQuota': 0, 'MaxSeasons': 0, 'MaySeeOthers': True, 'MaySeeRequesters': True, 'MayManage': False},
            {'MayReport': True, 'Limit': 10, 'MayManage': True},
            {'MayCreate': True, 'MaxInvites': 3, 'AnyGroup': True, 'TargetGroupIds': []},
            {'MayHavePeers': True, 'MaxPeers': 3, 'DataLimit': 0, 'DataPeriod': 'Month'}, pages=True)),
        ('Friends', ['riley', 'casey'], perms(
            {'MayRequest': True, 'Movies': True, 'Series': True, 'Unreleased': False, 'AutoApproveMovies': False, 'AutoApproveSeries': False,
             'MaxOpenRequests': 5, 'MovieQuota': 3, 'SeriesQuota': 1, 'MaxSeasons': 2, 'MaySeeOthers': False, 'MaySeeRequesters': False, 'MayManage': False},
            {'MayReport': True, 'Limit': 5, 'MayManage': False},
            {'MayCreate': True, 'MaxInvites': 1, 'AnyGroup': False, 'TargetGroupIds': []},
            {'MayHavePeers': True, 'MaxPeers': 1, 'DataLimit': 50 * 1024 ** 3, 'DataPeriod': 'Month'})),
        ('Kids', ['morgan'], perms(
            {'MayRequest': False, 'Movies': True, 'Series': True, 'Unreleased': True, 'AutoApproveMovies': False, 'AutoApproveSeries': False,
             'MaxOpenRequests': 10, 'MovieQuota': 0, 'SeriesQuota': 0, 'MaxSeasons': 0, 'MaySeeOthers': False, 'MaySeeRequesters': False, 'MayManage': False},
            {'MayReport': True, 'Limit': 3, 'MayManage': False},
            {'MayCreate': False, 'MaxInvites': 1, 'AnyGroup': False, 'TargetGroupIds': []},
            {'MayHavePeers': False, 'MaxPeers': 1, 'DataLimit': 0, 'DataPeriod': 'Month'})),
    ]
    # Kids sets some of Jellyfin's own settings, so the Group Access shot has rows on Group.
    templates = {'Kids': {
        'Access': {'ManageMaxParentalRating': True, 'MaxParentalRating': 10, 'MaxParentalSubRating': 0,
                   'ManageRemoteClientBitrateLimit': True, 'RemoteClientBitrateLimit': 8000000,
                   'ManageEnableLiveTvManagement': True, 'EnableLiveTvManagement': False},
        'Preferences': {'ManageSubtitleMode': True, 'SubtitleMode': 'Always'},
        'PreferencesMode': 'Maintain'}}
    for name, members, permissions in plans:
        body = dict(have.get(name) or {'Name': name})
        body['MemberIds'] = [ids[m] for m in members]
        merged = dict(body.get('Permissions') or {})
        merged.update(permissions)
        body['Permissions'] = merged
        if name in templates:
            body['Template'] = templates[name]
        made[name] = api.put('/Groups/%s' % body['Id'], body) if 'Id' in body else api.post('/Groups', body)
    return made


def invites(api, made):
    have = {i.get('Label') for i in api.get('/Invites/List')}
    day = 24 * 3600
    soon = lambda days: time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + days * day))
    plans = [
        {'Label': 'Cousins', 'Message': 'Welcome to the family server. Ask jordan if anything is missing.', 'GroupId': made['Family']['Id'],
         'MaxUses': 4, 'ExpiresAt': soon(14), 'Resources': [{'Title': 'How to install the app', 'Url': 'https://example.com/apps'}]},
        {'Label': 'Book club', 'Message': 'Movie night picks live here.', 'GroupId': made['Friends']['Id'], 'MaxUses': 6, 'ExpiresAt': soon(30), 'Pin': '246810'},
        {'Label': 'Neighbor', 'Message': '', 'GroupId': made['Friends']['Id'], 'MaxUses': 1, 'ExpiresAt': soon(3)},
        {'Label': 'Summer guests', 'Message': '', 'GroupId': made['Friends']['Id'], 'MaxUses': 3, 'ExpiresAt': soon(-20)},
        {'Label': 'Old roommates', 'Message': '', 'GroupId': made['Friends']['Id'], 'MaxUses': 0, 'ExpiresAt': None, 'Off': True},
    ]
    for plan in plans:
        if plan['Label'] not in have:
            off = plan.pop('Off', False)
            invite = api.post('/Invites', plan)
            if off:
                api.post('/Invites/%s/Enabled' % invite['Id'], {'Enabled': False})


def member_invites(api_class, api, state, made):
    """One invite jordan made on the members' page, for its shot."""
    member = sign_in(api_class, api.base, state, 'jordan')
    mine = member.get('/Invites/Mine') or {}
    if not any(i.get('Label') == 'Game night' for i in mine.get('Invites') or []):
        member.post('/Invites/Mine', {'Label': 'Game night', 'GroupId': made['Friends']['Id'], 'MaxUses': 2, 'ExpiresAt': None, 'Resources': []})


def security(api_class, api, state):
    """Devices the people are signed in on, which Security approves as it turns on, and one it then denies for casey and for jordan."""
    for who, app, name in (('jordan', 'Jellyfin iOS', "Jordan's iPhone"), ('jordan', 'Jellyfin Android TV', 'Living room TV'), ('sam', 'Jellyfin Android', 'Pixel 9'), ('riley', 'Jellyfin Web', 'Firefox'), ('casey', 'Swiftfin', 'Apple TV')):
        device = api_class(api.base, device=(app, name, 'demo-' + name.lower().replace(' ', '-').replace("'", '')))
        device.post('/Users/AuthenticateByName', {'Username': who, 'Pw': state['users'][who]['password']})
    cfg = config(api)
    cfg.setdefault('Security', {}).update({'Enabled': True, 'WaitSeconds': 5})
    save_config(api, cfg)
    if not (api.get('/Security/Devices?filter=Denied') or {}).get('Items'):
        for who, name in (('casey', 'Edge'), ('jordan', 'Hotel TV')):
            unknown = api_class(api.base, device=('Jellyfin Web', name, 'demo-unknown-' + who))
            unknown.post('/Users/AuthenticateByName', {'Username': who, 'Pw': state['users'][who]['password']}, ok=None)
        for asked in api.get('/Security/Requests'):
            api.post('/Security/Requests/%s/Deny' % asked['Id'])
    cfg = config(api)
    cfg['Security']['WaitSeconds'] = 15
    save_config(api, cfg)


def ddns(api):
    """Three records, updated once a week, so no update runs while the shots are taken. ddns_status fills their last run."""
    if not api.get('/Ddns/Records').get('Records'):
        for record in (
            {'Name': 'Home', 'Provider': 'Cloudflare', 'Hostname': 'media.example.com', 'Zone': 'example.com', 'Password': 'demo-token-not-real', 'UpdateIPv4': True, 'UpdateIPv6': False, 'Proxied': False, 'UpdateEveryMinutes': 10080},
            {'Name': 'Requests', 'Provider': 'Cloudflare', 'Hostname': 'requests.example.com', 'Zone': 'example.com', 'Password': 'demo-token-not-real', 'UpdateIPv4': True, 'UpdateEveryMinutes': 10080},
            {'Name': 'Backup', 'Provider': 'DuckDns', 'Hostname': 'livingroom-example.duckdns.org', 'Password': 'demo-token-not-real', 'UpdateIPv4': True, 'UpdateEveryMinutes': 10080, 'Enabled': False},
        ):
            api.post('/Ddns/Records', record)
    settings = api.get('/Ddns/Settings')
    settings['Enabled'] = True
    settings['Records'] = []
    api.post('/Ddns/Settings', settings, ok=None)
    return [r['Record']['Id'] for r in api.get('/Ddns/Records')['Records']]


# The address the demo server shows as its own, from the range kept for documentation.
DEMO_IPV4 = '203.0.113.24'


def ddns_status(ids):
    """The DDNS status file as a run that just pushed the demo address leaves it. server.py writes it while Jellyfin is
    stopped, so the real public address is never shown."""
    now = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    earlier = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - 3 * 3600))
    records = {}
    for i, rid in enumerate(ids):
        records[rid] = {'LastIPv4': DEMO_IPV4, 'LastIPv6': '', 'LastStatus': '', 'LastAction': 'IP Unchanged' if i else 'Updated',
                        'LastSuccess': True, 'LastCheckedUtc': now, 'LastUpdateUtc': earlier, 'ConsecutiveFailures': 0,
                        'TransientFailures': 0, 'FailedIPv4': '', 'FailedIPv6': ''}
    return {'LastRunUtc': now, 'DetectedIPv4': DEMO_IPV4, 'DetectedIPv6': '', 'DetectionMessage': '', 'ConsecutiveDetectionFailures': 0,
            'DetectionUnhealthyLogged': False, 'PlaintextWarningLogged': False, 'Records': records}


def proxy(api):
    routes = api.get('/Proxy/Routes')
    if (routes.get('Routes') if isinstance(routes, dict) else routes):
        return
    templates = api.get('/Proxy/Templates')
    for template in templates['Templates']:
        if template['Key'] == 'blank':
            continue
        route = template['Route']
        # A self-signed certificate, so no certificate authority is asked about example.com.
        route['Host'] = 'media.example.com'
        route['LocalHost'] = 'home.example.com'
        route['Certificate'] = dict(route.get('Certificate') or {}, Mode='SelfSigned')
        api.post('/Proxy/Routes', route)
    settings = api.get('/Proxy/Settings')
    settings['Enabled'] = True
    settings['AcceptTerms'] = True
    api.post('/Proxy/Settings', settings, ok=None)


def wireguard(api, ids):
    if len(api.get('/WireGuard/Peers')) > 1:
        return
    # Each peer brings its own public key, since the keys are made by wireguard-go, which the kit does not download.
    key = lambda: base64.b64encode(secrets.token_bytes(32)).decode()
    for name, user, subnets in (('Phone', 'jordan', []), ('Laptop', 'jordan', []), ('Tablet', 'sam', []), ('Travel router', 'riley', ['192.168.50.0/24'])):
        api.post('/WireGuard/Peers', {'Name': name, 'UserId': ids[user], 'PublicKey': key(), 'RoutedSubnets': subnets, 'Enabled': True})
    api.post('/WireGuard/Connections', {'Name': 'Cabin', 'Endpoint': 'cabin.example.com:51820', 'PeerPublicKey': key(), 'NewPrivateKey': key(), 'Address': '10.77.0.2/32', 'Enabled': True}, ok=None)


def scripts_and_pages(api):
    cfg = config(api)
    if not cfg['Scripts']['Scripts']:
        cfg['Scripts']['Scripts'] = [
            {'Id': '6d3c1a2e-1b7f-4c55-9a61-000000000001', 'Name': 'Welcome new users', 'Description': 'Sends a hello on a first sign in.', 'Enabled': True,
             'Triggers': ['UserCreated'], 'Operations': [{'Type': 'SendMessage', 'Title': 'Welcome', 'Text': 'Hi {{UserName}}, enjoy the server.', 'Target': 'EventSession', 'DisplaySeconds': 10}]},
            {'Id': '6d3c1a2e-1b7f-4c55-9a61-000000000002', 'Name': 'Nightly scan', 'Description': 'Scans every library at 3 AM.', 'Enabled': True,
             'Triggers': ['Schedule'], 'ScheduleMode': 'Daily', 'ScheduleTime': '03:00', 'Operations': [{'Type': 'ScanLibraries'}]},
            {'Id': '6d3c1a2e-1b7f-4c55-9a61-000000000003', 'Name': 'Too many streams', 'Description': 'Posts to the house chat when four streams run.', 'Enabled': True,
             'Triggers': ['StreamCountReached'], 'StreamCountThreshold': 4,
             'Operations': [{'Type': 'HttpRequest', 'Method': 'POST', 'Url': 'https://hooks.example.com/house-chat', 'Body': '{"text": "{{StreamCount}} streams running"}', 'ContentType': 'application/json'}]},
            {'Id': '6d3c1a2e-1b7f-4c55-9a61-000000000004', 'Name': 'Kids bedtime', 'Description': 'Stops playback for morgan at 9 PM.', 'Enabled': False,
             'Triggers': ['Schedule'], 'ScheduleMode': 'Daily', 'ScheduleTime': '21:00', 'Operations': [{'Type': 'StopPlayback'}]},
        ]
    if not cfg['CustomPages']['Pages']:
        cfg['CustomPages']['Pages'] = [
            {'Id': 'house-rules', 'Slug': 'house-rules', 'Title': 'House rules', 'Visibility': 'User', 'Enabled': True,
             'Html': '<h1>House rules</h1><ul><li>Two streams each at a time.</li><li>Ask before requesting a whole series.</li><li>Report broken files with Issues.</li></ul>',
             'Css': 'body { font-family: sans-serif; }'},
            {'Id': 'movie-night', 'Slug': 'movie-night', 'Title': 'Movie night', 'Visibility': 'User', 'Enabled': True,
             'Html': '<h1>Movie night</h1><p>Friday at 8. Vote for the next film below.</p><div id="votes"></div>', 'Js': ''},
            {'Id': 'status', 'Slug': 'status', 'Title': 'Server status', 'Visibility': 'Anonymous', 'Enabled': True,
             'Html': '<h1>Living Room is up</h1><p>Planned downtime is posted here.</p>'},
        ]
    save_config(api, cfg)


def apps(api):
    """One app with a banner, a component, and tiles, made of the demo films."""
    if api.get('/Necto/Apps'):
        return

    def block(kind, **settings):
        return {'Id': str(uuid.uuid4()), 'Type': kind, 'ItemTypes': ['Movie'], **settings}

    home, browse, component = (str(uuid.uuid4()) for _ in range(3))
    made = str(uuid.uuid4())
    api.put('/Necto/Apps/%s' % made, {'App': {
        'Id': made, 'Name': 'Movie night', 'Slug': 'movie-night', 'Color': '#aa5cc3', 'Symbol': 'local_movies',
        'Components': [{'Id': component, 'Name': 'Friday', 'Align': 'Center', 'Background': 'Panel', 'Pieces': [
            {'Kind': 'Greeting'}, {'Kind': 'Heading', 'Text': 'Friday at eight', 'Size': 'Large'}, {'Kind': 'Text', 'Text': 'Pick the next film before then.'},
            {'Kind': 'Button', 'Text': 'Browse films', 'Target': 'Screen', 'ScreenId': browse}]}],
        'Screens': [
            {'Id': home, 'Title': 'Home', 'Symbol': 'home', 'Blocks': [
                block('Featured', Limit=4), block('Component', ComponentId=component), block('PosterRow', Title='Films', Sort='DateCreated', Descending=True), block('Surprise', Title='Surprise me'), block('Progress', Title='Your progress')]},
            {'Id': browse, 'Title': 'Browse', 'Symbol': 'grid_view', 'Blocks': [block('PosterGrid')]}]}})


def notifications(api):
    settings = api.get('/Notifications/Settings')
    names = {c.get('Name') for c in settings.get('Channels') or []}
    channels = list(settings.get('Channels') or [])
    plans = [
        {'Name': 'House chat', 'Kind': 'Discord', 'Url': 'https://discord.example.com/api/webhooks/1234/demo', 'Username': 'Living Room', 'AllEvents': False,
         'EventKeys': ['requests.created', 'issues.created', 'proxy.banned', 'storage.space_low']},
        {'Name': 'Home automation', 'Kind': 'Webhook', 'Url': 'https://hooks.example.com/jellyfin', 'AllEvents': True, 'EventKeys': []},
        {'Name': 'Admin mail', 'Kind': 'Email', 'Recipients': 'alex@example.com', 'AllEvents': False, 'EventKeys': ['storage.space_low', 'storage.smart_warning', 'ddns.failed', 'wireguard.data-limit']},
    ]
    for plan in plans:
        if plan['Name'] not in names:
            channels.append(dict(plan, Enabled=True))
    settings['Channels'] = channels
    settings['ServerUrl'] = 'https://media.example.com'
    settings['Smtp'] = dict(settings.get('Smtp') or {}, Host='smtp.example.com', Port=587, UseTls=True, FromAddress='jellyfin@example.com', FromName='Living Room')
    api.put('/Notifications/Settings', settings, ok=None)


class _EmptyArr(BaseHTTPRequestHandler):
    """A stand-in Radarr, Sonarr and Lidarr that holds nothing, so a request can be checked against it while the kit seeds."""

    def do_GET(self):
        body = json.dumps([]).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def arr_servers(api, url=None):
    """A Radarr, a Sonarr and a Lidarr, since a type is requestable only while a server takes it. url points both at a stand-in
    while requests are seeded, and the demo addresses show otherwise."""
    cfg = config(api)
    requests = cfg.setdefault('Requests', {})
    radarr = url or 'http://radarr.example.com:7878'
    sonarr = url or 'http://sonarr.example.com:8989'
    lidarr = url or 'http://lidarr.example.com:8686'
    requests['ArrServers'] = [
        {'Name': 'Radarr', 'Type': 'Movie', 'Url': radarr, 'ApiKey': 'demo', 'IsDefault': True,
         'Profiles': [{'Name': 'HD', 'QualityProfileId': 1, 'RootFolder': '/movies'}]},
        {'Name': 'Sonarr', 'Type': 'Series', 'Url': sonarr, 'ApiKey': 'demo', 'IsDefault': True,
         'Profiles': [{'Name': 'HD', 'QualityProfileId': 1, 'RootFolder': '/tv'}]},
        {'Name': 'Lidarr', 'Type': 'Music', 'Url': lidarr, 'ApiKey': 'demo', 'IsDefault': True,
         'Profiles': [{'Name': 'Lossless', 'QualityProfileId': 1, 'MetadataProfileId': 1, 'RootFolder': '/music'}]},
    ]
    save_config(api, cfg)


def requests_and_issues(api_class, api, state, items):
    if not api.get('/Requests/All').get('Items'):
        stand_in = ThreadingHTTPServer(('0.0.0.0', 0), _EmptyArr)
        threading.Thread(target=stand_in.serve_forever, daemon=True).start()
        arr_servers(api, 'http://host.docker.internal:%d' % stand_in.server_address[1])
        try:
            for who, kind, title, year, tmdb, overview in REQUESTS:
                member = sign_in(api_class, api.base, state, who)
                member.post('/Requests', {'Type': kind, 'Title': title, 'Year': year, 'Overview': overview, 'ProviderIds': {'Tmdb': tmdb}, 'Note': ''}, ok=None)
        finally:
            stand_in.shutdown()
    arr_servers(api)
    if not (api.get('/Issues/All') or {}).get('Items'):
        reports = [('jordan', 'Harbor Lights', 'Audio', 'The sound drifts out of sync after ten minutes.'),
                   ('sam', 'Northern Line', 'Subtitles', 'English subtitles are missing.'),
                   ('riley', 'Fieldnotes', 'WontPlay', 'Episode two stops at the start on the TV.'),
                   ('casey', 'Paper Kites', 'Metadata', 'The poster is from another film.')]
        for who, name, kind, note in reports:
            item = next((i for i in items if name in (i.get('Name') or '') or name in (i.get('SeriesName') or '')), None)
            if item is None:
                continue
            member = sign_in(api_class, api.base, state, who)
            member.post('/Issues', {'ItemId': item['Id'], 'Type': kind, 'Note': note}, ok=None)


def run(api, state, media):
    log('== seeding')
    media(state)
    items = libraries(api)
    ids = users(api, state)
    enable_tools(api)
    made = groups(api, ids)
    state['groups'] = {k: v['Id'] for k, v in made.items()}
    invites(api, made)
    member_invites(type(api), api, state, made)
    state['ddnsRecords'] = ddns(api)
    proxy(api)
    wireguard(api, ids)
    scripts_and_pages(api)
    apps(api)
    requests_and_issues(type(api), api, state, items)
    security(type(api), api, state)
    # Last, so the demo events above are not sent to the made up addresses.
    notifications(api)
