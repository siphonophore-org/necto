using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What the builder sends to save an app.
/// </summary>
/// <param name="App">The app.</param>
/// <param name="Icon">Its icon as a base64 PNG, or <c>null</c> to keep the one it has.</param>
/// <param name="AppleIcon">The one for an iPhone's home screen, or <c>null</c> to use the icon.</param>
/// <param name="MaskableIcon">The one Android cuts to shape, or <c>null</c> to use the icon.</param>
public sealed record AppSaveRequest(AppDefinition App, string? Icon, string? AppleIcon = null, string? MaskableIcon = null);
