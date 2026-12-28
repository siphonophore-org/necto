using System.Collections.Generic;
using System.Text.Json.Nodes;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What came of a call.
/// </summary>
/// <param name="Ok">Whether it worked.</param>
/// <param name="Error">What went wrong, for the viewer, or <c>null</c>.</param>
/// <param name="Items">The rows of its answer, when it answers with a list.</param>
/// <param name="Data">The whole answer, when it does not.</param>
/// <param name="Parts">What came of each entry, for a call that ran once for each.</param>
public sealed record AppCallAnswer(bool Ok, string? Error = null, JsonArray? Items = null, JsonNode? Data = null, IReadOnlyList<AppCallPart>? Parts = null);
