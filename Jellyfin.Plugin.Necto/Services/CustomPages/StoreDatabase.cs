using System;
using System.Collections.Generic;
using System.Data.Common;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.CustomPages;

/// <summary>
/// Keeps every store's records in one SQLite file, a row each, so a write costs one record however full its store is.
/// A store kept as a JSON file is copied in the first time it is read, and its file is kept beside, renamed.
/// </summary>
/// <remarks>
/// A file that cannot be read is left as it is and the error is passed on, so nothing a page collected is ever
/// written over. Each call opens a connection of its own.
/// </remarks>
[SuppressMessage("Security", "CA2100:Review SQL queries for security vulnerabilities", Justification = "Every statement is fixed text, and values are parameters.")]
public sealed class StoreDatabase
{
    /// <summary>Added to the name of a JSON file whose records are in the database.</summary>
    public const string ImportedSuffix = ".imported";

    private const int SchemaVersion = 1;
    private const int MinReaderVersion = 1;

    // A store is listed in Stores once it has rows of its own, so its JSON file is never copied in twice.
    private const string Schema = """
        CREATE TABLE Stores (Name TEXT NOT NULL PRIMARY KEY);
        CREATE TABLE Records (
            Store TEXT NOT NULL,
            Id TEXT NOT NULL,
            CreatedUtc TEXT NOT NULL,
            UpdatedUtc TEXT NOT NULL,
            UserId TEXT,
            Label TEXT,
            Data TEXT,
            UNIQUE (Store, Id));
        """;

    private static readonly JsonSerializerOptions ImportJson = new() { PropertyNameCaseInsensitive = true };

    private readonly string _path;
    private readonly string _jsonFolder;
    private readonly ILogger _logger;
    private readonly object _schemaLock = new();
    private bool _ready;

    /// <summary>
    /// Initializes a new instance of the <see cref="StoreDatabase"/> class.
    /// </summary>
    /// <param name="path">The database file.</param>
    /// <param name="jsonFolder">The folder stores kept as JSON files are in.</param>
    /// <param name="logger">The logger.</param>
    public StoreDatabase(string path, string jsonFolder, ILogger logger)
    {
        _path = path;
        _jsonFolder = jsonFolder;
        _logger = logger;
    }

    /// <summary>
    /// Reads a store's records, oldest first, after copying in its JSON file when it has one.
    /// </summary>
    /// <param name="store">The store's normalized name.</param>
    /// <returns>The records, none for a store never written to.</returns>
    public List<StoreRecord> Load(string store)
    {
        var json = Path.Combine(_jsonFolder, store + ".json");
        var hasJson = File.Exists(json);
        if (!hasJson && !File.Exists(_path))
        {
            return new List<StoreRecord>();
        }

        using var connection = Open();
        if (hasJson && !IsListed(connection, store))
        {
            Import(connection, store, json);
        }

        using var command = Command(connection, "SELECT Id, CreatedUtc, UpdatedUtc, UserId, Label, Data FROM Records WHERE Store = $store ORDER BY rowid", ("$store", store));
        using var reader = command.ExecuteReader();
        var records = new List<StoreRecord>();
        while (reader.Read())
        {
            records.Add(new StoreRecord
            {
                Id = reader.GetString(0),
                CreatedUtc = Time(reader.GetString(1)),
                UpdatedUtc = Time(reader.GetString(2)),
                UserId = reader.IsDBNull(3) ? null : reader.GetString(3),
                Label = reader.IsDBNull(4) ? null : reader.GetString(4),
                Data = reader.IsDBNull(5) ? null : JsonNode.Parse(reader.GetString(5))
            });
        }

        return records;
    }

    /// <summary>
    /// Adds a record.
    /// </summary>
    /// <param name="store">The store's normalized name.</param>
    /// <param name="record">The record.</param>
    public void Insert(string store, StoreRecord record)
    {
        ArgumentNullException.ThrowIfNull(record);
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        List(connection, transaction, store);
        Insert(connection, transaction, store, record);
        transaction.Commit();
    }

    /// <summary>
    /// Writes a record's payload, label and update time.
    /// </summary>
    /// <param name="store">The store's normalized name.</param>
    /// <param name="record">The record.</param>
    public void Update(string store, StoreRecord record)
    {
        ArgumentNullException.ThrowIfNull(record);
        using var connection = Open();
        using var command = Command(
            connection,
            "UPDATE Records SET UpdatedUtc = $updated, Label = $label, Data = $data WHERE Store = $store AND Id = $id",
            ("$updated", Text(record.UpdatedUtc)),
            ("$label", record.Label),
            ("$data", record.Data?.ToJsonString()),
            ("$store", store),
            ("$id", record.Id));
        command.ExecuteNonQuery();
    }

    /// <summary>
    /// Removes records.
    /// </summary>
    /// <param name="store">The store's normalized name.</param>
    /// <param name="ids">The records' ids.</param>
    public void Delete(string store, IEnumerable<string> ids)
    {
        ArgumentNullException.ThrowIfNull(ids);
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = Command(connection, "DELETE FROM Records WHERE Store = $store AND Id = $id", ("$store", store), ("$id", null));
        command.Transaction = transaction;
        foreach (var id in ids)
        {
            command.Parameters["$id"].Value = id;
            command.ExecuteNonQuery();
        }

        transaction.Commit();
    }

    /// <summary>
    /// Removes every record of a store and gives the space back.
    /// </summary>
    /// <param name="store">The store's normalized name.</param>
    public void Clear(string store)
    {
        using var connection = Open();
        using (var command = Command(connection, "DELETE FROM Records WHERE Store = $store", ("$store", store)))
        {
            command.ExecuteNonQuery();
        }

        try
        {
            using var vacuum = Command(connection, "VACUUM");
            vacuum.ExecuteNonQuery();
        }
        catch (SqliteException ex)
        {
            // The records are gone either way. SQLite uses the space again.
            _logger.LogDebug(ex, "Pages: could not shrink the store database");
        }
    }

    // Copies a store's JSON file in, all of it or none, then renames the file. A file that cannot be read throws
    // before anything is written.
    private void Import(SqliteConnection connection, string store, string json)
    {
        List<StoreRecord> records;
        using (var stream = File.OpenRead(json))
        {
            // A hand edited file can hold a bare null entry. It is skipped.
            records = (JsonSerializer.Deserialize<List<StoreRecord?>>(stream, ImportJson) ?? new()).OfType<StoreRecord>().ToList();
        }

        using (var transaction = connection.BeginTransaction())
        {
            var taken = new HashSet<string>(StringComparer.Ordinal);
            foreach (var record in records)
            {
                // A hand edited file can also hold an id twice, or none. Each record is kept, under an id of its own.
                if (string.IsNullOrEmpty(record.Id) || !taken.Add(record.Id))
                {
                    record.Id = Guid.NewGuid().ToString("N", CultureInfo.InvariantCulture);
                    taken.Add(record.Id);
                }

                Insert(connection, transaction, store, record);
            }

            List(connection, transaction, store);
            transaction.Commit();
        }

        _logger.LogInformation("Pages: moved {Count} records of store {Store} into the store database", records.Count, store);
        try
        {
            File.Move(json, json + ImportedSuffix);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // The store is listed, so the file is not read again whatever its name is.
            _logger.LogDebug(ex, "Pages: could not rename {File}", json);
        }
    }

    private static bool IsListed(SqliteConnection connection, string store)
    {
        using var command = Command(connection, "SELECT 1 FROM Stores WHERE Name = $store", ("$store", store));
        return command.ExecuteScalar() is not null;
    }

    private static void List(SqliteConnection connection, SqliteTransaction transaction, string store)
    {
        using var command = Command(connection, "INSERT OR IGNORE INTO Stores (Name) VALUES ($store)", ("$store", store));
        command.Transaction = transaction;
        command.ExecuteNonQuery();
    }

    private static void Insert(SqliteConnection connection, SqliteTransaction transaction, string store, StoreRecord record)
    {
        using var command = Command(
            connection,
            "INSERT INTO Records (Store, Id, CreatedUtc, UpdatedUtc, UserId, Label, Data) VALUES ($store, $id, $created, $updated, $user, $label, $data)",
            ("$store", store),
            ("$id", record.Id),
            ("$created", Text(record.CreatedUtc)),
            ("$updated", Text(record.UpdatedUtc)),
            ("$user", record.UserId),
            ("$label", record.Label),
            ("$data", record.Data?.ToJsonString()));
        command.Transaction = transaction;
        command.ExecuteNonQuery();
    }

    private static SqliteCommand Command(SqliteConnection connection, string sql, params (string Name, string? Value)[] parameters)
    {
        var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, (object?)value ?? DBNull.Value);
        }

        return command;
    }

    private static string Text(DateTime time) => time.ToString("O", CultureInfo.InvariantCulture);

    private static DateTime Time(string text) => DateTime.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind);

    private SqliteConnection Open()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
        var connection = SqliteConnections.Open(new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = _path,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Pooling = false
        }.ToString()));
        try
        {
            EnsureSchema(connection);
            return connection;
        }
        catch
        {
            connection.Dispose();
            throw;
        }
    }

    private void EnsureSchema(SqliteConnection connection)
    {
        if (Volatile.Read(ref _ready))
        {
            return;
        }

        lock (_schemaLock)
        {
            if (_ready)
            {
                return;
            }

            // What pages collected is kept whatever happens, so a database this version cannot use is not replaced.
            var action = DatabaseSchema.Open(connection, SchemaVersion, MinReaderVersion, Create, (_, _) => false, transactional: true);
            if (action is SchemaAction.TooNew or SchemaAction.MigrationFailed)
            {
                throw new IOException("The store database was written by a newer version of the plugin");
            }

            Volatile.Write(ref _ready, true);
        }
    }

    private static void Create(DbConnection connection)
    {
        using var command = connection.CreateCommand();
        command.CommandText = Schema;
        command.ExecuteNonQuery();
    }
}
