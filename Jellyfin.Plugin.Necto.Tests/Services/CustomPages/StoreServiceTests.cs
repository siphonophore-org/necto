using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using Jellyfin.Plugin.Necto.Configuration.CustomPages;
using Jellyfin.Plugin.Necto.Services.CustomPages;
using Siphonophore.Stolon;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Model.Activity;
using Microsoft.Extensions.Logging.Abstractions;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Jellyfin.Plugin.Necto.Tests.Fakes.Storage;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.CustomPages;

/// <summary>
/// Tests for <see cref="StoreService"/>, which owns the records on disk and the limits that bound them.
/// </summary>
public class StoreServiceTests : IDisposable
{
    private static readonly Guid Alice = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid Bob = Guid.Parse("22222222-2222-2222-2222-222222222222");

    private readonly string _dataPath;
    private readonly CustomPagesSettings _config = new() { Enabled = true };

    public StoreServiceTests()
    {
        _dataPath = Path.Combine(Path.GetTempPath(), "cp-store-tests-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_dataPath);
    }

    public void Dispose()
    {
        GC.SuppressFinalize(this);
        _activity?.Dispose();
        try
        {
            Directory.Delete(_dataPath, recursive: true);
        }
        catch (IOException)
        {
            // A leftover temp directory is not worth failing a test run over.
        }
    }

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));

    private FakeActivity? _log;

    private readonly TestServices.RecordingNotifier _notifier = new();

    private StoreActivity? _activity;

    private StoreService Create()
    {
        var (paths, stub) = InterfaceStub.Create<IApplicationPaths>();
        stub.Answer("get_DataPath", _ => _dataPath);

        if (_log is not null)
        {
            // A quiet spell of an hour, so a summary is only written when a test flushes it.
            _activity = new StoreActivity(_log.Logger, () => null, _notifier, TimeSpan.FromHours(1));
        }

        return new StoreService(paths, NullLogger<StoreService>.Instance, () => _config, _activity, _clock);
    }

    // A settable clock, so retention can be exercised without waiting out a real day.
    private sealed class FakeTimeProvider : TimeProvider
    {
        private DateTimeOffset _now;

        public FakeTimeProvider(DateTimeOffset now) => _now = now;

        public override DateTimeOffset GetUtcNow() => _now;

        public void Advance(TimeSpan by) => _now = _now.Add(by);
    }

    private PageStore Define(string name = "downloads", int max = 10)
    {
        var store = new PageStore { Name = name, MaxRecords = max };
        _config.Stores.Add(store);
        return store;
    }

    private static JsonNode Data(string url) => JsonNode.Parse("{\"url\":\"" + url + "\"}")!;

    // MARK: Finding

    [Fact]
    public void Find_DisabledStore_ReturnsNull()
    {
        var store = Define();
        store.Enabled = false;
        Assert.Null(Create().Find("downloads"));
    }

    [Fact]
    public void Find_IsCaseInsensitive()
    {
        Define();
        Assert.NotNull(Create().Find("DOWNLOADS"));
    }

    [Theory]
    [InlineData("../escape")]
    [InlineData("with/slash")]
    [InlineData("")]
    public void Find_UnsafeName_ReturnsNull(string name)
    {
        // The name becomes a file name under the data directory, so a traversal attempt must not
        // resolve even when a hand edited configuration contains one.
        _config.Stores.Add(new PageStore { Name = name });
        Assert.Null(Create().Find(name));
    }

    // MARK: Creating and reading

    [Fact]
    public void Create_AssignsServerSideFields()
    {
        var service = Create();
        var store = Define();

        var (result, record) = service.Create(store, Data("a"), null, Alice);

        Assert.Equal(StoreWriteResult.Ok, result);
        Assert.NotNull(record);
        Assert.False(string.IsNullOrEmpty(record!.Id));
        Assert.Equal(Alice.ToString("D"), record.UserId);
        Assert.NotEqual(default, record.CreatedUtc);
    }

    [Fact]
    public void Create_AnonymousWrite_HasNoOwner()
    {
        var service = Create();
        var store = Define();

        var (_, record) = service.Create(store, Data("a"), null, Guid.Empty);

        Assert.Null(record!.UserId);
    }

    [Fact]
    public void Read_ScopedToOwner_ExcludesOtherUsers()
    {
        var service = Create();
        var store = Define();
        service.Create(store, Data("alice"), null, Alice);
        service.Create(store, Data("bob"), null, Bob);

        var mine = service.Read(store, Alice);

        Assert.Single(mine);
        Assert.Equal(Alice.ToString("D"), mine[0].UserId);
    }

    [Fact]
    public void Read_ScopedToOwner_ExcludesAnonymousRecords()
    {
        // An unowned record belongs to nobody, so no scoped caller should be handed it.
        var service = Create();
        var store = Define();
        service.Create(store, Data("anon"), null, Guid.Empty);

        Assert.Empty(service.Read(store, Alice));
    }

    [Fact]
    public void Read_Unscoped_ReturnsEverything()
    {
        var service = Create();
        var store = Define();
        service.Create(store, Data("alice"), null, Alice);
        service.Create(store, Data("bob"), null, Bob);

        Assert.Equal(2, service.Read(store, null).Count);
    }

    [Fact]
    public void Read_ReturnsCopies_SoCallerCannotMutateTheStore()
    {
        var service = Create();
        var store = Define();
        service.Create(store, Data("a"), null, Alice);

        var first = service.Read(store, null)[0];
        first.Data!["url"] = "tampered";

        Assert.Equal("a", service.Read(store, null)[0].Data!["url"]!.GetValue<string>());
    }

    // MARK: Limits

    [Fact]
    public void Create_AtRecordLimit_IsRefused()
    {
        var service = Create();
        var store = Define(max: 2);
        service.Create(store, Data("a"), null, Alice);
        service.Create(store, Data("b"), null, Alice);

        var (result, _) = service.Create(store, Data("c"), null, Alice);

        Assert.Equal(StoreWriteResult.Full, result);
        Assert.Equal(2, service.Count(store));
    }

    [Fact]
    public void Create_OversizedPayload_IsRefused()
    {
        var service = Create();
        var store = Define();
        var big = JsonNode.Parse("{\"blob\":\"" + new string('x', StoreService.MaxRecordBytes + 1) + "\"}");

        var (result, _) = service.Create(store, big, null, Alice);

        Assert.Equal(StoreWriteResult.TooLarge, result);
        Assert.Equal(0, service.Count(store));
    }

    [Fact]
    public void EffectiveMaxRecords_ClampsOutOfRangeConfiguration()
    {
        Assert.Equal(1, StoreService.EffectiveMaxRecords(new PageStore { MaxRecords = 0 }));
        Assert.Equal(PageStore.RecordCeiling, StoreService.EffectiveMaxRecords(new PageStore { MaxRecords = int.MaxValue }));
    }

    // MARK: Updating and deleting

    [Fact]
    public void Update_KeepsIdentityAndOwner()
    {
        var service = Create();
        var store = Define();
        var (_, created) = service.Create(store, Data("a"), null, Alice);

        var (result, updated) = service.Update(store, created!.Id, Data("done"), null, null);

        Assert.Equal(StoreWriteResult.Ok, result);
        Assert.Equal(created.Id, updated!.Id);
        Assert.Equal(created.CreatedUtc, updated.CreatedUtc);

        // An administrator writing a status onto a submission must not take it over, or the submitter
        // loses their own view of the row they created.
        Assert.Equal(Alice.ToString("D"), updated.UserId);
        Assert.Equal("done", updated.Data!["url"]!.GetValue<string>());
    }

    [Fact]
    public void Update_ScopedToAnotherOwner_IsNotFound()
    {
        var service = Create();
        var store = Define();
        var (_, created) = service.Create(store, Data("a"), null, Alice);

        var (result, _) = service.Update(store, created!.Id, Data("hijacked"), null, Bob);

        Assert.Equal(StoreWriteResult.NotFound, result);
        Assert.Equal("a", service.Read(store, null)[0].Data!["url"]!.GetValue<string>());
    }

    [Fact]
    public void Delete_ScopedToOwner_RemovesOnlyTheirs()
    {
        var service = Create();
        var store = Define();
        var (_, mine) = service.Create(store, Data("alice"), null, Alice);
        var (_, theirs) = service.Create(store, Data("bob"), null, Bob);

        Assert.False(service.Delete(store, theirs!.Id, Alice));
        Assert.True(service.Delete(store, mine!.Id, Alice));
        Assert.Equal(1, service.Count(store));
    }

    [Fact]
    public void Clear_RemovesEverything()
    {
        var service = Create();
        var store = Define();
        service.Create(store, Data("a"), null, Alice);
        service.Create(store, Data("b"), null, Bob);

        Assert.Equal(2, service.Clear(store));
        Assert.Equal(0, service.Count(store));
    }

    // MARK: Persistence

    [Fact]
    public void Records_SurviveANewServiceInstance()
    {
        var store = Define();
        Create().Create(store, Data("a"), null, Alice);

        var reloaded = Create().Read(store, null);

        Assert.Single(reloaded);
        Assert.Equal("a", reloaded[0].Data!["url"]!.GetValue<string>());
    }

    [Fact]
    public void Records_LiveUnderTheDataDirectory()
    {
        var store = Define();
        Create().Create(store, Data("a"), null, Alice);

        Assert.True(File.Exists(Database));
    }

    [Fact]
    public void UnreadableFile_IsNotOverwritten()
    {
        // Starting empty on a parse failure would let the next write destroy whatever the file held,
        // so the store answers as empty and refuses to write until an administrator looks at it.
        var store = Define();
        var file = Path.Combine(_dataPath, "necto", "pages", "stores", "downloads.json");
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        File.WriteAllText(file, "{ this is not json");

        var service = Create();
        var (result, _) = service.Create(store, Data("a"), null, Alice);

        Assert.Equal(StoreWriteResult.Failed, result);
        Assert.Equal("{ this is not json", File.ReadAllText(file));
    }

    [Fact]
    public void NullEntriesInTheFile_AreSkipped()
    {
        // A hand edited file can hold a bare null. The store skips it and reads the rest.
        var store = Define();
        var file = Path.Combine(_dataPath, "necto", "pages", "stores", "downloads.json");
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        File.WriteAllText(file, "[null,{\"Id\":\"a\",\"CreatedUtc\":\"2026-01-01T00:00:00Z\"}]");

        var service = Create();
        var records = service.Read(store, null);

        Assert.Single(records);
        Assert.Equal("a", records[0].Id);
        Assert.Equal(StoreWriteResult.Ok, service.Create(store, Data("b"), null, Alice).Result);
    }

    /// <summary>
    /// A write the database refuses is reported as failed and keeps nothing.
    /// True: a page is told its record was not kept.
    /// False: a record would show until the next restart and then be gone.
    /// </summary>
    [Fact]
    public void Create_DatabaseCannotOpen_FailsAndKeepsNothing()
    {
        // A folder where the database belongs.
        var store = Define();
        Directory.CreateDirectory(Database);

        var service = Create();
        var (result, _) = service.Create(store, Data("a"), null, Alice);

        Assert.Equal(StoreWriteResult.Failed, result);
        Assert.Empty(service.Read(store, null));
    }

    [Fact]
    public void Stores_AreIsolatedFromEachOther()
    {
        var service = Create();
        var first = Define("downloads");
        var second = Define("requests");
        service.Create(first, Data("a"), null, Alice);

        Assert.Equal(1, service.Count(first));
        Assert.Equal(0, service.Count(second));
    }

    [Fact]
    public void ConcurrentCreates_NeverExceedTheLimit()
    {
        var service = Create();
        var store = Define(max: 20);
        var results = new List<StoreWriteResult>();

        System.Threading.Tasks.Parallel.For(0, 100, _ =>
        {
            var (result, _) = service.Create(store, Data("x"), null, Alice);
            lock (results)
            {
                results.Add(result);
            }
        });

        Assert.Equal(20, service.Count(store));
        Assert.Equal(20, results.FindAll(r => r == StoreWriteResult.Ok).Count);
    }

    // MARK: Retention

    [Fact]
    public void Retention_ZeroKeepsRecordsForever()
    {
        var service = Create();
        var store = Define();
        store.RetentionDays = 0;
        service.Create(store, Data("a"), null, Alice);

        _clock.Advance(TimeSpan.FromDays(3650));

        Assert.Equal(1, service.Count(store));
    }

    [Fact]
    public void Retention_RemovesRecordsPastTheirAge()
    {
        var service = Create();
        var store = Define();
        store.RetentionDays = 7;
        service.Create(store, Data("old"), null, Alice);

        _clock.Advance(TimeSpan.FromDays(8));

        Assert.Equal(0, service.Count(store));
    }

    [Fact]
    public void Retention_KeepsRecordsInsideTheirAge()
    {
        var service = Create();
        var store = Define();
        store.RetentionDays = 7;
        service.Create(store, Data("fresh"), null, Alice);

        _clock.Advance(TimeSpan.FromDays(6));

        Assert.Equal(1, service.Count(store));
    }

    [Fact]
    public void Retention_IsMeasuredFromCreationNotLastWrite()
    {
        // A status update from an administrator must not extend a submission's lifetime, or a busy row
        // would outlive the policy indefinitely.
        var service = Create();
        var store = Define();
        store.RetentionDays = 7;
        var (_, created) = service.Create(store, Data("a"), null, Alice);

        _clock.Advance(TimeSpan.FromDays(6));
        service.Update(store, created!.Id, Data("touched"), null, null);
        _clock.Advance(TimeSpan.FromDays(2));

        Assert.Equal(0, service.Count(store));
    }

    [Fact]
    public void Retention_AppliesOnReadSoNothingExpiredIsServed()
    {
        var service = Create();
        var store = Define();
        store.RetentionDays = 1;
        service.Create(store, Data("a"), null, Alice);

        _clock.Advance(TimeSpan.FromDays(2));

        Assert.Empty(service.Read(store, null));
    }

    [Fact]
    public void Retention_ExpiredRecordsAreRemovedFromDisk()
    {
        var store = Define();
        store.RetentionDays = 1;
        Create().Create(store, Data("a"), null, Alice);

        _clock.Advance(TimeSpan.FromDays(2));
        Create().Count(store);

        // A fresh service reads the file back, so an empty result proves the trim was persisted rather
        // than only applied in memory.
        Assert.Empty(Create().Read(store, null));
    }

    [Fact]
    public void Retention_FreesRoomAgainstTheRecordLimit()
    {
        var service = Create();
        var store = Define(max: 1);
        store.RetentionDays = 1;
        service.Create(store, Data("a"), null, Alice);
        Assert.Equal(StoreWriteResult.Full, service.Create(store, Data("b"), null, Alice).Result);

        _clock.Advance(TimeSpan.FromDays(2));

        Assert.Equal(StoreWriteResult.Ok, service.Create(store, Data("c"), null, Alice).Result);
    }

    [Fact]
    public void SweepAll_PagesOff_RemovesNothing()
    {
        var service = Create();
        var expire = Define("expire");
        expire.RetentionDays = 1;
        service.Create(expire, Data("b"), null, Alice);
        _clock.Advance(TimeSpan.FromDays(2));
        _config.Enabled = false;

        Assert.Equal(0, service.SweepAll());
        _config.Enabled = true;
        Assert.Equal(1, service.SweepAll());
    }

    [Fact]
    public void SweepAll_ClearsStoresNobodyIsReading()
    {
        // This is the whole reason the scheduled task exists: a store that stopped receiving traffic
        // would otherwise keep its last records forever whatever retention said.
        var service = Create();
        var keep = Define("keep");
        var expire = Define("expire");
        expire.RetentionDays = 1;
        service.Create(keep, Data("a"), null, Alice);
        service.Create(expire, Data("b"), null, Alice);

        _clock.Advance(TimeSpan.FromDays(2));

        Assert.Equal(1, service.SweepAll());
        Assert.Equal(1, service.Count(keep));
    }

    [Fact]
    public void ExpiresAt_ZeroRetentionNeverExpires()
    {
        Assert.Null(StoreService.ExpiresAt(DateTime.UtcNow, 0));
        Assert.Null(StoreService.ExpiresAt(DateTime.UtcNow, -5));
    }

    // MARK: Notification

    [Fact]
    public void Notify_OffByDefault_WritesNoActivityEntry()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define();

        service.Create(store, Data("a"), null, Alice);

        Assert.Empty(_log!.Entries);
    }

    [Fact]
    public void Notify_OnWrite_WritesAnActivityEntry()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define();
        store.NotifyOnWrite = true;

        service.Create(store, Data("a"), "Big Buck Bunny", Alice);
        _activity!.Flush();

        Assert.Single(_log!.Entries, l =>
            l.Name == "Record added"
            && l.ShortOverview == "Added Big Buck Bunny to downloads"
            && l.Type == "Necto.PagesRecordsAdded");
    }

    [Fact]
    public void Notify_SumsABurst()
    {
        // A submission form under load would otherwise put one entry in the feed per submission and
        // bury everything else in it.
        _log = new FakeActivity();
        var service = Create();
        var store = Define(max: 50);
        store.NotifyOnWrite = true;

        for (var i = 0; i < 10; i++)
        {
            service.Create(store, Data("a"), null, Alice);
        }

        _activity!.Flush();

        Assert.Single(_log!.Entries, l =>
            l.Name == "Records added" && l.ShortOverview == "Added 10 records to downloads");
    }

    [Fact]
    public void Notify_WritesNothingUntilTheBurstGoesQuiet()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define();
        store.NotifyOnWrite = true;

        service.Create(store, Data("a"), null, Alice);

        Assert.Empty(_log!.Entries);
    }

    // MARK: Activity log wording

    [Theory]
    [InlineData(1, null, "Added a record to downloads")]
    [InlineData(1, "Big Buck Bunny", "Added Big Buck Bunny to downloads")]
    [InlineData(4, null, "Added 4 records to downloads")]
    public void AddedOverview_ReadsAsASentence(int count, string? label, string expected)
    {
        var reasons = new Dictionary<string, int>();
        if (label is not null)
        {
            reasons[label] = 1;
        }

        var tally = new ActivityTally(count, new Dictionary<string, int> { ["downloads"] = count }, reasons);

        Assert.Equal(expected, StoreActivity.AddedOverview(tally));
    }

    [Fact]
    public void RemovedOverview_NamesEachStoreAndLabel()
    {
        var tally = new ActivityTally(
            3,
            new Dictionary<string, int> { ["queue"] = 2, ["downloads"] = 1 },
            new Dictionary<string, int> { ["Holiday photos"] = 1 });

        Assert.Equal(
            "Removed 3 records from queue (2), downloads, including Holiday photos",
            StoreActivity.RemovedOverview(tally));
    }

    [Theory]
    [InlineData(1, null, "Cleared 1 record from downloads")]
    [InlineData(5, null, "Cleared 5 records from downloads")]
    [InlineData(1, "Johnny", "Johnny cleared 1 record from downloads")]
    [InlineData(5, "Johnny", "Johnny cleared 5 records from downloads")]
    public void ClearedOverview_ReadsAsASentence(int removed, string? userName, string expected)
    {
        Assert.Equal(expected, StoreActivity.ClearedOverview("downloads", removed, userName));
    }

    // MARK: Labels

    [Fact]
    public void Create_KeepsTheLabelOnTheRecord()
    {
        var service = Create();
        var store = Define();

        var (_, record) = service.Create(store, Data("a"), "Big Buck Bunny", Alice);

        Assert.Equal("Big Buck Bunny", record!.Label);
    }

    [Fact]
    public void Update_WithoutALabel_KeepsTheStoredOne()
    {
        // An update writing a status is not a rename, so the name an administrator already saw in the
        // activity log has to survive it, or the removal notice would name something different.
        var service = Create();
        var store = Define();
        var (_, created) = service.Create(store, Data("a"), "Big Buck Bunny", Alice);

        var (_, updated) = service.Update(store, created!.Id, Data("done"), null, null);

        Assert.Equal("Big Buck Bunny", updated!.Label);
    }

    [Fact]
    public void Update_WithALabel_ReplacesIt()
    {
        var service = Create();
        var store = Define();
        var (_, created) = service.Create(store, Data("a"), "Old name", Alice);

        var (_, updated) = service.Update(store, created!.Id, Data("a"), "New name", null);

        Assert.Equal("New name", updated!.Label);
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("   ", null)]
    [InlineData("  spaced  ", "spaced")]
    public void CleanLabel_DiscardsNothingUsable(string? raw, string? expected)
    {
        Assert.Equal(expected, StoreService.CleanLabel(raw));
    }

    [Fact]
    public void CleanLabel_FlattensControlCharacters()
    {
        // The label lands in an admin facing feed, so a page must not be able to write a line break
        // into it and forge what looks like a second entry.
        Assert.Equal("one two", StoreService.CleanLabel("one\ntwo"));
    }

    [Fact]
    public void CleanLabel_CapsTheLength()
    {
        var cleaned = StoreService.CleanLabel(new string('x', StoreService.MaxLabelLength + 50));
        Assert.Equal(StoreService.MaxLabelLength, cleaned!.Length);
    }

    [Fact]
    public void Notify_OnDelete_AlsoWritesAnEntry()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define();
        store.NotifyOnWrite = true;
        var (_, created) = service.Create(store, Data("a"), "Big Buck Bunny", Alice);

        service.Delete(store, created!.Id, null);
        _activity!.Flush();

        // The label was given when the record was written, so the removal names it too.
        Assert.Single(_log!.Entries, l =>
            l.Name == "Record removed"
            && l.ShortOverview == "Removed Big Buck Bunny from downloads"
            && l.Type == "Necto.PagesRecordsRemoved");
    }

    [Fact]
    public void Notify_AddsAndRemovesAreSummedPerOutcome()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define(max: 50);
        store.NotifyOnWrite = true;

        var (_, first) = service.Create(store, Data("a"), "one", Alice);
        service.Create(store, Data("b"), "two", Alice);
        service.Delete(store, first!.Id, null);
        _activity!.Flush();

        Assert.Equal(2, _log!.Entries.Count);
        Assert.Single(_log!.Entries, l => l.Name == "Records added");
        Assert.Single(_log!.Entries, l => l.Name == "Record removed");
    }

    // MARK: File format

    private string StoreFile(string name = "downloads")
        => Path.Combine(_dataPath, "necto", "pages", "stores", name + ".json");

    private string Database => Path.Combine(_dataPath, "necto", "pages", "stores.db");

    private void WriteStoreFile(string json, string name = "downloads")
    {
        Directory.CreateDirectory(Path.GetDirectoryName(StoreFile(name))!);
        File.WriteAllText(StoreFile(name), json);
    }

    /// <summary>
    /// A changed, a removed, and a cleared record are the same after a restart.
    /// True: each change reaches the one row it is about.
    /// False: a restart would bring back what a page changed or removed.
    /// </summary>
    [Fact]
    public void Changes_AfterARestart_AreKept()
    {
        var store = Define();
        var other = Define("other");
        var service = Create();
        var (_, kept) = service.Create(store, Data("a"), "first", Alice);
        var (_, gone) = service.Create(store, Data("b"), null, Alice);
        service.Create(other, Data("c"), null, Alice);
        _clock.Advance(TimeSpan.FromMinutes(5));

        Assert.Equal(StoreWriteResult.Ok, service.Update(store, kept!.Id, Data("changed"), "second", null).Result);
        Assert.True(service.Delete(store, gone!.Id, null));
        Assert.Equal(1, service.Clear(other));

        var again = Create();
        var record = Assert.Single(again.Read(store, null));
        Assert.Equal("changed", record.Data!["url"]!.GetValue<string>());
        Assert.Equal("second", record.Label);
        Assert.Equal(kept.CreatedUtc, record.CreatedUtc);
        Assert.Equal(DateTimeKind.Utc, record.CreatedUtc.Kind);
        Assert.Equal(kept.CreatedUtc.AddMinutes(5), record.UpdatedUtc);
        Assert.Equal(kept.UserId, record.UserId);
        Assert.Empty(again.Read(other, null));
    }

    /// <summary>
    /// A store kept as a JSON file is copied into the database once, and its file is kept beside, renamed.
    /// True: an update keeps every record, and a removed one stays removed.
    /// False: an update would lose a store, or bring back its old records at each start.
    /// </summary>
    [Fact]
    public void Load_JsonFile_IsImportedOnceAndKept()
    {
        var store = Define();
        const string Json = "[{\"Id\":\"a\",\"CreatedUtc\":\"2026-01-01T00:00:00Z\",\"Data\":{\"url\":\"a\"}},{\"Id\":\"b\",\"CreatedUtc\":\"2026-01-01T00:00:00Z\"}]";
        WriteStoreFile(Json);

        var service = Create();
        Assert.Equal(2, service.Read(store, null).Count);
        Assert.False(File.Exists(StoreFile()));
        Assert.Equal(Json, File.ReadAllText(StoreFile() + StoreDatabase.ImportedSuffix));

        // The file back under its own name, as when it could not be renamed, is not read again.
        service.Delete(store, "a", null);
        WriteStoreFile(Json);
        Assert.Equal("b", Assert.Single(Create().Read(store, null)).Id);
    }

    /// <summary>
    /// A record without an id, or with one another has, is imported under an id of its own.
    /// True: a hand edited file is imported whole.
    /// False: one bad entry would keep the whole store from being read.
    /// </summary>
    [Fact]
    public void Load_JsonFileWithRepeatedIds_KeepsEveryRecord()
    {
        var store = Define();
        WriteStoreFile("[{\"Id\":\"a\",\"Label\":\"1\"},{\"Id\":\"a\",\"Label\":\"2\"},{\"Label\":\"3\"}]");

        var records = Create().Read(store, null);

        Assert.Equal(new[] { "1", "2", "3" }, records.Select(r => r.Label).Order());
        Assert.Equal(3, records.Select(r => r.Id).Distinct().Count());
        Assert.DoesNotContain(records, r => string.IsNullOrEmpty(r.Id));
    }

    /// <summary>
    /// A store whose JSON file cannot be read refuses writes, and the others go on.
    /// True: one damaged file costs its own store only, and is read once repaired.
    /// False: every store would stop, or the damaged one would start empty.
    /// </summary>
    [Fact]
    public void Load_UnreadableJsonFile_LeavesOtherStoresAlone()
    {
        var store = Define();
        var other = Define("other");
        WriteStoreFile("{ this is not json");
        var service = Create();

        Assert.Equal(StoreWriteResult.Failed, service.Create(store, Data("a"), null, Alice).Result);
        Assert.Equal(StoreWriteResult.Ok, service.Create(other, Data("a"), null, Alice).Result);

        WriteStoreFile("[{\"Id\":\"a\"}]");
        Assert.Equal("a", Assert.Single(Create().Read(store, null)).Id);
    }

    /// <summary>
    /// A damaged database is left as it is, and its stores answer as empty and refuse writes.
    /// True: an administrator can still repair or restore the file.
    /// False: the next write would replace everything pages collected.
    /// </summary>
    [Fact]
    public void Load_DamagedDatabase_IsNotReplaced()
    {
        var store = Define();
        var damaged = new string('x', 4096);
        Directory.CreateDirectory(Path.GetDirectoryName(Database)!);
        File.WriteAllText(Database, damaged);

        var service = Create();

        Assert.Empty(service.Read(store, null));
        Assert.Equal(StoreWriteResult.Failed, service.Create(store, Data("a"), null, Alice).Result);
        Assert.Equal(damaged, File.ReadAllText(Database));
    }

    [Fact]
    public void Load_ReadsAnIndentedFileFromAnEarlierVersion()
    {
        var store = Define();
        Directory.CreateDirectory(Path.GetDirectoryName(StoreFile())!);
        File.WriteAllText(StoreFile(), """
            [
              {
                "Id": "4752bb755ed34da79b118484d480288c",
                "CreatedUtc": "2026-01-01T00:00:00Z",
                "UpdatedUtc": "2026-01-01T00:00:00Z",
                "UserId": "11111111-1111-1111-1111-111111111111",
                "Label": "legacy",
                "Data": {
                  "url": "a"
                }
              }
            ]
            """);

        var service = Create();
        var records = service.Read(store, null);

        Assert.Single(records);
        Assert.Equal("legacy", records[0].Label);
        Assert.Equal("a", records[0].Data!["url"]!.GetValue<string>());

        service.Create(store, Data("b"), null, Alice);
        Assert.Equal(2, Create().Read(store, null).Count);
    }

    // MARK: Total size budget

    // Writes a store file already holding just over the budget, so the budget can be exercised without
    // making thousands of writes.
    private PageStore DefineNearlyFull(out string firstId)
    {
        var store = Define(max: PageStore.RecordCeiling);
        var chunk = new string('x', 60 * 1024);
        var count = (int)(StoreService.MaxStoreBytes / (chunk.Length + 8)) + 1;
        var records = new System.Text.StringBuilder("[");
        firstId = "r0";
        for (var i = 0; i < count; i++)
        {
            if (i > 0)
            {
                records.Append(',');
            }

            records.Append("{\"Id\":\"r").Append(i).Append("\",\"CreatedUtc\":\"2026-01-01T00:00:00Z\",\"UpdatedUtc\":\"2026-01-01T00:00:00Z\",")
                .Append("\"UserId\":\"11111111-1111-1111-1111-111111111111\",\"Data\":{\"v\":\"").Append(chunk).Append("\"}}");
        }

        records.Append(']');
        Directory.CreateDirectory(Path.GetDirectoryName(StoreFile())!);
        File.WriteAllText(StoreFile(), records.ToString());
        return store;
    }

    [Fact]
    public void Create_PastTheStoreBudget_IsRefused()
    {
        var store = DefineNearlyFull(out _);
        var service = Create();

        var (result, record) = service.Create(store, Data("one more"), null, Alice);

        Assert.Equal(StoreWriteResult.OverBudget, result);
        Assert.Null(record);
        Assert.DoesNotContain(Create().Read(store, null), r => r.Data?["url"] is not null);
    }

    [Fact]
    public void Update_ThatGrowsAStorePastItsBudget_IsRefused()
    {
        var store = DefineNearlyFull(out var id);
        var service = Create();

        var (result, _) = service.Update(store, id, JsonNode.Parse("{\"v\":\"" + new string('y', 63 * 1024) + "\"}"), null, null);

        Assert.Equal(StoreWriteResult.OverBudget, result);
    }

    [Fact]
    public void Update_ThatShrinksARecord_IsAllowedEvenOverBudget()
    {
        var store = DefineNearlyFull(out var id);
        var service = Create();

        var (result, _) = service.Update(store, id, Data("small"), null, null);

        Assert.Equal(StoreWriteResult.Ok, result);
    }

    [Fact]
    public void Delete_FreesRoomInTheBudget()
    {
        var store = DefineNearlyFull(out _);
        var service = Create();
        Assert.Equal(StoreWriteResult.OverBudget, service.Create(store, Data("x"), null, Alice).Result);

        // Removing two records frees well over the overshoot.
        Assert.True(service.Delete(store, "r1", null));
        Assert.True(service.Delete(store, "r2", null));

        Assert.Equal(StoreWriteResult.Ok, service.Create(store, Data("x"), null, Alice).Result);
    }

    // MARK: Clearing

    [Fact]
    public void Clear_WritesAnActivityEntry()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define();
        service.Create(store, Data("a"), null, Alice);
        service.Create(store, Data("b"), null, Alice);
        store.NotifyOnWrite = true;

        Assert.Equal(2, service.Clear(store, "Johnny"));

        Assert.Single(_log!.Entries, l =>
            l.Name == "Store cleared"
            && l.ShortOverview == "Johnny cleared 2 records from downloads"
            && l.Type == "Necto.PagesStoreCleared");
    }

    [Fact]
    public void Clear_IsWrittenAtOnceRatherThanSummed()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define();
        store.NotifyOnWrite = true;
        service.Create(store, Data("a"), null, Alice);

        service.Clear(store);

        // The clear goes out on its own while the earlier addition is still waiting in the summary.
        Assert.Single(_log!.Entries);
        Assert.Single(_log!.Entries, l => l.Type == "Necto.PagesStoreCleared");
    }

    [Fact]
    public void Clear_OnAStoreThatDoesNotNotify_WritesNothing()
    {
        _log = new FakeActivity();
        var service = Create();
        var store = Define();
        service.Create(store, Data("a"), null, Alice);

        service.Clear(store);

        Assert.Empty(_log!.Entries);
    }

    // MARK: Sweep cancellation

    [Fact]
    public void SweepAll_HonoursCancellation()
    {
        var store = Define();
        store.RetentionDays = 1;
        var service = Create();
        service.Create(store, Data("a"), null, Alice);
        _clock.Advance(TimeSpan.FromDays(2));

        using var cancelled = new System.Threading.CancellationTokenSource();
        cancelled.Cancel();

        Assert.Throws<OperationCanceledException>(() => service.SweepAll(cancelled.Token));

        // Nothing was swept, so the expired record is still on disk for the next run.
        store.RetentionDays = 0;
        Assert.Single(Create().Read(store, null));
    }
}
