# Apps

**Apps** builds phone apps for your Jellyfin server from screens and blocks, beside a live preview. Each app has its own address, where a phone can add it to its home screen.

## What It Does

* Serves each app at `/app/{address}/`, for the groups that give it.
* Shows items from your libraries in grids and rows, narrowed by type, genre, year, rating, and more.
* Plays films, episodes, music, and audiobooks inside the app, opens PDF and EPUB books and CBZ, CBR, CB7, and CBT comics, and downloads all of them to the phone.
* Draws each app in a style of its own, from its colors and fonts to its corners and tab bar.
* Shows and controls other services on your network, such as a downloader, with lists, forms, and buttons.
* Shows what plays on the server, its drives, its tasks, and its activity to administrators.

An app holds no custom HTML, CSS, or scripts. It is made only of what the builder offers.

| Apps | Apps on a phone | An app |
| :---: | :---: | :---: |
| ![Apps](screenshots/Apps.png) | ![Apps on a phone](screenshots/Apps%20Phone.png) | ![An app on a phone](screenshots/App%20Phone.png) |

## Build an App

1. Turn on **Enable apps** in **Settings > Apps**.
2. Open **Apps** and select **New**. Name the app, and under **Start with** pick **Audiobooks**, **Books**, **Movies and shows**, **Music**, **Server status**, **Shared list**, or **Blank screen**.
3. Set its **Address**, **Color**, and **Symbol**. It takes the [style](#style) in **Settings > Apps**, unless you give it its own.
4. Add screens. Each one is a tab in the app, and an app holds up to 5.
5. Add blocks to each screen, and drag them into order. A screen holds up to 30.
6. Check the **Live preview** in both screen sizes, **Narrow** for a phone and **Wide** for a tablet or computer.
7. Select **Save**, then give the app to groups in **Groups > Apps**.
8. Open the **Install address** on a phone, or scan its QR code, and add the app to the home screen.

A phone that installed an app has to install it again after its address changes.

## Icon

An app's icon is one of three:

* **Jellyfin** is Jellyfin's icon with a circle in the app's color, and the symbol inside it.
* **Symbol** is the symbol alone on the app's color. It has round corners in a browser's tab, and a phone cuts it to its own shape.
* An image of your own takes the whole icon.

The symbol is white, or black on a color too light for white, such as yellow. It is any Material icon. An app saved without an icon shows Jellyfin's. Search for it by name, such as `rocket_launch`. Each screen's tab has a symbol of its own.

## Style

**Settings > Apps** sets the style every app shares, beside a live preview. For one that looks different, turn on **Give this app its own style** in the builder's **App** section. It has the same settings, and starts from what the app already looks like.

**Start from** sets every style setting at once, to **Jellyfin classic**, **Midnight**, **Daylight**, **Cinema**, **Bubble**, **Paper**, or **Terminal**. Change any setting after that, and it reads **Custom**. The live preview follows each change.

| Part | Settings |
| :--- | :--- |
| **Colors** | **Theme**, which is **Dark**, **Black**, **Light**, **Same as the device**, or **Custom** with a **Background color** of your own, and **App color at the top**, which fades the app's color into each screen |
| **Text and fonts** | **Font**, **Heading font**, **Heading weight**, and **Text and control size** from 80% to 140% |
| **Corners** | **Image rounding**, **Button and field rounding**, and **Menu rounding**, which also rounds a floating tab bar |
| **Cards** | **Card size** from 70% to 160%, **Grid images across on narrow screens** from 2 to 6, **Space between cards**, **Outline**, **Shadow**, **Title position** under or over the image, **Title alignment**, and **Show a second line**, such as the year or the author |
| **Indicators** | **Progress indicator** as a bar along the edge, an outlined **Floating bar** inside the image, a ring, or a percentage, **Bar thickness**, **Watched indicator** as a check mark, a dot, or a faded image, **Show unwatched counts**, **Indicator corner**, **Indicator size**, and a color of their own |
| **Item page** | **Layout**, which is **Simple**, with a small image and the title, **Cinematic**, with the artwork across the top fading into the page, **Cinematic with poster**, with the poster over that artwork, or **Cinematic colors**, with the poster over its own colors, and **Button rows**, which keeps the buttons on **One row** or puts **Play on its own row**. **Auto** uses one row where the buttons fit, and two for the cinematic layouts on a phone. **Show the cast** and **Show similar items** add a row each under a film, a show, or an album, and an audiobook shows more by its author. **Resume** fills as far as you are, unless the progress indicator is **None** |
| **Tab bar** | **Bar style**, which is **Solid**, **Glass**, or **Floating**, its **Position on wide screens**, whether tabs show icons, names, or both, and how the **Open tab** stands out |
| **Player** | **Player background**, which is plain, the app's color, or the cover out of focus |

![Apps settings](screenshots/settings/Apps.png)

**Position on wide screens** moves the tab bar on a tablet, a computer, or a phone wide enough when held sideways. A narrow screen always has it at the bottom.

| Position | Tab bar |
| :--- | :--- |
| **Slim sidebar** | Along the left edge, with each name under its icon |
| **Full sidebar** | Along the left edge, with each name beside its icon. It shows names even when tabs show only icons |
| **Top** | Across the top, with each name beside its icon |
| **Bottom** | Across the bottom, as on a phone |
| **Menu** | In a panel that opens from a button beside the title, so the screen takes the whole width. The button stays in reach while you scroll. It shows names even when tabs show only icons |

Text and panels follow the background, so they stay readable on any color. An app uses fonts the device already has, so one font can look a little different from phone to phone. The sign-in screen keeps Jellyfin's dark theme with the app's color, name, and icon.

## Buttons

**Play**, **Start over**, **Shuffle**, **Download**, **Favorite**, **Played**, **Details**, **Another**, **Add to queue**, and **Open in Jellyfin** have three settings each. A button looks the same wherever it is, on an item's page, in a **Featured** banner, or in another block. An audiobook has the same buttons as a film, and marking one as played marks each of its files in Jellyfin.

| Setting | Choices |
| :--- | :--- |
| **Narrow** | **Both** the icon and the text, the **Icon**, or the **Text**, on a phone |
| **Wide** | The same choices, on a tablet, a computer, or a phone wide enough when held sideways |
| **Style** | **Primary** on the app's color, **Secondary** on gray, **Plain**, or **Destructive** |

A **Destructive** button is red, and asks before it does anything. Deleting a download always asks, whatever its style.

## Player

**Artwork** is the shape of a cover while it plays. **Auto** keeps each cover whole, whether it is a portrait, a square, or a wide picture. The others cut it to fit.

**Rewind after a pause** goes back a few seconds in a book, up to 30 after a day. **Intros and recaps** shows a button to skip one, skips it by itself, or plays it. **Next episode** shows a card that counts down 10 seconds, starts right away, or stops. **Hidden player controls** leaves out the ones you pick.

## Blocks

A block with nothing to show is left out of its screen, heading included. The preview keeps it, and says that the app hides it. The screen says it is empty only when none of its blocks have anything.

| Block | Shows |
| :--- | :--- |
| **Featured banner** | One item at a time over its artwork, with **Play** |
| **Poster grid** | Items that match its filters, in a grid |
| **Poster row** | Items that match its filters, in one row that scrolls sideways |
| **Compact list** | Items that match its filters, one to a line, with how far the viewer is |
| **Jump back in** | One large card with what the viewer started last, ready to continue |
| **Surprise me** | One random item that matches its filters, with a button for another |
| **Your progress** | How many items the viewer finished, started, and has not started |
| **Upcoming episodes** | The episodes that air next, with their days |
| **Continue watching** | What the viewer started to watch, listen to, or read, or the next episodes of their shows |
| **Search box** | A search with its results under it |
| **Browse tiles** | A tile for each genre, library, collection, or author, which opens everything in it |
| **Requests** | A search for something to request, and what the viewer requested |
| **Heading and text** | A heading, a paragraph, or both |
| **Links** | Links to other websites |
| **Downloads** | What the viewer downloaded on their device |
| **Bookmarks** | The places the viewer marked in their audiobooks |
| **Clock and countdown** | The time and the day, or the days left until a date |
| **Who is watching** | What plays now and on which device, with pause, stop, and messages for administrators |
| **Server status** | The server's version, the size of its libraries, and the free space on its drives |
| **Scheduled tasks** | Jellyfin's tasks, with a way to start and stop them |
| **Server activity** | The latest entries of the activity log |
| **Live list** | The rows a [service](#services) answers with, as lines, cards, or a table |
| **Form** | Fields that send something to a service |
| **Status lights** | A light for each service, green while it answers |
| **Values** | Single numbers from a service, each on its own tile |
| **Chart** | Bars, a ring, or a line drawn from the rows of a service |
| **Row of buttons** | Buttons that run something, open a screen, or open a website |
| **Component** | One of the app's own [components](#components) |

A banner shows its **Picked items** in their order, or what its filters match when none are picked. **Change by itself** moves it on every 8 seconds until someone touches it. After the last item comes the first, and a swipe goes round the same way. It stays still for a viewer who asked their device for less motion. On a phone, a banner without a heading that comes first on a screen runs up behind the title.

A block that says what it shows, such as **Continue watching**, starts with that as its **Heading**. Change it to words of your own, or clear it to show none.

A Requests block uses the [Requests](Requests.md) tool and its rules, and hides from a viewer who may not request.

A grid, a row, or a list filters by item type, library, genre, tag, year, rating, and favorites, and sorts by name, date added, release date, rating, date played, play count, runtime, or at random.

**Watched** in every block that filters your libraries shows **All**, **Watched**, **Unwatched**, or **Resumable**, which is what the viewer started and has not finished. A Featured banner set to **Resumable** offers what they are in the middle of.

**Shape** draws a block's images as posters, squares, or wide pictures. **Auto** takes the shape that suits its items. Audiobooks show as portraits when most of their covers are, and a cover of another shape shows whole. A cover padded with black bars is zoomed until it fills its frame.

An item without an image shows its title on a fade of its main color with white, gray, and black around it, which also fills the room around a cover of another shape. The colors come from the item's own artwork, else from a colorful poster no other item has borrowed from, else from its name, and stay the same on that device.

**Width** puts a block beside others on a wide screen, at a half or a third of it. A phone shows every block at full width. **Shows to** keeps a block or a button for administrators. **Server status**, **Scheduled tasks**, and **Server activity** are always for administrators alone.

## Services

A service is something else on your network that the app shows or controls. Its address and login stay on the server, so an app never sends them to a phone.

1. Select **Add service** and pick **New service**, **Shared list**, or **From a file**.
2. Enter its address and login.
3. Add its calls, and test each one. Add a **Live list**, a **Form**, or another block for services, and pick the call it uses.

**Edit as text** shows the whole service as JSON, to write or paste by hand. A body is plain JSON there, and `{name}` puts in what the viewer entered.

```json
{
  "Name": "Printer",
  "Login": "None",
  "Calls": [
    { "Name": "Jobs", "Method": "Get", "Path": "jobs", "ItemsAt": "data" },
    { "Name": "Print", "Method": "Post", "Path": "jobs", "Body": { "file": "{link}" } }
  ]
}
```

**From a file** takes the services out of any exported app, and puts the blocks that show them on the open screen. These files are ready to use, and need only an address and a login.

| File | Address to start from |
| :--- | :--- |
| [Transmission](services/transmission.json) | `http://localhost:9091/transmission/rpc` |
| [Sonarr](services/sonarr.json) | `http://localhost:8989` |
| [Radarr](services/radarr.json) | `http://localhost:7878` |
| [Seerr](services/seerr.json) | `http://localhost:5055` |

### Calls

A call is one thing the app can ask of a service. A new service of your own needs one for each list, button, or form.

| Setting | What it does |
| :--- | :--- |
| **Method**, **Path**, and **Body** | What is sent. The body is JSON, or a form such as `name={name}` |
| **Where the list is** | The path to the rows inside the answer, such as `data.items` |
| **Worked when** | What must hold in the answer for the call to count as a success |
| **Where the error is** | The path to the service's own reason, which the viewer then reads |
| **Run for each** | Runs the call once for each entry, such as each line of `{links\|lines}` |

**Test** runs the call and lists the fields of its answer. A call that changes something asks first.

### Fields in Braces

A text can hold fields of the answer in braces, such as `{name}` or `{movie.title}`. **Read the fields** lists them, and selecting one writes it into the text box used last. **Fill in from an answer** picks a title, a line, a progress bar, and a symbol by itself.

`{title ?? name}` takes the first that is there. A filter after a bar changes a value.

| Filter | Result |
| :--- | :--- |
| `percent`, `bytes`, `rate`, `duration`, `round` | A number as people write it, such as `3.4 MB/s` |
| `date`, `time`, `ago` | A day, a time, or how long ago it was |
| `map:4='Downloading':6='Done':'Waiting'` | A name for each value, and the last one for every other |
| `some` | Nothing for a zero, so a line leaves it out |
| `lower`, `upper`, `trim`, `replace:a:b` | The text, changed |
| `split:',':0`, `split:','`, `lines`, `join:', '` | One part of a text, a list, or a list as text |
| `first`, `count`, `number`, `text` | The first entry, how many there are, or the value as a number or a text |
| `param:dn` | A value inside an address, such as the name in a magnet link |
| `file`, `guess:title`, `guess:author`, `guess:year` | The name of a file without its folder, or what that name says |
| `ending:'.mp3':'.m4b'`, `folders`, `names` | The entries of a list that end this way, the folders they are in, or their names without a folder and an ending |

A condition is a field alone, `!{field}`, or a comparison such as `{status} = 6`. Join two with ` and `.

### Forms

A button or a **Form** block can ask for text, a number, a date, a choice, a switch, or a picture first. A picture is picked, dropped, or pasted, and made small enough to send.

* **Starts as** fills a field in from the row, such as `{name|guess:title}`.
* **Ask when** shows a field only when it is needed, such as `{type} = book`. A field that is not shown is never required and sends nothing.
* **Read the choices from** takes the options of a choice from a call, such as the quality profiles of Radarr.
* **Put under more options** folds a field away.
* **List** shows what a call answers with, such as the files of a download. The fields around it can read its lines.
* **Note** shows words when they apply. Asked when `{files|ending:'.epub'|count} > 1`, it can warn about more than one book.

A list of links reports on each one, and keeps only those that failed for another try.

### Search a Service

Turn on **The service does the searching** in a **Live list**, and write `{search}` in its call. The list then stays empty until the viewer types.

### Records

A call can keep a record of what each person did, so everyone sees only their own rows and administrators see all of them with their owners.

| Setting | What it does |
| :--- | :--- |
| **Run, then save a record** | Remembers who ran it, such as who added a download |
| **Show only rows with a record** | Leaves out the rows of other people. A record whose row is gone shows as `{gone}` |
| **Run only for the owner** | Refuses everyone else, apart from administrators |
| **Run, then remove the record** | The same, and forgets it after |
| **List the records** | Shows the records alone, for a list that needs no service |

Match the record by the same field the call sends. An app has its own records, or shares a list by its name with every other app.

### Coming from Custom Pages

Necto 12.4.4 and earlier could serve custom pages at `/pages`. An app takes their place.

* **Records** are kept. Name the list after the page's store and turn on **Share with other apps**, and the app shows them.
* **Pages**, with their code, images, and routes, are copied once to `necto/pages/pages.xml` in Jellyfin's data folder. Copy an address from it into a service, and enter the login again.

## Components

A component is a block you make yourself from pieces. Pick **New component** in the menu that adds a block, and name it. The menu then lists it for every screen of the app, with what it is made of and what it does, and offers the components of your other apps to copy.

| Piece | Shows |
| :--- | :--- |
| **Heading** and **Text** | Your own words, in three sizes |
| **Icon** | Any Material icon |
| **Artwork** | The image of an item in your libraries, which opens it |
| **Button** | A button that opens a screen, an item, or a website |
| **Greeting** | Good morning, afternoon, or evening, with the viewer's name |
| **Count** | How many items match its filters, with your own words under the number |
| **Items** | A poster row, a poster grid, a compact list, or Continue watching, with the same filters as a block |
| **Line** | A line between two pieces |

**Layout** stacks the pieces or puts them side by side. **Background style** puts them on the page, a panel, the app's color, or an item's artwork. An edit shows everywhere the app uses the component, and **Delete component** removes it from every screen. A component that no screen shows stays in the menu that adds a block, with a button beside it that deletes it.

A button needs a screen, an item, or a website to open. The app leaves out a button that opens nothing, and the builder marks it with **Opens nothing**. Removing a screen does this to the buttons that opened it.

The app hides a component while none of its pieces has anything to show. The preview shows an empty block and says that the app hides it. People get only the components on the screens they see, so one in a block for administrators never reaches anyone else.

## Who May Open an App

A group gives apps in **Groups > Apps**. **Permissive** opens every app, apps added later too, and **Restrictive** opens only the apps picked under it. A user in no group takes **Everyone**, which gives no app until you choose one. Administrators open every app.

An app reads everything as the person signed in, so nobody sees an item they cannot already open in Jellyfin. The app's name, icon, and color are public, since a phone reads them before anyone signs in. Its screens and its style are not.

## In the App

On a phone, and in an installed app, the app's icon covers the page for a moment while the app opens or comes back.

### Sign In

An app shows its own icon, name, and color over the user and password, and offers Quick Connect while the server has it on. The picture at the top of each screen opens a menu with the settings and **Sign out**. Jellyfin lists the sign-in by the app's name and Necto's version, such as **Audiobooks on iPhone**. An installed app has its own sign-in, which every app on an Android phone shares. An iPhone keeps each one apart.

### Full Lists

The heading of a row, or a browse tile, opens everything in it. A viewer can sort the list, narrow it by watched, favorites, and genre, and jump to a letter when a long list is sorted by name. A list of books or audiobooks can also be sorted and narrowed by author, a list of albums by artist, and a list of songs by artist and album. What the block already narrows stays so.

A description keeps the headings, lists, and links it was written with, in HTML or in markdown. Pictures and scripts in it are left out.

A name in the cast opens a page with their picture, their life, and what they appear in on this server.

### Playing

The bar over the tabs shows what plays, and opens the player. **Stop** in either one ends it and keeps your place. Closing the app ends it too, and when a phone closes the app without a word, the server ends it within two minutes.

* **Music** plays an album or a playlist in order or shuffled, and goes on while the phone is locked.
* **Audiobooks** show their chapters, whether a book is one file or many. MP3, MP4, and other files with the same album in one folder are one book. An **M4B** is a whole book, unless its name has a part number, such as **Part 1**. Two editions in one folder are two books, and one with a mark in its file name, such as **[Full Cast]**, shows it after the title. Under the chapter's slider, a bar shows the whole book with one piece for each chapter. The player's list stays open as you pick from it, until you close it. A book keeps its place and speed on the server, skips 30 seconds ahead or 15 back, and has a sleep timer. A viewer marks a place with **Bookmarks** and a note of their own. A viewer picks other skip lengths in the app's **Settings**.
* **Films and episodes** continue where they were left, with their sound tracks, subtitles, speed, and quality to pick from. A timeline shows the chapters, and a small picture of the place under the finger when Jellyfin made them. A double tap on a side skips, and holding plays at twice the speed. Jellyfin converts what the phone cannot play.

With a mouse, both players show a volume slider and a mute button. With a keyboard, press **?** in either player to see its shortcuts, or open **Keyboard shortcuts** from its menu.

### Reading

A book is downloaded when you open it, shows in **Downloads**, and is read from the device. It opens at the latest place the server has, or at the one kept on the device when the server is out of reach. An account that may not download reads from the server instead.

The reader opens **PDF**, **EPUB**, **CBZ**, **CBR**, **CB7**, and **CBT** files, told apart by what is in the file and not by its name.

| | |
| :--- | :--- |
| ![A book in an app](screenshots/App%20Reader%20Phone.png) | ![The reading options](screenshots/App%20Reader%20Options.png) |

* Swipe, or tap a margin, to turn the page. A tap anywhere else shows or hides the bars, and **Tap to turn** makes the margins wider. A wide screen has an arrow on each side.
* One push of a mouse wheel or a trackpad turns one page. The arrow keys and the space bar turn pages too, and **?** shows every shortcut.
* The **Scroll** layout of a book of text runs through the whole book, from one chapter into the next.
* The button for full screen hides the browser around the book. An iPhone has no such button, so add the app to its home screen instead.
* Pinch or double tap to enlarge a page of a PDF or a comic. In a book of text, a pinch changes the text size.
* The slider under the page moves through the book, with a small picture of the page in a PDF or a comic, and **Contents** lists its chapters. A link or a chapter leaves a button that leads back.
* **Reading options** sets the background, text size, font, line spacing, and margins of a book of text, and the layout, page size, page turn, brightness, and colors of a book with pages. They hold for every book on the device.
* For a comic, they also cut the borders off its pages, split wide pages in two, and shift which pages stand side by side.
* The end of a book offers the next one in its series.
* A comic marked as manga, and a PDF or a book of text marked the same way, read from right to left. **Direction** changes it for one book.
* Pictures, tables, and code in a book of text are made to fit the screen. On a dark background, a black drawing without a background of its own is shown in light colors.
* A page that is damaged says so, and the pages around it still open.
* A PDF with a password asks for it. A book with a store's copy protection does not open.
* MOBI and AZW3 files do not open. Convert them to EPUB.

The place is kept in Jellyfin, so the book goes on in another client.

| Format | In Necto | In Jellyfin's web client |
| :--- | :--- | :--- |
| **PDF** | The same page | The same page |
| **CBZ, CBR, CB7, CBT** | The same page | The same picture. Its page number can differ, since that client sorts files by their plain names |
| **EPUB** | The same page on the same device, and within about a page on another | Within about a page, since that client keeps a rounded share of the book |

### Downloads

A viewer can download a film, an episode, a season, an album, a playlist, or a book while their account may download. A book to read is always the original file. Anything else is the original when the device can play it, and otherwise a copy that Jellyfin converts. It opens without the server, and so does the app. The place in it reaches the server every few seconds while the server is in reach, and a place kept offline is sent once it is back. A downloaded film or book opens at the latest place without the server too, including one from another device that the app has seen since.

* Downloads need the server on HTTPS to open offline.
* Keep the app open until a download finishes. A stopped one can be resumed.
* A converted copy takes longer to start, and the app says so.
* Deleting a download, or signing out, asks first. Signing out deletes the downloads from the device.

## Powered By

The reader and the players in an app are built with these open source projects.

| Project | Used for | License |
| :--- | :--- | :--- |
| [foliate-js](https://github.com/johnfactotum/foliate-js), in [Readest's version](https://github.com/readest/foliate-js) | EPUB books | MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) | PDF books | Apache 2.0 |
| [zip.js](https://github.com/gildas-lormeau/zip.js) | EPUB and CBZ files | BSD 3-Clause |
| [libarchive](https://github.com/libarchive/libarchive), through [libarchive.js](https://github.com/nika-begiashvili/libarchivejs) | CBR, CB7, and CBT files | BSD 2-Clause and MIT |
| [Jellyfin TypeScript SDK](https://github.com/jellyfin/jellyfin-sdk-typescript) | Playback, places, and everything else read from Jellyfin | MPL 2.0 |
| [axios](https://github.com/axios/axios) | The SDK's requests | MIT |

Music, audiobooks, and films play in the browser's own player.

## Share an App

**Export** saves the open app as a file, and **Import** adds an app from one. The file holds the app's name, icon, style, screens, blocks, components, and services. It holds no groups, no items you picked, and no address or login of a service, and a library is matched by its name on the other server. Only what the builder offers is read from a file.

**Duplicate** starts a new app from the open one, without the logins of its services.

## While Apps Is Off

Every `/app` address shows the not found page. The apps stay as they are, and open again once **Enable apps** is on.
