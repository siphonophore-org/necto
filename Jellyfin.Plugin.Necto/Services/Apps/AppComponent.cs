using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A block the administrator made from pieces. Every Component block that names it shows it, so an edit reaches all of them.
/// </summary>
public sealed record AppComponent
{
    /// <summary>Gets the component's id, which a block names it by.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets its name in the builder, which the app never shows.</summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>Gets how its pieces are laid out.</summary>
    public PieceLayout Layout { get; init; }

    /// <summary>Gets where its pieces line up.</summary>
    public TitleAlign Align { get; init; }

    /// <summary>Gets what is behind its pieces.</summary>
    public PieceBackground Background { get; init; }

    /// <summary>Gets the item whose artwork is behind a component with a picture, or <c>null</c> for none.</summary>
    public Guid? ItemId { get; init; }

    /// <summary>Gets its pieces in order.</summary>
    public IReadOnlyList<AppPiece> Pieces { get; init; } = [];
}
