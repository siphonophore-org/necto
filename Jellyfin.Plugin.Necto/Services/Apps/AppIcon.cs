using System;
using System.Buffers.Binary;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Checks the icon the builder draws, which phones only accept as a PNG of a known size.
/// </summary>
public static class AppIcon
{
    /// <summary>The width and height of an icon in pixels.</summary>
    public const int Size = 512;

    /// <summary>The most bytes an icon may have.</summary>
    public const int MostBytes = 2 * 1024 * 1024;

    private const int HeaderLength = 24;

    private static ReadOnlySpan<byte> Signature => [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    /// <summary>
    /// Reads an icon from its base64 text.
    /// </summary>
    /// <param name="text">The base64 text.</param>
    /// <param name="icon">The PNG, or empty when it is not one of the right size.</param>
    /// <returns><c>true</c> when it is a PNG of <see cref="Size"/> by <see cref="Size"/>.</returns>
    public static bool TryRead(string text, out byte[] icon)
    {
        ArgumentNullException.ThrowIfNull(text);
        icon = [];
        if (text.Length > MostBytes / 3 * 4)
        {
            return false;
        }

        var bytes = new byte[text.Length];
        if (!Convert.TryFromBase64String(text, bytes, out var length) || !IsIcon(bytes.AsSpan(0, length)))
        {
            return false;
        }

        icon = bytes[..length];
        return true;
    }

    private static bool IsIcon(ReadOnlySpan<byte> data)
        => data.Length > HeaderLength
            && data.StartsWith(Signature)
            && data.Slice(12, 4).SequenceEqual("IHDR"u8)
            && BinaryPrimitives.ReadUInt32BigEndian(data[16..]) == Size
            && BinaryPrimitives.ReadUInt32BigEndian(data[20..]) == Size;
}
