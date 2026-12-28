using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Apps;

/// <summary>
/// Sends the addresses under /apps, where apps opened in Necto 12.4.4.0, on to /app. An app a phone installed there keeps its sign-in and downloads.
/// </summary>
[ApiController]
[AppsSwitch]
[ApiExplorerSettings(IgnoreApi = true)]
[Route("apps/{slug}")]
public sealed class AppsMovedController : ControllerBase
{
    // The kept copy of the page only knows its own folder, so its worker steps aside and the page is read again.
    private const string Worker = "self.addEventListener('install', () => self.skipWaiting());\n"
        + "self.addEventListener('activate', event => event.waitUntil((async () => {\n"
        + "    await self.registration.unregister();\n"
        + "    for (const page of await self.clients.matchAll({ type: 'window' })) page.navigate(page.url);\n"
        + "})()));\n";

    /// <summary>Redirects to the same file under /app.</summary>
    /// <param name="slug">The app's address.</param>
    /// <param name="rest">The file, or nothing for the page.</param>
    /// <returns>The redirect.</returns>
    [AllowAnonymous]
    [HttpGet("{**rest}")]
    public IActionResult Moved([FromRoute] string slug, [FromRoute] string? rest)
        => Redirect(Request.PathBase + new PathString("/app/" + slug + "/" + rest) + Request.QueryString);

    /// <summary>Serves a worker that ends the one the installed app has.</summary>
    /// <returns>The script.</returns>
    [AllowAnonymous]
    [HttpGet("sw.js")]
    public IActionResult EndWorker() => WebClientApp.ServeWorker(Response, Worker);
}
