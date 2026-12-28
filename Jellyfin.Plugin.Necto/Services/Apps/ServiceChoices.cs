using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// How the server signs in to a service.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ServiceLogin>))]
public enum ServiceLogin
{
    /// <summary>No login.</summary>
    None,

    /// <summary>A user name and a password.</summary>
    Password,

    /// <summary>A key in a header of its own.</summary>
    Header,

    /// <summary>A token in the Authorization header.</summary>
    Bearer
}

/// <summary>
/// The HTTP methods a call can use.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<CallMethod>))]
public enum CallMethod
{
    /// <summary>Reads.</summary>
    Get,

    /// <summary>Sends.</summary>
    Post,

    /// <summary>Replaces.</summary>
    Put,

    /// <summary>Changes.</summary>
    Patch,

    /// <summary>Deletes.</summary>
    Delete
}

/// <summary>
/// What a call does with records.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<RecordsUse>))]
public enum RecordsUse
{
    /// <summary>Answers with the records, and asks the service nothing.</summary>
    Read,

    /// <summary>Keeps only the rows that belong to a record, and adds the records whose row is gone.</summary>
    Join,

    /// <summary>Runs only for something the viewer has a record of.</summary>
    Own,

    /// <summary>Keeps a record once the call worked.</summary>
    Save,

    /// <summary>Runs only for something the viewer has a record of, and removes the record.</summary>
    Remove
}
