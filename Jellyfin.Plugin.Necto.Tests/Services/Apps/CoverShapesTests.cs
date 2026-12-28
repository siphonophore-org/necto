using System;
using System.IO;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller.Drawing;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Model.Drawing;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public class CoverShapesTests
{
    /// <summary>
    /// A cover's shape comes from its file, once for each version, and never from the size Jellyfin has on record.
    /// True: a portrait cover that replaces a square one shows as a portrait.
    /// False: the app would cut the new cover to the old one's shape, or read every cover for every list.
    /// </summary>
    [Fact]
    public void AReplacedCoverTakesItsNewShape()
    {
        var size = new ImageDimensions(800, 800);
        var reads = 0;
        var (images, stub) = InterfaceStub.Create<IImageProcessor>();
        stub.Answer("GetImageDimensions", _ =>
        {
            reads++;
            return size;
        });
        var covers = new CoverShapes(images);
        var cover = new ItemImageInfo { Path = "/books/cover.jpg", DateModified = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc), Width = 800, Height = 800 };

        Assert.Equal(1d, covers.RatioOf(cover));
        Assert.Equal(1d, covers.RatioOf(cover));
        Assert.Equal(1, reads);

        size = new ImageDimensions(400, 800);
        cover.DateModified = cover.DateModified.AddDays(1);
        Assert.Equal(0.5, covers.RatioOf(cover));
    }

    /// <summary>
    /// A cover that is gone or broken has no shape.
    /// True: the book is listed all the same.
    /// False: one bad file would empty the whole list.
    /// </summary>
    [Fact]
    public void ACoverThatCannotBeReadHasNoShape()
    {
        var (images, stub) = InterfaceStub.Create<IImageProcessor>();
        stub.Answer("GetImageDimensions", _ => throw new FileNotFoundException());

        Assert.Null(new CoverShapes(images).RatioOf(new ItemImageInfo { Path = "/books/gone.jpg" }));
    }
}
