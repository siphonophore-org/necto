using System;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// An app's icon, with its own drawing for a phone that needs another size or background.
/// </summary>
/// <param name="Main">The icon.</param>
/// <param name="Apple">The one an iPhone puts on its home screen, or empty to use the icon.</param>
/// <param name="Maskable">The one Android cuts to its own shape, or empty to use the icon.</param>
public sealed record AppIcons(ReadOnlyMemory<byte> Main, ReadOnlyMemory<byte> Apple = default, ReadOnlyMemory<byte> Maskable = default);
