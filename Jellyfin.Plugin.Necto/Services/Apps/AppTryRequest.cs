using System;
using System.Text.Json.Nodes;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A call the builder runs before the app is saved.
/// </summary>
/// <param name="App">The app as it is in the builder.</param>
/// <param name="CallId">The call.</param>
/// <param name="Row">The row whose button ran it, or <c>null</c>.</param>
/// <param name="Values">What was entered in its form, or <c>null</c>.</param>
public sealed record AppTryRequest(AppDefinition App, Guid CallId, JsonObject? Row = null, JsonObject? Values = null);
