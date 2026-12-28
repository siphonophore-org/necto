# Dashboard

**Dashboard** is Necto's home. It shows the address to share, sums up each tool that is on, and shows where the proxy's visitors and the WireGuard tunnels connect from and what Necto's tools did last.

| Dashboard | Dashboard on a phone |
| :---: | :---: |
| ![Dashboard](screenshots/Dashboard.png) | ![Dashboard on a phone](screenshots/Dashboard%20Phone.png) |

## Share Your Server

**Share your server** sits above the cards and shows the address people use from the internet as a QR code to scan into the Jellyfin apps, with **Copy image**, **Download**, and **Share** where the browser can share. It shows once the proxy is on with a route to this Jellyfin. **Public** marks a public name. **Home only** marks a name only the home network knows, such as `jellyfin.lan`, and says to add a route with a public name in **Proxy**.

## Cards

A status card sums up each tool that is on, in sidebar order, with **Notifications** last, at most two to a row, every card the same width and every card in a row the same height. On a phone they stack one to a row. Select a card to open its tool, or for **Notifications** its section of **Troubleshooting**. A tool that is off has no card. A card whose tool could not be read shows a dash, **Error**, and "Could not read this tool".

Each card leads with one number and the word for what it counts, such as "1 pending". Under it, one bar split into parts shows the states that hold anything, in the colors the tool's own page uses, each part in a color of its own, and a legend names each of those parts with a dot in its color and its count. A state at 0 is left out. A bar of one part that says what the number already says, such as **Published** under "2 published", takes no legend. **Scripts** draws a column per day instead, for the last 14 days, and so does **Requests** while any request was made in that time. **Scripts** counts that day's runs and **Requests** the requests made, each red on a day with a failure and green otherwise. The line under the title counts the failures. With no runs **Scripts** shows the 14 empty columns and "No runs in 14 days". While nothing holds anything, the card shows no bar, only a line that says the tool has nothing yet, such as "No requests yet". The pill uses the same words and colors across Necto.

| Pill | Color | Means |
| :--- | :--- | :--- |
| **Failed** | Red | Something failed, such as a request, a route's certificate, or a script run |
| **Error** | Red | The card could not read its tool |
| **Offline** | Red | The proxy is on but not running |
| **Warning** | Orange | Something needs a look soon, such as a certificate close to expiry or a disk running low |
| **Pending** | Purple | A request or a new device waits for approval |
| **Active** | Green | The tool is doing its work |
| **Off** | Gray | Everything the tool holds is turned off |
| **Idle** | Gray | The tool has nothing yet |
| **Not run** | Gray | No script ran in the last 14 days |

**Issues** and **VPN** take their pill from their own states, in the words and colors their tool uses. **Issues** shows **Reported** while any issue is reported, else **Confirmed** while any is confirmed. **VPN** shows the first of **Failed**, **Connected**, and **Offline** that any row holds.

| Card | Number | Bar |
| :--- | :--- | :--- |
| **Groups** | Groups besides **Everyone** | Users who are **Members** of a group, users in **No group**, and **Admins**, who are never in a group |
| **Requests** | Requests waiting for approval | A column per day of the requests made, or a part per request state while none were made in 14 days |
| **Issues** | Open issue reports, reported or confirmed | A part per issue state |
| **Invites** | Active invites | A part per invite state |
| **Security** | Approved devices | Waiting sign-ins, and a part per device state |
| **Proxy** | Routes on HTTPS | **HTTPS**, **HTTP**, **Incomplete**, **Untrusted**, and **Off** routes. A certificate that expires within 14 days names its date in place of the line |
| **DDNS** | Records up to date, counting each name a record follows | Up to date, not checked yet, warning, failed, and off records |
| **VPN** | Connected rows, this server's host among them | A part per state, counted as the **VPN** tool counts its rows |
| **Scripts** | Runs in the last 14 days | A column per day, red on a day with a failed run |
| **Pages** | Published pages | Published and unpublished pages |
| **Apps** | Apps | The screens and blocks they are built from |
| **Storage** | Disks Jellyfin uses, as the **Storage** tool counts them | A part per disk state |
| **Notifications** | Sends in the send log that went | **Sent**, **Skipped**, **Waiting**, and **Failed** |

## Locations

**Locations** is one world map with a country table under it. It shows while **Proxy** or **VPN** is on, and is hidden while both are off. Its help line names visitors while only **Proxy** is on, WireGuard tunnels while only **VPN** is on, and both while both are on.

| Layer | Shows | Tool |
| :--- | :--- | :--- |
| **Visitors** | The people the proxy saw | Proxy |
| **Failed** | Failed sign-ins through the proxy | Proxy |
| **Refused** | Connections the proxy refused | Proxy |
| **Peers** | WireGuard peers, by the address they connect from | WireGuard |
| **Connections** | WireGuard connections, by the host they connect to | WireGuard |
| **This server** | This server's own country, outlined rather than filled | Either |

A tool that is off takes its layers with it. A layer button turns its layer on or off, and the table shows a column for each layer that is on but **This server**, which only marks the map. While **Proxy** is on, a **Last seen** column at the end says how long ago the proxy last saw a visitor, a failed sign-in, or a refused connection from the country, with a dash for a country only the tunnels place. On a narrow screen each column heading shows as an icon. The country column takes twice a count column's width. The table shows a dash in each column until the map is read and while the location database loads, and "No locations yet." when no country has anything to show. Select a country on the map to select its row, or a row to mark its country.

Places come from the location database the proxy uses, DB-IP's free database, kept on this server. WireGuard's tunnel ends are placed on the server, and no address leaves it. While WireGuard is on, the database stays loaded at country detail even when **Record visitors** is off. "The location database is loading. Places show once it is ready." shows until it is. The host is placed at this server's country, which Necto looks up from its public address.

## Recent Activity

**Recent activity** lists Necto's newest activity log entries, newest first, each with how long ago it happened and its tool's icon. An error is marked red and a warning orange, and other entries take no mark. It reads the latest 500 entries of Jellyfin's activity log and lists up to 20 of Necto's. The section grows to fit them, with no scroll of its own.

The map and **Recent activity** are read again every minute while the page is open, and the cards each time it opens.

## Routes

| Route | What it does |
| :--- | :--- |
| `GET /Dashboard/Map` | Gives the map: the proxy's totals by country while it is on, the WireGuard tunnel ends with their countries while it is on, and this server's country |
| `GET /Dashboard/Activity?limit={n}` | Gives Necto's newest activity log entries, up to 50, 20 by default |

The cards read each tool's own routes, such as `GET /Groups/Users`, `GET /Requests/Stats`, and `GET /Proxy/Status`, and the share card reads `GET /Proxy/PublicAddress`. Every route is for administrators.
