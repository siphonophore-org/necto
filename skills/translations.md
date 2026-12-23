# Translations

How this plugin shows its text in the viewer's language. Stolon builds the strings in and checks them on every build. The full reference is Stolon's [Translations](https://github.com/siphonophore-org/stolon/blob/main/docs/Translations.md) guide.

## Where the Strings Live

| Strings | Where |
| :--- | :--- |
| Jellyfin's own | `<JellyfinString Include="Key" />` items in `Jellyfin.Plugin.Necto/Jellyfin.Plugin.Necto.csproj` |
| This plugin's own | `Jellyfin.Plugin.Necto/Localization/en-us.json`, one file per language |
| Words kept as written | `Jellyfin.Plugin.Necto/Localization/casing.json` |
| The keys in C# | `TranslationKeys`, which the build makes from the strings |
| The endpoint pages load them from | `GET /Necto/Translations`, which answers with `StolonTranslations.Serve` and allows anonymous callers |
| The check that every key a page uses exists | `Jellyfin.Plugin.Necto.Tests/Localization/TranslationKeyTests.cs` |

## What Gets a Key

Every word a person reads comes from a key. That covers more than the pages.

* Labels, help text, buttons, messages, and empty states on every page.
* Text a C# route returns for a page to show, such as an error in an `ApiError` or a reason a save was refused.
* Activity log names and overviews, per [logging.md](logging.md#activity-log).
* Scheduled task names and descriptions.
* The titles and text of the events Notifications sends.
* States the server words for a page, such as a record's last result.

Only the server log stays in English and needs no key.

## How the Pages Get Them

* `necto_shared.js` loads the strings from `TRANSLATIONS_URL`, which is `Necto/Translations`. `createNectoPage` waits for them, runs `t.apply(view)` on the page's marked markup, and then runs the page's `bind` and `load`.
* The sidebar shows before the strings load, so `nectoTools` names each tool with `tabName('Key', 'English')`. `createNectoApp` draws the names again once the strings arrive. A Settings or Troubleshooting section that belongs to no tool takes its name the same way, through `toolName`.
* The user pages, such as the request page, the issue page, the sign-up page, `/invites`, `/security/`, and `/pages`, load the same strings with `loadTranslations` or `startWebClientShell({ translations: 'Necto/Translations' })`. Start the shell before the page awaits anything, and give a menu entry its words through a getter, so the entry shows at once and takes the strings once they load.
* A route that answers a page reads the page's language with `StolonTranslations.RequestLanguage(Request)`, or `ServerText.Reply` and `ServerText.In`. `StolonTranslations.UseLanguage` puts Stolon's own text, such as an SSRF refusal, in that language.

## Server Text

Text the server writes for everyone, such as activity log entries, task names, and event text, is in the server's display language. `ServerText` and `ServerWording` each read that language on every call, so a change in the dashboard applies at once.

* `ServerText.Get` and `ServerText.Format` serve DDNS, Proxy, VPN, and Scripts. `ServerWording.Get` and `ServerWording.Format` serve Requests and Issues.
* The other tools, such as Groups, Invites, and Storage, call `StolonTranslations.Get(key, StolonTranslations.ServerLanguage(config))` directly, with the same result.
* `ServerText.List` joins names into a list in the server's language, such as "80 and 443".

## Rules

* No hard coded English in a page, a script, or a message the server shows.
* Use a Jellyfin string whenever Jellyfin has the words. Search the web client's `src/strings/en-us.json` and the server's `Localization/Core/en-US.json` before adding a key.
* Add a local key only when Jellyfin has no string for it. Put it in `en-us.json` with its US English.
* One string, one key. The build fails on a key said twice or English said twice. Never borrow another tool's key for its text, per [style.md](style.md#one-key-per-string).
* Keep placeholders as `{0}`, `{1}`. Never build a sentence from pieces, since word order differs by language.
* A count takes two keys, one for exactly one and one for any other count, such as `HoursOne` and `HoursMany`. A page picks one with `t.plural(count, 'HoursOne', 'HoursMany')`.
* Name a key in a page literally, as `t.tr('Key')`, so the key test sees it. A map of keys is fine when a value picks the text.
* A key is PascalCase and says what the text is, with its tool first, such as `ProxyLabelTrustedNetworks` or `DashboardErrorLoad`. A key that more than one tool uses takes a neutral name with no tool prefix, such as `ButtonClear` or `LabelNoGroup`.

## Add a String

1. Search Jellyfin's strings for the words.
2. Found: add `<JellyfinString Include="Key" />` to the csproj.
3. Not found: add `"Key": "English"` to `Localization/en-us.json`.
4. Use it.
    * Markup: `data-str="Key"`, `data-str-title`, `data-str-label`, or `data-str-placeholder`, with the English as the element's own text.
    * Script: `shared.t.tr('Key')`, `shared.t.format('Key', value)`, or `shared.t.plural(count, 'KeyOne', 'KeyMany')`.
    * C# for a page: `StolonTranslations.Get(TranslationKeys.Key, StolonTranslations.RequestLanguage(Request))`, or `ServerText.Reply(Request, TranslationKeys.Key)`.
    * C# for everyone: the tool's own reader, per [Server Text](#server-text), such as `ServerText.Format(TranslationKeys.Key, value)`.
5. Build. Fix every `STOL` error and warning.
6. Run `dotnet test` for `TranslationKeyTests`, and `node --test 'Jellyfin.Plugin.Necto.Tests/js/*.test.mjs'`, whose support serves the US English strings to the pages.

## Casing

Every string is in sentence case, mirroring Jellyfin, such as "Allow media playback". See [style.md](style.md#casing).

* Write a local string in sentence case in `en-us.json`. Keep proper nouns as written.
* Add each product name, service, format, or acronym the plugin writes with special casing to `Localization/casing.json`, a JSON array, such as `"DDNS"`, `"WireGuard"`, or `"Radarr"`. Stolon's own list, such as Jellyfin, TV, and Quick Connect, is always included.
* Leave a Jellyfin string as Jellyfin writes it. When one reads wrong beside its neighbors, add `Case="sentence"` to its `JellyfinString`, which changes its English only.
* A local string whose English becomes another's after recasing is one string. Merge the two keys. One that becomes a Jellyfin string's English gets `STOL006`, so declare the Jellyfin string and use it.

## Add a Language

Add `Localization/<code>.json`, such as `de.json` or `pt-br.json`, with only keys `en-us.json` has. A missing key falls back to the language's base and then to US English. Jellyfin's strings come in every language Jellyfin has, with no file.

## Checklist

* [ ] No English in a page, script, C# answer, task name, or activity entry outside `Localization/en-us.json`.
* [ ] Jellyfin's string used wherever it has the words.
* [ ] Every string is in sentence case, with special words in `casing.json`.
* [ ] The build has no `STOL` error or warning, and `TranslationKeyTests` passes.
* [ ] The pages show the strings, checked once in another language such as `de`.
