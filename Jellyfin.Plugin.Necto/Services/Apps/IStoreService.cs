using System;
using System.Collections.Generic;
using System.Text.Json.Nodes;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The outcome of a store write, so the controller can answer with the right status without repeating
/// the store's own limits.
/// </summary>
public enum StoreWriteResult
{
    /// <summary>The record was created or updated.</summary>
    Ok,

    /// <summary>The record ID named by an update does not exist, or is not in the caller's scope.</summary>
    NotFound,

    /// <summary>The store already holds its configured maximum number of records.</summary>
    Full,

    /// <summary>The supplied payload is larger than a single record may be.</summary>
    TooLarge,

    /// <summary>The records could not be written to disk.</summary>
    Failed,

    /// <summary>Storing the payload would take the store past its total size budget.</summary>
    OverBudget
}

/// <summary>
/// Reads and writes the record collections backing <c>/pages/store/{name}</c>. Exists as an interface so
/// the controller, where the tiers are enforced, can be tested without touching the filesystem.
/// </summary>
public interface IStoreService
{
    /// <summary>
    /// Returns the records in a store, newest first.
    /// </summary>
    /// <param name="store">The store to read.</param>
    /// <param name="owner">When set, only records created by this user are returned.</param>
    /// <returns>The matching records.</returns>
    IReadOnlyList<StoreRecord> Read(RecordStore store, Guid? owner);

    /// <summary>
    /// Creates a record owned by the caller.
    /// </summary>
    /// <param name="store">The store to write to.</param>
    /// <param name="data">The caller supplied payload.</param>
    /// <param name="label">The record's primary element, used to name it in the activity log.</param>
    /// <param name="userId">The creating user, or <see cref="Guid.Empty"/> for an anonymous write.</param>
    /// <returns>The outcome, and the stored record when it succeeded.</returns>
    (StoreWriteResult Result, StoreRecord? Record) Create(RecordStore store, JsonNode? data, string? label, Guid userId);

    /// <summary>
    /// Replaces an existing record's payload, leaving its ID, creation time, and owner intact.
    /// </summary>
    /// <param name="store">The store to write to.</param>
    /// <param name="id">The record ID.</param>
    /// <param name="data">The replacement payload.</param>
    /// <param name="label">The replacement label, or <c>null</c> to keep the one the record carries.</param>
    /// <param name="owner">When set, the record is only updated if this user created it.</param>
    /// <returns>The outcome, and the stored record when it succeeded.</returns>
    (StoreWriteResult Result, StoreRecord? Record) Update(RecordStore store, string id, JsonNode? data, string? label, Guid? owner);

    /// <summary>
    /// Deletes one record.
    /// </summary>
    /// <param name="store">The store to write to.</param>
    /// <param name="id">The record ID.</param>
    /// <param name="owner">When set, the record is only deleted if this user created it.</param>
    /// <returns><c>true</c> when a record was deleted.</returns>
    bool Delete(RecordStore store, string id, Guid? owner);

    /// <summary>
    /// Deletes every record in a store. Used by the dashboard, never reachable from a page.
    /// </summary>
    /// <param name="store">The store to empty.</param>
    /// <returns>The number of records removed.</returns>
    int Clear(RecordStore store);
}
