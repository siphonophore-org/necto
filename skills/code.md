# Code

How to write, comment, and test code in this plugin. It covers C#, JavaScript, HTML, CSS, shell, and YAML.

## Layout

Folders inside `Jellyfin.Plugin.Necto/` set the namespace, so a file in `Api/` is in `Jellyfin.Plugin.Necto.Api`.

| Path | Holds |
| :--- | :--- |
| `Plugin.cs` | The plugin class, its tool keys, and its pages. |
| `PluginServiceRegistrator.cs` | DI registration. |
| `Api/` | Controllers. `NectoController` answers at `/Necto` for the page's own strings. |
| `Configuration/` | `PluginConfiguration` and the C# classes it is made of. |
| `Web/` | The Necto page and its tools, as HTML, JS, and CSS, embedded by a wildcard. |
| `Localization/` | The plugin's own strings and its casing list. See [translations.md](translations.md). |

Each tool takes a folder of its own name under `Api/`, `Configuration/`, and any other folder it needs, such as `Api/Proxy/`.

At the repository root, `docs/` holds the documentation site and `skills/` the guides.

## Stolon First

[Siphonophore.Stolon](https://github.com/siphonophore-org/stolon) holds everything two plugins could share. Its README lists every component and helper. Read it before you write anything new.

### Use What Stolon Has

* Use the Stolon type or component when one fits. Never write a local version, a wrapper that renames it, or a CSS override of a `stolon-` class.
* When Stolon almost fits, change Stolon. Never patch around it locally.
* Delete a local copy as soon as Stolon offers the same thing. Do it in the commit that moves to that Stolon version.
* Never shadow a Stolon name. A local `FormatUtilities` beside Stolon's `FormatUtilities` is ambiguous.
* Read Stolon from the package this plugin builds against. The C# source is in `~/.nuget/packages/siphonophore.stolon/<version>/src/`, and the JS typings are in `assets/stolon.d.ts` beside it.
* Treat the local Stolon checkout as read only. Stolon has its own owner and its own release, so report a gap and wait for the version that closes it.
* When Stolon differs from the local code it replaces, keep the local behavior in a small step around the Stolon call, and cover it with a test.

| Need | Use from Stolon |
| :--- | :--- |
| Plugin class and config lock | `PluginBase<TPlugin, TConfiguration>` |
| Scheduled task | `PluginScheduledTask` |
| Outbound HTTP | `StolonHttp` and `HttpResult` |
| HTTP handlers | `StolonRetryHandler` with `StolonRetryOptions`, and `RedirectRefusingHandler` |
| Addresses another server or a user supplied | `SsrfGuard`, with `requireHttpsForPublic: true` |
| Retry and backoff | `RetryPolicy`, `BackoffPolicy`, `CircuitBreaker` |
| Parallel work | `ConcurrentTaskRunner` |
| Secrets | `SecretProtector`, `AddPluginSecretProtector` |
| Comparing a presented secret | `SecretCompare.FixedTimeEquals` |
| Writing a file whole or not at all | `AtomicFile`, with `ownerOnly: true` for a key or secret |
| Paths inside a folder | `PathContainment` |
| Streams | `StreamUtilities.CopyWithIdleTimeoutAsync` and `CopyThrottledAsync`, `SpeedBucket`, `ThrottledReadStream`, `CappedReadStream`, `ProgressReportingStream`, `StreamLimits` |
| Hashes and sizes | `HashUtilities`, `ByteSize` |
| The clock | `TimeProvider`, and `UtcTime` for stored times |
| Activity log | `ActivityLogger`, `ActivitySummary`, `ActivityText` |
| Paged lists | `PagedResult<T>`, `PagedQuery` |
| SQLite versioning | `DatabaseSchema` |
| Opening SQLite, and setting a damaged file aside | `SqliteConnections` |
| JSON state file | `JsonFileStore<T>`, with `TryLoad` where unreadable must not read as empty |
| A loop in a hosted service | `StolonWorker` |
| Running a command | `ProcessRunner` |
| A cache with a size and an age | `ExpiringMap` |
| So many tries in a time | `SlidingWindowLimiter` |
| One read shared by everyone asking for it | `SingleFlight` |
| What kind of address an IP is, and its network | `IpAddresses` |
| Formatting and names | `FormatUtilities`, `ItemTitles`, `RateUtilities`, `FileNameSanitizer` |
| Tool app and sidebar | `createToolApp`, through `createNectoApp` in `necto_shared.js` |
| Config page lifecycle | `createConfigPage`, through `createNectoPage` in `necto_shared.js` |
| Page helpers | `createShared`, through `createNectoShared` in `necto_shared.js` |
| Empty regions | `stolon-empty-section` and `shared.emptySection` |
| Tables | `createPaginatedTable` |
| Lists and row editors | `createCheckboxList`, `createRepeater`, `createSortableCardList` |
| Charts | `createPieChart`, `createUsageMeter`, `createBarChart` |
| Dialogs and sidecars | `openSidecar` and `bindSidecar` for item details and inputs, `confirmDialog` and `openDialog` for confirmations, `createDialogItem` for a poster and name context |

### Move Code Into Stolon

Code belongs in Stolon when another plugin could use it unchanged. A helper with no Necto types in its signature is a candidate.

1. Add it to `../stolon/src/`, one file per component, following Stolon's [code guide](https://github.com/siphonophore-org/stolon/blob/main/skills/code.md).
2. Add tests in `Siphonophore.Stolon.Tests/`, and JS tests in `Siphonophore.Stolon.Tests/js/`.
3. Document it in Stolon's docs site inventory.
4. Pack it locally with `scripts/pack.sh` and build this plugin against it with `-p:RestoreAdditionalProjectSources=<base>/nupkg`.
5. Commit and push to Stolon, then run Stolon's **Release** workflow.
6. Raise the `Siphonophore.Stolon` version in this plugin's csproj, delete the local copy, and add a `developer` changelog line naming the Stolon version.

Never commit this plugin against an unreleased Stolon package.

## Comments

### The Rules

* Every class, method, function, and component gets a header comment.
* The header is the name, then a summary of one or two sentences, leaning to one.
* List inputs and outputs when there are any. One line each, as `name [type]: What or why`.
* Write no inline comments, with one exception. A branch whose reason is not obvious gets one short line above it.
* A branch comment says why, not what. Keep it under 15 words.
* Never comment what the code already says. `// Check if values differ` is noise.
* Never leave commented out code, TODO, FIXME, or HACK. Open an issue instead.
* Never describe history. "Used to", "now", and "was changed to" belong in commit messages.
* Use no em dashes or semicolons in comments.

```text
<Name>
<What it does, in one sentence.>

Inputs
name [type]: What it is or why it is needed.

Output
[type]: What comes back.
```

Leave out **Inputs** when there are none, and **Output** when nothing comes back.

### C#

C# uses XML docs so the compiler and IntelliSense read them. The member name is the title. The type comes from the signature, so a `param` gives only the what or why.

```csharp
/// <summary>
/// Works out how many WireGuard peers a user may have.
/// </summary>
/// <param name="groups">The groups the user is in.</param>
/// <returns>The largest count any of the groups gives, or 0 when none allows peers.</returns>
public static int PeerLimit(IReadOnlyList<Group> groups)
{
    ArgumentNullException.ThrowIfNull(groups);

    // A count takes the largest any group gives, so one generous group is enough.
    return groups.Where(g => g.MayHavePeers).Select(g => g.PeerCount).DefaultIfEmpty(0).Max();
}
```

* Every type and every member that is not private gets `<summary>`, every `<param>`, and `<returns>` when it returns a value.
* Private members get a `<summary>` when the name does not say enough.
* Use `<inheritdoc/>` on an interface or override member.
* Write `true` and `false` as `<c>true</c>` and `<c>false</c>`.
* A constructor summary is "Initializes a new instance of the <see cref="Name"/> class."
* Skip tautologies. `<param name="item">The item.</param>` says nothing, so write what the item is for.
* Put one type in each file, named after the type. A small enum used by one class may share its file.
* Match the namespace to the folder.

### JavaScript

```js
// createRouteTable
// Builds the Proxy tool's table of routes.
//
// Inputs
// view [HTMLElement]: The page that holds the table.
// shared [object]: The helper bag from createNectoShared.
//
// Output
// [object]: A handle with reload and destroy.
export function createRouteTable(view, shared) {
```

* Comment every top level function, every function assigned to `shared`, and every exported function.
* Do not comment the methods inside a returned handle. List them in the Output line instead.
* Open each file with a header naming the file and saying what it holds in one sentence. Use no `// ====` banners.
* Only `necto_shared.js` imports Stolon, by the relative path `./configurationpage?name=necto_stolon.js`. It exports each Stolon builder a page uses, and every page imports from `necto_shared.js`.

### HTML

```html
<!-- Routes -->
<!-- Lists each host name the proxy answers for. -->
<div class="verticalSection">
```

* One comment line naming each section or dialog where it starts, and an optional second line saying what it is for.
* Use no inline `style` attributes.

### CSS

```css
/* necto-route-host */
/* Host name of a proxy route, in the route table's first column. */
/* Example: <span class="necto-route-host">media.example.com</span> */
.necto-route-host { ... }
```

* Three lines above each component, the name, what it looks like, and one example.
* Prefix every class with `necto-` in kebab case. `stolon-` is reserved for Stolon.
* Use Stolon tokens such as `--stolon-border` and `--stolon-fg` for colors. Never write a hex value for something Stolon already colors.

### Shell and YAML

* A shell script opens with a comment saying what it does and how to run it.
* A YAML file opens with a comment saying what it is for. Comment a step only when its reason is not obvious.

## C# Conventions

* Target `net10.0` with `Nullable` on, `TreatWarningsAsErrors` on, and `AnalysisMode` set to `AllEnabledByDefault`.
* Keep `jellyfin.ruleset` identical across plugins. Raise a rule change in every plugin at once.
* Suppress a rule only at the narrowest scope, with a reason. `#pragma warning disable CA2100 // SQL is internal and parameterized.`
* Use file scoped namespaces, `sealed` classes, and records for data.
* Name private fields `_camelCase`.
* End every async method name in `Async`, pass the `CancellationToken` through, and use `ConfigureAwait(false)` on every await.
* Guard public arguments with `ArgumentNullException.ThrowIfNull`.
* Log through `ILogger<T>` with static, named templates, per [logging.md](logging.md). Pass untrusted text through `FormatUtilities.SanitizeForLog`.
* Catch a specific exception, or filter with `when`. Rethrow `OperationCanceledException` when the token was cancelled.
* Read the clock once in a method and reuse the value. Two reads can straddle a second and disagree.
* Take a `TimeProvider` wherever time decides an outcome, so a test can move it.
* Register services in `PluginServiceRegistrator`.
* Change a stored list or record inside `MutateConfiguration`, on the live configuration, and only the part the call changes. Never read the settings, await other work, then save the whole copy back, since a change made meanwhile is lost. Calls that edit one section share one lock.
* A whole-configuration save keeps every list a route owns, such as invites, groups and routes, from the stored copy. Only the pages' own settings come from the save.
* A route for members sets every field a member may not choose, such as uses, message and links, and caps the length of the rest.
* A scheduled task sits in one of Jellyfin's own groups through `TaskGroups`, never a group of its own. Application holds what keeps the server reachable, Library what follows media into the library, and Maintenance what cleans up, expires or applies rules. Only a script's own task sits under Scripts.

## JavaScript Conventions

* Each tool page is an ES module whose default export calls `createNectoPage`, which wraps Stolon's `createConfigPage` and waits for the strings.
* A tool is listed in `nectoTools()` in `necto_shared.js` and in `Plugin.ToolKeys`, in the same order, with `necto_<key>.html` and `necto_<key>.js` in `Web/`.
* Keep one handle for each Stolon component a page draws. Call `destroy` before drawing it again, and `setValue` when only its numbers change.
* Drop an answer that arrives after the page moved on. Remember the picked key before the request and compare it when the answer lands.
* Escape every value placed in HTML with `escapeHtml`.
* Report results with `shared.setStatus`, and errors with `shared.errorText`.
* Register every poller and observer with the page handle so `viewhide` stops it.
* Stolon empties the page's cleanups on every hide. Call `page.addCleanup` from `load`, which runs on each show, or pass `onHide` to `createNectoPage`. A cleanup added in `bind` runs on the first hide only, and anything built in `bind` lives as long as the page, so never destroy it on hide.
* `load` returns its promise, so Stolon holds the page behind its spinner until the data is in.
* A Troubleshooting or Settings section loads only while its tool is on.

## Inside Jellyfin

The plugin runs in Jellyfin's process. Its threads, memory, disk, and database are the server's, so a slow or stuck plugin slows every stream on the server. These rules keep its cost small and bounded. See [profiling.md](profiling.md) to measure a cost.

### Threads

* Never block on a task with `.Result`, `.Wait()`, or `GetAwaiter().GetResult()`. Await it all the way up.
* Never start long work with a bare `Task.Run` or a discarded `_ =` task. Hand it to a service or queue that owns it, logs its failure, and stops it on shutdown. A short call that catches its own failure, such as `ActivityLogger.Log`, is the exception.
* Never call `Thread.Sleep`. Wait with `Task.Delay` and the token.
* Stop every loop, wait, and child process when its token is cancelled, so Jellyfin never waits on the plugin to shut down.
* Hold a lock for the shortest time, and never across an `await`.

* Stolon's `build/BannedSymbols.txt` fails the build on each of these, and on `new HttpClient()`. Lift it with a `#pragma` on the one line that needs it, and say why.

### Jellyfin Events

* A handler for a library, playback, session, or task event checks whether the event concerns it, queues the work, and returns. A library scan fires thousands of events, on Jellyfin's own thread.
* Batch or debounce what the handler queues, so a scan of 10,000 items is one pass and not 10,000.
* An event runs on the thread that raised it, so a handler never writes a file. Ask `DelayedSave` for the write, which happens a moment later, once for a burst, and is finished when the plugin stops.
* Never throw from a handler. Catch, log, and return.
* Subscribe in `StartAsync` and unsubscribe in `StopAsync` or `Dispose`. A handler left behind keeps its service alive and runs after it stops.

### Library Queries

* Narrow every `InternalItemsQuery` with `IncludeItemTypes`, a parent, or ids. Use `Recursive = true` only with one of those.
* Page through anything that grows with the library, by `Limit`, or by `GetItemIds` and then `ItemIds` when a title must not be skipped while the library changes. Never load a whole library into a list.
* Ask only for what the code reads. Leave `DtoOptions` fields and images off unless a page shows them.
* Ask once per run, not once per item. Use `PerRunLookup` when the answer does not change inside a run.

### Calls to Other Servers

* Send every call through `StolonHttp` or a named client from `IHttpClientFactory`. Never build an `HttpClient` per call.
* Give every call a timeout and the token. Retry only through `RetryPolicy` or `StolonRetryHandler`, with backoff, and stop calling a host that keeps failing with `CircuitBreaker`.
* Cap every response body, and stream a download through Stolon's stream helpers. Never read a large body into memory.
* Run independent calls with `ConcurrentTaskRunner`, with a limit that respects the other server.

### Child Processes

* Start a process with `UseShellExecute = false` and `ArgumentList`, never through a shell. Run a command through Stolon's `ProcessRunner`, a script's through `CommandRunner`, and the sidecar through `SidecarProcess`.
* Give every run a time limit, and end it with `Kill(entireProcessTree: true)` on a timeout or a cancel. A disk format is the exception. Run it with `KillOnStop = false` and no limit, since ending it halfway leaves the disk unusable.
* Read its output and errors asynchronously while it runs, so a full pipe never stalls it.
* Track every process the plugin starts, and end it when its work ends or the plugin stops. Leave none running after a restart.
* Limit how many run at once.

### Background Work

* Put heavy or periodic work in a scheduled task through `PluginScheduledTask`, so an admin can see, move, and cancel it. Place it in a group from `TaskGroups`. A hosted service only reacts to events or holds a connection open.
* A loop in a hosted service is a `StolonWorker`, which logs a failed round and goes on with the next. Add jitter when it calls another server.
* A tool that is off costs nothing. It subscribes to no event, runs no timer, starts no process, and opens no file. Check the switch at start and on every settings change.
* Keep constructors and `StartAsync` cheap. Never scan, call out, or open a large file while Jellyfin starts. Defer it to the first use or the first task run.
* Bound every queue, cache, and degree of parallelism. Nothing grows without a limit.
* A sidecar or tool the plugin downloads runs only while its tool is on, and stops with the plugin.

### Settings and Stored Data

* Save the settings only when a value changes, never in a loop or on a timer. Each save rewrites the file and tells every listener.
* Keep data that grows, such as history, logs, and state, out of the settings. Store it in the plugin's data folder with `JsonFileStore` or SQLite.
* Never replace what an administrator or a page wrote because it could not be read. Refuse writes with `TryLoad`, or leave the database as it is, as `StoreDatabase` does.
* Give every log, history, and cache a limit by count, size, or age, and prune it on a schedule.

### Footprint

* Add a package only when Stolon and Jellyfin have nothing for the need.
* Reference `Jellyfin.*` and `Microsoft.Extensions.*` packages for compiling only, with `ExcludeAssets` set to `runtime`. Jellyfin already loads them, and a second copy can clash with the server's.
* Ship no assembly, tool, or font that nothing uses.

### Apps' Pages

* An app's page loads only `necto_app_*.js` and its stylesheet, never Stolon, which only its sign-in takes. Every call to Jellyfin goes through `Client/server.ts` on Jellyfin's TypeScript SDK.
* The build needs Node.js. `scripts/bundle.sh` type checks and bundles `Client/server.ts` into `Web/necto_app_server.js`, which is never committed.
* `scripts/bundle.sh` also bundles the reader's engines from `Client/reader/`: `necto_app_engine.js` for EPUB and CBZ, `necto_app_unpack.js` for CBR, CB7, and CBT, and `necto_app_pdf.js`, `necto_app_pdfworker.js`, and `necto_app_pdfdata.zip` for PDF. They are large, so a page loads them only when a book opens, the worker keeps them from then on, and a downloaded book fetches them at once.
* A new `necto_app_*.js` goes in the page's `modulepreload` links, which is the only list kept by hand. A script that is missing from it opens at home and leaves a blank page away from it, and a test fails. A large file that only a book needs goes in `LAZY` in `necto_app_shelf.js` and `isLazy` in the worker instead.
* Give each part of an app's page its own file. `necto_app_page.js` signs in and moves between views, `necto_app_details.js` and `necto_app_listing.js` draw them, and `necto_app_view.js` holds what every view starts with.
* The players share `necto_app_controls.js` for sliders, volume, and shortcuts, `necto_app_report.js` for the phone's own controls and Jellyfin, and `necto_app_places.js` for the place in an audiobook. Never copy a control into one player.
* `necto_app_reader.js` holds the reader's bars, `necto_app_looks.js` its options, and `necto_app_shelf.js` its files and places. `necto_app_pages.js` draws books with pages, from `paper`, `turning`, `fingers`, and `strip`. `necto_app_text.js` draws books of text. `necto_app_leaves.js` holds the sums they share, touches no page, and is tested alone.
* A swipe, a wheel push, and a tap turn one page at most, in every kind of book. A new control needs a touch, a mouse, and a key that reaches it.
* A book is never well made. `Client/reader/epub.ts` mends what a book got wrong before it is read: names, kinds, encodings, and a missing order, head, or body. `necto_app_fit.js` fits a chapter that is laid out, for what a stylesheet cannot do. A chapter that throws while it loads leaves the reader standing still, so give it a page that says so instead.
* A chapter stands in a frame as long as its text. Never leave a height in `vh` in it, which grows without end, and never leave a width in pixels, which runs into the next page.
* Try a change to the reader in Chromium and in Safari's engine, at phone and wide sizes, in both layouts, and on dark and light paper.
* A description goes through `descriptionOf` in `necto_app_items.js`, or `plainOf` where there is one line for it. `necto_app_prose.js` reads HTML and markdown into parts, and only a kind of part it lists is ever drawn. Never set one as `innerHTML`.
* An app is closed, put away, and brought back at any moment. Clean up before the page changes, wake what stopped on `pageshow` and `visibilitychange`, and drop what an answer brings when its view is gone.
* An app never holds HTML, CSS, or a script an administrator wrote. Add a choice or a range instead.
* A style setting goes in `AppStyle`, `StyleChoices`, and `AppRules.Tidy`, and with the same names and limits in `necto_app_style.js`. A test compares them. Its field goes in `createStyleFields`, which Settings and the builder share. Its first choice looks like a new app.
* Style an app's page with the custom properties at the top of `necto_app_page.css`, never a fixed color, so every theme reads.
* `necto_app_page.js` holds the views and their addresses, `necto_app_items.js` how an item is drawn and played, `necto_app_blocks.js` the blocks, and `necto_app_requests.js` the Requests block. `necto_app_poster.js` draws every picture and `necto_app_buttons.js` every button whose look an app chooses. Never write an `img` or such a button by hand, which a test checks. A new file also goes in the worker's list, the controller's list, the page's preloads, and `PluginTests`.
* A block that reads something again and again goes through `live` in `necto_app_services.js`. It rests while its screen is hidden, and changes only the parts of a row that changed.
* An app reaches another service only through `AppCaller`. The page sends a call's id, a row, and what was entered, and never an address, a login, or a body. `AppView.Find` runs only the calls on the viewer's own screens, so a new place that names a call goes there too.
* Fields in braces read alike in `AppTemplate` and `necto_app_template.js`. Add an example to `app-templates.json` for each new filter, which tests both. A filter that only changes how a value looks goes in `SHOWS`.
* Size to the screen with `--screen`, and end whatever is fixed to the bottom at `--low`. On an iPhone's home screen `100dvh` and `inset: 0` stop above the bottom. Check it there, since Safari and Chromium do not show it.
* Never read pixels while a list scrolls. `getImageData` waits for the graphics card, so shrink a picture once and keep what it said.
* Ask with `ask` before anything that cannot be taken back, never with the browser's `confirm`. A **Destructive** button gets it through `asking`.
* Move things with `--glide`, and give whatever moves together one duration. Fade in what was just read with `appear`. Every motion stops for a viewer who asked for less of it.
* Change the parts of a control that changed, never the control. A button replaced under a finger loses the tap.
* Fill an empty or failed place with `blank` or `failed`, which center a symbol, a sentence, what helps, and a button. Never leave a bare line of text or a blank screen.
* Paint behind an item's image with `fade`, never a flat color. It keeps its colors dark enough for a white title.
* Keep a download by copying its bytes with `arrayBuffer()` first. Safari stores a `blob.slice()` in IndexedDB with the wrong bytes, so the file never plays.
* Ask Jellyfin for a whole converted file with a transcoding profile of `Protocol: 'http'` and `Context: 'Streaming'`. `Static` returns no address.
* Pin a sheet's heading with a negative `top` as large as the sheet's padding. A sticky element stops at the padding, so rows show above it otherwise.
* An app's page never scrolls, only `#view` does. Place a bar in the page with `position: absolute`, never fixed over something that scrolls, or an iPhone can leave it mid-screen.
* Test downloads and playing in a phone's Safari too, with the server stopped. Chromium keeps files Safari does not.
* Read a cover's shape from its file with `CoverShapes`. Jellyfin keeps the size of the first cover after it is replaced.

### Pages

* Poll only while the page is shown and the browser tab is visible. Slow the poll down when nothing changes.
* Load a section's data when it opens, not when the page opens.
* Ask the server for one page of a list at a time, never the whole list.

## Security

* Store every credential with `SecretProtector`, built by `AddPluginSecretProtector`. Never write a secret to the config, a file, or a log in plain text.
* Send a stored secret to the browser only as `SECRET_KEPT`. Read it back with `readSecretField` and resolve it with `SecretProtector.ResolveIncoming`.
* Keep secrets out of Jellyfin's configuration read, `GET /Plugins/{id}/Configuration`, which returns the whole `PluginConfiguration`. See [Secrets in the configuration](#secrets-in-the-configuration).
* Pass every value from a request or a file through `FormatUtilities.SanitizeForLog` before logging it.
* Check every address a user supplies with `SsrfGuard` before calling it, and never follow a redirect to another host.
* Compare a secret a caller presents with `SecretCompare.FixedTimeEquals`, never `==`.
* Write a key or secret file with `AtomicFile` and `ownerOnly: true`, so it is never readable by others, even for a moment.
* Guard every administrator route with `[Authorize(Policy = "RequiresElevation")]`. Only the strings route, `GET /Necto/Translations`, allows anonymous callers.
* Check a user's groups before returning anything for that user.
* Build SQL with parameters only. Never put a value into SQL text.
* Keep files inside the folders they belong to with `PathContainment` and `FileNameSanitizer`.
* Escape every value placed in HTML with `escapeHtml`.
* Never put a secret or a user's data in a URL.

### Secrets in the Configuration

Every secret takes one of two places, and no JSON the server sends ever carries one.

| Where | When | How |
| :--- | :--- | :--- |
| The tool's own encrypted file beside the configuration | Only the tool's own routes change it | The configuration holds nothing, or `SECRET_KEPT` where a page needs to know one is set. The file is written with `AtomicFile` and `ownerOnly: true`. Notifications keeps `NotificationSecretStore` and Scripts keeps `SecretVault`. |
| The configuration, encrypted | A page saves it with the whole configuration, or a tool reads it from a copy | The property carries `[JsonConverter(typeof(KeptSecretConverter))]`, so any JSON writes `SECRET_KEPT`, or empty when none is set. |

* Copy a part of the configuration with `SecretJson.Copy`, or serialize it with `SecretJson.ServerCopyOptions`. They alone keep a secret's value, so a server-side copy still signs in.
* Never deep copy a configuration type with plain `JsonSerializer` options. The copy would hold `SECRET_KEPT` in place of every secret.
* A whole configuration save brings each secret back as `SECRET_KEPT`. `OnConfigurationSaving` resolves it against the stored value, or takes the stored part whole, so a save from any page never wipes a secret.
* A new secret property gets the converter, or a store, in the same change, and a line in `KeptSecretConverterTests`.

## Tests

Every source file has a test file. See [testing.md](testing.md) for each layer, how to write tests, and the fakes.

## Checklist

* [ ] Stolon's source and typings were searched, nothing here duplicates Stolon, and anything reusable went to Stolon first.
* [ ] Every class, method, function, and component has a header.
* [ ] Inline comments appear only above branches, and say why.
* [ ] Every changed source file has tests that pass, per [testing.md](testing.md).
* [ ] The [security](#security) rules hold.
* [ ] The [Inside Jellyfin](#inside-jellyfin) rules hold, and a tool that is off costs nothing.
* [ ] `dotnet build` shows no warnings.
