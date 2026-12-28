using System;
using System.Collections.Generic;
using System.Security.Claims;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Services.Apps;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.Necto.Api.Apps;

/// <summary>
/// The audiobooks an app shows, with the files of a split book put together and the listener's place in each.
/// </summary>
[ApiController]
[AppsSwitch]
[Authorize]
[Route("Necto/Books")]
public sealed class BooksController : ControllerBase
{
    private const string UserIdClaim = "Jellyfin-UserId";

    private readonly BookLibrary _books;
    private readonly IUserManager _users;

    /// <summary>
    /// Initializes a new instance of the <see cref="BooksController"/> class.
    /// </summary>
    /// <param name="books">Reads the audiobooks.</param>
    /// <param name="users">Finds the listener who is signed in.</param>
    public BooksController(BookLibrary books, IUserManager users)
    {
        _books = books;
        _users = users;
    }

    /// <summary>Lists the books the listener can see, with their place in each.</summary>
    /// <returns>The books.</returns>
    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public ActionResult<IReadOnlyList<BookSummary>> List() => Listener() is { } user ? Ok(_books.List(user)) : Forbid();

    /// <summary>Reads one book with its files and chapters.</summary>
    /// <param name="id">The book, or any item it is made of.</param>
    /// <returns>The book, or not found.</returns>
    [HttpGet("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<BookDetail> Get([FromRoute] Guid id)
        => Listener() is not { } user ? Forbid() : _books.Get(user, id) is { } book ? Ok(book) : NotFound();

    /// <summary>Saves where the listener is in a book.</summary>
    /// <param name="id">The book.</param>
    /// <param name="place">Where they are.</param>
    /// <param name="late">Whether they listened away from the server, so Jellyfin has not heard of it.</param>
    /// <returns>The place that is kept, which is a later one when another device has it.</returns>
    [HttpPut("{id:guid}/Place")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<Place> SavePlace([FromRoute] Guid id, [FromBody] Place place, [FromQuery] bool late = false)
        => Listener() is not { } user ? Forbid() : _books.Save(user, id, place, late) is { } kept ? Ok(kept) : NotFound();

    /// <summary>Marks a book as played.</summary>
    /// <param name="id">The book.</param>
    /// <returns>The place that is kept, or not found.</returns>
    [HttpPut("{id:guid}/Played")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<Place> MarkPlayed([FromRoute] Guid id)
        => Listener() is not { } user ? Forbid() : _books.SetPlayed(user, id, true) is { } kept ? Ok(kept) : NotFound();

    /// <summary>Marks a book as not played, which starts it over.</summary>
    /// <param name="id">The book.</param>
    /// <returns>The place that is kept, or not found.</returns>
    [HttpDelete("{id:guid}/Played")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<Place> UnmarkPlayed([FromRoute] Guid id)
        => Listener() is not { } user ? Forbid() : _books.SetPlayed(user, id, false) is { } kept ? Ok(kept) : NotFound();

    /// <summary>Adds a book to the listener's favorites.</summary>
    /// <param name="id">The book.</param>
    /// <returns>Nothing, or not found.</returns>
    [HttpPut("{id:guid}/Favorite")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult MarkFavorite([FromRoute] Guid id)
        => Listener() is not { } user ? Forbid() : _books.SetFavorite(user, id, true) ? NoContent() : NotFound();

    /// <summary>Takes a book out of the listener's favorites.</summary>
    /// <param name="id">The book.</param>
    /// <returns>Nothing, or not found.</returns>
    [HttpDelete("{id:guid}/Favorite")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult UnmarkFavorite([FromRoute] Guid id)
        => Listener() is not { } user ? Forbid() : _books.SetFavorite(user, id, false) ? NoContent() : NotFound();

    /// <summary>Lists the listener's bookmarks in every book.</summary>
    /// <returns>The bookmarks, the latest first.</returns>
    [HttpGet("Bookmarks")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public ActionResult<IReadOnlyList<Bookmark>> Bookmarks() => Listener() is { } user ? Ok(_books.Bookmarks(user)) : Forbid();

    /// <summary>Saves a bookmark.</summary>
    /// <param name="id">The bookmark, which the app picks an id for.</param>
    /// <param name="bookmark">The book, the spot in it, and a note.</param>
    /// <returns>The bookmark that is kept, or not found.</returns>
    [HttpPut("Bookmarks/{id:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<Bookmark> SaveBookmark([FromRoute] Guid id, [FromBody] Bookmark bookmark)
    {
        ArgumentNullException.ThrowIfNull(bookmark);
        return Listener() is not { } user ? Forbid() : _books.Save(user, bookmark with { Id = id }) is { } kept ? Ok(kept) : NotFound();
    }

    /// <summary>Deletes a bookmark.</summary>
    /// <param name="id">The bookmark.</param>
    /// <returns>Nothing.</returns>
    [HttpDelete("Bookmarks/{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public ActionResult DeleteBookmark([FromRoute] Guid id)
    {
        if (Listener() is not { } user)
        {
            return Forbid();
        }

        _books.DeleteBookmark(user, id);
        return NoContent();
    }

    // The signed in listener, or null for an API key, which belongs to no one.
    private User? Listener()
        => Guid.TryParse(User.FindFirstValue(UserIdClaim), out var id) && id != Guid.Empty ? _users.GetUserById(id) : null;
}
