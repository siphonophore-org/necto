using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using MediaBrowser.Controller.Library;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Runs the calls of an app. The page only names a call, so where it goes, what it sends, and how it signs in stay on the server.
/// </summary>
public sealed class AppCaller
{
    /// <summary>The most entries a call runs for at once.</summary>
    public const int MostEntries = 50;

    /// <summary>The most rows a call answers with.</summary>
    public const int MostRows = 500;

    private const string OwnPrefix = "app-";

    private static readonly int[] _asksForSession = [401, 403, 409];
    private readonly IHttpClientFactory _clients;
    private readonly IStoreService _stores;
    private readonly SecretProtector _secrets;
    private readonly IUserManager _users;

    // The session each service handed out last.
    private readonly ConcurrentDictionary<string, string> _sessions = new(StringComparer.Ordinal);

    /// <summary>
    /// Initializes a new instance of the <see cref="AppCaller"/> class.
    /// </summary>
    /// <param name="clients">Makes the clients that reach a service.</param>
    /// <param name="stores">Keeps the records.</param>
    /// <param name="secrets">Reads the logins.</param>
    /// <param name="users">Names the owners of records.</param>
    public AppCaller(IHttpClientFactory clients, IStoreService stores, SecretProtector secrets, IUserManager users)
    {
        _clients = clients;
        _stores = stores;
        _secrets = secrets;
        _users = users;
    }

    /// <summary>
    /// Runs a call.
    /// </summary>
    /// <param name="app">The app.</param>
    /// <param name="service">The service.</param>
    /// <param name="call">The call.</param>
    /// <param name="request">What the page sent with it.</param>
    /// <param name="viewer">Who runs it.</param>
    /// <param name="language">The viewer's language.</param>
    /// <param name="cancellationToken">Stops it when the viewer leaves.</param>
    /// <returns>What came of it.</returns>
    public async Task<AppCallAnswer> RunAsync(AppDefinition app, AppService service, AppCall call, AppCallRequest request, AppViewer viewer, string? language, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(app);
        ArgumentNullException.ThrowIfNull(service);
        ArgumentNullException.ThrowIfNull(call);
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(viewer);

        // A call that only keeps records needs no service. Any other must not pass for one that worked.
        if (service.Url.Length == 0 && (call.Records is null or { Use: RecordsUse.Join or RecordsUse.Own } || call.Path.Length + call.Body.Length > 0))
        {
            return Failed(TranslationKeys.AppsErrorServiceNoAddress, language);
        }

        var scope = ScopeOf(request, viewer);
        var store = call.Records is null ? null : StoreFor(app, call.Records);
        if (call.Records is not null && store is null)
        {
            return Failed(TranslationKeys.AppsErrorRecordsMissing, language);
        }

        if (call.Records?.Use == RecordsUse.Read)
        {
            return new AppCallAnswer(true, Items: new JsonArray(RecordsOf(store!, viewer).Take(MostRows).Select(r => (JsonNode)RowOf(r)).ToArray()));
        }

        // The page says which row was tapped, so what it says is checked against the viewer's own records.
        StoreRecord? record = null;
        if (call.Records?.Use is RecordsUse.Own or RecordsUse.Remove)
        {
            var match = AppTemplate.Fill(call.Records.Match, scope);
            record = RecordsOf(store!, viewer).FirstOrDefault(r => match.Length > 0 && KeyOf(call.Records, r) == match);
            if (record is null && !viewer.IsAdministrator)
            {
                return Failed(TranslationKeys.AppsErrorNotYours, language);
            }

            scope["record"] = record is null ? null : About(record);
        }

        if (call.Each.Length == 0)
        {
            var answer = await RunOnceAsync(app, service, call, scope, store, viewer, language, cancellationToken).ConfigureAwait(false);
            if (answer.Ok && call.Records?.Use == RecordsUse.Remove && record is not null)
            {
                _stores.Delete(store!, record.Id, null);
            }

            return answer;
        }

        var entries = AppTemplate.Value(call.Each, scope) switch
        {
            JsonArray list => list.Where(e => e is not null).Select(e => e!.DeepClone()).ToList(),
            { } one when AppTemplate.Text(one).Trim().Length > 0 => [one.DeepClone()],
            _ => []
        };
        if (entries.Count is 0 or > MostEntries)
        {
            return entries.Count == 0 ? Failed(TranslationKeys.AppsErrorNothingToDo, language) : Failed(TranslationKeys.AppsErrorTooMany, language, MostEntries);
        }

        var parts = new List<AppCallPart>();
        foreach (var entry in entries)
        {
            scope["each"] = entry;
            var answer = await RunOnceAsync(app, service, call, scope, store, viewer, language, cancellationToken).ConfigureAwait(false);
            parts.Add(new AppCallPart(AppTemplate.Text(entry), answer.Ok, answer.Error));
        }

        return new AppCallAnswer(parts.TrueForAll(p => p.Ok), parts.Find(p => !p.Ok)?.Error, Parts: parts);
    }

    /// <summary>
    /// Deletes every record of an app that is gone.
    /// </summary>
    /// <param name="app">The app.</param>
    public void Forget(AppDefinition app)
    {
        ArgumentNullException.ThrowIfNull(app);
        foreach (var records in (app.Services ?? []).SelectMany(s => s.Calls ?? []).Select(c => c.Records).OfType<AppRecords>().Where(r => !r.Shared).DistinctBy(r => r.Store))
        {
            if (StoreFor(app, records) is { } store)
            {
                _stores.Clear(store);
            }
        }
    }

    private static JsonObject ScopeOf(AppCallRequest request, AppViewer viewer)
    {
        var scope = request.Row?.DeepClone().AsObject() ?? [];
        foreach (var (key, value) in request.Values ?? [])
        {
            scope[key] = value?.DeepClone();
        }

        // These names are the server's own, so nothing the page sends can stand in for them.
        scope["row"] = request.Row?.DeepClone();
        scope["user"] = new JsonObject { ["id"] = viewer.Id.ToString("N"), ["name"] = viewer.Name, ["admin"] = viewer.IsAdministrator };
        scope.Remove("record");
        scope.Remove("response");
        scope.Remove("each");
        return scope;
    }

    private async Task<AppCallAnswer> RunOnceAsync(AppDefinition app, AppService service, AppCall call, JsonObject scope, RecordStore? store, AppViewer viewer, string? language, CancellationToken cancellationToken)
    {
        JsonNode? response = null;
        if (service.Url.Length > 0)
        {
            var (status, body, error) = await SendAsync(app, service, call, scope, language, cancellationToken).ConfigureAwait(false);
            if (error is not null)
            {
                return new AppCallAnswer(false, error);
            }

            response = Parse(body);
            if (status is < 200 or >= 300 || !AppTemplate.Test(call.Success, response))
            {
                var reason = AppTemplate.Text(call.ErrorAt.Length > 0 ? AppTemplate.At(response, call.ErrorAt) : null);
                return reason.Length > 0 ? new AppCallAnswer(false, reason) : Failed(TranslationKeys.AppsErrorServiceAnswer, language, status);
            }
        }

        if (call.Records?.Use == RecordsUse.Save)
        {
            scope["response"] = response?.DeepClone();
            var data = new JsonObject((call.Records.Data ?? []).DistinctBy(p => p.Key).Select(p => KeyValuePair.Create(p.Key, AppTemplate.Value(p.Value, scope))));
            var key = AppTemplate.Text(data[call.Records.Key]);

            // Adding the same thing again changes the record of it, so it is never listed twice.
            var before = key.Length == 0 ? null : _stores.Read(store!, viewer.Id).FirstOrDefault(r => KeyOf(call.Records, r) == key);
            var label = AppTemplate.Fill(call.Records.Label, scope);
            var result = before is null ? _stores.Create(store!, data, label, viewer.Id).Result : _stores.Update(store!, before.Id, data, label, viewer.Id).Result;
            scope.Remove("response");
            if (result != StoreWriteResult.Ok)
            {
                return Failed(TranslationKeys.AppsErrorRecordsFull, language);
            }
        }

        if (call.ItemsAt.Length == 0 && response is not JsonArray)
        {
            return new AppCallAnswer(true, Data: response);
        }

        var rows = (call.ItemsAt.Length == 0 ? response : AppTemplate.At(response, call.ItemsAt)) switch
        {
            JsonArray list => list.Select(i => i as JsonObject ?? new JsonObject { ["value"] = i?.DeepClone() }),
            JsonObject named => named.Select(p => Keyed(p.Key, p.Value)),
            _ => []
        };
        var found = rows.Select(r => r.DeepClone().AsObject());
        return new AppCallAnswer(true, Items: new JsonArray((call.Records?.Use == RecordsUse.Join ? Join(call.Records, found, RecordsOf(store!, viewer)) : found).Take(MostRows).ToArray<JsonNode>()));
    }

    // Only what the viewer has a record of is theirs to see. A record without a row is told apart, so it can be cleared away.
    private IEnumerable<JsonObject> Join(AppRecords records, IEnumerable<JsonObject> rows, IReadOnlyList<StoreRecord> kept)
    {
        var byKey = rows.Select(r => (Key: AppTemplate.Fill(records.Match, r), Row: r)).Where(r => r.Key.Length > 0).DistinctBy(r => r.Key).ToDictionary(r => r.Key, r => r.Row, StringComparer.Ordinal);
        foreach (var record in kept)
        {
            var row = byKey.TryGetValue(KeyOf(records, record), out var live) ? live.DeepClone().AsObject() : new JsonObject { ["gone"] = true };
            row["record"] = About(record);
            yield return row;
        }
    }

    private async Task<(int Status, byte[] Body, string? Error)> SendAsync(AppDefinition app, AppService service, AppCall call, JsonObject scope, string? language, CancellationToken cancellationToken)
    {
        var path = AppTemplate.Fill(call.Path, scope, static v => v is "." or ".." ? string.Empty : Uri.EscapeDataString(v)).TrimStart('/');
        var url = path.Length == 0 ? service.Url : service.Url.TrimEnd('/') + "/" + path;
        var (body, type) = BodyOf(call, scope);
        var secret = _secrets.Unprotect(service.Secret);
        var target = new ServiceTarget(url, service.Login == ServiceLogin.Password ? service.Username : string.Empty);
        var key = app.Id.ToString("N") + service.Id.ToString("N") + service.Url;
        for (var attempt = 0; ; attempt++)
        {
            var headers = new List<KeyValuePair<string, string>> { new("Accept", "application/json") };
            if (service.Login == ServiceLogin.Header && service.Header.Length > 0)
            {
                headers.Add(new(service.Header, secret));
            }

            if (service.SessionHeader.Length > 0 && _sessions.TryGetValue(key, out var session))
            {
                headers.Add(new(service.SessionHeader, session));
            }

            var result = await ServiceForwarder.ForwardAsync(_clients, target, call.Method.ToString().ToUpperInvariant(), body, type, headers, service.Login == ServiceLogin.Password ? secret : string.Empty, cancellationToken, bearer: service.Login == ServiceLogin.Bearer ? secret : null).ConfigureAwait(false);
            if (result is null)
            {
                return (0, [], StolonTranslations.Get(TranslationKeys.AppsErrorServiceUnreachable, language));
            }

            await using (result.ConfigureAwait(false))
            {
                if (attempt == 0 && service.SessionHeader.Length > 0 && _asksForSession.Contains(result.StatusCode) && result.Headers.TryGetValue(service.SessionHeader, out var fresh))
                {
                    _sessions[key] = fresh;
                    continue;
                }

                using var into = new MemoryStream();
                var error = result.Error != ForwardError.None ? result.Error : await result.CopyToAsync(into, cancellationToken).ConfigureAwait(false);
                return (result.StatusCode, into.ToArray(), error == ForwardError.None ? null : StolonTranslations.Get(error switch
                {
                    ForwardError.AddressRefused => TranslationKeys.AppsErrorServiceRefused,
                    ForwardError.TimedOut => TranslationKeys.AppsErrorServiceSlow,
                    ForwardError.ResponseTooLarge => TranslationKeys.AppsErrorServiceLarge,
                    _ => TranslationKeys.AppsErrorServiceUnreachable
                }, language));
            }
        }
    }

    private static (byte[]? Body, string? Type) BodyOf(AppCall call, JsonObject scope)
    {
        if (call.Body.Length == 0 || call.Method == CallMethod.Get)
        {
            return (null, null);
        }

        return AppRules.IsJson(call.Body, out var json)
            ? (Encoding.UTF8.GetBytes(AppTemplate.Body(json, scope)?.ToJsonString() ?? "null"), "application/json")
            : (Encoding.UTF8.GetBytes(AppTemplate.Fill(call.Body, scope, Uri.EscapeDataString)), "application/x-www-form-urlencoded");
    }

    private static JsonNode? Parse(byte[] body)
    {
        if (body.Length == 0)
        {
            return null;
        }

        try
        {
            return JsonNode.Parse(body);
        }
        catch (JsonException)
        {
            return JsonValue.Create(Encoding.UTF8.GetString(body));
        }
    }

    // A shared list goes by its name alone, so every app that names it has it. An app's own starts with the app, and no shared one can.
    private static RecordStore? StoreFor(AppDefinition app, AppRecords records)
        => records.Store.Length == 0 || (records.Shared && records.Store.StartsWith(OwnPrefix, StringComparison.OrdinalIgnoreCase)) ? null
            : new RecordStore(records.Shared ? records.Store : OwnPrefix + app.Id.ToString("N") + "-" + records.Store);

    private IReadOnlyList<StoreRecord> RecordsOf(RecordStore store, AppViewer viewer) => _stores.Read(store, viewer.IsAdministrator ? null : viewer.Id);

    private static string KeyOf(AppRecords records, StoreRecord record) => AppTemplate.Text(AppTemplate.At(record.Data, records.Key));

    // A record on its own is a row, with its fields at the top.
    private JsonObject RowOf(StoreRecord record)
    {
        var row = record.Data?.DeepClone() as JsonObject ?? [];
        row["record"] = About(record);
        return row;
    }

    private JsonObject About(StoreRecord record)
    {
        var about = record.Data?.DeepClone() as JsonObject ?? [];
        about["id"] = record.Id;
        about["label"] = record.Label;
        about["created"] = record.CreatedUtc.ToString("O", CultureInfo.InvariantCulture);
        about["owner"] = Guid.TryParse(record.UserId, out var id) ? _users.GetUserById(id)?.Username : null;
        return about;
    }

    private static JsonObject Keyed(string key, JsonNode? value)
    {
        var row = value?.DeepClone() as JsonObject ?? new JsonObject { ["value"] = value?.DeepClone() };
        row["key"] = key;
        return row;
    }

    private static AppCallAnswer Failed(string key, string? language, params object[] values) => new(false, StolonTranslations.Format(key, language, values));
}
