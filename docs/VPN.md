# VPN

**VPN** lets users reach Jellyfin over a WireGuard tunnel with their own peers, and connects this server to other WireGuard hosts. It runs WireGuard in userspace, so it needs no root, no network adapter, and no extra container permissions.

## How It Works

Necto runs `wgsidecar`, a small program built on wireguard-go with its own network stack. Each tunnel runs in its own sidecar, and tunnel traffic never touches the host's network. A change to a tunnel's peers or limits reaches its running sidecar live.

The sidecar is not part of the plugin. Turning on **Enable VPN** in **Settings > VPN** asks to download wireguard-go, and Necto downloads the sidecar for this server's platform from its own release on the [Necto releases](https://github.com/siphonophore-org/necto/releases), so the sidecar always matches the Necto that runs it. It checks the file against the release's `SHA256SUMS` before it keeps it in Necto's data folder, and refuses a file that does not match.

* The host lets peers connect on one UDP port and reach only Jellyfin. A peer is a device, or a router that brings every device behind it.
* A connection joins another WireGuard host as a peer. Each forward opens a local port that reaches a host across the tunnel.

!!! note "A server with its own WireGuard"
    A server that already runs WireGuard keeps using it. Leave **Enable VPN** off and point that WireGuard at Jellyfin.

## Settings

**Settings > VPN** holds the settings, with **Save** at the end of the section.

![WireGuard settings](screenshots/settings/WireGuard.png)

* **Enable VPN** runs WireGuard. Turning it on asks to download wireguard-go when the server has none, and stays off when the download is declined or fails. It is off on a fresh install, and while it is off **VPN** leaves the sidebar, the Dashboard, and the group editor.

The settings below show while **Enable VPN** is on. Each group, from **Host** to **Connections**, is a foldable part of its own, led by its icon tile.

### Host

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Host peers** | Lets peers reach Jellyfin over one UDP port | Off |
| **Public address** | The name or address peers connect to, such as `vpn.example.com`, with an optional port | Blank |
| **Listen port** | The UDP port peers connect to. Forward it on your router | 51820 |
| **Tunnel subnet** | The addresses the host gives itself and its peers. It must not overlap your network. A subnet that leaves a peer's address outside it is refused | `10.66.0.0/24` |

### Security

* **Host public key** shows the host's key, with a Copy button, once the host has one. Necto makes the host's key pair the first time the host runs.
* **Use preshared keys** gives each peer an extra shared key. Peers need new config files after a change.
* **Pass the peer's address to Jellyfin** sends each peer's tunnel address to Jellyfin, so Jellyfin shows it instead of `127.0.0.1`. Add `127.0.0.1` to **Known proxies** in Jellyfin's network settings for Jellyfin to read it.

Private and preshared keys are encrypted at rest. A peer's config file routes only the host's address through the tunnel, so the peer's other traffic never reaches this server.

### DNS

* **Answer DNS for peers** lets peers reach Jellyfin by name. Their config files point DNS at the host.
* **Name** is the name the host answers with its own tunnel address, such as `jellyfin.internal`.
* **Upstream resolvers** answer every other name. Separate them with commas.

### Peer Limits

These are the defaults for every peer. A peer can override them in its editor. 0 is no limit.

* **Download speed (Mbps)** and **Upload speed (Mbps)** cap each peer's speed.
* **Data per peer** is the most data one peer may move in its period.

How much data all of a member's peers may move together is set on groups, as **Data per member (GB)**.

A period is an hour, day, week, month, or year, in UTC. A peer over its data limit is left out of the tunnel until its period starts over, and an activity log entry says so. Removing a peer or connection drops its counts.

### Advanced

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Keepalive (seconds)** | How often a peer's config keeps the tunnel open through NAT. 0 leaves it out | 25 |
| **MTU** | The tunnel's packet size, from 1280 to 1500 | 1420 |

### Connections

* **Connect to hosts** runs every enabled connection.
* **Download speed (Mbps)**, **Upload speed (Mbps)**, and **Data per connection** are the defaults for every connection. A connection can override them in its editor. 0 is no limit.

A connection over its data limit stops until its period starts over.

## The VPN Tool

While VPN is off, the tool reads "VPN is off. Turn it on in Settings to add peers." While **Host peers** and **Connect to hosts** are both off and there is nothing to list, it reads "Peers and connections are off. Turn them on in Settings to add them." The count cards hide in both cases. While wireguard-go is not downloaded, a warning says so.

| WireGuard | WireGuard on a phone |
| :---: | :---: |
| ![VPN](screenshots/WireGuard.png) | ![VPN on a phone](screenshots/WireGuard%20Phone.png) |

When the host cannot start, the reason shows at the top. The cards under it count this server, the peers, and the connections in each state, **Connected**, **Offline**, **Failed**, **Disabled**, **Over limit**, **Not allowed**, and **Over peer count**, in the words and colors of the rows' badges.

Below the cards are two tabs, **Tunnels** and **Usage**. **Usage** is a table with **Search users** that lists each user's peers against what their groups give, such as "2 of 3 peers", with **Allowed**, **Not allowed**, or **Over peer count**. **Tunnels** holds the table below.

One table lists this server, the peers, and the connections, each with its type's icon and its state. Search it with **Search tunnels**, and filter it by **Status**. **Add tunnel** in its toolbar asks for a **Peer** or a **Connection** while both **Host peers** and **Connect to hosts** are on, and opens the one that is on otherwise. It hides while both are off. Picked rows can be enabled, disabled, or removed together. With nothing to list it reads "No tunnels yet.", and "No tunnels match." while a search or filter finds none.

### Peers

Each peer's row shows its owner and address, then what it used, out of its data limit when it has one, where it connects from, and **Router** when it has child networks. The state is **Connected**, **Offline**, **Disabled**, **Over limit**, **Not allowed** when no group of its owner allows peers, or **Over peer count** when its owner has more peers than their groups give.

![Peer editor](screenshots/Peer%20Editor.png)

Select a peer to open it in a sidecar, with its state badge beside its name. Its **Details** part shows its owner, address, child networks, last handshake, source, usage, and speed limit. Its **QR code** and **Config file** parts show the peer's config file, and say why when the host has none to give yet. **Download** saves the config file, and **Edit** opens the editor.

The peer editor has three foldable sections, each led by an icon tile. **Peer** opens and the others start folded.

* **Peer**. **Name**, **Owner**, **Address**, **Public key**, and **Enabled**. A blank address takes the next free one. A blank public key makes a new key pair, which needs wireguard-go.
* **Limits**. **Download speed (Mbps)**, **Upload speed (Mbps)**, and **Data limit**, each the default unless overridden. **Inherit** reads **No limit** while the default sets none.
* **Advanced**. **Child networks**, the networks behind a router that does not NAT. Leave it blank for a single device.

A peer that brought its own public key gets a config file without a private key, for the device to fill in. **Remove** asks first. The peer's config file stops working.

### Connections

While the host is on, this server leads the table, named after the server, with its **Public address**. Selecting it opens **Settings**. Each connection's row shows its remote host, then what it used and its forwards.

Select a connection to open it in a sidecar, with its state badge beside its name. Its **Details** part shows its remote host, this server's address, forwards, last handshake, last error, usage, and speed limit. **This server's public key** has a Copy button. Give it to the remote host.

**Edit** opens the editor. The connection editor has five foldable sections, each led by an icon tile. **Connection** opens and the others start folded.

* **Connection**. **Name**, **Remote host**, **Remote public key**, **Preshared key**, **This server's address**, **Private key**, and **Enabled**. A blank private key keeps the saved one, or makes a new one for a new connection.
* **Import a config**. Paste a WireGuard config file to fill in the connection's fields.
* **Forwards**. One per line, as the local port, a space, then the remote host and port, such as `18096 10.0.0.1:8096`. Each opens on `127.0.0.1` only.
* **Limits**. **Download speed (Mbps)**, **Upload speed (Mbps)**, and **Data limit**, each the default unless overridden. **Inherit** reads **No limit** while the default sets none.
* **Advanced**. **Keepalive (seconds)**.

## Permissions

Who may have peers is set on groups, in the **VPN** section of each group in **Groups**. An administrator's peers always connect, and so does a peer with no owner.

| Field | What it does |
| :--- | :--- |
| **Allow peers** | Lets members' peers connect |
| **Peers per member** | How many of a member's enabled peers connect, the oldest first. 0 is no limit |
| **Data per member (GB)** | How much data all of a member's peers may move together in the period. 0 is no limit |
| **Period** | The window **Data per member (GB)** counts over |

Saving or deleting a group applies its peers to the tunnel at once, and any other change, such as a user becoming an administrator, applies within a minute. Administrators add peers for any user. A peer past its owner's count stays stored and shows **Over peer count** until the owner has room or a group gives more.

## Troubleshooting

**Troubleshooting > VPN** holds the repairs, under **Repairs**. Each tunnel's state and error show on the VPN page's **Tunnels** tab, and each user's peers on its **Usage** tab.

![WireGuard troubleshooting](screenshots/troubleshooting/WireGuard.png)

* **Replace wireguard-go** names the version and platform it downloads again, such as "Downloads version 1.0.0 for linux-amd64 again and restarts the tunnels with it." **Replace** asks first, then downloads it, stops every tunnel while the file is replaced, and starts them again with it. When the file cannot be replaced, the tunnels start again with the one kept before. Before the first download the row reads **Download wireguard-go**, and **Download** downloads it at once.
* **Restart tunnels** stops every tunnel and starts them again. Peers reconnect on their own.

| Reason | What to do |
| :--- | :--- |
| "wireguard-go is not downloaded. Download it in Troubleshooting to run WireGuard." | Select **Download** in **Troubleshooting > VPN** |
| "Could not reach the wireguard-go release. Check the server's internet connection." | Let the server reach `github.com`, then select **Download** again |
| "The downloaded wireguard-go does not match its release hash, so it was not kept." | Select **Download** again. A file changed on its way is never kept |
| "Could not save wireguard-go in Jellyfin's data folder. Check that Jellyfin can write to it." | Give Jellyfin's user write access to its data folder, then select **Download** again |
| "wireguard-go could not run on this server. Download it again in Troubleshooting." | Select **Replace** in **Troubleshooting > VPN** |
| "The tunnel is not running. Check the tunnel subnet and the server log." | Check **Tunnel subnet** and that **Listen port** is free, then select **Restart** |
| A peer shows **Not allowed** | Add its owner to a group with **Allow peers** on |
| A peer shows **Over peer count** | Raise **Peers per member** on the owner's group, or disable another of their peers |
| "Download wireguard-go in Troubleshooting first, so Necto can make the keys." | Download wireguard-go, or paste the device's own public key |

## Activity Log

| Entry | When |
| :--- | :--- |
| "Peer connected", "Peer disconnected" | A peer makes its first handshake, or goes quiet for 3 minutes |
| "Connection established", "Connection lost" | A connection reaches its host, or loses it |
| "Data limit reached" | A peer or connection is cut off until its period starts over |
| "Tunnel failed" | A tunnel keeps failing to start. It is still tried again each minute |

## Notifications

| Event | When |
| :--- | :--- |
| `wireguard.connected` | A peer connected, about its owner |
| `wireguard.disconnected` | A peer disconnected, about its owner |
| `wireguard.connection-established` | A connection reached its host |
| `wireguard.connection-lost` | A connection lost its host |
| `wireguard.data-limit` | A peer or connection reached its data limit |
| `wireguard.failed` | A tunnel keeps failing to start |

## API

Every route is for administrators.

| Route | What it does |
| :--- | :--- |
| `GET /WireGuard/Status` | Gives each running tunnel's state, with each peer's traffic and handshake |
| `GET /WireGuard/Usage` | Gives each peer's and connection's traffic in the current window of each period, which are over their limit, and which peers their groups leave out |
| `GET /WireGuard/Peers` | Lists every tunnel end with its state and the address it connects from, which the [Dashboard](Dashboard.md) map places by country |
| `POST /WireGuard/Peers` | Adds a peer |
| `PUT /WireGuard/Peers/{id}` | Saves a peer |
| `DELETE /WireGuard/Peers/{id}` | Removes a peer |
| `GET /WireGuard/Peers/{id}/Config` | Writes a peer's config file |
| `POST /WireGuard/Connections` | Adds a connection |
| `PUT /WireGuard/Connections/{id}` | Saves a connection |
| `DELETE /WireGuard/Connections/{id}` | Removes a connection |
| `GET /WireGuard/Users` | Lists each user's peers against what their groups give |
| `GET /WireGuard/Sidecar` | Describes the downloaded wireguard-go and the release Necto downloads |
| `POST /WireGuard/Sidecar/Download` | Downloads wireguard-go, replaces the kept file while every tunnel is stopped, and starts the tunnels again |
| `POST /WireGuard/Restart` | Stops every tunnel and starts them again |

A refused change answers `400` with `{ "Error": "..." }`, and a missing peer or connection answers `404`. A download that fails, or a file that cannot be saved, answers `502` with the reason. Every reason is in the language the page asks for.

## Limitations

* A tunnel subnet is IPv4, from `/8` to `/30`.
* The sidecar is built for Linux on x64, Arm64, and Arm, macOS on x64 and Arm64, and Windows on x64 and Arm64.
