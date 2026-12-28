using System;
using System.Collections.Generic;
using Jellyfin.Plugin.Necto.Configuration.Groups;

namespace Jellyfin.Plugin.Necto.Services.Groups;

/// <summary>
/// What one user may do in every tool, merged from the groups that apply to them. Every tool reads its section from
/// here through <see cref="PermissionService"/>.
/// </summary>
public sealed class EffectivePermissions
{
    /// <summary>Gets or sets the user.</summary>
    public Guid UserId { get; set; }

    /// <summary>Gets or sets a value indicating whether the user is an administrator, who may do everything.</summary>
    public bool IsAdministrator { get; set; }

    /// <summary>Gets or sets a value indicating whether the user exists on the server.</summary>
    public bool Exists { get; set; } = true;

    /// <summary>Gets or sets the groups the permissions come from, Everyone when the user is in no group.</summary>
    public List<Guid> GroupIds { get; set; } = new();

    /// <summary>Gets or sets the account rules that hold for the user. Administrators are held to none.</summary>
    public EffectiveAccounts Accounts { get; set; } = new();

    /// <summary>Gets or sets who approves the user's new devices, while Security is on.</summary>
    public SecurityPermissions Security { get; set; } = new();

    /// <summary>Gets or sets what the user may do in Requests.</summary>
    public RequestPermissions Requests { get; set; } = new();

    /// <summary>Gets or sets what the user may do in Issues.</summary>
    public IssuePermissions Issues { get; set; } = new();

    /// <summary>Gets or sets what the user may do in Invites.</summary>
    public InvitePermissions Invites { get; set; } = new();

    /// <summary>Gets or sets what the user may have in WireGuard.</summary>
    public WireGuardPermissions WireGuard { get; set; } = new();

    /// <summary>Gets or sets the scripts that run for the user.</summary>
    public ScriptPermissions Scripts { get; set; } = new();

    /// <summary>Gets or sets the custom pages the user may open.</summary>
    public CustomPagePermissions CustomPages { get; set; } = new();

    /// <summary>Gets or sets the apps the user may open.</summary>
    public AppPermissions Apps { get; set; } = new();

    /// <summary>Gets or sets the events the user receives.</summary>
    public NotificationPermissions Notifications { get; set; } = new();

    /// <summary>
    /// Works out whether the user may open a custom page.
    /// </summary>
    /// <param name="pageId">The page.</param>
    /// <returns><c>true</c> when an administrator, when any group gives every page, or when any group names it.</returns>
    public bool MayOpenPage(string pageId) => IsAdministrator || CustomPages.AllPages || CustomPages.PageIds.Contains(pageId);

    /// <summary>
    /// Works out whether the user may open an app.
    /// </summary>
    /// <param name="appId">The app.</param>
    /// <returns><c>true</c> when an administrator, when any group gives every app, or when any group names it.</returns>
    public bool MayOpenApp(Guid appId) => IsAdministrator || Apps.AllApps || Apps.AppIds.Exists(id => Guid.TryParse(id, out var given) && given == appId);

    /// <summary>
    /// Works out whether the user gets an event in their browsers.
    /// </summary>
    /// <param name="eventKey">The event.</param>
    /// <returns><c>true</c> when an administrator, or when the user's group sends the event to browsers.</returns>
    public bool GetsInBrowsers(string eventKey) => IsAdministrator || (Notifications.BrowserEventKeys?.Contains(eventKey) ?? false);

    /// <summary>
    /// Works out whether the user gets an event as a Jellyfin message.
    /// </summary>
    /// <param name="eventKey">The event.</param>
    /// <returns><c>true</c> when an administrator, or when the user's group sends the event as a message.</returns>
    public bool GetsAsMessage(string eventKey) => IsAdministrator || (Notifications.MessageEventKeys?.Contains(eventKey) ?? false);
}
