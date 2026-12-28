# Invites

Invites are links anyone may use to make their own account on the server, in the invite's group.

## The Invites Tool

**Invites** counts the invites in each state at the top. Under the counts, the **Invites** tab lists the invites and the **Presets** tab the presets. **Invites** lists every invite, oldest first, in a table. Each row holds the invite's name, its link, and its group, uses, and expiry, with "Group expired" when its group has expired, "Asks for a PIN" when it has a PIN and "Made by" and the member's name when a member made it. At the row's end sits its state badge. Select a row to open the invite in a sidecar.

* **Search invites** finds invites by name, group, or the member who made them.
* The state filter shows **All** or one state, in the same words as the counts.
* **Add invite** at the end of the toolbar asks how the invite starts, with **New invite** and one card for each preset, then **Next** opens the editor. **New invite** starts with one use and no expiry, and a preset fills the editor with its settings. With no presets, **Add invite** opens a blank invite at once.
* Selecting rows shows **Enable**, **Disable**, and **Remove** for them. **Enable** skips the invites already enabled and **Disable** the ones already disabled, and **Remove** asks first.
* With no invites the table says "No invites yet.", and "No invites match." while a search or filter finds none.

| Invites | Invites on a phone |
| :---: | :---: |
| ![Invites](screenshots/Invites.png) | ![Invites on a phone](screenshots/Invites%20Phone.png) |

![Invite editor](screenshots/Invite%20Editor.png)

| State | Color | Means |
| :--- | :--- | :--- |
| **Active** | Green | The link works |
| **Locked** | Purple | The invite locked itself after too many wrong PINs |
| **Disabled** | Gray | An administrator disabled the invite |
| **Expired** | Orange | The invite's expiry date has come, or the group a new account would join has expired |
| **Used up** | Gray | The invite made as many accounts as it may |

The cards, the badges, and the Dashboard's bar use these colors.

The sidecar of an invite shows its state badge beside its name and sets it out in three steps, **Link**, **Invite**, and **Links for new users**, each led by its icon. **Link** shows the link with **Copy** and a QR button, which opens the QR code with **Copy image** and **Download**. Its shelf holds **Remove**, **Disable** or **Enable**, **Save as preset**, and **Save**.

* **Name** names the invite in the Invites tool. The sign-up page never shows it. It keeps up to 100 characters.
* **Welcome message** shows under the sign-up page's heading. It keeps up to 2,000 characters.
* **Group** sets the group a new account joins. **Group for new users** follows **Settings > Groups > Group for new users** at the moment the link is used, and **Everyone** joins no group. A group that disallows password changes cannot take invites, so it is not listed. A warning shows while the picked group has expired, since that expires the invite.
* **Uses** sets how many accounts the link makes. 0 is no limit. Only administrators set it, since a member's invite always makes one account.
* **Expiry date** stops the link on that day. Leave it blank to keep the link until it is used up.
* **PIN** asks for six digits on the sign-up page. A stored PIN stays hidden, and **Remove PIN** beside the field clears it on save.
* **Links for new users** shows each link as a button once the account is made, such as a guide. Each needs button text and a full http or https address.

**Enable** clears an invite's wrong PINs. It is refused while the expiry date has passed or the group disallows password changes. Moving the expiry date ahead enables an invite again, and moving or clearing its group's expiry date makes it work again. **Save as preset** asks for a name, then saves the settings in the editor as a preset, without the invite's name, link, PIN, or uses. **Remove** asks first, with the invite's name in the title, such as "Remove Family", and the accounts the invite made stay.

## Presets

A preset is a named set of invite settings that **Add invite** fills a new invite from. **Save as preset** in an invite's editor makes one. The **Presets** tab lists each preset by name with its group, uses, and expiry, with **Search presets**. It says "No presets yet." with none, and "No presets match." while a search finds none. Select a row to open the preset in a sidecar, in two steps, **Preset** and **Links for new users**, with **Remove** and **Save**.

* **Name** names the preset in **Add invite**.
* **Welcome message**, **Group**, **Uses**, and **Links for new users** work as in an invite.
* **Expires after (days)** stops each new invite that many days after it is made. 0 is never. **Save as preset** turns an invite's expiry date into the days from today to it.

A preset holds no PIN. A preset whose group is deleted takes **Group for new users**. **Remove** asks first, and the invites made from the preset stay as they are.

## The Sign-up Page

An invite link opens `/invites/{token}`, drawn as the web client's sign in page with the server's logo and no user menu. The page shows the welcome message under **Create your account**, a **PIN** field when the invite has a PIN, and **User name**, **Password**, and **Confirm password**. **Create account** makes the account, then shows the invite's links under **Go to sign in**. **User name** says under it that a name holds 3 to 32 letters, digits, spaces, or the marks . - _ @ ' and +. A missing PIN, user name, or password, or passwords that differ, show their reason over the button before anything is sent. A link that does not work shows **Invite unavailable** and never says why.

| Sign-up | Sign-up on a phone |
| :---: | :---: |
| ![Sign-up page](screenshots/Sign-up%20Page.png) | ![Sign-up page on a phone](screenshots/Sign-up%20Page%20Phone.png) |

The account joins the invite's group, takes that group's password rules and Jellyfin settings, and never takes the group for new users on the way. It is held disabled until its password is set, so it can never be signed in to without one, and it stays disabled when its group's Jellyfin settings disable accounts. A sign-up that fails partway removes the account, so the user name can be tried again.

## Members' Invites

A member whose groups allow invites makes and shares their own at `/invites`, in the web client with its header, libraries, and user menu. **Your invites** lists each invite with its state, group, and uses, and **Copy link**, **Show QR code**, and **Remove** buttons. **New invite** makes one with **Name** and **Expiry date**, and **Add invite** adds it. A member's invite makes one account. Only an administrator makes an invite with more uses, in **Invites**. A member's invite always joins **Group for new users**, and the server ignores any group a member's request names. A member's invite has no welcome message and no links, since only an administrator writes those. **Groups > Invites** sets who may do this.

A member's invites stop making accounts once the member is deleted or their groups turn off **Allow invites**, and their links show **Invite unavailable**. Deleting a member removes their invites.

![Members' invites](screenshots/Member%20Invites.png)

* **Allow invites** lets members make invites.
* **Open invites** sets how many working invites a member may have at once. 0 is no limit.

A member removes only their own invites, and **Remove** asks first. A viewer who is not signed in gets the same sign in as every Necto user page, with the page's own icon and name. **Notifications** in the user menu opens **Browser notifications** with **Notify me in this browser**, as on the request page, so the member hears when their invites are used, as their groups allow. It shows only on an HTTPS page. Over HTTPS a browser can install the page as an app called **Invites**.

## Limits

!!! warning "Reverse proxy users: add your proxy to Known proxies"
    The address limits count each visitor by the address Jellyfin sees. Behind a reverse proxy, Jellyfin sees the real visitor only when the proxy is listed under **Dashboard > Networking > Known proxies**. Otherwise every visitor shares the proxy's address and one budget. The server log warns once when invite calls look like they come through an untrusted proxy.

* **Wrong PINs before a lock** locks an invite after that many wrong PINs in a row, from anyone, until an administrator enables it.
* **Sign-ups before a pause** and **Pause window (minutes)** pause an invite once it has made that many accounts in the window. 0 in either is no limit.
* Each network address may open 60 invite pages and make 10 sign-up attempts every 15 minutes, across all invites. Every attempt counts. Past that the server answers "Too many attempts from your network. Wait a few minutes and try again." IPv6 visitors are counted per /64. These limits reset when the server restarts.
* The user name is read in its NFKC form, so full width letters become plain ones. A name that breaks the length or character rule, is taken in any case, or looks like a taken one through a Cyrillic or Greek look-alike, an accent, or 0 for O and 1 for l, gets "That user name cannot be used. Try another." The answer is the same for each, so the page cannot be used to find out who has an account.

## Settings

**Settings > Invites** holds **Enable invites** above two parts, **Links** with **Invite link address**, and **Limits** with the sign-up and PIN limits.

![Invites settings](screenshots/settings/Invites.png)

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Enable invites** | Lets invite links make accounts, and members make their own invites at `/invites`. Off shows Jellyfin's not found page, which goes back to Jellyfin after a few seconds at `/invites` and at every invite link, answers 404 at its routes, stops the expiry task, and keeps every invite | Off |
| **Invite link address** | Starts every invite link, such as your reverse proxy's address. Blank uses the address the page is open at. A warning takes the place of the help while links would use plain http | Blank |
| **Sign-ups before a pause** | Pauses an invite after this many accounts in the window | 10 |
| **Pause window (minutes)** | Sets the window the sign-ups count over | 60 |
| **Wrong PINs before a lock** | Locks an invite after this many wrong PINs | 5 |

## Troubleshooting

**Troubleshooting > Invites** holds **Expire invites** under **Scheduled tasks**, with **Run now**.

![Invites troubleshooting](screenshots/troubleshooting/Invites.png)

| Reason | What to do |
| :--- | :--- |
| "Too many wrong PINs. This invite is locked." | Open the invite and select **Enable** |
| "This invite was used recently. Try again later." | Wait for the pause window, or raise **Sign-ups before a pause** |
| "This invite has expired." | Move the invite's **Expiry date** forward, or move or clear its group's expiry date |
| "This invite's expiry date has passed. Move the date forward to enable it." | Set a new **Expiry date** |
| "The group disallows password changes, so it cannot take invites." | Pick another group, or change the group's **Password changes** |

## Scheduled Tasks

| Task | What it does | Runs |
| :--- | :--- | :--- |
| **Expire invites** | Disables every invite whose expiry date has come | Daily at midnight |

An invite stops working on its expiry date before the task runs.

## Activity Log and Events

| Entry | When | Event |
| :--- | :--- | :--- |
| "Invite created" | An invite is made | `invites.created` for a member's invite |
| "Account made with an invite" | An invite makes an account | `invites.used` |
| "Invite reached its limit" | An invite makes its last account | `invites.usedUp` |
| "Invite locked by PIN" | Wrong PINs lock an invite | `invites.locked` |
| "Wrong invite PIN", "Wrong invite PINs" | Wrong PINs, summed in a burst | None |
| "Invite expired", "Expired invites" | The expiry task disables invites | `invites.expired` |

See [Notifications](Notifications.md#events) for who gets each event.

## API

| Route | Who | What it does |
| :--- | :--- | :--- |
| `GET /Invites/List` | Administrators | Lists every invite |
| `GET /Invites/All` | Administrators | Gives one page of invites, with `skip`, `take`, `search`, and a state name or `All` as `filter` |
| `POST /Invites` | Administrators | Makes an invite |
| `PUT /Invites/{id}` | Administrators | Changes an invite. A `Pin` of `null` keeps it, and an empty one removes it |
| `GET /Invites/Presets` | Administrators | Lists the presets, by name |
| `POST /Invites/Presets` | Administrators | Makes a preset |
| `PUT /Invites/Presets/{id}` | Administrators | Changes a preset |
| `DELETE /Invites/Presets/{id}` | Administrators | Deletes a preset |
| `POST /Invites/{id}/Enabled` | Administrators | Enables or disables an invite |
| `POST /Invites/{id}/Expiry` | Administrators | Moves an invite's expiry date |
| `DELETE /Invites/{id}` | Administrators | Deletes an invite |
| `GET /Invites/Mine` | Signed in users | Gives the caller's invites and limits |
| `POST /Invites/Mine` | Signed in users | Makes an invite for the caller, within their groups, into the group for new users |
| `DELETE /Invites/Mine/{id}` | Signed in users | Deletes one of the caller's invites |
| `GET /invites/` | Anyone | A member's invite page, which asks the viewer to sign in |
| `GET /invites/{token}` | Anyone | The sign-up page |
| `GET /invites/{token}/Info` | Anyone | Says whether the invite works, its welcome message, and whether it asks for a PIN |
| `POST /invites/{token}/Redeem` | Anyone | Makes the account |

The lists are at `/Invites/List` and `/Invites/All` because `/invites` is the member page. A refused change answers `400` with `{ "Error": "..." }`, and the sign-up routes answer `429` past the address limit.
