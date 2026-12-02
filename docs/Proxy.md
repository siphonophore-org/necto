# Proxy

**Proxy** is a reverse proxy that runs inside Jellyfin and forwards each host name to its service, this Jellyfin or any other on your network. A route is a host name, an upstream address, a certificate, and its protection. [Getting Started](GettingStarted.md) walks through the route templates.

## The Proxy Tool

The page opens with notices that need a look, such as a port another program holds, visitors that all look local, or Jellyfin's setup not yet finished. The cards under them count the routes in each state, **Untrusted**, **HTTP**, **Incomplete**, **HTTPS**, and **Off**. The first internet route's line says **DNS not found** while its name has no DNS record, or **DNS points elsewhere** while it points away from this server, and the **Checks** tab gives the details.

| Proxy | Proxy on a phone |
| :---: | :---: |
| ![Proxy](screenshots/Proxy.png) | ![Proxy on a phone](screenshots/Proxy%20Phone.png) |

The proxy is off until **Settings > Proxy > Enable proxy** is on. While it is off the page says so in place of its cards and tabs.

Under the cards the page has three tabs, each opening with its table. **Routes** holds the routes, **Visitors** the activity and the bans, and **Checks** what the proxy runs with.

The page reads the proxy's status and routes again every 10 seconds, and the visitors every 30 seconds, so a certificate being issued, Jellyfin restarting, and new visitors or bans show without a reload. While the proxy is off, or every route is off, it reads nothing on its own.

## Routes

The table has **Search routes**, a **Status** filter by state, and **Add route**. Each row shows the route's host name, then a line with where it forwards, with a Jellyfin route's local address, **Local only** where it applies, and what is not finished or soon due, such as **Expires soon**, **Requesting**, **No certificate yet**, or **Certificate failed**. Its state sits at the row's end, **Untrusted**, **HTTP**, **Incomplete**, **HTTPS**, or **Off**, as the cards count them. Picked rows can be enabled, disabled, or removed together. With no routes the table says "No routes yet."

Select a row to open the route in a sidecar, with its state badge beside the title. The sidecar holds the parts **Route**, **Forwarding**, and **Certificate**, each led by its icon tile, and a route to Jellyfin also holds [Trust](#trust). **Add route** asks for a template first, then opens the sidecar: **Jellyfin**, with your **Domain** for the internet and `home` under it as its local address, or **Other service**, for any other web app on your network.

![Route editor](screenshots/Route%20Editor.png)

* **Use a DDNS name** comes first while a DDNS record keeps a name, since it decides the host. Picking a name locks **Host name** to it. Picking a wildcard such as `*.example.com` turns **Host name** into one field with `.example.com` shown after it, which takes one name, such as `media`, or `*` for the wildcard itself. **None** frees **Host name**. The server refuses a host that does not fit the DDNS name the route uses.
* **Host name** is the name visitors use, such as `media.example.com`, or a one label wildcard such as `*.example.com`. An exact name beats a wildcard.
* **Answer for this route** turns the route on or off.
* **Forward to** picks **Jellyfin** or **Another service**. **Service address** is the other service's `http` or `https` address and port, such as `http://192.168.1.20:8096`. Paths are forwarded as they come.
* **Local network only** answers only the local network and **Trusted networks**. The internet gets nothing.
* **Hide from search engines**, on by default, keeps search engines and AI crawlers away. See [Search Engines](#search-engines).
* **Local address**, on a route to Jellyfin, is a second name that answers only the local network and **Trusted networks**, such as `home.example.com` beside `example.com`. See [Remote and Local Addresses](#remote-and-local-addresses).

**Forwarding** sets how the route forwards.

A route to **Jellyfin** picks a **Preset**, built on [Jellyfin's reverse proxy guide](https://jellyfin.org/docs/general/post-install/networking/reverse-proxy). Every preset passes WebSockets, streams answers without buffering, and sends the forwarding headers and the visitor's host name to Jellyfin, as the guide's examples do. Each preset is a card with what it is for. Under the cards, the route lists what its preset sets. **Custom** shows those four values as fields to edit, starting from the preset picked before it. A route saved before presets existed uses **Recommended**.

| Preset | Upload limit | Idle timeout | Media idle timeout | Connections to Jellyfin | For |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Recommended** | Same as Settings | Same as Settings | 360 minutes | 256 | Most servers. The limits in **Settings** are above the guide's 20 MB |
| **Low memory** | 20 MB | 120 seconds | 60 minutes | 32 | A Raspberry Pi or a small VPS. Fewer connections are held, and idle ones go sooner |
| **High bandwidth** | 2048 MB | 900 seconds | 720 minutes | 512 | Viewers on slow or distant links, and large uploads |
| **Custom** | Set | Set | Set | Set | Any other mix |

* **Upload limit (MB)** replaces the limit in **Settings** for this route. Blank keeps the limit in **Settings**, and 0 is no limit.
* **Idle timeout (seconds)** closes a request Jellyfin stays silent on for this long. Blank keeps the timeout in **Settings**.
* **Media idle timeout (minutes)** closes a stream a paused player has not read for this long.
* **Connections to Jellyfin** limits the connections the proxy opens to Jellyfin, for pages and for media each. Requests past it wait for a free connection. The internet may hold three quarters of them, as [Request limits](#request-limits) says.

The server's own memory also picks the defaults marked **Auto** in [Settings](#settings), such as fewer open connections below 3 GB.

A route to **Another service** shows its settings directly, and a new one starts with the proxy's own behavior.

* **Pass WebSockets** lets the app hold live connections open. On by default. Off, a WebSocket request gets 403.
* **Buffer answers** holds each answer whole before sending it on. Off by default. Leave it off for streams.
* **Upload limit (MB)** replaces the limit in **Settings** for this route. Blank keeps the limit in **Settings**, and 0 is no limit.
* **Idle timeout (seconds)** replaces the timeout in **Settings** for this route. Blank keeps it.
* **Send the visitor's host name** passes the name the visitor asked for. On by default. Off, the app sees its own address, and `X-Forwarded-Host` still carries the visitor's. Turn it off for an app that refuses any other host, such as qBittorrent.
* **Path prefix** puts a path in front of every request, such as `/radarr` for an app with a URL base.
* **Request headers** and **Response headers** set headers on every request to the app and every answer to the visitor. The proxy refuses a header it sets itself, such as `Host`, `X-Forwarded-For`, or `Strict-Transport-Security`.

### Examples for Other Services

Each app below forwards well with these settings, after the reverse proxy guide the app publishes. Anything not named keeps its default.

| App | Upload limit (MB) | Idle timeout (seconds) | Send the visitor's host name | Path prefix | Why |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Any web app | Blank | Blank | On | Blank | The proxy's own behavior suits most apps |
| Jellyseerr, Seerr, or Overseerr | 20 | Blank | On | Blank | Avatars and settings imports are small |
| Ombi | 20 | Blank | On | Blank | The same small uploads as Seerr |
| Radarr, Sonarr, Lidarr, Prowlarr, or Bazarr | 500 | 300 | On | The app's URL base, such as `/radarr`, when it has one | Manual imports can take minutes to answer, and a backup restore is uploaded whole |
| qBittorrent | 50 | Blank | Off | Blank | Its web UI refuses a host that is not its own, and it takes `.torrent` files |
| Home Assistant | 0 | 3600 | On | Blank | The frontend holds one WebSocket open for hours, and backups are uploaded whole |

Every example passes WebSockets and leaves **Buffer answers** off. Home Assistant also needs this server in its own `trusted_proxies`, with `use_x_forwarded_for` on.

**Remove** asks first. The route's certificate files are deleted, and the service it forwarded to stays.

A local client that asks by this server's address, or by a name no route has, reaches the first Jellyfin route. The internet must ask for a route's name, and the bare address or a scanner's guess gets nothing. Plain HTTP from the internet is sent on to HTTPS for a route's name once it has a certificate.

## Remote and Local Addresses

One route to Jellyfin carries both of its addresses. **Host name** is the remote address, such as `kelp.ink`, which answers the internet. **Local address**, such as `home.kelp.ink`, answers only the local network and **Trusted networks**, and the internet gets nothing for it, over HTTPS or plain HTTP. Both forward to Jellyfin with the route's preset, and both go on its one certificate. A route whose wildcard host covers its own local address, such as `*.kelp.ink` with `home.kelp.ink`, is refused, since the wildcard would answer the internet for it.

* Point the local address at this server's LAN address inside the house, in your router's or your DNS server's local records.
* Let's Encrypt never reaches a local name, so a route with a local address needs a DNS challenge, through a DDNS record that covers both names. **Pick for me** picks it when one does.
* A route to Jellyfin saved with **Local network only** beside another route to Jellyfin becomes that route's local address, so the two show as one row. It keeps its DNS challenge and its DNS record.

## Wildcard Certificates

**Wildcard certificate**, under **Let's Encrypt**, asks for one certificate that covers the route's domain and every name one level under it, such as `kelp.ink` and `*.kelp.ink`. The editor says so: "Covers kelp.ink and every name under it, for every route under kelp.ink. It is more secure, since route names stay out of public certificate logs." Every certificate Let's Encrypt issues is published in the public Certificate Transparency logs, which scanners watch for new names. A wildcard shows only `*.kelp.ink` there, so names such as `home.kelp.ink` are never published.

* Every other route under the domain, such as `app.kelp.ink`, uses it in place of its own, and its editor says "Uses the wildcard certificate of kelp.ink." A name two levels down, such as `a.b.kelp.ink`, is not covered and keeps its own.
* A wildcard needs a DNS challenge. Let's Encrypt checks `_acme-challenge.kelp.ink` once for the domain and once for the wildcard, one after the other, so a provider that keeps one TXT value per name still works.
* It renews with the other certificates, and **Request certificate** on its route orders it at once.

These DDNS providers can publish the TXT record a DNS challenge needs, through the credentials of a DDNS record already set up. Any other provider is refused with a line that names the record it lacks.

| Provider | Needs |
| :--- | :--- |
| [Cloudflare](providers/Cloudflare.md) | An API token with DNS edit permission, and the zone |
| [DigitalOcean](providers/DigitalOcean.md) | An API token with write access, and the zone |
| [Duck DNS](providers/DuckDns.md) | The token. It covers `name.duckdns.org` and the names under it |
| [Porkbun](providers/Porkbun.md) | API access turned on for the domain, the API key and secret API key, and the root domain |

## Certificates

Each route has its own certificate, unless a [wildcard](#wildcard-certificates) covers it, and a handshake is served the one whose name it asked for.

* **Let's Encrypt** issues and renews a certificate. **Challenge** picks how Let's Encrypt checks the name.
    * **HTTP challenge** answers on port 80, so the name must reach this server from the internet.
    * **DNS challenge** publishes a TXT record through a DDNS provider that can, as [Wildcard Certificates](#wildcard-certificates) lists. It needs no open port and covers wildcards, **Local network only** routes, and local addresses. **DNS record** picks the DDNS record whose credentials publish it, or the record whose zone covers the name.
    * **Pick for me** uses a DNS challenge when a DDNS record covers the name, and an HTTP challenge otherwise.
* **PKCS#12 file** and **PEM files** load a certificate from files on this server and reload it when the files change. **Upload a certificate** takes a `.pfx` with its password, or a PEM chain with its key, each up to 256 KB, and keeps them in the route's folder, readable only by Jellyfin's account. The route serves them once it saves, and a refused save keeps the files it had.
* **Self-signed** issues a certificate from Necto's own root. **Download root** saves the root, to install once on each device. The root vouches only for the self-signed routes' names and private addresses.
* **No certificate** serves the route over HTTP only.

Nothing is asked of Let's Encrypt until **Settings > Proxy > Accept the Let's Encrypt terms** is on. **Request certificate** orders one at once, past the usual timing, and still waits out Let's Encrypt's rate limit. It asks first, and is off until the proxy runs with the terms accepted. After a failure a route backs off before it asks again, and each route keeps its own record of attempts. The sidecar shows what the certificate covers, when it expires, who issued it, and the last attempt's error. A self-signed route also shows when the root expires and its SHA-256 fingerprint.

**Test route** sends one request through the running proxy for the route's name and says whether its service answered.

!!! tip "Testing with Let's Encrypt's staging server"
    Set the environment variable `NECTO_ACME_DIRECTORY` to `https://acme-staging-v02.api.letsencrypt.org/directory` for Jellyfin and restart it. Necto then asks Let's Encrypt's test server, whose certificates no device trusts but which do not count against the real rate limits. Remove the variable and request each certificate again when the setup works.

### Self-signed Certificates

Necto makes its own root certificate, valid for three years, and issues each self-signed route's certificate from it. A route's certificate renews itself about every 13 months, and a device that trusts the root trusts every renewal, so the root is installed once per device. The root vouches only for the self-signed routes' names and private addresses, so a device that installed it never trusts it for any other site.

1. Open a self-signed route and select **Download root**. It saves `necto-root.crt`, which holds no private key.
2. Install it on each device as below. Before trusting it, check that the device shows the same SHA-256 fingerprint as the route's sidecar.

| Device | How to install |
| :--- | :--- |
| Windows | Open the file, select **Install Certificate**, choose **Place all certificates in the following store**, and pick **Trusted Root Certification Authorities**. Edge and Chrome use this store. |
| macOS | Open the file to add it to Keychain Access, open it there, and set **When using this certificate** to **Always Trust**. |
| iPhone and iPad | Send the file to the device and open it, install it under **Settings > Profile Downloaded**, then turn it on under **Settings > General > About > Certificate Trust Settings**. |
| Android | Install it under **Settings > Security > Encryption & credentials > Install a certificate > CA certificate**. Browsers trust it, but most apps ignore certificates you install, so check the Jellyfin app. |
| Firefox | Firefox can keep its own list: **Settings > Privacy & Security > Certificates > View Certificates > Authorities > Import**. |
| TVs and streaming boxes | Roku, Fire TV, Android TV, and most smart TVs cannot install a certificate, so their Jellyfin apps refuse the connection. Use Let's Encrypt for routes they reach. |

A new root is made within a year of the old one's end, and the activity log says "Root certificate created". Every device then needs the new root, and the old one can be removed from each.

!!! warning "Keep the root's file private"
    The root's private key is in `selfsigned-root.pfx` in the proxy's folder, readable only by Jellyfin's account. Anyone with a copy of that file, from a backup for example, could make certificates for your names that your devices trust. Keep backups of Jellyfin's data folder private, and remove the root from your devices if you stop using it.

## Trust

The **Trust** part of a route to Jellyfin's sidecar sets Jellyfin to trust the proxy, so Jellyfin sees each visitor's real address and its own remote access rules and bitrate limits apply. Internet visitors cannot reach a Jellyfin route until it does. Routes to other services do not wait for it.

Its badge says **Trusted**, **Restarting**, or **Not trusted**. **Trust the proxy** asks first. It then starts a test copy of the proxy and checks it reaches this Jellyfin, writes Jellyfin's network settings, and restarts Jellyfin once. Forward only ports 80 and 443 to this server, since anyone who reaches Jellyfin's own ports gets past the proxy. **Undo trusting the proxy** shows under it once Jellyfin trusts the proxy. Its **Undo** asks first, then puts them back as they were, and keeps anything an administrator changed since. Jellyfin keeps its own ports throughout, so a proxy that fails to start never locks anyone out. Uninstalling Necto also puts them back.

## Turning Necto Off

While Jellyfin trusts the proxy, Necto writes only these network settings: it adds this machine to **Known proxies** and removes any entry there that stands for every address, such as `0.0.0.0`, since that would let any client claim a LAN address. It gives internet clients the public name with an `external` entry, and LAN clients a route's local name with an `internal` entry when there is one. An `all` entry is removed while trusting, since Jellyfin would ignore every other entry. **Undo** puts each back. At each start, when these settings no longer match what Necto writes, such as after a hand edit, Necto writes them again and Jellyfin restarts once. It does so at most once in ten minutes.

Disabling Necto on Jellyfin's **Plugins** page stops the proxy but leaves Jellyfin trusting it. With **Only through the proxy** on, Jellyfin listens on this machine alone, so nobody can reach it at all.

!!! danger "Undo before disabling"
    Select **Undo** under **Undo trusting the proxy** before disabling Necto on the **Plugins** page. Uninstalling Necto puts the network settings back by itself.

If you are already locked out:

1. With Necto enabled, create an empty file named `DISABLE` in `plugins/configurations/Jellyfin.Plugin.Necto.Proxy` in Jellyfin's data folder, and restart Jellyfin. The proxy stays off and Jellyfin's network settings go back to how they were before **Trust the proxy**. Jellyfin may restart once more on its own.
2. If Necto is disabled, or Jellyfin still cannot be reached, stop Jellyfin and copy `network.before-necto-proxy.xml` over `network.xml` in Jellyfin's config folder, then start it.
3. Once the proxy is fixed, delete the `DISABLE` file and restart Jellyfin to turn the proxy on again.

!!! danger "Close the router first"
    Until the proxy is on again, make sure your router forwards no ports to this server, including 80, 443, 8096, and 8920. With the proxy off, a forwarded port reaches Jellyfin directly with none of the proxy's protection.

## Protection

* **Bans** ban an internet address after **Ban after failures** failed Jellyfin sign-ins within **Count failures over (minutes)**, for **Ban length (minutes)**. A ban closes every connection from the address at once, and holds across restarts. Repeat offenders in one IPv6 network are banned by their /56 or /48. A NAT64 address, in `64:ff9b::/96`, counts as the IPv4 address inside it.
* **Block list** refuses internet addresses and ranges before TLS starts.
* **Rate limits** cap open internet connections per address and in total, requests in flight, sign-ins in flight, upload sizes, and slow readers. The local network is never capped. See [Request limits](#request-limits).
* **Locations** refuse internet connections by country with the location database: **This server's country**, **Block these countries**, or **Allow only these countries**, with **Refuse unknown places** and **Refuse without the database**. NAT64 and 6to4 addresses are placed by the IPv4 address inside. While a rule is on and the database is loaded, an address no country can be told for, such as Teredo, documentation, or other reserved ranges, is refused whatever **Refuse unknown places** says. Private ranges such as `10.0.0.0/8`, `100.64.0.0/10`, `fd00::/8`, and link-local addresses are judged as unknown places.
* **Trusted networks** are treated like the local network.
* **Relay addresses** are treated as the internet. See [When Visitors Look Local](#when-visitors-look-local).
* On a Jellyfin route, Jellyfin's startup wizard and API docs are refused from the internet. Until Jellyfin's startup wizard is finished, every internet request to a Jellyfin route is refused with 403 and the reason, and the Proxy page shows a notice. Finish the setup from your home network.
* Jellyfin's sign-ins are read for failed sign-ins: password and Quick Connect sign-in, the Quick Connect poll, and the password reset with its PIN. From the internet, every answer that is not a success counts as a failure, such as 401 for a wrong password, 403 for a disabled user, and 404 for a wrong Quick Connect secret or reset PIN. An answer the proxy gives itself, such as 502 while Jellyfin restarts, never counts.
* Quick Connect is kept to a human pace from the internet. One address may start 5 Quick Connect requests in 10 minutes and poll about once a second, with bursts of 5. An IPv6 /56 gets twice that and a /48 four times. Past it the proxy answers 429 with `Retry-After`.

Refused internet connections are summed in the activity log rather than written one by one. **Connections refused** comes once an hour with what bans, the block list, the limits, and hiding from search engines refused. **Connections refused by country** comes once a day at the server's midnight, with what the country rules refused, naming the ten countries with the most and counting the rest. Each is written only when something was refused, and a restart starts the counts again.

Every response drops the `Server`, `X-Powered-By`, and timing headers, and gets `nosniff`, a referrer policy, **Same origin frames only**, and **HSTS** for a route's name over HTTPS. Forwarding headers a client sends are replaced, so no client can claim a local address. A save that would block the administrator's own address or country is refused.

### Search Engines

A route with **Hide from search engines** on, the default for every route:

* adds `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet` to every answer, so search engines leave it out of their results,
* answers `/robots.txt` itself with `Disallow: /` for every crawler, in place of the service's own,
* refuses internet requests from crawlers that name themselves in their User-Agent, such as Googlebot, Bingbot, GPTBot, ClaudeBot, CCBot, and Bytespider, with 403. Each shows on the **Visitors** tab as **Refused**, and the hourly **Connections refused** entry counts them as hiding from search engines.

Link previews, such as Discord's or Slack's, still work. A crawler that pretends to be a browser is not refused, but the header still keeps what it finds out of results. Turn it off on a route meant to be found, such as one serving a public page.

### Request Limits

Each request from the internet holds one of the proxy's connections to the service while it runs, so the proxy caps requests in flight from the internet. A request over a cap waits up to 5 seconds for a slot, so a page loading many images at once still gets each one. When no slot frees in time, the proxy answers 503 with `Retry-After: 5`.

| Limit | Default for a route to Jellyfin |
| :--- | :--- |
| One address, or one IPv6 /64 | 16, a sixteenth of the route's connections and never fewer than 8, and at most 4 times **Most connections per address** |
| One IPv6 /56 | 32, twice one address |
| One IPv6 /48 | 64, four times one address |
| The internet in all, for each route | 192, three quarters of the route's connections, so the local network always keeps a quarter |

The route's connections are its preset's **Connections to Jellyfin**, 256 with **Recommended**, and 256 for a route to another service. Media streams count apart from the rest of Jellyfin, each with the same limits.

A response that is not media, sent to an internet client, ends when one write makes no progress for 30 seconds, as when a client stops reading. This holds over HTTP/2, which has no minimum send rate, as well as HTTP/1.1. Setting **Slowest reader (bytes per second)** to 0 turns it off too. Media and WebSockets are never cut off for a pause.

## Docker and Tunnels

The proxy needs each visitor's real address. Some setups hide it, because something in front of the proxy makes the connections itself:

* rootless Docker or rootless Podman,
* Docker's IPv6 handling when ip6tables is off,
* a tunnel such as Cloudflare Tunnel, or another reverse proxy in front of this one.

In Docker, use host networking, `network_mode: host`. Do not also publish Jellyfin's own port with `-p 8096:8096`, since Docker opens published ports past firewalls such as ufw.

### When Visitors Look Local

When something hides the real addresses, visitors seem to come from one local address, and the proxy treats them as your home network, strangers included:

* bans, the block list, and country rules never apply to them,
* the Visitors tab and the Dashboard map show them as local, with no countries.

The proxy page shows a notice, and the `proxy.visitors_hidden` event sends once, when an hour brings 100 or more requests for your public names from one local address, with none from anywhere else or with that address carrying more than half of them. The best fix is to let the real addresses reach the proxy, for example with host networking.

When that cannot be done, add the address they arrive from to **Relay addresses**, in **Settings > Proxy** under **Jellyfin**, or with **Add relay address** in **Troubleshooting > Proxy**. That row shows while the notice does, filled with the address visitors arrive from. Relay addresses is empty by default. A connection from a relay address is never local:

* the startup wizard, the API docs, and **Local network only** routes and local addresses are refused, as for the internet,
* failed sign-ins count toward a ban of the relay address, which shuts out everyone behind it at once,
* the connection and request limits apply, with the whole limit in place of one address's share, since one address carries every visitor,
* Jellyfin hears the visitor as `203.0.113.1`, a documentation address, in `X-Forwarded-For`, so it applies its remote access and remote bitrate rules.

The block list and country rules cannot see the real address, so they skip relay addresses. **Checks** says so beside the relay addresses. Through a relay, Quick Connect's limits and the sign-ins in flight are shared by every visitor behind it too.

**Dismiss** on the notice hides it while visitors keep arriving from that address, for when neither fix is possible, such as a tunnel that forwards connections without their addresses. The `proxy.visitors_hidden` event and the activity entry stop for it too. The notice shows again if another address starts hiding visitors.

## Visitors

The **Visitors** tab opens with what each address did, a table with **Search visitors** and filters by **Kind** and **Country**. Each row is a **Sign-in**, **Failed**, **Refused**, or **Visit**, and ends with one button, **Block**, **Unblock**, **Unblock** for its country, or **Unban**. Under **Banned** a second table, with **Search addresses**, lists the banned addresses with when each ban began and ends. Picked bans can be unbanned together. The totals by country are on the [Dashboard](Dashboard.md)'s **Locations**. With **Location lookup** set to **Country and city**, the activity table also shows each visitor's city.

**Block** and unblocking a country ask first, since a country rule covers many people. Unblocking a country lets its addresses through, and addresses blocked one by one stay blocked. Your network and trusted networks are never blocked, so their **Block** is off. An address blocked by a range in the block list has its **Unblock** off, since the range is changed in **Settings**. Hover a button that is off to see why.

With **Record visitors** off, nothing is recorded. Locations are looked up on this server with DB-IP's free database, which the location task keeps current. **Checks** says how the location database stands, or that lookups are off.

The [Dashboard](Dashboard.md) map shows the same totals by country, through `GET /Dashboard/Map`, and its share card shows the proxy's public address from `GET /Proxy/PublicAddress`.

## Checks

**Checks**, the page's third tab after **Routes** and **Visitors**, lists what the proxy runs with in a table without search. It shows the addresses it listens on, the Jellyfin it forwards to, the LAN address, the location database, the server's country, the server's **Memory**, and each connection, upload, and timeout limit the proxy runs with, as set in Settings or picked from the server's memory, where 0 reads as **No limit**. While a country rule refused anyone, **Refused by country** counts them since Jellyfin started. With a relay address set, **Relay addresses** lists them and **Skipped for relays** names the country rules and the block list. With a public name, it also shows the name, the addresses it points to, and this server's public address, and after a **Test from outside** in Troubleshooting, when it ran and which places connected.

To turn the proxy off without the dashboard, create an empty file named `DISABLE` in the proxy's folder, `plugins/configurations/Jellyfin.Plugin.Necto.Proxy` in Jellyfin's data folder, and restart Jellyfin. **Troubleshooting > Proxy > Turn off without the dashboard** shows the full path. While the file is there the page says so in a notice.

## Settings

**Settings > Proxy** holds every setting that is not a route. A field left at its default follows the default, and a field marked **Auto** follows the server's memory.

![Proxy settings](screenshots/settings/Proxy.png)

* **Enable proxy** starts the proxy on its ports. It is off on a fresh install, and while it is off **Proxy** leaves the sidebar, the Dashboard, and the group editor.
* **Accept the Let's Encrypt terms** lets Necto ask Let's Encrypt for certificates.

Every setting under **Enable proxy** shows while it is on. The rest sit in foldable parts, each led by its icon tile.

* **Visitors**: **Record visitors**, **Keep history (days)**, and **Location lookup** set the visitor history.
* **Listener**: **HTTP port** (80), **HTTPS port** (443), **LAN address**, and **HTTP/2**.
* **Jellyfin**: **Only through the proxy**, which binds Jellyfin to this machine so every client goes through the proxy, **Trusted networks**, and **Relay addresses**, as [When Visitors Look Local](#when-visitors-look-local) describes. Turning on **Only through the proxy** asks before it saves, since apps, casting, and DLNA that use the server's own address stop working.

    * With it on, Jellyfin gives internet clients the route's public name and LAN clients the route's local name, such as `home.example.com`, or the public name when the route has none. It keeps treating your LAN as local: when its **LAN networks** setting is empty, Necto fills it with this machine's LAN networks while the option is on.
    * It is refused while Jellyfin's `PublishedServerUrl` startup setting is set, such as the `JELLYFIN_PublishedServerUrl` variable in Docker, since Jellyfin then gives every client that one address. The Checks tab shows that address as **Startup address**. Remove it first.
    * It is refused while every visitor seems to come from one local address, or **Relay addresses** lists one, since the proxy cannot then tell home clients from internet ones. In Docker, run Jellyfin with host networking, `network_mode: host`.
* **Security headers**: **HSTS**, **HSTS age (days)**, and **Same origin frames only**.
* **Restrictions**: **Block list**, **Ban after failures**, **Count failures over (minutes)**, and **Ban length (minutes)**.
* **Locations**: **Country rule**, **Countries**, **Refuse unknown places**, and **Refuse without the database**.
* **Rate limits** and **Timeouts**, as [Protection](#protection) describes.

A save changes only the block list entries and countries edited here, so an address blocked or a country let through on the **Visitors** tab since stays. A refused save changes nothing, the visitor history settings included.

The description under **Country rule** says what the picked rule does and, for **This server's country**, where this server is. It warns while the location database is missing, when country rules either let everyone through or, with **Refuse without the database**, refuse every internet connection. **Countries** hides while the rule is **Off**. The description under **Location lookup** says what each choice costs, and **Country and city** downloads a database of about 130 MB.

## Troubleshooting

**Troubleshooting > Proxy** holds the tasks under **Scheduled tasks**, and the check from outside and the repairs under **Repairs**. What they find shows on the Proxy page's **Checks** tab.

![Proxy troubleshooting](screenshots/troubleshooting/Proxy.png)

* **Check outside access**, **Renew certificates**, and **Update location database** run their tasks at once.
* **Test from outside** sends the first internet route's name to [check-host.net](https://check-host.net), which tries to connect to its HTTPS port from a few countries. Only the name and port are sent.
* **Add relay address** shows only while most visitors look local. It names the address they arrive from, fills in the address to add, asks first, and adds it to **Relay addresses**.
* **Restart the proxy** stops it and starts it again, such as after a port was freed.
* **Reset the proxy settings** puts every listener and protection value back to its default. It lists the settings that change and asks first. The routes, **Trusted networks**, **Relay addresses**, the block list, and the country rule with its countries stay.
* **Clear visitor history** asks first. Bans stay.
* **Turn off without the dashboard** shows the path of the `DISABLE` file, and **Copy path** copies it.

## Scheduled Tasks

| Task | Default schedule | What it does |
| :--- | :--- | :--- |
| **Renew certificates** | Daily at 03:00 | Asks Let's Encrypt for certificates that are missing or within 30 days of expiry, reloads files, and warns two weeks before a certificate expires. |
| **Check outside access** | Every hour | Runs the outside check and logs when access is lost and when it returns. |
| **Update location database** | Weekly | Downloads the newest location database. It is listed while **Proxy** or **VPN** is on. |

## Notifications

| Event | When |
| :--- | :--- |
| `proxy.banned` | An internet address was banned for failed sign-ins. |
| `proxy.certificate_expiring` | A route's certificate expires within two weeks. |
| `proxy.certificate_failed` | A route's certificate could not be issued, renewed, or loaded. |
| `proxy.certificate_issued` | Let's Encrypt issued or renewed a route's certificate. |
| `proxy.start_failed` | The proxy could not start. |
| `proxy.unreachable` | The scheduled check could not reach the HTTPS port from the internet. |
| `proxy.visitors_hidden` | Most visitors look local, so something in front of the proxy hides their addresses. |

## Permissions

Proxy is for administrators only, so it carries no group permission. Which groups receive its events is set on groups under **Notifications**.

## API

Every route needs an administrator.

| Route | What it does |
| :--- | :--- |
| `GET /Proxy/Settings` and `POST /Proxy/Settings` | Read and save the settings, the visitor history's included. The routes stay as they are. With `LoadedBlockedAddresses` and `LoadedCountries`, the lists the save was edited from, only the entries added or removed since change. |
| `GET /Proxy/Routes` | Lists the routes and their status. Certificate passwords come back as a marker. |
| `GET /Proxy/Routes/All` | Gives one page of route rows with each state, for the table and the cards. |
| `POST /Proxy/Routes`, `PUT /Proxy/Routes/{id}`, `DELETE /Proxy/Routes/{id}` | Add, save, and remove a route. |
| `GET /Proxy/Templates` | Gives the templates under the domain the DDNS records suggest. |
| `POST /Proxy/Routes/{id}/Certificate` | Uploads a certificate, as `multipart/form-data` with `certificate`, `key`, and `password`. |
| `POST /Proxy/Routes/{id}/Certificate/Request` | Orders a Let's Encrypt certificate at once. |
| `POST /Proxy/Routes/{id}/Test` | Tests a route through the running proxy. |
| `GET /Proxy/Status` | Describes the proxy, with `Limits`, the connection, upload, and timeout limits it runs with, `RelayAddresses`, `SetupComplete`, and while visitors look local `SuspectedRelay`, the address they arrive from, with `LocalNoticeDismissed` once its notice is dismissed. |
| `POST /Proxy/LocalNotice/Dismiss` | Dismisses the looks-local notice for the address visitors arrive from now. 409 while visitors do not look local. |
| `POST /Proxy/Reachability` | Runs the check from outside. |
| `POST /Proxy/Trust` and `POST /Proxy/Trust/Undo` | Trust the proxy in Jellyfin, and undo it. |
| `POST /Proxy/Restart` | Restarts the proxy. |
| `GET /Proxy/Certificate/Root` | Gives the self-signed root. |
| `GET /Proxy/Defaults` | Gives the defaults in effect, and what each Jellyfin preset forwards with. |
| `GET /Proxy/DdnsHostnames` | Lists the names the DDNS records keep. |
| `GET /Proxy/PublicAddress` | Gives the address Jellyfin's apps use, for the share card. |
| `GET /Proxy/Visitors` | Gives the visitors, the bans, the totals by country, this server's location, and the location database status. |
| `POST /Proxy/Visitors/Block`, `Unblock`, `Unban`, `UnblockCountry` | Change the block list. The address or country code is sent in the body as `{ "Value": "203.0.113.5" }`. |
| `POST /Proxy/Visitors/Settings` | Saves the visitor history settings. |
| `POST /Proxy/Visitors/Location/Update` | Downloads the location database at once. |
| `DELETE /Proxy/Visitors/History` | Deletes the visitor history. |

Routes and certificate passwords change only through these routes. A save of the whole plugin configuration keeps them as they are.
