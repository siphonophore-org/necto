using System;

namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// One device of one account with what was decided about it, as the pages show it.
/// </summary>
/// <param name="Id">The device's id.</param>
/// <param name="UserId">The account.</param>
/// <param name="UserName">The account's name.</param>
/// <param name="Name">The device's name, or empty for one an administrator allowed by its id.</param>
/// <param name="App">The app it signed in with, or empty.</param>
/// <param name="State">Approved, Denied, or Ignored.</param>
/// <param name="DecidedUtc">When it was decided, in UTC.</param>
/// <param name="UntilUtc">When an ignored device may ask again, in UTC, or <c>null</c>.</param>
/// <param name="IsCurrent">Whether the caller is using it now.</param>
public sealed record DeviceView(string Id, Guid UserId, string UserName, string Name, string App, string State, DateTime DecidedUtc, DateTime? UntilUtc, bool IsCurrent);
