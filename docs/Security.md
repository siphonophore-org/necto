# Security

Security holds a new device until someone approves it, so a password alone is not enough to sign in. It covers password sign-ins and Quick Connect, in every Jellyfin app.

!!! danger "Turn Security off before you uninstall Necto"
    While Security is on, Jellyfin's own device list limits each member it covers to their approved devices. Turning **Enable security** off gives everyone their devices back. Uninstalling Necto first leaves those limits in place, and an administrator then has to select **Enable access from all devices** for each member under **Dashboard > Users**.

## Who Is Covered

A member's group sets who approves their new devices. See [Permissions](#permissions). Each decision counts for one account on one device, so a family tablet is approved once for each person who signs in on it.

**Administrators are never held, and Necto never changes their devices.**

* Turning Security on first approves every device a covered member is signed in on, so nobody is signed out. For a member an administrator had limited to some devices by hand, those devices are approved.
* A new member's first device after signing up with an invite is approved on its own.
* Turning Security off, setting a group's **Sign-in approval** to **None**, or moving a member to such a group gives the member all devices back. A device limit an administrator set by hand before comes back as it was.
* A member who becomes an administrator is not held from then on. Made a member again, they keep the devices they signed in on meanwhile, or get all devices back if Security no longer covers them.

## A Sign-in From a New Device

1. The password is checked first. A wrong one fails at once and asks nobody.
2. Whoever may approve gets a notification, and the app waits for **Wait for approval (seconds)**.
3. Approved in that time, the app signs in as usual. Otherwise its sign-in fails.
4. The request stays open for **Keep requests open (minutes)**. Approved later, the device signs in on its next try.

| Decision | What it does |
| :--- | :--- |
| **Approve** | Lets the device in, now and from then on |
| **Deny** | Blocks the device until it is unblocked. It is refused at once and asks nobody |
| **Ignore** | Refuses the device for **Ignore for (hours)**, then it may ask again |

One sign-in waits for each user at a time. Another new device of the same user is refused until the first is decided or its time is up.

!!! info "What the person signing in sees"
    Jellyfin's apps have no words for a held sign-in. A refused one reads as a wrong user name or password, such as "Invalid username or password" in the web client. Approve the device, then sign in again.

## The Security Page

The security page is at `https://jellyfin.example.com/security/`, in the web client with its header, libraries, and user menu. A viewer who is not signed in gets the same sign in as every Necto user page, with the page's own icon and name.

| Security page | Security page on a phone |
| :---: | :---: |
| ![Security page](screenshots/Security%20Page.png) | ![Security page on a phone](screenshots/Security%20Page%20Phone.png) |

A member sees these sections, in this order:

* **Quick Connect** takes the code a new device shows. It shows while the server has Quick Connect on and the member's devices need approval.
* **Waiting for approval** lists the sign-ins the member can decide, with the device, app, address, and time. The check approves, the X denies, and the three dots hold **Ignore**. It is hidden while nothing waits, and updates by itself. A sign-in that needs an administrator is not listed. Each asks first, and **Deny** suggests a new password when the member did not start the sign-in.
* **Devices** lists the member's approved devices. **Remove** signs a device out, and it needs approval to sign in again. The device the member is on cannot be removed.
* **Blocked** lists the member's denied devices, and is hidden while there are none. **Unblock** lets one ask again. In a group where administrators approve, the list has no **Unblock**.

| Security page for an administrator |
| :---: |
| ![Security page for an administrator](screenshots/Security%20Page%20Administrator.png) |

An administrator sees only **Waiting for approval**, with every user's sign-ins for as long as they can still be approved, or "No pending approvals". Devices are in [the Security tool](#the-security-tool).

* **Notifications** in the user menu turns on browser notifications, which a new sign-in reaches at once. It shows only on an HTTPS page.
* Over HTTPS a browser can install the page as an app called **Security**. On an iPhone or iPad, notifications need the installed app.

!!! tip "Set up notifications before you need them"
    Ask each member to open the page once and turn on **Notifications**. Until a member has, or while **Settings > Notifications** has browser notifications off, administrators are asked about that member's devices too.

## Quick Connect

**Quick Connect approval** sets what a code needs, whether it is entered on the security page or in Jellyfin's own **Quick Connect** page.

| Setting | What happens |
| :--- | :--- |
| **None** | Entering the code approves the device |
| **User** | The member sees the app and device, then confirms. A code entered on Jellyfin's own page waits for **Approve** on the security page |
| **Admin** | The code waits for an administrator. It must be approved before the code ends, 10 minutes after the device shows it |

On **Admin**, Jellyfin's own **Quick Connect** page may show an error when the wait runs out. The device still signs in once an administrator approves it. An administrator who enters a code for a member approves the device.

## The Security Tool

**Security** counts the waiting sign-ins and the devices in each state at the top. **Waiting for approval** lists every waiting sign-in with **Approve**, **Deny**, and **Ignore**, which each ask first. Under it, a table lists every covered member's devices, with **Search devices** and a state filter.

| Security | Security on a phone |
| :---: | :---: |
| ![Security](screenshots/Security.png) | ![Security on a phone](screenshots/Security%20Phone.png) |

| State | Color | Means |
| :--- | :--- | :--- |
| **Waiting** | Orange | A sign-in waits for approval |
| **Approved** | Green | The device may sign in |
| **Denied** | Red | The device is blocked. **Unblock** lets it ask again |
| **Ignored** | Gray | The device is refused until the time the row shows. **Unblock** lets it ask again sooner |

**Remove** on an approved device signs it out, and it needs approval to sign in again.

## Permissions

**Groups > Security** sets these for a group's members. The section shows while Security is on.

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Sign-in approval** | **None** lets every device in, **User** asks the member, and **Admin** asks the administrators | **User** |
| **Quick Connect approval** | Who approves a device that signs in with a code. It shows while **Sign-in approval** is not **None** | **None** |

An administrator can approve any member's device, whatever the group sets.

## Settings

**Settings > Security** holds **Enable security** above **Limits**.

![Security settings](screenshots/settings/Security.png)

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Enable security** | Holds each new device until it is approved. Off shows Jellyfin's not found page at `/security/`, answers 404 at its routes, and gives every member their devices back | Off |
| **Wait for approval (seconds)** | How long an app waits, from 5 to 60. Some apps give up sooner than 60 seconds | 15 |
| **Keep requests open (minutes)** | How long a sign-in can still be approved, from 1 to 60 | 10 |
| **Ignore for (hours)** | How long an ignored device is refused, from 1 to 720 | 24 |

## Good to Know

* An app that makes a new device ID on each install, or a browser that clears its site data, counts as a new device.
* Security works on sign-ins that go through Jellyfin's own user name and password or Quick Connect. A single sign-on plugin that signs users in on its own is limited to approved devices by Jellyfin, but its new devices do not ask for approval.
* API keys are not devices, and are not held.
* Jellyfin's device list cannot hold a device ID with a comma in it. No common app sends one, and Necto refuses such a device.

## Activity Log and Events

| Entry | When | Event |
| :--- | :--- | :--- |
| None | A new device waits for approval | `security.requested` |
| "Device approved" | Someone approves a device | None |
| "Device denied" | Someone denies a device | `security.denied` |

`security.requested` always reaches whoever may approve, whatever their group sends, and is sent as urgent. See [Notifications](Notifications.md#events).

## API

| Route | Who | What it does |
| :--- | :--- | :--- |
| `GET /security/` | Anyone | The security page, which asks the viewer to sign in |
| `GET /Security/Mine` | Signed in users | Gives the sign-ins the caller can decide, and their approved and denied devices. An administrator gets every waiting sign-in |
| `POST /Security/Requests/{id}/Approve` | Signed in users | Approves a sign-in the caller may decide |
| `POST /Security/Requests/{id}/Deny` | Signed in users | Denies it |
| `POST /Security/Requests/{id}/Ignore` | Signed in users | Ignores it |
| `POST /Security/Mine/Devices/Remove` | Signed in users | Removes one of the caller's devices |
| `POST /Security/Mine/Devices/Unblock` | Signed in users | Unblocks one of the caller's denied devices, or 403 where administrators approve |
| `POST /Security/QuickConnect/Find` | Signed in users | Gives the device behind a Quick Connect code |
| `POST /Security/QuickConnect/Approve` | Signed in users | Lets that device in, or asks an administrator |
| `GET /Security/Requests` | Administrators | Lists every waiting sign-in |
| `GET /Security/Devices` | Administrators | Gives one page of devices, with `skip`, `take`, `search`, and a state name or `All` as `filter` |
| `GET /Security/Stats` | Administrators | Counts the waiting sign-ins and the devices in each state |
| `POST /Security/Devices/Forget` | Administrators | Removes or unblocks a device |
