using System;
using System.IO;
using Jellyfin.Plugin.Necto.Services.Apps;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public sealed class PlaceStoreTests : IDisposable
{
    private static readonly DateTime Past = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "necto-apps-" + Guid.NewGuid().ToString("N"));
    private readonly Guid _user = Guid.NewGuid();
    private readonly Guid _book = Guid.NewGuid();

    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, true);
        }
    }

    private PlaceStore Store() => new(_folder, NullLogger<PlaceStore>.Instance, TimeProvider.System);

    [Fact]
    public void APlaceIsKeptToTheTickAcrossARestart()
    {
        Store().Save(_user, _book, new Place { Position = 1234567, At = Past, Speed = 1.25 }, 9999999);
        var kept = Store().Get(_user)[_book];
        Assert.Equal(1234567, kept.Position);
        Assert.Equal(1.25, kept.Speed);
        Assert.Equal(Past, kept.At);
    }

    [Fact]
    public void AnOlderPlaceFromAPhoneThatWasOfflineNeverUndoesALaterOne()
    {
        var store = Store();
        store.Save(_user, _book, new Place { Position = 500, At = Past.AddHours(1) }, 1000);
        Assert.Equal(500, store.Save(_user, _book, new Place { Position = 100, At = Past }, 1000).Position);
        Assert.Equal(500, store.Get(_user)[_book].Position);
    }

    [Fact]
    public void AClockThatRunsAheadIsHeldToNow()
        => Assert.True(Store().Save(_user, _book, new Place { At = DateTime.UtcNow.AddYears(1) }, 10).At <= DateTime.UtcNow);

    [Theory]
    [InlineData(-5, 0)]
    [InlineData(5000, 1000)]
    public void APlaceStaysInsideTheBook(long sent, long kept)
        => Assert.Equal(kept, Store().Save(_user, _book, new Place { Position = sent, At = Past }, 1000).Position);

    [Fact]
    public void ListenersNeverShareAPlace()
    {
        var store = Store();
        store.Save(_user, _book, new Place { Position = 5, At = Past }, 10);
        Assert.Empty(store.Get(Guid.NewGuid()));
    }
}
