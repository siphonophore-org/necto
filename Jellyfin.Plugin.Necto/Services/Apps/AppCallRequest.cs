using System.Text.Json.Nodes;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What an app's page sends with a call.
/// </summary>
/// <param name="Row">The row whose button ran it, or <c>null</c>.</param>
/// <param name="Values">What the viewer entered in its form, or <c>null</c>.</param>
public sealed record AppCallRequest(JsonObject? Row = null, JsonObject? Values = null);
