# Necto

![Necto](https://raw.githubusercontent.com/siphonophore-org/siphonophore/main/brand/necto/banner.svg)

Necto is a Jellyfin plugin with tools to keep your server reachable, secure and healthy. It is the Siphonophore administration plugin, built on [Stolon](https://github.com/siphonophore-org/stolon), with one place for permissions and one place for notifications. Every tool is built the same way: one table of its records with search, filters, and one **Add** button, a sidecar for each record, its configuration in **Settings**, and only resets and repairs in **Troubleshooting**. Users request movies, shows, artists, and albums from Radarr, Sonarr, and Lidarr, and a kind of request is offered only while a server for it is set up.

!!! warning "Use at your own risk"
    This plugin modifies live data on your Jellyfin server. While extensively tested, I maintain this plugin for my personal use case and I do not account for every server configuration. **Always maintain backups of your Jellyfin data and configuration.** By using this plugin, you accept full responsibility for any data loss or issues that may occur.

## The Page

Necto is one page, **Dashboard > Plugins > Necto**, with a sidebar of tools: [Dashboard](Dashboard.md), [Groups](Groups.md), [Requests](Requests.md), [Issues](Issues.md), [Invites](Invites.md), [Proxy](Proxy.md), [DDNS](DDNS.md), [VPN](VPN.md), [Scripts](Scripts.md), [Pages](Pages.md), [Storage](Storage.md), **Settings**, and **Troubleshooting**. **Dashboard** is home, with a card for each tool that is on. **Settings** holds its sections in two groups. **System** holds what applies across Necto, the Groups settings, [Notifications](Notifications.md), and [Menu links](MenuLinks.md) for the web client's side menu. **Services** holds a section for each tool. **Troubleshooting** holds a section of resets, tests, and repairs for each, in the same two groups. Each tool and each of its tabs loads behind one spinner, and shows once its data is in. The sidebar stays in view under Jellyfin's top bar while a tool scrolls, and scrolls on its own when the window is too short for every tool. On a phone the tool's title, which opens the list of tools, stays in view instead.

## Moving From the Old Plugins

Necto reads nothing the old plugins stored, so each tool starts fresh. Remove each old plugin before installing Necto, since the old plugins answer at the same routes and two plugins on one route break both.

!!! danger "User Management: turn off password rules first"
    Members of a User Management group with password requirements sign in through that plugin's provider. Removing the plugin while they are enrolled leaves them on a provider that no longer exists, and they cannot sign in. Before removing it:

    1. On its **Groups** tab, turn off **Enforce password requirements** on every group, or delete those groups.
    2. Save, and check **Dashboard > Activity** for "Users removed from password rules" naming each member.
    3. Remove the plugin.

    If it is already removed and members cannot sign in, open **Dashboard > Users**, then each member, and set **Authentication provider** back to **Default**.

## Turning Tools On and Off

Dashboard, Groups, Notifications, Settings, and Troubleshooting are always on. Every other tool has a switch named **Enable** and the tool's name, such as **Enable storage**, the first checkbox of its section in **Settings**, and is off on a fresh install. Its tile is green while it is on and gray while it is off.

While a tool is off, it leaves the sidebar, its card leaves the Dashboard, and its section leaves the group editor and Troubleshooting. Its user pages show Jellyfin's not found page, which goes back to Jellyfin after a few seconds, and its routes, scheduled tasks, and background work do nothing. Turning it off deletes nothing, so turning it on again finds everything as it was.

Necto's scheduled tasks sit in Jellyfin's own groups under **Dashboard > Scheduled Tasks**. **Application** holds **Update DDNS**, **Renew certificates**, **Check outside access**, **Update location database**, and **Check storage**. **Library** holds the request tasks that follow titles into the library, and **Maintenance** holds the tasks that clean up, expire, and apply rules. A script's own task sits under **Scripts**.

| Tool | While it is off |
| :--- | :--- |
| [Requests](Requests.md) | `/requests/` shows the not found page, no request can be made or approved, and the **Requests** menu link comes out |
| [Issues](Issues.md) | `/issues/` shows the not found page, and the **Issues** menu link comes out |
| [Invites](Invites.md) | Invite links and `/invites` show the not found page |
| [Proxy](Proxy.md) | Nothing listens on the proxy's ports |
| [DDNS](DDNS.md) | No record is updated |
| [VPN](VPN.md) | WireGuard does not run |
| [Scripts](Scripts.md) | No script runs |
| [Pages](Pages.md) | Every `/pages` address shows the not found page |
| [Storage](Storage.md) | No disk is checked, no alert is sent, and no scan is blocked |

| Settings | Troubleshooting |
| :---: | :---: |
| ![Settings](screenshots/Settings.png) | ![Troubleshooting](screenshots/Troubleshooting.png) |

The [Plan](Plan.md) lists what each tool holds.
