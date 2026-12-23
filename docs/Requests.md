# Requests

Requests lets users search for movies, shows, artists, and albums, see what the library already has, and ask for what it does not. Approved requests go to Radarr, Sonarr, or Lidarr, and each request turns available once its title reaches the library.

## How It Works

1. A user finds a title on the request page at `/requests` and requests it, picking a profile, such as 1080p or 4K, and for a show its seasons.
2. An administrator, or a member of a group with **Manage requests**, approves or rejects it on the **Requests** tool or on the request page. A group with **Auto approve movies**, **Auto approve shows**, or **Auto approve music** skips that step, and so does a title whose rating is listed in **Auto approve when rated**.
3. An approved request goes to Radarr (movies), Sonarr (shows), or Lidarr (artists and albums), which downloads it. The download's progress shows on the request.
4. Once the title is in the library, the request turns available and the requester hears of it through **Notifications**.

A type can be requested only while a server is set up for it: movies with a Radarr, shows with a Sonarr, and artists and albums with a Lidarr. A type with no server leaves the request page, its rows, search, filters, and request buttons, and the server refuses a request for it. Its settings, in **Settings > Requests** and in each group's **Requests** section, show only while its server is set up.

### Waiting for a Server

A request is still made while its own server is set up but does not answer. Another server of the type, such as a second 4K Radarr that is offline, holds nothing up. It waits as **Waiting for Radarr**, or the name of its server, on the request page and in the **Requests** tool, and an administrator can approve or reject it meanwhile. Necto asks its server again every two minutes, at each **Refresh request status**, and when an administrator approves it. Once the server answers:

* A title the server already looks after is rejected, with the reason "This is already waiting to download."
* An artist or album Lidarr cannot find is rejected, with Lidarr's reason.
* Any other request goes on. An approved one is sent, one from a group that auto approves its type is approved and sent, and the rest wait for approval.

A waiting request whose type has no server left in **Settings** is rejected, with the reason "No Radarr is set up to take this request.", or its server type's name.

## The Request Page

The request page is at `https://jellyfin.example.com/requests/`. It looks and works like the installed web client, with the same header, library buttons, user menu, cards, and details pages. The header, drawer, and user menu are the same ones the other Necto user pages show, and the page loads the web client's own stylesheets. It uses the viewer's Jellyfin session from the same browser. A viewer who is not signed in gets the same sign in as every Necto user page, drawn as the web client's sign in page, with their user and password or **Quick Connect**. With **Remember me** on, the web client at `/web/` is signed in too.

| Request page | Request page on a phone |
| :---: | :---: |
| ![Request page](screenshots/Requests%20Page.png) | ![Request page on a phone](screenshots/Requests%20Page%20Phone.png) |

* With nothing typed, it shows rows. **My requests**, then **Requests** with everyone else's for a viewer who may see them, then **Recently Added**, **Recommended for you**, the trending, upcoming, and popular rows from TMDb, and the home rows set in **Settings**. The rows show as last seen in that browser while they are read again. **Recommended for you** is worked out once a day from what the user watched last.
* Search checks the library first, then TMDb, in **Movies**, **Shows**, and **People** rows. With a Lidarr, an **Artists** row and an **Albums** row list the artists and albums Lidarr finds in MusicBrainz, each album with its artist. Search `tmdb:603`, `imdb:tt0133093`, or `tvdb:81189` to find a title by its id.
* A title's page has its genres, studios, and networks as links, **More Like This**, its seasons with their episodes, a trailer, and its collection. An artist's page lists its albums, newest first, each with its own request button and page. A season with no episodes yet is left out. A collection's page has **Request all**.
* A row's page has a **Filter** button that works like a library's, with status, type, genre, and for TMDb lists sort, decade, rating, runtime, language, and streaming service.
* Each card's badge says where the title stands: in the library, pending, waiting for its server, approved or in Radarr, Sonarr, or Lidarr, downloaded, or blocked. On a title's page the same state is a plain icon among its buttons, and its words show on hover.
* Browser notifications live only in the user menu's **Notifications** item, which turns them on in this browser. It signs the browser up through `/Notifications/Push/Subscribe`, so Requests and Issues events reach it.
* Over HTTPS a browser can install the page as an app called **Requests**.

Titles in libraries the viewer cannot see are never marked as in the library, and other people's requests for them are left out.

### Requesting

Open a title and select **Request**. The form asks for the **Profile**, the **Seasons** of a show, its **Specials** while **Allow specials** is on, and an optional **Note**. It says whether the request needs approval, and shows a bar for each limit the request counts against. A request past a limit cannot be sent.

An artist is requested whole: Lidarr adds it with every album its metadata profile keeps, and those released later. An album is requested on its own: Lidarr adds it monitored, and adds its artist when it does not have it, with nothing else of the artist monitored. An album request is kept by its MusicBrainz release group id, so it never blocks its artist or the artist's other albums, and it turns available once the library has that album, matched by that id alone and never by its name and year. An artist or album request keeps Lidarr's genres. Artists and albums share the **Music** permissions on groups, and one **Music quota** counts them together. The blocklist's title list does not hold artists or albums.

While a request waits, its requester can change its seasons, profile, and note, or cancel it. Someone else who wants the same title selects **Join request**, which costs no quota, and hears about it as its requester does, without the requester's note or the reason, and without the requester's name unless they may see requesters. When a requester cancels a request others joined, the first who joined takes it over if it fits their own limits.

## The Requests Tool

**Requests** in the Necto sidebar is the list of every request.

| Requests | Requests on a phone |
| :---: | :---: |
| ![Requests](screenshots/Requests.png) | ![Requests on a phone](screenshots/Requests%20Phone.png) |

![Request details](screenshots/Request%20Detail.png)

* Cards count the requests in each status.
* Each row shows the poster, the title, its requester and when, how many joined it, and its status with any download progress. An album's row names its artist. A request waiting for its server shows **Waiting for Radarr**, or its server's name, in orange, with a line saying it goes on once the server answers.
* With no requests at all, the page says "No requests yet." in place of the list. A search or a filter other than **All** that finds nothing says "No requests match."
* **Search** matches titles, requesters, and notes. The status filter and the requester filter are kept for the next visit.
* Select rows to **Approve**, **Reject**, or **Remove** them together.
* When requests change while the list is open, a notice says so, and **Show latest** loads them.

Select a row to open the request in a sidecar, its status in the header. Under its details and overview, **Requester** shows who asked, with their Jellyfin picture and when, then a timeline of the notes: the requester's note, and who approved or rejected it with the reason. **Also wanted by** lists everyone who joined, oldest first, each with their picture and when they joined, and is hidden while nobody did. Its shelf offers **Approve** to the profile picked in **Goes to**, **Edit**, or **Edit note** for a movie with one profile, **Reject** with an optional reason, **Mark available**, **Retry** for a failed one, and **Remove**. Its details link **Open in library** once the title is in Jellyfin, and **Open in Radarr**, **Open in Sonarr**, or **Open in Lidarr** once it is sent. On a phone the shelf wraps onto a second row.

## Settings

**Settings > Requests** holds every setting of the tool. Who may request, and how much, is set on groups, see [Permissions](#permissions).

![Requests settings](screenshots/settings/Requests.png)

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Enable requests** | Serves the request page at `/requests/`, takes new requests, runs the scheduled tasks, and adds a **Requests** link to the web client's menu. Off hides the page and takes the link out, and keeps every request already made | Off |

While **Enable requests** is off, **Requests** leaves the sidebar, the Dashboard, and the group editor, `/requests/` shows Jellyfin's not found page, which goes back to Jellyfin after a few seconds, and a route that makes, changes, or joins a request answers 404 with "Requests are turned off." The issue page at `/issues/` follows its own switch.

The settings below show while **Enable requests** is on. Each group, from **Rules** to **Imports**, is a part of its own that opens from its heading. A setting for one type shows only while a server for it is set up in **Radarr, Sonarr and Lidarr**, and keeps its value while hidden.

### Rules

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Auto approve when rated** | Approves titles with these age ratings at once. Shows with a Radarr or a Sonarr | None |
| **Remind administrators after (days)** | Sends the "Aging request" event once for a request waiting this long. 0 turns it off | 0 |
| **Reject after (days)** | Rejects requests waiting this long. 0 turns it off | 0 |
| **Auto reject reason** | Tells the requester why such a request was rejected | Not approved in time. Request it again if you still want it. |
| **Whole shows only** | Requests a show whole, so no one picks seasons. Shows with a Sonarr | Off |
| **Allow specials** | Lets a show's specials be requested, each on its own. Shows with a Sonarr | Off |

With **Reject after (days)** set, the "Expiring request" event is sent on each of the last three days.

### Quota Windows

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Movie quota window (days)** | Sets how many days back a group's **Movie quota** counts. Shows with a Radarr | 7 |
| **Show quota window (days)** | Sets how many days back a group's **Show quota** counts. A show counts once, however many of its seasons. Shows with a Sonarr | 7 |
| **Music quota window (days)** | Sets how many days back a group's **Music quota** counts, artists and albums together. Shows with a Lidarr | 7 |

The part shows while any of its windows does.

### Blocklist

Blocked titles cannot be requested, except by administrators.

* **Blocked genres**, **Blocked age ratings**, and **Blocked words in titles** block every title that matches.
* **Blocked TMDb keywords**, **Blocked languages**, and **Blocked collections** come from TMDb, so while any is set a request is refused when TMDb cannot be asked.
* **Blocked titles** is a table of single titles, blocked from a title's page on the request page, with a search. Select a row to open it in a sidecar, whose **Unblock** takes effect at once.

### Radarr, Sonarr and Lidarr

The servers are a table with a search. Each row names the server, its address, and its profiles, with a badge: **Default** for its type's default, **No profiles**, or the kind of server. **Add server** in the table's toolbar asks for Radarr, Sonarr, or Lidarr, then opens its editor. Select a row to edit it in a sidecar.

| Setting | What it does |
| :--- | :--- |
| **Default server** | Marks the server used for lookups. One per type |
| **Name** | Names the server here, such as 4K Radarr |
| **Address** | Sets how Jellyfin reaches it, such as `http://radarr.example.com:7878` |
| **External URL** | Sets the address of the **Open in Radarr** and **Open in Sonarr** links. Only managers see it |
| **API key** | Holds the key from the server's **Settings > General** |
| **Search on add** | Searches as soon as a request is sent. Off, titles wait for the RSS sync |

**Test and load options** checks the connection and loads the server's quality profiles, root folders, and tags, and for Lidarr its metadata profiles. Radarr and Sonarr are asked through their v3 API, and Lidarr through its v1 API. Each profile has a **Name**, a **Quality profile**, a **Root folder**, **Tags**, and for Radarr **Minimum availability**, for Sonarr **Series type** and **Season folders**, or for Lidarr a **Metadata profile**. A saved key belongs to its address, so changing the address asks for the key again.

A movie Radarr monitors or has the file for cannot be requested, and neither can seasons Sonarr monitors or has in full, an album Lidarr monitors, or an artist Lidarr monitors with every new album. An artist Lidarr added for an album alone can still be requested. Sending it monitors the artist with every new album and every album it lists, then searches for it.

### Discovery

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **TMDb API key** | Sets a TMDb key of your own for everything the request page reads from TMDb. Leave blank to use Jellyfin's | Blank |
| **Hide available titles** | Leaves titles the library has in full out of the rows. **Recently Added** always shows in full | Off |
| **Home rows** | Orders the request page's rows, hides built in ones, and adds rows of your own by genre, keyword, studio, network, or streaming service | The built in rows |

### Imports

| Setting | What it does | Default |
| :--- | :--- | :--- |
| **Scan library after download** | Sets what Jellyfin scans when Radarr, Sonarr, or Lidarr has new files: the title's folder, all libraries, or nothing | Do not scan |
| **Keep finished requests (days)** | Removes rejected and available requests after this long. 0 keeps them | 90 |

Requests a quota still counts are kept until they leave its window.

## Permissions

Each group's **Requests** section sets what its members may do. A user is in one group at most. See [Groups](Groups.md#members).

| Permission | What it does |
| :--- | :--- |
| **Allow requests** | Lets members request. The fields below apply while it is on |
| **Movies**, **Shows**, **Music** | Sets which types members may request. **Music** covers artists and albums |
| **Unreleased titles** | Lets members request titles that are not out yet |
| **Auto approve movies**, **Auto approve shows**, **Auto approve music** | Approves members' requests of that type at once |
| **Open requests at once** | Sets the most requests a member may have open. 0 is no limit |
| **Movie quota**, **Show quota**, **Music quota** | Sets how many a member may request in the window set in **Settings**. **Music quota** counts artists and albums together. 0 is no limit |
| **Seasons per show** | Sets the most seasons of one show a member may request. 0 is no limit |
| **Movie profiles**, **Show profiles**, **Music profiles** | Sets the profiles members pick from. None ticked is every profile |
| **See all requests** | Lets members open anyone's request, without notes or rejection reasons |
| **See requesters** | Shows who made other people's requests |
| **Manage requests** | Lets members approve, reject, edit, and remove anyone's requests, on the request page and through the API |

A permission for one type shows only while a server for it is set up: movies with a Radarr, shows with a Sonarr, and music with a Lidarr. A hidden one keeps its value, and the server never applies it while the type has no server.

Administrators may do everything, with no limit. A member of a group with **Manage requests** acts as an administrator within Requests, so their own requests skip approval and limits, and they see every library item a request names.

## Notifications

Requests sends these events through **Notifications**, which picks the channels and who receives each.

* The requester and everyone who joined receive a request's own events when their groups give them the event. **Everyone** gives **Request approved**, **Request rejected**, **Request available**, and **Issue resolved** on a fresh install.
* A requester who approved their own request is not told so. Those who joined still are.
* The administrators' channels get each event without the requester and without the administrator who approved or rejected it, since both already know.
* When Radarr or Sonarr refuses a request, administrators and the channels read its error, and the requester reads that it is tried again.
* The reminders, `requests.aging` and `requests.expiring`, go to the administrators' channels and to the groups that pick them, never to the requester. An aging reminder shows on each person's most recent Jellyfin app only. An expiring one goes only to apps online at the time, since the next day's replaces it.

| Event | When |
| :--- | :--- |
| `requests.created` | Someone requests a title and it waits for approval |
| `requests.approved` | A request is approved |
| `requests.declined` | A request is rejected |
| `requests.available` | A requested title reaches the library |
| `requests.failed` | Radarr or Sonarr refuses a request, which is tried again |
| `requests.aging` | A request waits longer than **Remind administrators after (days)**. Sent once |
| `requests.expiring` | A waiting request is rejected within three days. Sent once a day |

A notification opens the title in the library once it is there, and the title on the request page before then. A browser notification shows the title over a short line, such as "Requested by Jane." or "In the library." It shows the poster when **Settings > Notifications > Server address** is set, and a newer update about one request replaces the older one on a device. A Jellyfin message held for someone away is dropped when the request is removed.

A webhook gets the request's id, status, type, and its TMDb, TVDB, IMDb, and library item ids. Each Discord or webhook channel sets what else its posts carry. See [Notifications](Notifications.md#what-posts-carry).

## Scheduled Tasks

| Task | Default | What it does |
| :--- | :--- | :--- |
| **Verify requests in the library** | At startup and daily | Marks requests available once their titles are in the library |
| **Refresh request status** | Hourly | Goes on with requests waiting for a server that answers again, reads download progress, retries refused requests, sends reminders, and rejects requests past **Reject after (days)** |
| **Refresh request discovery** | Daily | Reads the request page's rows from TMDb again, works out **Recommended for you** for each user who used Jellyfin in the last 30 days, and reads which titles Radarr and Sonarr have |
| **Clean up requests** | Daily | Removes finished requests past **Keep finished requests (days)**, and TMDb images no request uses |

Requests also turn available as soon as their titles are scanned in.

## Troubleshooting

**Troubleshooting > Requests** runs each scheduled task now. **Verify requests in the library** and then **Refresh request status** check every open request against the library, Radarr, Sonarr, and Lidarr at once.

![Requests troubleshooting](screenshots/troubleshooting/Requests.png)

| Reason | What to do |
| :--- | :--- |
| A request stays **Failed** | Open the server in **Settings > Requests**, then select **Test and load options** |
| A request says **Waiting for Radarr** | Radarr did not answer when it was made. Check that Radarr is running, and the request goes on within minutes of Radarr answering |
| An approved request never reaches Radarr | Check the server's **Address** and **API key**, and that one server of the type is the **Default server** |
| A title is in the library but the request is not available | Run **Verify requests in the library**, or select **Mark available** on the request |
| The request page's rows are empty | Check that TMDb can be reached, then run **Refresh request discovery** |
| A user cannot request | Check that one of their groups has **Allow requests** and the type they want |
| The request page looks off after a Jellyfin update | The server log names the classes the web client does not style |

## Security

* Requests and issues are stored in SQLite in the server's data folder.
* Radarr, Sonarr, and TMDb keys are encrypted at rest. A page never receives a saved key, and its field reads **Saved, leave blank to keep**.
* Requesters never see Radarr's or Sonarr's names, addresses, or errors, other people's notes, or the **External URL**.
* The request page is served with a strict content security policy, and every call it makes uses the viewer's Jellyfin sign in.
