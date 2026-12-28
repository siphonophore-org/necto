using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

/// <summary>
/// Tests for <see cref="AppCaller"/> against a stand-in for a download program that hands out a session first.
/// </summary>
public sealed class AppCallerTests : IDisposable
{
    private readonly string _folder = Path.Combine(Path.GetTempPath(), Path.GetRandomFileName());
    private readonly FakeUsers _users = new();
    private readonly Service _service = new();
    private readonly StoreService _stores;
    private readonly AppCaller _caller;
    private readonly AppViewer _ann;
    private readonly AppViewer _bob;
    private readonly AppViewer _admin;
    private readonly AppRecords _records = new() { Store = "downloads", Key = "hash", Match = "{hashString}", Label = "{each|param:dn}", Data = [new("hash", "{response.arguments.added.hashString}"), new("name", "{each|param:dn}")] };

    public AppCallerTests()
    {
        var (paths, stub) = InterfaceStub.Create<IApplicationPaths>();
        stub.Answer("get_DataPath", _ => _folder);
        _stores = new StoreService(paths, NullLogger<StoreService>.Instance);
        _caller = new AppCaller(_service, _stores, new SecretProtector("tests", NullLogger.Instance), _users.Manager);
        (_ann, _bob, _admin) = (Viewer("ann"), Viewer("bob"), Viewer("boss") with { IsAdministrator = true });
    }

    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, true);
        }
    }

    private AppViewer Viewer(string name) => new(_users.Add(name).Id, name, false);

    private Task<AppCallAnswer> Run(AppViewer viewer, AppCall call, JsonObject? row = null, JsonObject? values = null, AppService? service = null)
        => _caller.RunAsync(_app, service ?? _transmission, call, new AppCallRequest(row, values), viewer, "en-us", CancellationToken.None);

    private readonly AppDefinition _app = AppRulesTests.App();

    private readonly AppService _transmission = new() { Id = Guid.NewGuid(), Name = "Downloads", Url = "http://127.0.0.1:9/rpc", SessionHeader = "X-Transmission-Session-Id", Login = ServiceLogin.Password, Username = "u", Secret = "p" };

    private AppCall Add => new() { Name = "Add", Method = CallMethod.Post, Body = """{"method":"add","arguments":{"filename":"{each}"}}""", Each = "{links|lines}", Success = "{result} = success", ErrorAt = "result", Records = _records with { Use = RecordsUse.Save } };

    private AppCall List => new() { Name = "List", Method = CallMethod.Post, Body = """{"method":"get"}""", ItemsAt = "arguments.torrents", Success = "{result} = success", ErrorAt = "result", Records = _records with { Use = RecordsUse.Join } };

    private AppCall Remove => new() { Name = "Remove", Method = CallMethod.Post, Body = """{"method":"remove","arguments":{"ids":["{record.hash}"]}}""", Success = "{result} = success", Records = _records with { Use = RecordsUse.Remove, Match = "{hash}" } };

    private static JsonObject Links(string text) => new() { ["links"] = text };

    /// <summary>
    /// What: Adds two links, then lists as the one who added them, as someone else, and as an administrator.
    /// True: Each person sees their own, and the administrator sees all with the owner's name.
    /// False: People see what others download.
    /// </summary>
    [Fact]
    public async Task EveryoneSeesTheirOwnAndAnAdministratorSeesAll()
    {
        var added = await Run(_ann, Add, values: Links("magnet:?xt=a&dn=One\nmagnet:?xt=b&dn=Two"));
        Assert.True(added.Ok, added.Error);
        Assert.Equal(2, added.Parts!.Count);
        await Run(_bob, Add, values: Links("magnet:?xt=c&dn=Three"));
        Assert.Equal(["Two", "One"], (await Run(_ann, List)).Items!.Select(i => i!["record"]!["name"]!.GetValue<string>()).OrderDescending());
        Assert.Equal("Three", Assert.Single((await Run(_bob, List)).Items!)!["name"]!.GetValue<string>());
        Assert.Equal(["ann", "ann", "bob"], (await Run(_admin, List)).Items!.Select(i => i!["record"]!["owner"]!.GetValue<string>()).Order());
    }

    /// <summary>
    /// What: Adds the same link twice.
    /// True: There is one record of it.
    /// False: It is listed twice.
    /// </summary>
    [Fact]
    public async Task TheSameThingIsKeptOnce()
    {
        await Run(_ann, Add, values: Links("magnet:?xt=a&dn=One"));
        await Run(_ann, Add, values: Links("magnet:?xt=a&dn=One"));
        Assert.Single((await Run(_ann, List)).Items!);
    }

    /// <summary>
    /// What: Calls a service that refuses until its session is sent back.
    /// True: The call is sent again with it once, and later calls carry it from the start.
    /// False: Every call is refused, or each one is sent twice.
    /// </summary>
    [Fact]
    public async Task TheSessionAServiceHandsOutIsSentBack()
    {
        Assert.True((await Run(_ann, List)).Ok);
        Assert.Equal(2, _service.Seen.Count);
        Assert.True((await Run(_ann, List)).Ok);
        Assert.Equal(3, _service.Seen.Count);
        Assert.All(_service.Seen, s => Assert.Equal("Basic " + Convert.ToBase64String("u:p"u8), s.Login));
    }

    /// <summary>
    /// What: Removes someone else's download, then the viewer's own.
    /// True: The first never reaches the service, and the second takes the record along.
    /// False: A page that names another row can delete it.
    /// </summary>
    [Fact]
    public async Task OnlyTheOwnerOrAnAdministratorRemoves()
    {
        await Run(_ann, Add, values: Links("magnet:?xt=a&dn=One"));
        var before = _service.Seen.Count;
        var refused = await Run(_bob, Remove, new JsonObject { ["hash"] = "hash-a", ["record"] = new JsonObject { ["hash"] = "hash-a" } });
        Assert.False(refused.Ok);
        Assert.Equal(before, _service.Seen.Count);
        Assert.True((await Run(_ann, Remove, new JsonObject { ["hash"] = "hash-a" })).Ok);
        Assert.Contains("\"ids\":[\"hash-a\"]", _service.Seen[^1].Body, StringComparison.Ordinal);
        Assert.Empty((await Run(_ann, List)).Items!);
        await Run(_ann, Add, values: Links("magnet:?xt=b&dn=Two"));
        Assert.True((await Run(_admin, Remove, new JsonObject { ["hash"] = "hash-b" })).Ok);
        Assert.Empty((await Run(_admin, List)).Items!);
    }

    /// <summary>
    /// What: Lists a record whose download is gone from the service.
    /// True: The row says so and keeps its name.
    /// False: It vanishes, and its record can never be cleared.
    /// </summary>
    [Fact]
    public async Task ARecordWithoutItsRowIsMarked()
    {
        await Run(_ann, Add, values: Links("magnet:?xt=a&dn=One"));
        _service.Held.Clear();
        var row = Assert.Single((await Run(_ann, List)).Items!)!;
        Assert.Equal((true, "One"), (row["gone"]!.GetValue<bool>(), row["record"]!["name"]!.GetValue<string>()));
    }

    /// <summary>
    /// What: Calls that fail in each way a service can fail.
    /// True: The viewer reads what the service said, or what happened.
    /// False: A failure looks like a success.
    /// </summary>
    [Fact]
    public async Task AFailureSaysWhatWentWrong()
    {
        _service.Result = "no space left";
        Assert.Equal((false, "no space left"), (await Run(_ann, List)) is var a ? (a.Ok, a.Error) : default);
        Assert.Empty(_stores.Read(new RecordStore("app-" + _app.Id.ToString("N") + "-downloads"), null));
        _service.Status = HttpStatusCode.BadGateway;
        Assert.Contains("502", (await Run(_ann, List with { ErrorAt = string.Empty })).Error, StringComparison.Ordinal);
        _service.Broken = true;
        Assert.False((await Run(_ann, List)).Ok);
        Assert.False((await Run(_ann, Add, values: Links(" \n "))).Ok);
        Assert.False((await Run(_ann, Add, values: Links(string.Join('\n', Enumerable.Range(0, 51))))).Ok);
        Assert.False((await Run(_ann, List with { Records = _records with { Shared = true, Store = "app-" + _app.Id.ToString("N") } })).Ok);
    }

    /// <summary>
    /// What: Keeps and reads records with no service at all.
    /// True: They come back as rows with their fields.
    /// False: An app without a service cannot keep a list.
    /// </summary>
    [Fact]
    public async Task RecordsNeedNoService()
    {
        var here = new AppService { Name = "Here" };
        var kept = new AppRecords { Store = "wishes", Key = "id", Data = [new("title", "{title}"), new("by", "{user.name}")] };
        Assert.True((await Run(_ann, new AppCall { Records = kept with { Use = RecordsUse.Save } }, values: new JsonObject { ["title"] = "A boat", ["user"] = "forged" }, service: here)).Ok);
        var row = Assert.Single((await Run(_ann, new AppCall { Records = kept }, service: here)).Items!)!;
        Assert.Equal(("A boat", "ann"), (row["title"]!.GetValue<string>(), row["by"]!.GetValue<string>()));
        Assert.Empty((await Run(_bob, new AppCall { Records = kept }, service: here)).Items!);
        _caller.Forget(_app with { Services = [here with { Calls = [new AppCall { Records = kept }] }] });
        Assert.Empty((await Run(_ann, new AppCall { Records = kept }, service: here)).Items!);
        Assert.Empty(_service.Seen);
    }

    /// <summary>
    /// What: Reads a shared list from an app, with a record that a custom page kept in it before apps did.
    /// True: Its owner sees it and nobody else does, and a record added by one app shows in another.
    /// False: Moving a page to an app loses who added what.
    /// </summary>
    [Fact]
    public async Task ASharedListHoldsWhatACustomPageKept()
    {
        var database = Path.Combine(_folder, "necto", "pages", "stores.db");
        new StoreDatabase(database, Path.Combine(_folder, "none"), NullLogger.Instance).Insert("downloads", new StoreRecord { Id = "old", UserId = _ann.Id.ToString("D"), Label = "Glass Harbor", Data = new JsonObject { ["hash"] = "abc" } });
        var here = new AppService { Name = "Here" };
        var shared = new AppRecords { Store = "downloads", Shared = true, Key = "hash", Data = [new("hash", "{hash}")] };
        Assert.Equal("abc", Assert.Single((await Run(_ann, new AppCall { Records = shared }, service: here)).Items!)!["hash"]!.GetValue<string>());
        Assert.Empty((await Run(_bob, new AppCall { Records = shared }, service: here)).Items!);
        Assert.Empty((await Run(_ann, new AppCall { Records = shared with { Shared = false } }, service: here)).Items!);

        var other = AppRulesTests.App("other");
        await _caller.RunAsync(other, here, new AppCall { Records = shared with { Use = RecordsUse.Save } }, new AppCallRequest(null, new JsonObject { ["hash"] = "def" }), _ann, "en-us", CancellationToken.None);
        Assert.Equal(2, (await Run(_ann, new AppCall { Records = shared }, service: here)).Items!.Count);
    }

    /// <summary>
    /// What: Fills a path and a form body with values that hold signs with a meaning of their own.
    /// True: Each stays inside its own part, and the call stays below the service's address.
    /// False: A viewer could call another address or add a field.
    /// </summary>
    [Fact]
    public async Task ValuesStayInsideTheAddressAndTheBody()
    {
        var service = _transmission with { Url = "http://127.0.0.1:9/api/", Login = ServiceLogin.Header, Header = "X-Api-Key", Secret = "k" };
        await Run(_ann, new AppCall { Method = CallMethod.Post, Path = "/jobs/{id}/{up}?q={id}", Body = "a={id}&b=1" }, values: new JsonObject { ["id"] = "x/../y?z&c=2", ["up"] = ".." }, service: service);
        var seen = _service.Seen[^1];
        Assert.Equal("/api/jobs/x%2F..%2Fy%3Fz%26c%3D2/?q=x%2F..%2Fy%3Fz%26c%3D2", seen.Address);
        Assert.Equal(("a=x%2F..%2Fy%3Fz%26c%3D2&b=1", "k"), (seen.Body, seen.Key));
        await Run(_ann, new AppCall { }, service: service with { Login = ServiceLogin.Bearer });
        Assert.Equal("Bearer k", _service.Seen[^1].Login);
    }

    // Answers like a download program, and keeps what it was asked.
    /// <summary>
    /// What: Runs calls that need a service while it has no address, as after an import.
    /// True: Each says so, and a record is not removed without its download.
    /// False: A light turns green for a service that is not set up.
    /// </summary>
    [Fact]
    public async Task ACallWithoutAnAddressNeverPassesForOneThatWorked()
    {
        var bare = _transmission with { Url = string.Empty };
        foreach (var call in new[] { new AppCall { Name = "Check" }, List, Add, Remove })
        {
            var answer = await Run(_ann, call, new JsonObject { ["hash"] = "a" }, Links("magnet:?dn=One"), bare);
            Assert.Equal((false, "The service has no address yet."), (answer.Ok, answer.Error));
        }
    }

    private sealed class Service : HttpMessageHandler, IHttpClientFactory
    {
        public List<(string Address, string? Login, string? Key, string Body)> Seen { get; } = [];

        public Dictionary<string, string> Held { get; } = [];

        public string Result { get; set; } = "success";

        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;

        public bool Broken { get; set; }

        public HttpClient CreateClient(string name) => new(this, false);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (Broken)
            {
                throw new HttpRequestException("down");
            }

            var body = request.Content is null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken);
            Seen.Add((request.RequestUri!.PathAndQuery, request.Headers.Authorization?.ToString(), request.Headers.TryGetValues("X-Api-Key", out var key) ? key.First() : null, body));
            if (request.RequestUri.AbsolutePath == "/rpc" && !request.Headers.Contains("X-Transmission-Session-Id"))
            {
                var ask = new HttpResponseMessage(HttpStatusCode.Conflict);
                ask.Headers.Add("X-Transmission-Session-Id", "s1");
                return ask;
            }

            var sent = body.StartsWith('{') ? JsonNode.Parse(body)! : new JsonObject();
            var answer = new JsonObject();
            switch (sent["method"]?.GetValue<string>())
            {
                case "add":
                    var link = sent["arguments"]!["filename"]!.GetValue<string>();
                    var hash = "hash-" + link[link.IndexOf("xt=", StringComparison.Ordinal) + 3];
                    Held[hash] = link[(link.IndexOf("dn=", StringComparison.Ordinal) + 3)..];
                    answer["added"] = new JsonObject { ["hashString"] = hash };
                    break;
                case "remove":
                    Held.Remove(sent["arguments"]!["ids"]![0]!.GetValue<string>());
                    break;
                default:
                    answer["torrents"] = new JsonArray(Held.Select(h => (JsonNode)new JsonObject { ["hashString"] = h.Key, ["name"] = h.Value }).ToArray());
                    break;
            }

            return new HttpResponseMessage(Status) { Content = new StringContent(new JsonObject { ["result"] = Result, ["arguments"] = answer }.ToJsonString(), Encoding.UTF8, "application/json") };
        }
    }
}
