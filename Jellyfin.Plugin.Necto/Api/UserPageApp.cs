using System;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Requests;
using Microsoft.AspNetCore.Mvc;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api;

/// <summary>
/// The parts every installable user page shares: its icons, its manifest, and the notification script its service worker
/// loads.
/// </summary>
internal static class UserPageApp
{
    // Each icon's file name after the page's own, which a page has every one of.
    private static readonly string[] Sizes = ["-180.png", "-192.png", "-512.png", "-maskable-512.png"];

    /// <summary>
    /// Gives the address of a page's icon for a phone's Home Screen.
    /// </summary>
    /// <param name="page">The page, such as <c>security</c>.</param>
    /// <returns>The address, from the server's root.</returns>
    public static string TouchIcon(string page) => page + "/icons/" + page + Sizes[0];

    /// <summary>
    /// Serves a page's web app manifest, which names its icons.
    /// </summary>
    /// <param name="controller">The controller that serves the page.</param>
    /// <param name="page">The page.</param>
    /// <param name="name">The app's full name.</param>
    /// <param name="shortName">The name under its icon.</param>
    /// <param name="description">What the app is for.</param>
    /// <returns>The manifest.</returns>
    public static IActionResult Manifest(ControllerBase controller, string page, string name, string shortName, string description)
        => WebClientApp.ServeManifest(controller.Response, WebClientApp.Manifest(name, shortName, description, new WebClientAppIcon[]
        {
            new("icons/" + page + Sizes[1], "192x192"),
            new("icons/" + page + Sizes[2], "512x512"),
            new("icons/" + page + Sizes[3], "512x512", "maskable")
        }));

    /// <summary>
    /// Serves one of a page's icons.
    /// </summary>
    /// <param name="controller">The controller that serves the page.</param>
    /// <param name="page">The page.</param>
    /// <param name="fileName">The icon's file name, such as <c>security-192.png</c>.</param>
    /// <returns>The icon, or not found when the page has no such icon.</returns>
    public static IActionResult Icon(ControllerBase controller, string page, string fileName)
    {
        if (!Sizes.Any(size => string.Equals(page + size, fileName, StringComparison.Ordinal)) || EmbeddedResources.OpenIcon(fileName, page) is not { } icon)
        {
            return controller.NotFound();
        }

        controller.Response.Headers["Cache-Control"] = "public, max-age=86400";
        controller.Response.Headers["X-Content-Type-Options"] = "nosniff";
        return controller.File(icon, "image/png");
    }

    /// <summary>
    /// Serves Stolon's web push script, which a page's service worker loads to show notifications.
    /// </summary>
    /// <param name="controller">The controller that serves the page.</param>
    /// <returns>The script.</returns>
    public static IActionResult PushWorker(ControllerBase controller)
    {
        controller.Response.Headers["X-Content-Type-Options"] = "nosniff";
        return WebPushWorker.Serve(controller.Response);
    }
}
