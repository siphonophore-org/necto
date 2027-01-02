using System;
using System.Collections.Generic;
using System.Linq;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The part of an app one viewer gets.
/// </summary>
public static class AppView
{
    /// <summary>
    /// Leaves out what only administrators see. Jellyfin tells no one else about its own state, its tasks, and its activity.
    /// </summary>
    /// <param name="app">The app.</param>
    /// <param name="isAdministrator">Whether the viewer is one.</param>
    /// <returns>The screens the viewer gets.</returns>
    public static IReadOnlyList<AppScreen> Screens(AppDefinition app, bool isAdministrator)
    {
        ArgumentNullException.ThrowIfNull(app);
        return isAdministrator ? app.Screens : app.Screens.Select(screen => screen with
        {
            Blocks = screen.Blocks.Where(b => b.Audience == AppAudience.Everyone && b.Type is not (BlockType.Server or BlockType.Tasks or BlockType.Activity))
                .Select(b => b.Actions is { Count: > 0 } actions ? b with { Actions = actions.Where(a => a.Audience == AppAudience.Everyone).ToList() } : b).ToList()
        }).ToList();
    }

    /// <summary>
    /// Leaves out the components that none of a viewer's blocks show, so what only administrators see stays on the server.
    /// </summary>
    /// <param name="app">The app.</param>
    /// <param name="isAdministrator">Whether the viewer is one.</param>
    /// <returns>The components the viewer gets.</returns>
    public static IReadOnlyList<AppComponent> Components(AppDefinition app, bool isAdministrator)
    {
        ArgumentNullException.ThrowIfNull(app);
        var shown = Screens(app, isAdministrator).SelectMany(s => s.Blocks).Where(b => b.Type == BlockType.Component).Select(b => b.ComponentId).ToHashSet();
        return (app.Components ?? []).Where(c => shown.Contains(c.Id)).ToList();
    }

    /// <summary>
    /// Finds a call the viewer may run, which is one that something on their screens uses.
    /// </summary>
    /// <param name="app">The app.</param>
    /// <param name="call">The call's id.</param>
    /// <param name="isAdministrator">Whether the viewer is an administrator.</param>
    /// <returns>The service and its call, or <c>null</c>.</returns>
    public static (AppService Service, AppCall Call)? Find(AppDefinition app, Guid call, bool isAdministrator)
    {
        ArgumentNullException.ThrowIfNull(app);
        var used = Screens(app, isAdministrator).SelectMany(s => s.Blocks)
            .Any(b => b.CallId == call || (b.Tiles ?? []).Any(t => t.CallId == call) || (b.Actions ?? []).Any(a => a.Does == ActionDoes.Call && (a.CallId == call || (a.Fields ?? []).Any(f => f.CallId == call))));
        return used ? Any(app, call) : null;
    }

    /// <summary>
    /// Finds a call, whether or not anything uses it.
    /// </summary>
    /// <param name="app">The app.</param>
    /// <param name="call">The call's id.</param>
    /// <returns>The service and its call, or <c>null</c>.</returns>
    public static (AppService Service, AppCall Call)? Any(AppDefinition app, Guid call)
    {
        ArgumentNullException.ThrowIfNull(app);
        return (app.Services ?? []).SelectMany(s => (s.Calls ?? []).Select(c => (Service: s, Call: c))).Where(f => f.Call.Id == call).Select(f => ((AppService, AppCall)?)f).FirstOrDefault();
    }
}
