# Pages

**Pages** serves pages you write at their own addresses, with the images they use and the stores they keep records in.

## What It Does

* Serves each page at `/pages/{slug}`, written as separate HTML, CSS, and JavaScript or as one complete document.
* Opens a page for **Anyone**, for **Signed in** users whose groups give it, or for **Admins**.
* Hosts images for the pages, public or embedded only into pages at their tier.
* Lets a page call fixed server side routes with stored credentials, and keep records in stores on the server.

!!! warning "Only publish content you trust"
    A page is content you supply, and it may load scripts and images from anywhere. Use HTTPS and a reverse proxy or a VPN if you expose the pages to the internet.

## The Pages Tool

**Pages** opens with one line on where pages are served, then cards that count the pages each tier may open, **Anyone**, **Signed in**, and **Admins**, and the **Unpublished** ones. Under them are three tabs, **Pages**, **Images**, and **Stores**, each holding a table with search, a filter, and an Add button in its toolbar. Select rows to **Enable**, **Disable**, or **Remove** them together, and images to **Remove** them. Select a row to open it in a sidecar, with the row's badge beside its title and **Remove** and **Save** on its shelf. A save asks the server first whether it would take the change, so a refused save shows its reason, such as "Two pages use the slug rules.". The tool holds no settings, which are in **Settings > Pages**.

| Pages | Pages on a phone |
| :---: | :---: |
| ![Pages](screenshots/Pages.png) | ![Pages on a phone](screenshots/Pages%20Phone.png) |

## Pages

**Pages** lists each page by its title over its address, with a **System access** tag where it applies, and ends each row with its tier, or **Unpublished** while it is off. A page with no title is listed by its address. Filter the table by **Visibility**, or select **Add page** for a new one.

![Page editor](screenshots/Page%20Editor.png)

The page sidecar holds:

* **Slug** sets the page's address. It keeps lower case letters, digits, dashes, and underscores. The **URL** under it shows the full address with a copy button.
* **Title** sets the document title.
* **Visibility** sets who may open the page. For **Signed in** its line says the page opens for administrators and the groups that give it. See [Who May Open a Page](#who-may-open-a-page).
* **Published** serves the page at its address. An unpublished page answers as not found.
* **Use a single webpage file** serves one complete HTML document as written, in place of separate HTML, CSS, and JavaScript.
* **Allow system access** runs the page without the sandbox. See [System Access](#system-access).
* **Server routes** lists the page's routes. See [Server Routes](#server-routes).
* **Page stores** names the stores the page calls. It lists every store, with the ones the page's source calls picked for a page that has no list yet. See [Stores](#stores).
* **HTML**, **CSS**, and **JavaScript** are tabs over the source box, each showing its own part of the page. The tabs hide and the box holds the whole document while **Use a single webpage file** is on.

The slugs `asset`, `store`, `stores`, and `configuration` are kept for the pages' own routes.

### How a Page Is Served

The page is built into one document and embedded in a small host page as a sandboxed frame on an opaque origin, with no `allow-same-origin`. Its scripts run, its forms submit, and its links open in new tabs, but it cannot read the viewer's token, cookies, or storage. The Jellyfin origin may frame a page, and other sites cannot.

A page with stores or routes stays in the sandbox too. Its `pageStore` and `serverFetch` helpers pass each call to the host page, which makes it with the viewer's sign-in and hands back the answer. The host page answers only its own frame, and only for the stores under **Page stores** and the page's own routes. A store the page does not name rejects with status `403`, and a route it does not have answers `404`. Records and answers the page shows stay inside the sandbox, so markup in them cannot reach the viewer's session.

The page takes the web client's look before its own CSS: the web client's Noto Sans font, light text on its dark background, and its links, headings, tables, fields, and buttons. A page with no CSS reads like the web client, and any CSS the page sets wins. The browser tab shows the page's **Title**.

![A page with no CSS of its own](screenshots/Custom%20Page.png)

A page that needs a signed in viewer opens on the web client's loading screen. It finds this server's saved sign-in, matched by server id or by an address on this exact origin, asks for the page with it, and writes the page in. A viewer with no sign-in gets the same sign in as every Necto user page, and the page once they sign in. With **Remember me** on, the sign-in is kept for the web client too. One the page refuses sees **You cannot open this page**, and a page that went away, or an address with no page, shows **Page not found**. Any other answer from the server, such as an error, shows **Could not load the page**, and never the error's own body.

## Who May Open a Page

| Visibility | Who opens it |
| :--- | :--- |
| **Anyone** | Everyone, signed in or not |
| **Signed in** | Administrators, and members of a group that gives the page |
| **Admins** | Administrators only |

A viewer counts as signed in only as Jellyfin itself counts them. Their account is enabled, **Allow remote connections** is on when they connect from outside the local network, and their access schedule allows the hour. Anyone else is a visitor who is not signed in. Behind a reverse proxy, the address checked is the one the proxy passes on, so the proxy must be in Jellyfin's **Known proxies**.

A group gives pages in **Groups > Pages**. **Permissive** opens every **Signed in** page, pages added later too, and **Restrictive** opens only the pages picked under it. The list the **Signed in** pages, since the other tiers ignore groups, and keeps a page the group already gives after it moves to another tier. A user in no group takes **Everyone**, which gives no page until you choose one. The check runs before the page is built, so a refused viewer never receives its HTML, CSS, or JavaScript. An API key carries no user, so it cannot open a **Signed in** page.

!!! note "A viewer reads the source"
    Groups narrow who receives a page. Everyone who receives it can read its source, since a browser needs the source to show it.

## Images

**Images** hosts images for the pages, one table row each with its thumbnail, its name over its path and size, and its tier. Filter the table by **Visibility**. **Add images** in the toolbar uploads them, up to 5 MB each. An upload with the name of an image already there replaces it and keeps its tier. Select an image to open it with its picture, its **Path** to copy, and its **Visibility**. **Remove** asks first, and pages that use the image show a broken image.

![Pages images](screenshots/Pages%20Images.png)

Use an image by the path on its row, `asset/{name}`, from the page's HTML or CSS:

```html
<img src="asset/logo.png">
```

Each image has a tier of its own:

* **Anyone** images are public at `/pages/asset/{name}`, served with `nosniff` and a sandbox policy. Any file that is not an image is served as a download.
* **Signed in** and **Admins** images are never served by address, since an image fetch carries no token. A page at the image's tier or higher has each `asset/{name}` reference replaced with the image's data as it is served. A page below the image's tier shows a broken image.

!!! warning "Public images are cached"
    Browsers and caches may keep an **Anyone** image for five minutes. To take one down at once, delete it rather than raising its tier.

Pages show the server's own favicon, served at `/pages/favicon.ico`, and Jellyfin's icon when added to a phone's Home Screen. They do not install as apps, unlike the request, issue, invites, and security pages.

## System Access

**Allow system access** serves a page without the sandbox, so it runs on the Jellyfin origin with the reach of the web client. Its scripts can call the server as the viewer, so turn it on only for pages you wrote, and host any outside library yourself.

A page needs it only to reach what the sandbox keeps out: Jellyfin's own API as the viewer, the viewer's session and the web client's storage, or a store not under **Page stores**. Stores and server routes work without it. With it on, `pageStore` reaches any store the viewer may use, and `serverFetch` calls the page's routes directly. Anything a store or route hands such a page runs with the viewer's session, so escape it before placing it in the page.

## Server Routes

Any page can have **Server routes**. Select **Add route** and give it a **Name**, a **Target URL**, and optionally a **Username** and **Password**. The page calls it through an injected helper:

```js
serverFetch('name', { method: 'POST', body: '...' })
```

The call reaches `/pages/{slug}/api/{name}`, and the server forwards it to the target with the route's HTTP Basic credentials.

* The target is fixed in the settings, so a page reaches only what you wired up. Only absolute `http` and `https` targets are taken.
* A target on this server or its network, such as `localhost` or `192.168.1.20`, is reached. A link local or cloud metadata address, in `169.254.0.0/16` or `fe80::/10`, is refused with `502` and "Routes cannot reach link local or cloud metadata addresses.", checked after the target's name resolves.
* A route reaches exactly its page's audience, checked before anything is forwarded.
* A visitor who is not signed in may make 300 route calls in 10 minutes from one address, and past that gets `429` with "Too many route calls came from this address. Try again later.". At most 16 such calls run at once across every address, and one more gets `503` with "The server is busy with other route calls. Try again in a few seconds.". Signed in viewers are not held to either limit.
* The page's own request headers go to the target. The viewer's Jellyfin credentials and cookies never do.
* The target's `ETag`, `Last-Modified`, `Content-Type`, `Content-Disposition`, `Content-Language`, `Content-Encoding`, `Content-Range`, `Accept-Ranges`, `Location`, `Retry-After`, `Link`, `Vary`, and custom `X-` headers come back. Anything that would act on the Jellyfin origin, such as `Set-Cookie`, is dropped. A document a browser could run script in comes back sandboxed.
* A route never follows a redirect, so its credentials stay with the host it names and the page sees the redirect itself.
* A request may be up to 4 MB and an answer up to 16 MB. The answer is passed on as it arrives. A larger request answers `413`, an answer that declares a larger size `502`, an unreachable target `502`, and one slower than 30 seconds `504`. An answer that runs past 16 MB or 30 seconds once it has started is cut off and its connection closed, so the page sees a failed request rather than part of the answer.
* Passwords are stored encrypted and never sent to the browser. A stored one shows as kept, and **Clear password** removes it on the next save. A renamed page or route keeps its password while the target stays on the same host. A route that points to another host needs its password entered again.

## Stores

A store keeps records that pages read and write:

![Pages stores](screenshots/Pages%20Stores.png)

```js
pageStore.write('queue', { url: value }, { label: value });
pageStore.read('queue').then(function (records) { console.log(records); });
pageStore.read('queue', id);
pageStore.readAll('queue');
pageStore.remove('queue', id);
```

List each store a page calls under **Page stores** in its sidecar. A member who is not an administrator reaches a **Signed in** store only through a page they may open that names it, so the groups that give a page give its stores too. Without such a page they reach the store as a visitor does, through its **Anyone** tiers only. Administrators and API keys reach every store.

`write` takes a record id or an object with `id` and `label` as its third argument. Without an id it adds a record, and with one it replaces that record's data. The label names the record in the activity log. The server sets each record's `id`, `createdUtc`, `updatedUtc`, and `userId`, so a page cannot forge them. The shape of `data` is the page's own.

**Stores** lists each store by its name over how many records it holds of its limit, with its **Read by** and **Written by** tiers, and ends each row with **On**, or **Off** while it does not accept calls. Filter the table by **Status**, or select **Add store** for a new one. The store sidecar holds:

* **Name** sets the store's address, `/pages/store/{name}`.
* **Accept calls** answers pages that call the store. A store that does not answers as not found.
* **Read** sets the lowest tier that may read the store. A viewer below it reads nothing.
* **Scope** sets how much a reader sees. **All records** shows every record and **User records** only the reader's own. Administrators always see every record. **Scope** hides while **Read** is **Admins**.
* **Write** sets the lowest tier that may add a record. Changing a record needs the read tier too. A visitor who is not signed in may write or delete 60 times in 10 minutes from one address, across every store, and add 20 records to one store in that time.
* **Writers edit own records** lets a writer change and delete the records they created while **Scope** is **User records**.
* **Record limit** refuses writes past this count. A record holds at most 64 KB and a store at most 64 MB.
* **Retention** removes records once they reach an age, counted from when each was created.
* **Notify administrators** writes the activity log and sends Notifications when records are added or removed. A burst of writes becomes one entry.

The sidecar shows how full the store is, and a notice when **Write** is **Anyone** or when **Scope** is **All records** with **Read** and **Write** below **Admins**.

!!! warning "Scope All records lets every writer change every record"
    With **All records**, anyone who clears both tiers may change or delete any record, and **Writers edit own records** has no effect.

Records live in the database `data/necto/pages/stores.db` under Jellyfin's data folder, not in the settings, so a settings backup does not hold them. **Remove** on a store asks first and keeps its records, and a store added with the same name finds them again. A database that cannot be read is left alone, and every store answers as empty and refuses writes until it is repaired or removed and Jellyfin restarts.

A store kept as `data/necto/pages/stores/{name}.json` is copied into the database the first time it is read, and its file stays as `{name}.json.imported`. A file that cannot be read is left alone, and that store refuses writes until it is repaired or removed and Jellyfin restarts.

| Answer | When |
| :--- | :--- |
| `401` | A caller who is not signed in is below the tier |
| `403` | A signed in caller is below the tier |
| `404` | No store has the name, it does not accept calls, or the record is out of reach |
| `409` | The store is at its record limit |
| `429` | A visitor who is not signed in passed the writes or records one address may make, with "Too many store writes came from this address. Try again later." or "This address added too many records to the store. Try again later." |
| `413` | The record is larger than 64 KB |
| `507` | The store would pass 64 MB |

An API key reads and writes a store as an administrator with no user, so it owns no record.

## Settings

**Settings > Pages** holds **Enable pages** above one part, **New stores**, which sets what a new store starts with.

![Pages settings](screenshots/settings/Pages.png)

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Enable pages** | Serves each page at its `/pages` address. Off shows Jellyfin's not found page, which goes back to Jellyfin after a few seconds at every `/pages` address, stops retention, and keeps every page, image, and store | Off |
| **Record limit** | Sets the record limit a new store starts with | 1000 |
| **Retention (days)** | Sets how many days a new store keeps its records, where 0 keeps them forever | 0 |
| **Notify administrators** | Starts a new store with Notify administrators on | Off |

## Troubleshooting

**Troubleshooting > Pages** holds:

![Pages troubleshooting](screenshots/troubleshooting/Pages.png)

* **Scheduled tasks** has **Run now** beside **Clean up page stores**, which runs the retention task.
* **Repairs** has **Check now** beside **Check the settings**, which asks the server whether the saved pages, images, and stores would save again, and why not.
* **Repairs** also has a row for each store with its records and limit. **Clear** asks first, then deletes every record in the store. A settings backup cannot bring them back. A store that does not accept calls cannot be counted or cleared.

| Reason | What to do |
| :--- | :--- |
| "You cannot open this page" on a **Signed in** page | Give the page to one of the viewer's groups in **Groups > Pages** |
| The sign in form shows on every visit | Turn on **Remember me** when signing in, then open the page again |
| "The saved password of the route *name* on the page *slug* could not be kept, since the route was renamed or points to another host. Enter the password again and save." | Enter the route's password again and save |
| "The slug *slug* is kept for the pages' own routes. Pick another." | Pick another slug |
| A route answers `502` with "Routes cannot reach link local or cloud metadata addresses." | Point the route at the service's own address on the server or the network |
| **Could not load the page** on a **Signed in** page | Check the server log for the error, then reload the page |
| A store answers as empty and refuses writes | Check the server log for the store file, repair or remove it, then restart Jellyfin |
| A member gets `403` from a **Signed in** store | Name the store under **Page stores** on a page the member's groups give |

## Notifications

A store with **Notify administrators** on sends these events. Who receives them is set on groups.

| Event | When |
| :--- | :--- |
| `pages.records_added` | Records were added, summed over a burst |
| `pages.records_removed` | Records were deleted, summed over a burst |
| `pages.store_cleared` | An administrator cleared the store |

## Activity Log

| Entry | When |
| :--- | :--- |
| "Record added", "Records added" | A store with **Notify administrators** took records, such as "Added Big Buck Bunny to queue" |
| "Record removed", "Records removed" | Records were deleted from such a store |
| "Store cleared" | An administrator cleared such a store, such as "Admin cleared 4 records from queue" |

## Scheduled Tasks

| Task | What it does | Runs |
| :--- | :--- | :--- |
| **Clean up page stores** | Removes records past the retention set on their store | Every 6 hours |

A read or write drops a store's expired records too, so the task is for stores nobody touches.

## Security

* Only administrators write pages, images, and stores.
* A page runs in a sandboxed frame on an opaque origin unless it has system access, stores and routes included. Its markup only ever reaches the viewer HTML encoded inside that frame.
* The host page answers a sandboxed page's store and route calls only from that page's frame, and only for its own stores and routes.
* A page runs under one `Content-Security-Policy` on every tier, with `object-src 'none'`, `base-uri 'none'`, and `frame-ancestors 'self'`. The loading and not found screens leave out `base-uri`, since they set their own base address, and the page they write in brings `object-src 'none'` and `base-uri 'none'` in its own policy. Every response sets `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `X-Robots-Tag: noindex`.
* A page may load images, fonts, styles, scripts, and media from anywhere, run inline script, submit forms, and open popups. It may not use `object` or `embed` content, set a `base` tag, or be framed by another site.
* `allow-popups-to-escape-sandbox` lets a link to another site open as a normal page, and it is the widest hole in the sandbox, since a script can open and drive that window.
* Each request is checked on the server against the page's tier and the caller's groups, or the store's tiers and the pages that name it, never against which page made it.
* Visitors who are not signed in are counted by address, in memory. The counts reset when Jellyfin restarts.

## Permissions

**Groups > Pages** sets which **Signed in** pages members may open, with **Permissive** for every page or **Restrictive** for the pages picked. See [Groups](Groups.md#tool-permissions). Stores keep their own **Read** and **Write** tiers, and a member clears a **Signed in** tier only through a page they may open that names the store.

## API

The pages' own addresses:

| Route | Who | What it does |
| :--- | :--- | :--- |
| `GET /pages/{slug}` | Anyone | Serves an **Anyone** page, the loading screen of any other, or the not found screen, which goes back to Jellyfin after a few seconds |
| `GET /pages/{slug}/user` | Signed in | Serves a **Signed in** page to administrators and the groups that give it |
| `GET /pages/{slug}/admin` | Administrators | Serves an **Admins** page |
| `GET`, `POST /pages/{slug}/api/{name}` | The page's audience | Forwards a server route, with limits for visitors who are not signed in |
| `GET /pages/asset/{name}` | Anyone | Serves an **Anyone** image |
| `GET /pages/favicon.ico` | Anyone | Serves the server's favicon |
| `GET /pages/store/{name}/read?id={id}` | The store's read tier | Lists the records the caller may see, newest first, or one record |
| `POST /pages/store/{name}/write` | The store's write tier | Adds a record, or replaces one the caller may change, with limits for visitors who are not signed in |
| `POST /pages/store/{name}/delete` | The store's tiers | Deletes one record the caller may change, with limits for visitors who are not signed in |

The routes for administrators:

| Route | What it does |
| :--- | :--- |
| `GET /Pages` | Lists every page with its id, title, slug, and tier, for the group editor |
| `GET /Pages/Stores/{name}/Stats` | Gives a store's record count and limit |
| `POST /Pages/Stores/{name}/Clear` | Deletes every record in a store |
| `POST /Pages/Configuration/Check` | Says whether a configuration would save, and why not |
