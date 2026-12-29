# Glossary

The agreed name for every concept in this plugin. The UI, the docs, messages, and code use these words and no others.

* Use the **Term** in the UI, the docs, and messages.
* The **In Code** column names the type or member that holds it, when the code name differs.
* Never use a word from the **Not** column for the concept.
* Add a term here before it appears anywhere else. Rename it here first when it changes, then everywhere in the same commit.

## The Plugin

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Necto | The plugin and its one page, **Dashboard > Plugins > Necto** | `Plugin`, `necto` | |
| Tool | One entry in the Necto page's sidebar, with its own page | `nectoTools`, `Plugin.ToolKeys` | Tab, module, feature |
| Enable switch | A tool's first checkbox in **Settings**, such as **Enable proxy**. A tool that is off leaves the sidebar and does nothing | `ToolSwitches` | Toggle, feature flag |
| Dashboard | The first tool, with a card for each tool that is on | `necto_dashboard` | Overview |
| Settings | The tool that holds every tool's configuration, in the **System** and **Services** groups | `necto_settings` | Options |
| Troubleshooting | The tool that holds each tool's scheduled tasks, repairs, and resets | `necto_troubleshooting` | Diagnostics, maintenance |
| Sidecar | The panel a record opens in, to view or edit it | `openSidecar`, `openEditorSidecar` | Drawer, modal |
| User page | A page for users rather than administrators, such as the request page or `/invites` | `showUserPageView` | Portal |
| Stolon | The shared library every Siphonophore plugin is built on | `Siphonophore.Stolon` | |

## Groups and Permissions

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Group | A set of users that shares permissions, account rules, and Jellyfin settings | `Group` | Role |
| Everyone | The group that holds every user in no other group. It cannot be removed or renamed | `Group.EveryoneId` | All users |
| Member | A user in a group | `Group.MemberIds` | |
| Group for new users | The group a new user joins | `GroupSettings.NewUserGroupId` | Default group |
| Administrator | A Jellyfin administrator. Never in a group, and may do everything. **Admins** in a short label | | Owner |
| Permission | What members may do in a tool, set on their group | `GroupPermissions`, `EffectivePermissions` | Right, privilege |
| Account rules | A group's **Password requirements**, **Expiry**, **Inactivity**, **Session management**, and **Password resets** | `AccountRules` | |
| Password requirements | Rules a member's password must meet, through Necto's own sign in provider | `PasswordRules`, `PasswordRuleAuthenticationProvider` | Password policy |
| Expiry | Disables or deletes members once a date comes | `ExpiryRule` | |
| Inactivity | Disables members who stop using the server | `InactivityRule` | |
| Session management | Logs out members' devices that go too long without checking in | `SessionRules`, `SessionCleanupRule` | |
| Reset code | The code of a member's pending password reset, on the **Resets** tab | `ResetCode` | |
| Access | A group's Jellyfin user policy, as on Jellyfin's user pages | `AccessTemplate` | |
| Preferences | A group's Jellyfin user preferences, as on a user's own preference pages | `PreferencesTemplate` | |
| Permissive | Applies to every group, page, or app, including ones added later | `AllPages`, `AllApps`, `ScriptDefinition.AllGroups` | Open |
| Restrictive | Applies only to the groups, pages, or apps picked | `PageIds`, `AppIds`, `ScriptDefinition.GroupIds` | |

## Requests

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Request | A user's ask for a movie, show, artist, or album, sent to Radarr, Sonarr, or Lidarr once approved | `MediaRequest` | Ticket, order |
| Show | A TV series as a kind of request. Sonarr's own fields, such as **Series type**, keep its word | `RequestType.Series`, `Series*` | |
| Music | Artists and albums, as a kind of request | `RequestType.Music`, `RequestType.Album` | |
| Request page | The user page at `/requests/` where users find and request titles, in Stolon's web client shell | `necto_requests_page.html`, `.js`, `.css` | |
| Requester | The user who made a request | `Requester` | |
| Also wanted by | The users who joined a request | | Followers |
| Manager | A user whose group gives **Manage requests** or **Manage issues**, or an administrator | `MayManage`, `ManagesRequestsAttribute`, `ManagesIssuesAttribute` | Moderator |
| Server | A Radarr, Sonarr, or Lidarr a kind of request goes to | `ArrServers`, `ArrClient` | Arr, backend |
| Default server | The server of a kind used for lookups. One per kind | `IsDefault` | Primary server |
| Waiting for | A request whose own server does not answer, such as **Waiting for Radarr**. It goes on once the server answers | | |
| Profile | A server's quality profile, root folder, and tags, picked when requesting | `ArrProfile` | Preset |
| Quota | How many requests a member may make in the quota window | `MovieQuota`, `SeriesQuota`, `MusicQuota` | Allowance |
| Blocklist | Titles, genres, ratings, keywords, languages, and collections that may not be requested | `Blocklist` | Block list |
| Home rows | The rows on the request page's home | `HomeRows`, `DiscoverRow` | Carousels |

### Request Statuses

| Term | Meaning | In Code |
| :--- | :--- | :--- |
| Pending | Waits for approval | `RequestStatus.Pending` |
| Approved | Approved, for its server to download | `RequestStatus.Approved` |
| Failed | Its server refused it. **Refresh request status** tries again | `RequestStatus.Failed` |
| Partial | Some of it is in the library | `RequestStatus.PartiallyAvailable` |
| Available | It is in the library | `RequestStatus.Available` |
| Rejected | A manager turned it down, or **Reject after (days)** did | `RequestStatus.Declined` |

A request is rejected, never declined. Declined is an issue's state.

## Issues

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Issue | A report that something is wrong with a library item | `Issue` | Ticket, bug |
| Issue page | The user page at `/issues/` | | |
| Reporter | A user who reported or joined an issue | `IssueReporter` | |
| File changed | An open issue whose item's file was replaced, rescanned, or removed since the report | `IssueFileWatcher` | |

### Issue States

| Term | Meaning | In Code |
| :--- | :--- | :--- |
| Reported | Waiting for a manager | `IssueState.Reported` |
| Confirmed | A manager agrees something is wrong | `IssueState.Confirmed` |
| Resolved | A manager fixed it | `IssueState.Resolved` |
| Declined | A manager found nothing to fix | `IssueState.Declined` |
| Rescinded | Its only reporter deleted it | `IssueState.Rescinded` |

Reported and Confirmed issues are open. The rest are closed.

## Invites

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Invite | A link that makes accounts in a group | `Invite` | Invitation |
| Link | The address an invite is used at | `Invite.Token` | Code |
| Preset | Saved invite settings a new invite starts from | `InvitePreset` | Template |
| PIN | A code an invite asks for before it makes an account | `Invite.PinHash` | Password |
| Uses | How many accounts an invite may make | `Invite.MaxUses` | |
| Sign-up page | The user page an invite link opens | `necto_invite_signup` | Registration page |
| Your invites | The user page at `/invites` where members make their own invites | `MemberInvitesController`, `necto_invites_member` | |

### Invite States

| Term | Meaning | In Code |
| :--- | :--- | :--- |
| Active | The link works | `InviteState.Active` |
| Locked | The invite locked itself after too many wrong PINs | `InviteState.Locked` |
| Disabled | An administrator disabled the invite | `InviteState.Disabled` |
| Expired | Its expiry date has come, or its group has expired | `InviteState.Expired` |
| Used up | It made as many accounts as it may | `InviteState.UsedUp` |

## Security

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Security | The tool that holds new devices until they are approved | `ApprovalService`, `necto_security` | MFA, two factor |
| Security page | The user page at `/security/` where users approve devices and see their own | `SecurityController`, `necto_security_page` | Portal |
| Waiting sign-in | A new device that asked to sign in and has no answer yet | `ApprovalRequest` | Challenge |
| Sign-in approval | Who approves a new device, **None**, **User**, or **Admin** | `SecurityPermissions.SignIn` | |
| Quick Connect approval | Who approves a new device that signs in with a code | `SecurityPermissions.QuickConnect` | |
| Approve | Lets a device in from then on | `DeviceVerdict.Approved` | Trust, allow |
| Deny | Blocks a device until an administrator unblocks it | `DeviceVerdict.Denied` | Reject |
| Ignore | Refuses a device for a while | `DeviceVerdict.Ignored` | Dismiss |

## Proxy

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Proxy | The reverse proxy that runs inside Jellyfin's process | `ProxyHost`, `ProxyManager` | |
| Route | A host name, where it forwards, its certificate, and its protection | `ProxyRoute` | Site, rule, virtual host |
| Host name | The name visitors use for a route | `ProxyRoute.Host` | |
| Local address | A second name on a route to Jellyfin that answers only the local network | `ProxyRoute.LocalHost` | Internal name |
| Service address | The address a route to another service forwards to | `ProxyRoute.Upstream` | Target |
| Preset | How a route to Jellyfin forwards: **Recommended**, **Low memory**, **High bandwidth**, or **Custom** | `JellyfinProfile` | Profile |
| Local network only | A route that answers only the local network and trusted networks | `ProxyRoute.LocalOnly` | LAN only |
| Hide from search engines | Keeps search engines and AI crawlers away from a route | `ProxyRoute.HideFromSearch` | |
| Trust | Jellyfin set to trust the proxy, so it sees each visitor's real address | `NetworkTakeover`, `JellyfinNetworkOrchestrator` | Takeover |
| Ban | An internet address refused for a time after too many failed sign-ins | `Ban`, `BanList` | Jail |
| Block list | Internet addresses and ranges the proxy refuses before TLS starts | `BlockedAddresses`, `BlockFilter` | Blocklist, blacklist |
| Trusted networks | Networks the proxy treats like the local network | `TrustedNetworks` | Whitelist, allow list |
| Relay addresses | Local addresses the proxy treats as the internet, such as a tunnel's | `RelayAddresses` | |
| Country rules | Refusing internet connections by country, set under **Locations** | `CountryRuleMode`, `ProxyCountryRules` | Geo block |
| Location database | DB-IP's free database that places an address in a country, kept on this server | `GeoIpService` | GeoIP |
| Visitor | Someone the proxy saw from the internet | `VisitorService`, `VisitorStore` | Guest |

### Route States

| Term | Meaning | In Code |
| :--- | :--- | :--- |
| Untrusted | A route to Jellyfin while Jellyfin does not trust the proxy | `RouteRow.Untrusted` |
| HTTP | Answers over HTTP only, with no certificate source | `RouteRow.Http` |
| Incomplete | Something set but not finished, such as a certificate still to come | `RouteRow.Incomplete` |
| HTTPS | Serves HTTPS with its certificate | `RouteRow.Https` |
| Off | The route is off | `RouteRow.Off` |

## DDNS

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Record | One DNS name kept pointed at this server, with its provider and credentials | `DNSRecord` | Entry |
| Provider | The DNS service a record updates | `IDNSProvider`, `DNSProviderKind` | Registrar |
| Public IP | The address the detection services agree on for this server | `IpDetectionService`, `DetectedIP` | WAN IP, external IP |
| Follow the proxy's host names | A record that pushes every internet route's host name under its zone | `DNSRecord.FollowProxyHosts` | |
| Treat as proxied | A record behind a proxy or CDN, compared with the last address pushed rather than with DNS | `DNSRecord.Proxied` | |
| Paused | A record that failed too many times in a row and waits | `DNSRecord.BackoffUntilUtc`, `RecordBackoff` | Suspended |

### Record States

| Term | Meaning |
| :--- | :--- |
| Up to date | DNS holds this server's address |
| Needs attention | The record last failed, paused, or found no address |
| Not checked | No run has checked the record yet |
| Off | The record does not update |

## VPN

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| VPN | The tool that runs WireGuard for peers and connections | `WireGuard*`, `necto_wireguard` | WireGuard, as the tool's name |
| wireguard-go | The WireGuard program Necto downloads and runs, one `wgsidecar` per tunnel | `SidecarProcess`, `SidecarRelease` | Sidecar, binary |
| Host | This server, letting peers reach Jellyfin over one UDP port | `WireGuardSettings.HostEnabled` | |
| Peer | A device, or a router, that connects to the host | `TunnelPeer` | Client |
| Owner | The user a peer belongs to | `TunnelPeer.UserId` | |
| Connection | This server joining another WireGuard host as a peer | `TunnelConnection` | Outbound tunnel |
| Forward | A local port that reaches a host across a connection | `PortForward` | Port mapping |
| Child networks | The networks behind a peer that is a router | `TunnelPeer.RoutedSubnets` | Allowed IPs |
| Data limit | How much data a peer or connection may move in its period | `DataLimit`, `DataPeriod` | Quota, cap |
| Tunnel | This server, a peer, or a connection, as one row of the **Tunnels** tab | | |

## Scripts

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Script | Steps that run when its trigger fires | `ScriptDefinition` | Automation, job |
| Trigger | What starts a script, as **Events**, **Schedule**, or **Webhook** | `ScriptTrigger`, `TriggerKind` | Hook |
| Item kinds | The kinds of item a script runs for | `ScriptDefinition.ItemKinds` | Item types |
| Condition | One **Field**, **Operator**, and **Value** row that narrows which events run a script | `ScriptCondition` | |
| Step | One thing a script does, in order | `ScriptOperation`, `OperationType` | Operation, action |
| Secret | A token or password a step uses as `{{SECRET_NAME}}` | `ScriptSecret`, `SecretVault` | |
| Variable | A value the trigger supplies, as `{{ITEM_NAME}}` in a step or `$JF_ITEM_NAME` in a command | `VariableInfo`, `TriggerCatalog` | |
| Run | One time a script ran, listed in **History** | `ScriptRun` | Execution |
| Run for each | A script that runs once per library item or per user | `ScriptDefinition.ForEach`, `ForEachMode` | |
| Cooldown | How long a script skips the same trigger, user, and item after it runs | `ScriptDefinition.CooldownSeconds` | Debounce, throttle |
| Test | Runs the open script's steps once with sample values | | Dry run |
| Run now | Runs a script right away | | Trigger, start |

## Pages

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Slug | The last part of a page's address | `CustomPage.Slug` | |
| Visibility | Who may open a page, **Anyone**, **Signed in**, or **Admins** | `PageVisibility` | |
| Unpublished | A page that is off | `CustomPage.Enabled` | Draft |
| System access | A page served without the sandbox, with the reach of the web client | `CustomPage.Unsandboxed` | Unsandboxed |
| Server route | A fixed address a page calls through `serverFetch`, with stored credentials | `PageApiRoute` | API route |
| Record list | Records people keep through an app | `RecordStore`, `StoreService` | Database, collection, store |
| Image | A file the pages show, hosted by Necto | `PageAsset` | Asset |

## Apps

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| App | One set of screens with a name, an icon, and an address of its own, which a phone can install | `AppDefinition` | PWA, site, client |
| Address | The last part of where an app opens, such as `movies` in `/app/movies/`. In code it is the slug | `AppDefinition.Slug` | URL, path |
| Install address | The whole address, with a QR code, to open on a phone | | Link |
| Live preview | The app being edited, shown beside its settings as it changes | `PREVIEW`, `AppRules.PreviewSlug` | Sample, demo |
| Viewer | A person who opens an app | | Client, end user |
| Screen | One page of an app, opened by its tab | `AppScreen` | Page, view |
| Block | One part of a screen, such as a poster grid | `AppBlock`, `BlockType` | Widget, component |
| Component | A block an administrator made from pieces, which every screen of the app can show | `AppComponent` | Custom block, widget |
| Piece | One part of a component, such as a heading or a button | `AppPiece`, `PieceKind` | Element, block |
| Featured banner | A block that shows one item at a time over its artwork | `BlockType.Featured` | Hero, carousel |
| Compact list | A block with one item to a line | `BlockType.List` | Table, rows |
| Jump back in | A block with one large card for what the viewer started last | `BlockType.NowPlaying` | Now playing, hero |
| Surprise me | A block with one random item and a button for another | `BlockType.Surprise` | Shuffle, roulette |
| Your progress | A block that counts finished, started, and unstarted items | `BlockType.Progress` | Stats |
| Upcoming episodes | A block with the episodes that air next | `BlockType.Upcoming` | Calendar |
| Service | Something else on the network that an app shows or controls, with its address and login | `AppService` | Backend, integration, route |
| Call | One thing an app can ask of a service | `AppCall`, `AppCaller` | Request, endpoint |
| Field in braces | A value of an answer inside a text, such as `{name}` | `AppTemplate`, `necto_app_template.js` | Variable, placeholder |
| Record | What the server keeps about something a viewer did, which decides whose rows are whose | `AppRecords` | Entry, row |
| Live list | A block with the rows a service answers with | `BlockType.Rows` | Table, feed |
| Row | One entry of a live list | `AppRow` | Record, line |
| Status lights | A block with a light for each service | `BlockType.Lights` | Health check |
| Who is watching | A block with what plays on the server | `BlockType.Sessions` | Sessions, now playing |
| Shows to | Whether a block or a button is for everyone or for administrators | `AppAudience` | Permission, visibility |
| Destructive | A red button that asks before it does anything | `ButtonStyle.Destructive` | Dangerous, warning |
| Template | What a new app can start with, such as **Audiobooks** | `TEMPLATES` | Preset, theme |
| Color | The app's own color, on its buttons, its open tab, and its icon | `AppDefinition.Color` | Accent |
| Symbol | The Material icon on an app's icon or a tab | `SymbolCatalog` | Glyph, emoji |
| Icon style | Whether the icon is Jellyfin's with the symbol in a circle, or the symbol on the color | `IconStyle` | Icon type |
| Style | How an app looks, set only by choices and numbers in a range | `AppStyle`, `necto_app_style.js` | Skin, custom CSS |
| Shared style | The style in **Settings > Apps**, which every app takes unless **Give this app its own style** is on | `AppsSettings.Style`, `AppDefinition.OwnStyle` | Default theme, global style |
| Start from | A whole style to begin with, such as **Midnight** | `PRESETS` | Theme, template |
| Theme | A style's background and text colors, such as **Dark** | `AppTheme` | Mode |
| Position on wide screens | Where the tab bar is on a wide screen, as **Slim sidebar**, **Full sidebar**, **Top**, **Bottom**, or **Menu** | `WideTabs` | Rail, navigation style |
| Card | An item's image with its title | `.item` | Tile, poster |
| Item page | The page of one film, show, album, or book, in the Simple layout or one of three cinematic ones | `about` and `cinema` in `necto_app_page.js` | Detail view |
| Picture | An item's image in an app, always drawn by `frame`, or by `art` with its marks | `necto_app_poster.js` | Poster image, `h('img')` |
| Fade | The colors behind an item's image, shown where it is missing or leaves room | `necto_app_fade.js` | Placeholder, gradient |
| Indicator | What an image shows about the viewer's progress, a finished item, or unwatched episodes | `ProgressLook`, `WatchedLook` | Badge, overlay |
| Shape | How an image is drawn, as **Auto**, **Poster**, **Square**, or **Wide** | `CardShape` | Orientation, ratio |

## Storage

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Disk | A disk or share that holds a library folder or one of Jellyfin's own folders | `DiskInfo` | Volume |
| Share address | The address a network share is mounted again from | `ShareAddress` | |
| Storage low, Storage full | A disk's two alerts as it fills | `SpaceLevel.Warning`, `SpaceLevel.Error` | |
| Library scans | When Storage blocks a full library scan while a disk is missing | `ScanGuard`, `ScanGuardMode` | Scan guard |
| Remount | Mounting a missing disk again at each check | `IRemounter` | |

### Disk States

| Term | Meaning | In Code |
| :--- | :--- | :--- |
| Available | Mounted and readable | `DiskState.Available` |
| Needs attention | Past its **Storage low** alert, or holding a folder Jellyfin cannot write to | |
| Full | Past its **Storage full** alert | |
| Failing | Its SMART data predicts it will fail | |
| Missing | Not mounted where Jellyfin expects it | `DiskState.Missing` |
| Unresponsive | Did not answer in time, as a dead share does | `DiskState.Unresponsive` |
| Unused | Mounted, with no library or Jellyfin folder on it | |
| Unformatted | Has no file system | `DiskState.Unformatted` |
| Not mounted | Holds data, but nothing on it is mounted. Linux only | `DiskState.NotMounted` |

## Notifications

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Event | One thing a tool reports to Notifications, such as a new request or a missing disk | `NectoEvent` | Notification type |
| Channel | Where events go, such as **Administrators**, Discord, or Email | `NotificationChannel`, `NotificationChannelKind` | Destination |
| Browser notifications | Notifications in the browsers a user turned them on in, from a user page | `PushController` | |
| Jellyfin messages | A message on the user's Jellyfin apps, held until an app comes online | `HeldMessages` | |
| Send | One event sent to one channel | `NotificationSend` | Delivery |
| Send log | The list of sends in **Troubleshooting > Notifications** | `NotificationLog` | |

### Send Statuses

| Term | Meaning | In Code |
| :--- | :--- | :--- |
| Sent | It reached the channel, or an app showed it after it waited | `NotificationSendStatus.Sent` |
| Skipped | No user it went to has a browser turned on, or its message was dropped before an app came online | `NotificationSendStatus.Skipped` |
| Waiting | A Jellyfin message waits for an app to come online | `NotificationSendStatus.Waiting` |
| Failed | It did not reach the channel | `NotificationSendStatus.Failed` |

## Menu Links

| Term | Meaning | In Code | Not |
| :--- | :--- | :--- | :--- |
| Menu link | A custom link in the web client's side menu | `MenuLink`, `MenuLinksService` | Shortcut, bookmark |
