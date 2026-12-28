using System;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One piece of a component. A piece reads only the settings its kind uses, and the rest keep their defaults.
/// </summary>
public sealed record AppPiece
{
    /// <summary>Gets the kind of piece.</summary>
    public PieceKind Kind { get; init; }

    /// <summary>Gets the words of a heading, a text, or a button.</summary>
    public string Text { get; init; } = string.Empty;

    /// <summary>Gets how large a heading, a text, an icon, or an image is.</summary>
    public PieceSize Size { get; init; }

    /// <summary>Gets the symbol of an icon or a button.</summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>Gets the shape of an image.</summary>
    public CardShape Shape { get; init; }

    /// <summary>Gets the item an image shows, or a button opens.</summary>
    public Guid? ItemId { get; init; }

    /// <summary>Gets what a button opens.</summary>
    public PieceTarget Target { get; init; }

    /// <summary>Gets the screen a button opens.</summary>
    public Guid? ScreenId { get; init; }

    /// <summary>Gets the web address a button opens.</summary>
    public string Url { get; init; } = string.Empty;

    /// <summary>Gets how much a button stands out.</summary>
    public ButtonStyle Style { get; init; }

    /// <summary>Gets the items of an Items piece, as a block of their own.</summary>
    public AppBlock? Block { get; init; }
}
