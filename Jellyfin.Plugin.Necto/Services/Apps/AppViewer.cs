using System;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Who uses an app.
/// </summary>
/// <param name="Id">The user's id.</param>
/// <param name="Name">The user's name.</param>
/// <param name="IsAdministrator">Whether they administer the server.</param>
public sealed record AppViewer(Guid Id, string Name, bool IsAdministrator);
