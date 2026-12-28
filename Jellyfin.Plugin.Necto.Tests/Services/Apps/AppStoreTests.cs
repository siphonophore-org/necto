using System;
using System.IO;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Apps;
using Microsoft.Extensions.Logging.Abstractions;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public sealed class AppStoreTests : IDisposable
{
    private readonly string _folder = Path.Combine(Path.GetTempPath(), Path.GetRandomFileName());

    private AppStore Store() => new(_folder, NullLogger<AppStore>.Instance, TimeProvider.System);

    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, true);
        }
    }

    internal static byte[] Png(uint width = 512, uint height = 512)
    {
        byte[] png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, .. "IHDR"u8, .. new byte[13]];
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(16), width);
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(20), height);
        return png;
    }

    [Fact]
    public void AnAppComesBackAsItWasSaved()
    {
        var app = AppRulesTests.App("movies", new AppBlock { Type = BlockType.PosterGrid, Genres = ["Horror"], Watched = WatchedFilter.Unplayed, Sort = BlockSort.Random, Links = [new AppLink("A", "https://a.b")] });
        Assert.NotNull(Store().Save(app, new AppIcons(Png()), out _));
        var kept = Store().Find("movies")!;
        var block = kept.Screens[0].Blocks[0];
        Assert.Equal((app.Id, BlockType.PosterGrid, WatchedFilter.Unplayed, BlockSort.Random, "Horror", "https://a.b"), (kept.Id, block.Type, block.Watched, block.Sort, block.Genres[0], block.Links[0].Url));
        Assert.Contains("\"PosterGrid\"", File.ReadAllText(Path.Combine(_folder, "apps.json")), StringComparison.Ordinal);
        using var icon = Store().OpenIcon(app.Id);
        Assert.Equal(Png().Length, icon!.Length);
    }

    [Fact]
    public void SavingAgainReplacesTheAppAndKeepsItsIcon()
    {
        var app = AppRulesTests.App();
        var store = Store();
        store.Save(app, new AppIcons(Png()), out _);
        store.Save(app with { Slug = "films" }, null, out _);
        Assert.Equal("films", Assert.Single(store.List()).Slug);
        Assert.Null(store.Find("movies"));
        using var icon = store.OpenIcon(app.Id);
        Assert.NotNull(icon);
    }

    [Fact]
    public void EachPhoneGetsItsOwnDrawingUntilTheIconHasNone()
    {
        var store = Store();
        var app = AppRulesTests.App();
        store.Save(app, new AppIcons(Png(), Large(1), Large(2)), out _);
        Assert.Equal([0, 1, 2], Enum.GetValues<IconKind>().Select(v => Extra(store, v)));
        store.Save(app, new AppIcons(Png()), out _);
        Assert.Equal([0, 0, 0], Enum.GetValues<IconKind>().Select(v => Extra(store, v)));
        store.Save(app, new AppIcons(Png(), Large(1), Large(2)), out _);
        store.Delete(app.Id);
        Assert.Empty(Directory.GetFiles(Path.Combine(_folder, "icons")));

        byte[] Large(int extra) => [.. Png(), .. new byte[extra]];
        long Extra(AppStore from, IconKind kind)
        {
            using var icon = from.OpenIcon(app.Id, kind);
            return icon!.Length - Png().Length;
        }
    }

    [Fact]
    public void ARefusedAppChangesNothing()
    {
        var store = Store();
        store.Save(AppRulesTests.App(), null, out _);
        var second = AppRulesTests.App();
        Assert.Null(store.Save(second, new AppIcons(Png()), out var problem));
        Assert.Equal(TranslationKeys.AppsErrorAddressTaken, problem);
        Assert.Single(store.List());
        Assert.Null(store.OpenIcon(second.Id));
    }

    [Fact]
    public void DeletingTakesTheIconToo()
    {
        var store = Store();
        var app = AppRulesTests.App();
        var other = AppRulesTests.App("shows");
        store.Save(app, new AppIcons(Png()), out _);
        store.Save(other, null, out _);
        Assert.True(store.Delete(app.Id));
        Assert.False(store.Delete(app.Id));
        Assert.Null(store.OpenIcon(app.Id));
        Assert.Equal(other.Id, store.List().Single().Id);
        Assert.True(store.Delete(other.Id));
    }

    [Fact]
    public void AnIconIsAPngOfTheRightSize()
    {
        Assert.True(AppIcon.TryRead(Convert.ToBase64String(Png()), out var icon));
        Assert.Equal(Png(), icon);
        Assert.False(AppIcon.TryRead(Convert.ToBase64String(Png(100)), out _));
        Assert.False(AppIcon.TryRead(Convert.ToBase64String("<svg onload=alert(1)></svg> and more"u8), out _));
        Assert.False(AppIcon.TryRead("not base64!", out _));
        Assert.False(AppIcon.TryRead(string.Empty, out _));
        Assert.False(AppIcon.TryRead(new string('A', 4 * 1024 * 1024), out _));
    }
}
