# Necto Plan

Necto is the Siphonophore administration plugin. It brings seven JPKribs plugins into one, built on Stolon, with one place for permissions (groups) and one place for notifications. This page records how each tool is built, and every decision made without review is marked **Review**.

## Plugins Accounted For

| Plugin | Version | Goes to |
| :--- | :--- | :--- |
| Remote Access | 12.4.5.3 | Necto: **DDNS**, **Proxy**, the location database, the map |
| WireGuard | 12.4.0.0 | Necto: **VPN** |
| User Management | 12.4.4.1 | Necto: **Groups**, **Invites**, and the account rules inside Groups |
| Scripts | 12.4.4.1 | Necto: **Scripts** |
| Storage Manager | 12.4.1.1 | Necto: **Storage** |
| Custom Pages | 12.4.4.1 | Necto: **Pages** |
| Requests | 12.4.8.2 | Necto: **Requests** and **Issues** |
| Server Sync | 12.4.21.0 | Zooid, not Necto |
| Artwork Generator | 12.4.8.1 | Stays a JPKribs plugin. **Review** |
| Live Channels | 12.4.5.1 | Stays a JPKribs plugin. **Review** |
| YouTube Audio | 12.4.6.1 | Stays a JPKribs plugin. **Review** |

Necto 12.4.0.0 is a first release. It reads nothing the old plugins stored, so a server installs Necto fresh. The old plugins must be removed first. They answer at the same routes, and two plugins on one route break both (Zooid met this with Server Sync).

## Tools

### Turning Tools On and Off

* Dashboard, Groups, Notifications, Settings, and Troubleshooting are always on. Requests, Issues, Invites, Proxy, DDNS, VPN, Scripts, Pages, and Storage each have a switch named **Enable** and the section's name, such as **Enable storage**, the first checkbox of their Settings section. The rest of the section shows while the switch is on. **Review**
* A fresh install has all nine off, so a new server runs no optional tool until the administrator turns it on. Necto reads nothing from the old plugins, so no setting is carried over. **Review**
* `ToolSwitches.All` lists the switches in C#, and each tool's `visibleWhen` in `nectoTools` in `necto_shared.js` reads them for the pages, through Stolon's tool app. A test reads the script and checks the two agree. **Review**
* A tool that is off leaves the sidebar, the Dashboard, the group editor, and Troubleshooting. Its pages answer as off, and its routes, tasks, and background work do nothing. Turning it off deletes nothing. **Review**
* Issues does not need Requests. The issue page is the request page served at `/issues/`, with its own switch, so `/issues/` and the routes it calls answer while Requests is off. **Review**
* While Requests is off, the request page and its assets answer 404, and the routes that make, change, or join a request answer 404 with "Requests are turned off." The routes Settings and the issue page call, such as `/Requests/Me`, still answer. **Review**
* The Requests and Issues menu links are each added once when their tool is turned on, and taken out when it is turned off, so one removed by hand stays removed until its tool is turned off and on. **Review**

### Menu Links

* **Settings > Menu links** edits the `menuLinks` of the web client's `config.json`, found beside the web client as the Requests link always was, through `GET` and `PUT /Necto/MenuLinks` for administrators. **Review**
* A save reads the file, replaces only `menuLinks`, and swaps the file in whole. Every other key keeps its value and its place, and a link's own keys beyond name, icon, and address stay on the link to the same address. **Review**
* The Requests link is **Managed** while Requests is on, and the Issues link while Issues is on. It cannot be removed and keeps its address, and its name and icon are stored, so the link comes back with them after its tool is turned off and on. **Review**
* Stolon has no icon picker, so the Icon field is a text field over a grid of about 70 common Material icons that the typed text narrows. Any Material icon name can be typed. **Review**
* The address choices are written from the web client at `/web/`, such as `../requests/` and `../pages/rules`, so they work under a base path. **Review**

The page is one Stolon tool app, as Zooid's is: a sidebar of the tools that are on, with **Dashboard** as home, and a title menu on a phone. Each tool has its own address. A tool that is turned off in **Settings** leaves the sidebar.

| Tool | From | Holds |
| :--- | :--- | :--- |
| **Dashboard** | Remote Access, WireGuard, Requests | One map of proxy visitors and WireGuard peers, hidden when Proxy and VPN are both off. A status card per tool that is on. The share card. Recent activity. See [Dashboard](#dashboard). |
| **Requests** | Requests | The request list and its detail sidecar, Radarr, Sonarr, and Lidarr, discovery and imports. Who may request, the limits, and auto approval live on groups. |
| **Issues** | Requests | Issue reports and their states and notes. Who may report lives on groups. |
| **Invites** | User Management | Invite links and their sign-up page, presets, the group a new user joins, limits, expiry. |
| **Groups** | User Management | Groups and members, and every permission in Necto. See [Groups](#groups). |
| **Proxy** | Remote Access | A general reverse proxy with routes, certificates, and protection. See [Proxy](#proxy). |
| **DDNS** | Remote Access | Several DDNS records, each with its provider and credentials. |
| **VPN** | WireGuard | Host, peers, connections, DNS. Peer counts come from groups. |
| **Scripts** | Scripts | Scripts with one kind of trigger, conditions, steps, secrets, variables, history, export and import. Who a script runs for comes from groups. |
| **Pages** | Custom Pages | Pages, images, stores, server side routes. Who may open a page comes from groups. |
| **Storage** | Storage Manager | Disks, space, SMART health, missing disks and remounting, formatting, shares, libraries per disk. |
| **Notifications** | Every tool | Channels, and which events go to whom. See [Notifications](#notifications). |
| **Settings** | Every tool | A collapsible section per tool, each split into foldable parts led by icon tiles. |
| **Troubleshooting** | Every tool | A collapsible section per tool, with its checks and its repairs. |

### Dashboard

A status card per tool that is on, one world map, the share card, and recent activity. See [Dashboard](Dashboard.md) for what is built.

* A tool has a card while it is on. Dashboard, Groups, and Notifications are always on, and the nine optional tools each follow their switch. **Review**
* The map comes from `GET /Dashboard/Map`, which joins the proxy's totals by country, the WireGuard tunnel ends, and this server's country on the server, rather than the page reading `GET /Proxy/Visitors` and `GET /WireGuard/Peers` itself. **Review**
* The map's controller is named `NectoDashboardController` and answers at `/Dashboard`, since Jellyfin has a `DashboardController` of its own, whose routes are under `/web`. **Review**
* While VPN is on, the location database stays loaded at country detail, even with **Record visitors** off, so the map can place the tunnel ends. The map loads it when it is missing, and looks up this server's own country while it is not known, each at most once every 10 minutes. **Review**
* A tunnel end is placed only by an address. A connection whose endpoint is a name is placed once its tunnel reports the address, and no name is resolved for the map. The host is this server, so it marks **This server** rather than adding a peer. **Review**
* The map keeps Remote Access's country table under it, with its **Last seen** column while the proxy is on, joined to the map both ways, beside the Proxy page's own totals by country. **Review**
* Recent activity lists Necto's entries by their types, which start with `Necto`, `Requests`, `WireGuard`, `Storage`, or `Scripts`, from the latest 500 entries of the activity log. **Review**
* The map and recent activity are read again every minute while the page is open, as Remote Access's dashboard read its tables every 30 seconds. The cards are read each time the page opens, since the Storage and Proxy routes check disks and look names up. **Review**

### Groups

Groups are where a permission is set, except a script's users, which the script itself picks. A tool's own page sets how the tool works, never who may use it.

* A user is in one group at most, as in User Management, and a user in none takes **Everyone**. Administrators are in no group, may do everything in Necto, and their Jellyfin settings are never written. A stored user in several groups stays in the first, in the stored order, and the server log names each one moved. **Review**
* What a group carries:
  * **Requests:** may request, may auto approve, quotas and limits by type, may see others' requests, may manage requests.
  * **Issues:** may report, may manage issues.
  * **Custom pages:** every signed in page, or the pages picked.
  * **VPN:** may have peers, how many, and limits.
  * **Invites:** may create invites, and how many may be open.
  * **Accounts** (from User Management): password rules, password resets, expiration, inactivity, session rules.
  * **Notifications:** for each event about a member, whether it comes in browsers and as a Jellyfin message.
  * **Access** and **Preferences** (from User Management): every Jellyfin user setting, each set by the group or left to the member.
* Users outside every group take the **Everyone** group, which always exists.
* User Management's default group is **Settings > Groups > Group for new users**. Existing users in no group stay in **Everyone** rather than being moved into it. **Review**
* User Management's group editor is whole in Necto's: **Access** holds Library access, Device access, Media deletion, Media playback, Live TV, Remote control, Parental control, and Profile, and **Preferences** holds Subtitles, Playback, Display, and Home, each a collapsible section with every row User Management had. Each row is **Member** or **Group**, and each header counts its rows on **Group**, as User Management's did. There is no switch over them, and a group stored with **Set Jellyfin settings** off loads with every row on **Member**. **Review**
* **Preferences** adds **Maintain**, which writes the preferences on every save and sync as User Management did, and **On join only**, which writes them once as a user joins. **Review**
* The Jellyfin settings are written onto members when a group is saved, when a user is created or joins through an invite, when the server starts, and daily, as User Management's sync did, and with **Apply** in Troubleshooting. Administrators are never written. **Review**
* User Management's session rules pick their clients from the clients seen on the server, its devices and sessions, and the common Jellyfin clients, with **Other clients** for any name not listed. **Review**
* The request quota window is a Requests setting, and the quotas by type are permissions. **Review**
* See [Groups](Groups.md) for what is built.

### Proxy

The proxy forwards to any service, not only Jellyfin. A route is a host name, an upstream address, a certificate, and its protection.

* **Templates** for a new route:
  * **Jellyfin:** `domain.ext` to this Jellyfin, open to the internet, with `home.domain.ext` as its local address, answered only from the local network, on one certificate by DNS challenge so HTTPS works inside the house.
  * **Other service:** a route to any other web app on the network.
* **Certificates:** ACME by HTTP or DNS challenge, using the DDNS providers' credentials for DNS, or an uploaded certificate. A wildcard certificate covers a domain and every route under it. Renewal is a scheduled task.
* **Protection:** bans, rate limits, locations, trusted proxies, and the Jellyfin side settings Remote Access checked.
* Dropped: automatic port forwarding (UPnP and NAT-PMP), router steps, and the step by step setup. The docs carry a Getting Started page for the templates instead.
* Protection is set once for the proxy, and a route chooses only **Local network only**. The Jellyfin side checks, trusting the proxy, sign-in bans, and refusing the startup wizard and API docs, apply to the routes that forward to this Jellyfin. **Review**
* A local client that asks by this server's address, or by a name no route has, reaches the first Jellyfin route, as it reached Jellyfin before. **Review**
* **Trust the proxy** and **Undo** sit in the **Trust** part of a Jellyfin route's sidecar, since they are actions on the proxy's own state. **Review**
* The check from outside (check-host.net) is not a router step, so it is a Troubleshooting check with its hourly task. The router's shared address (CGNAT) check went with the router steps. **Review**
* The visitor tables (activity and bans) are on the Proxy page's **Visitors** tab. The countries, the world map, and the share card are the Dashboard's, which reads `GET /Dashboard/Map` and `GET /Proxy/PublicAddress`. **Review**
* Proxy carries no group permission, since only administrators use it. Groups choose who receives its events. **Review**
* Routes and certificate passwords change only through the `/Proxy` routes. A save of the whole configuration, such as from another tool's Settings section, keeps them as stored. **Review**
* Every tool's secrets share one key ring, `Jellyfin.Plugin.Necto.Keys`, through Stolon's `AddPluginSecretProtector`. On Windows its keys are wrapped with DPAPI, as Remote Access wrapped its own. **Review**
* **Reset the proxy settings** is a Troubleshooting repair, which has no form to review before saving, so it lists the settings it puts back in its confirm and saves once confirmed. It keeps the trusted networks, the block list, and the country rule with its countries, as Remote Access's reset did. **Review**
* The public name's details (the name, the addresses it points to, and this server's public address) sit on the Proxy page's **Checks** tab, since the setup wizard that showed them is dropped. **Review**

### DDNS

Several records, each with its own provider, credentials, name, and how often it updates. The public IP lookup is shared. A record may follow the proxy's host names.

* The update task runs every 5 minutes and checks only the records whose **Update every (minutes)** has passed, 15 by default and 5 at the shortest. **Update every record** in Troubleshooting checks every record. **Review**
* A record that follows the proxy pushes each enabled internet route's exact name under its zone, or every one when it names no zone. Wildcards and local only routes are left out, since neither can point at the public address. **Review**
* Only a provider whose host name field holds a name can follow the proxy. ClouDNS, Directnic, and INWX have no host name field, and DNS Made Easy and Sitelutions take a record ID, so the sidecar hides the toggle for them and `/Ddns` refuses it. **Review**
* The provider setup guides live on the docs site under `providers/`, and the record sidecar links each from **Provider**. **Review**
* DDNS carries no group permission, since only administrators use it. Groups choose who receives its events. **Review**
* Records and their credentials change only through the `/Ddns` routes, for the same reason as the proxy's routes. **Review**
* A Settings section may save through its tool's own route, with a `save()` on its handle, which `necto_settings.js` calls in place of the generic configuration save. **Review**

### VPN

Turning on **Enable VPN** asks to download `wireguard-go`, which is the only way WireGuard runs. **Settings > VPN** shows the download and its version, and replaces it.

* The download is `wgsidecar`, the WireGuard plugin's own sidecar on wireguard-go, built from `sidecar/` by the **Release wgsidecar** workflow and published as the release `wgsidecar-<version>` of this repository. Necto checks it against the release's `SHA256SUMS`, which catches a damaged download but not a release that was itself replaced. The workflow must run before VPN can be turned on. **Review**
* A server with its own WireGuard leaves **Enable VPN** off. Necto has no mode that drives a system WireGuard. **Review**
* The host's key pair is made the first time the host runs with wireguard-go downloaded, and a peer or connection that needs a new key pair is refused until then. A save from **Settings** keeps the stored peers, connections, and host keys, which only the WireGuard routes change. **Review**
* **Data per user** moves onto groups as **Data per member (GB)** with its **Period**. **Review**
* Groups decide which peers connect. A peer whose owner has no group with **Allow peers** is left out of the tunnel, and an owner past **Peers per member** keeps their oldest enabled peers. Administrators' peers and peers with no owner always connect, and administrators add peers for any user, as the WireGuard plugin let them. **Review**
* The location lookups, the **Location** setting, and the **Refresh WireGuard locations** task are not in VPN. `GET /WireGuard/Peers` gives each tunnel end's public address, and `GET /Dashboard/Map` places the same ends on the server with the location database from Remote Access. **Review**
* Peers connecting, connections, data limits, and failing tunnels are written to the activity log as the WireGuard plugin wrote them, and each is also sent to Notifications. **Review**
* The keys and the script secrets share one secret protector, named `Jellyfin.Plugin.Necto`. **Review**

### Scripts

Everything the Scripts plugin does, with its history on the Scripts page, **Clear history** in **Troubleshooting**, and its settings in **Settings**.

* A script runs for every user while its editor is **Permissive**, and only for the groups picked while it is **Restrictive**, as the Scripts plugin's empty users list ran a script for everyone. Groups hold no script picks. A stored script takes the groups that ran it, or runs for everyone when no group or every group did. **Review**
* A failed sign in for a name with no account takes **Everyone**. **Review**
* Administrators run every script, since groups hold no administrators. The script editor says so, and an **Is administrator** condition leaves them out, where the Scripts plugin's users list could leave out an administrator. **Review**
* `scripts.failed` goes to Notifications at most once a minute for each script, so a burst of failures sends one alert. **Review**
* A script has exactly one kind of trigger, **Webhook**, **Schedule**, or **Events**, so a script with several events runs on any of them. **Review**
* An export is marked `necto-scripts`, and import reads a Scripts plugin export too. A script's users are not carried over, since groups decide them.

### Pages

Everything Custom Pages does. A page keeps its tier, **Anyone**, **Signed in**, or **Administrators**, and its list of named users is gone, since groups give pages.

* A **Signed in** page opens for administrators and for members of a group that gives it, with **Permissive** for every page or **Restrictive** by name. **Everyone** gives no page on a fresh install, so a page opens for nobody but administrators until a group gives it. **Review**
* An API key opens **Administrators** pages, as the elevation policy lets it, but no **Signed in** page, since it is in no group. **Review**
* Stores keep their **Read** and **Write** tiers, **Scope**, and **Writers edit own records** on the store. They name classes of caller, not users, and a store has no group section yet. **Review**
* The pages keep their own addresses under `/pages`, since served pages and their helpers call them. The administrator routes are under `/Pages` with two segments or more, and the slugs `asset`, `store`, `stores`, and `configuration` are kept for them. **Review**
* A server route never follows a redirect, so its credentials stay with the host it names. **Review**
* **Settings > Pages** holds the record limit, retention, and notify a new store starts with, the only settings that are not on a page, image, or store. **Clear** for a store is in **Troubleshooting > Pages**. **Review**
* Store writes go to Notifications as `pages.*` events, summed per burst like the activity log entries. **Review**

### Storage

Everything Storage Manager does. Pooling disks or RAID is left out of 12.4.0.0: it needs the operating system's own tools run as root, which a plugin cannot do safely, and a pool Jellyfin cannot see as one disk gains nothing over a library with several folders. **Review**

* Disk alerts write the activity log as Storage Manager did, and also go to Notifications under `storage.*` keys. Once the activity log is a Notifications channel, one of the two may need to go so entries are not written twice. **Review**
* A disk's own alerts and its share address stay in the disk's sidecar on the **Storage** page, since each belongs to one disk the check found. Everything else is in **Settings > Storage**. **Review**
* Formatting, erasing, and remounting keep Storage Manager's safeguards: a typed confirm, a second look at the disk when the format starts, one format at a time, and no format for the system disk, a mounted or stacked disk, or a library's own disk. **Review**
* **Troubleshooting > Storage** can put every Storage setting back to its default after a confirm, each disk's own alerts and share addresses with it. **Review**

### Notifications

One service every tool sends events to, and one set of channels.

* **Channels:** browser push, email, Discord, webhooks, and Jellyfin's activity log.
* **Events:** new and changed requests, issue reports and updates, invite use, proxy bans and certificate expiry, WireGuard connections, script failures, disk alerts and missing disks, DDNS failures.
* Every event, its text, and its channels are set in Notifications, and events for administrators are set only there.
* An event a tool marks for users goes only to the user it is about. A group turns **Browser notifications** and **Jellyfin messages** on or off for each such event, as each Requests user once picked theirs. Any other event is for administrators only, through the channels that pick it. A stored group's events move onto the methods it had on, and its picks of administrators' events are dropped. **Review**
* **Everyone** sends **Request approved**, **Request rejected**, **Request available**, and **Issue resolved** by both methods on a fresh install, the old requester defaults, so requesters hear about their requests before anyone sets a group up. A new group starts with the same four. **Review**
* Every tool lists its events in one shape, `IReadOnlyList<NectoEventInfo> All`, and a test checks that every key a tool sends is listed. **Review**
* User pages (Requests, Issues, Invites, custom pages) carry one service worker and one push subscription. The worker is `Notifications/Push/Worker.js`, registered at the server's root with `Service-Worker-Allowed`, so one subscription serves every user page. It has no fetch handler, so it never answers for Jellyfin's own pages. The request page installed as an app keeps its own worker for notifications, since a phone ties them to the installed app, and a browser moves a subscription made through it onto the shared worker. **Review**
* Requests' Jellyfin messages to the requester and to administrators are kept: **Jellyfin messages** is a user channel, and the **Administrators** channel sends to every administrator's apps and browsers. **Review**
* **Administrators** takes every event and **Activity log** none by default, since each tool already writes its own activity entries. **Review**
* Email is sent with .NET's SMTP client and STARTTLS. A server that takes only TLS from the start, on port 465, cannot be used. **Review**
* The send log keeps each send for **Keep sends for (days)**, 30 by default, at most 5000 sends, in a file beside the plugin's settings. **Review**
* The Notifications section of Settings saves through `/Notifications/Settings`, so stored addresses, headers, and the SMTP password never reach the page. **Review**
* The SMTP password, the VAPID private key, and each channel's address, headers, and email addresses live in their own encrypted file, `Jellyfin.Plugin.Necto.Notifications.Secrets.json`, owner only, so Jellyfin's `GET /Plugins/{id}/Configuration` hands out none of them. The email addresses go there too, since they are the administrators' own. **Review**
* Every other secret stays in the configuration, encrypted, and any JSON the server sends writes it as the kept marker, through `KeptSecretConverter`. That covers the WireGuard keys, DDNS credentials, certificate passwords, the Radarr, Sonarr, Lidarr, and TMDb keys, route passwords, script secrets, and invite PINs. Copies kept on the server use Stolon's `SecretJson`, which alone writes the stored value, and a whole configuration save resolves each marker against what is stored. Moving every tool's secrets into stores was weighed and left, since each tool reads them in many places and pages save them with the whole configuration. **Review**
* Invite links and the script webhook tokens stay readable in the configuration, since the Invites and Scripts pages show them to administrators to copy. **Review**
* Each request and issue event keeps the Discord color it had, such as amber for a new request and green for an available one. Every other event takes its level's color. **Review**
* The Requests database has no held messages or browsers table, and schema version 19 drops them from an older file, since Notifications keeps both in its own files. The cleanup task drops the held messages of the requests it removes. **Review**
* A tool writes its own event's words, and every channel's **Use a custom body** covers a custom format. Requests' per update wording is dropped. Its post fields are switches on each Discord, webhook, and email channel, **Requester or reporter** off by default as before. **Review**
* See [Notifications](Notifications.md) for what is built.

### Invites

* Invites keep User Management's links, PINs, limits, expiry, and sign-up page, at `/invites/{token}`. See [Invites](Invites.md).
* A member whose groups allow invites makes their own at `/invites`, the user page the Plan names, so **Allow invites** and **Open invites** take effect. A member's invite always joins **Group for new users**. **Review**
* The Invites tool lists invites at `GET /Invites/List` and pages them at `GET /Invites/All`, since `/invites` is the member page and routes do not tell case apart. **Review**
* An invite's group of **Group for new users** follows **Settings > Groups** when the link is used, as User Management's default group did. **Review**
* A sign-up holds the account disabled until its password is set, leaves it out of the group for new users, and counts its first password as a creation, not a member's own change.

### Requests and Issues

Everything the Requests plugin did, on groups and Notifications. See [Requests](Requests.md) and [Issues](Issues.md) for what is built.

* The request page at `/requests` and `/issues` keeps its own copy of the web client's markup, ported as it was, rather than moving onto Stolon's Web Client Shell, since the move needs a side by side check on a real server. **Review**
* A member of a group with **Manage requests** acts as an administrator within Requests, so their own requests skip approval and limits, and they see every library item a request names. **Manage issues** does the same within Issues. **Review**
* The old Default group and per user group are gone. A new group gives **Movies**, **Shows**, and **Unreleased titles** once **Allow requests** is on, 10 open requests, and an issue limit of 10, as the old defaults did. **Review**
* The quota windows are **Movie quota window (days)** and **Show quota window (days)** in **Settings > Requests**, and **Issue limit window (days)** in **Settings > Issues**, since a window is a setting and the quota a permission. **Review**
* The old destinations, Discord and webhook bodies, Jellyfin messages, message wording, reminders' targets, the test and preview, and web push move to Notifications. A request's change sends one `NectoEvent` to the channels, worded for administrators, and one for the requester and each set of joiners in their own words, as the old plugin wrote them. An issue's change sends one, to every reporter and the channels. Each has a relative `Url`. The server and request page addresses the old plugin kept for links are dropped, and posters use **Settings > Notifications > Server address**. **Review**
* The request page's browser notifications call `GET /Notifications/Push/Key`, `POST /Notifications/Push/Subscribe`, and `POST /Notifications/Push/Unsubscribe`, which Notifications answers. **Review**
* Settings save through the plugin configuration, with the old server side checks of Radarr and Sonarr run in the page and the keys kept by `RequestSettingsNormalizer`. `GET/POST /Requests/Configuration` are dropped. **Review**
* The issue routes are under `/Issues`, and the managers' issue list is `GET /Issues/All`, since `GET /Issues` would meet the `/issues` page. **Review**

## Routes

Every route says what it does, as Zooid's do: `/Dashboard`, `/Requests`, `/Issues`, `/Invites`, `/Groups`, `/Proxy`, `/Ddns`, `/WireGuard`, `/Scripts`, `/Pages`, `/Storage`, `/Notifications`, and `/Necto` only for the page's own strings. None of them is a route of Jellyfin 12.4 itself. The user pages are `/requests`, `/issues`, `/invites`, and the custom pages' own addresses.

## Settings and Troubleshooting

**Settings** holds every setting that is not a permission, in one collapsible section per tool. A tool's switch comes first, and the rest sit in foldable parts, each led by its icon tile. **Troubleshooting** holds only reset rows, under **Scheduled tasks** and **Repairs**, such as running a scheduled task now, a test, a repair, and clearing or resetting data. Each thing lives in one place. Nothing in Troubleshooting repeats what a tool page or Settings shows or does, and no tool page carries its own settings tab.

## Strings

* A string that more than one tool uses takes a neutral key, such as `ButtonClear`, `LabelSignedIn`, or `StatePending`, and a string only one tool uses takes that tool's prefix. **Review**
* The group editor's section for a tool uses that tool's keys, such as `RequestsLabelSeeAll`, since the section is the tool's own. The request page at `/requests` shows issues too, so it uses the `Issues` keys for them, and Notifications' event list uses each tool's event names. **Review**

## Build Order

Every step is done.

1. **Scaffold.** The repository as Zooid's is laid out: build, tests, docs, release and unstable workflows, the tool app, translations, the brand images.
2. **Core.** Groups and the permission check every tool calls, Notifications and its channels, Settings and Troubleshooting sections, the Dashboard's cards.
3. **Groups and Invites,** with the account rules.
4. **DDNS.**
5. **Proxy,** with certificates and protection.
6. **WireGuard,** with the download.
7. **Scripts.**
8. **Custom Pages.**
9. **Storage.**
10. **Requests and Issues,** with their user pages.
11. **Dashboard** map and cards, then docs and screenshots for every tool.

Each step ports the old plugin's behavior and tests, moves its permissions onto groups and its alerts onto Notifications, and lands with its docs.
