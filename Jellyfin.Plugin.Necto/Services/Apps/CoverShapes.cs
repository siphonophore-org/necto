using System;
using System.IO;
using MediaBrowser.Controller.Drawing;
using MediaBrowser.Controller.Entities;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Knows the shape of each audiobook's cover. Jellyfin keeps the size of the first cover when it is replaced, so the
/// size comes from the file, once for each version of it.
/// </summary>
public sealed class CoverShapes
{
    private readonly ExpiringMap<(string Path, DateTime Modified), Shape> _shapes = new(5000, TimeSpan.FromDays(1));
    private readonly IImageProcessor _images;

    /// <summary>
    /// Initializes a new instance of the <see cref="CoverShapes"/> class.
    /// </summary>
    /// <param name="images">Reads the size of an image file.</param>
    public CoverShapes(IImageProcessor images)
    {
        _images = images;
    }

    /// <summary>
    /// Finds how wide a cover is for its height.
    /// </summary>
    /// <param name="cover">The cover.</param>
    /// <returns>1 for a square, less for a portrait, or null when the file cannot be read.</returns>
    public double? RatioOf(ItemImageInfo cover)
    {
        ArgumentNullException.ThrowIfNull(cover);
        var key = (cover.Path, cover.DateModified);
        if (!_shapes.TryGet(key, out var shape) || shape is null)
        {
            shape = Read(cover.Path);
            _shapes.Set(key, shape);
        }

        return shape.Ratio;
    }

    private Shape Read(string path)
    {
        try
        {
            var size = _images.GetImageDimensions(path);
            return new Shape(size is { Width: > 0, Height: > 0 } ? (double)size.Width / size.Height : null);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return new Shape(null);
        }
    }

    // A file that cannot be read is kept too, so it is not read for every list.
    private sealed record Shape(double? Ratio);
}
