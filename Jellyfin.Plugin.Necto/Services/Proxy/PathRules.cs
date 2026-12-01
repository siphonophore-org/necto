using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.AspNetCore.Http;

namespace Jellyfin.Plugin.Necto.Services.Proxy;

/// <summary>
/// Classifies Jellyfin request paths. Every method takes the path with Jellyfin's base URL already removed
/// and compares segments case-insensitively, the way Jellyfin's own routing does.
/// </summary>
public static class PathRules
{
    // The setup wizard. Jellyfin locks it once setup completes, but on a fresh or reset server it lets anyone
    // create the first administrator, so it is never reachable from the internet.
    private static readonly string[] _startup = { "/Startup" };

    // Jellyfin's API reference and the page that shows it. Neither needs a sign-in, building the reference is
    // slow, and no app uses them, so the internet gets neither.
    private static readonly string[] _apiDocs = { "/api-docs" };

    // Streams a client may pause. Kestrel's minimum send rate would otherwise cut a paused player off.
    private static readonly string[] _media =
    {
        "/Videos",
        "/Audio",
        "/LiveTv/LiveStreamFiles",
        "/LiveTv/LiveRecordings",
        "/Items"
    };

    /// <summary>
    /// Removes the base URL prefix, if present.
    /// </summary>
    /// <param name="path">The request path.</param>
    /// <param name="baseUrl">Jellyfin's base URL, empty or like <c>/jellyfin</c>.</param>
    /// <returns>The path relative to the base URL.</returns>
    public static PathString StripBase(PathString path, string baseUrl)
    {
        path = Collapse(path);
        if (string.IsNullOrEmpty(baseUrl))
        {
            return path;
        }

        return path.StartsWithSegments(baseUrl, StringComparison.OrdinalIgnoreCase, out var rest) ? rest : path;
    }

    /// <summary>Whether a path is the setup wizard.</summary>
    /// <param name="path">The base-relative path.</param>
    /// <returns>True for the setup wizard.</returns>
    public static bool IsStartup(PathString path) => StartsWithAny(Collapse(path), _startup);

    /// <summary>Whether a path is Jellyfin's API reference.</summary>
    /// <param name="path">The base-relative path.</param>
    /// <returns>True for the API reference and its viewer.</returns>
    public static bool IsApiDocs(PathString path) => StartsWithAny(Collapse(path), _apiDocs);

    // Sign-ins that answer a wrong secret, code or PIN with 404: Quick Connect sign-in and its poll, and the
    // password reset PIN.
    private static readonly string[] _notFoundFailures =
    {
        "/Users/AuthenticateWithQuickConnect",
        "/QuickConnect/Connect",
        "/Users/ForgotPassword/Pin"
    };

    // Every path read for failed sign-ins, beside the older /Users/{id}/Authenticate.
    private static readonly string[] _signIns =
    {
        "/Users/AuthenticateByName",
        "/Users/AuthenticateWithQuickConnect",
        "/QuickConnect/Connect",
        "/Users/ForgotPassword",
        "/Users/ForgotPassword/Pin"
    };

    /// <summary>Whether a path is a sign-in that answers a wrong secret, code or PIN with 404.</summary>
    /// <param name="path">The base-relative path.</param>
    /// <returns>True for Quick Connect sign-in and its poll, and the password reset PIN.</returns>
    public static bool FailsAsNotFound(PathString path) => IsAny(Trim(Collapse(path)), _notFoundFailures);

    /// <summary>Whether a path starts a Quick Connect request, which hands out a code to approve.</summary>
    /// <param name="path">The base-relative path.</param>
    /// <returns>True for Quick Connect's initiate.</returns>
    public static bool IsQuickConnectInitiate(PathString path)
        => Trim(Collapse(path)).Equals("/QuickConnect/Initiate", StringComparison.OrdinalIgnoreCase);

    /// <summary>Whether a path polls a Quick Connect request for its approval.</summary>
    /// <param name="path">The base-relative path.</param>
    /// <returns>True for Quick Connect's connect.</returns>
    public static bool IsQuickConnectPoll(PathString path)
        => Trim(Collapse(path)).Equals("/QuickConnect/Connect", StringComparison.OrdinalIgnoreCase);

    /// <summary>Whether a path is one of Jellyfin's sign-in endpoints, read for failed sign-ins.</summary>
    /// <param name="path">The base-relative path.</param>
    /// <returns>True for password and Quick Connect sign-in, Quick Connect's poll, and the password reset.</returns>
    public static bool IsSignIn(PathString path)
    {
        // Jellyfin's routing ignores a trailing slash, so the rules must too.
        var trimmed = Trim(Collapse(path));
        if (IsAny(trimmed, _signIns))
        {
            return true;
        }

        // The older POST /Users/{id}/Authenticate?pw= still signs in.
        var segments = Segments(trimmed);
        return segments.Length == 3
            && segments[0].Equals("Users", StringComparison.OrdinalIgnoreCase)
            && segments[2].Equals("Authenticate", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Whether a path may stream media. Only download, stream and item file paths are matched precisely
    /// under <c>/Items</c>. Other item APIs keep the minimum send rate.
    /// </summary>
    /// <param name="path">The base-relative path.</param>
    /// <returns>True for media streams.</returns>
    public static bool IsMedia(PathString path)
    {
        path = Collapse(path);
        if (!StartsWithAny(path, _media))
        {
            return false;
        }

        if (!path.StartsWithSegments("/Items", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var segments = Segments(path);
        return segments.Length >= 3
            && (segments[2].Equals("Download", StringComparison.OrdinalIgnoreCase)
                || segments[2].Equals("File", StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// Folds repeated slashes into one, so <c>//Startup/User</c> is classified like <c>/Startup/User</c>. A
    /// backend or a proxy behind this one may treat the two alike, so the rules must too. A path without a
    /// doubled slash is returned as is, without allocating.
    /// </summary>
    /// <param name="path">The request path.</param>
    /// <returns>The path with each run of slashes made one.</returns>
    public static PathString Collapse(PathString path)
    {
        var value = path.Value;
        if (value is null || !value.Contains("//", StringComparison.Ordinal))
        {
            return path;
        }

        var builder = new System.Text.StringBuilder(value.Length);
        var previous = '\0';
        foreach (var c in value)
        {
            if (c != '/' || previous != '/')
            {
                builder.Append(c);
            }

            previous = c;
        }

        return new PathString(builder.ToString());
    }

    private static PathString Trim(PathString path)
    {
        var value = path.Value ?? string.Empty;
        var trimmed = value.TrimEnd('/');
        return trimmed.Length == value.Length ? path : new PathString(trimmed.Length == 0 ? "/" : trimmed);
    }

    private static bool IsAny(PathString path, IEnumerable<string> paths)
        => paths.Any(p => path.Equals(p, StringComparison.OrdinalIgnoreCase));

    private static bool StartsWithAny(PathString path, IEnumerable<string> prefixes)
        => prefixes.Any(p => path.StartsWithSegments(p, StringComparison.OrdinalIgnoreCase));

    private static string[] Segments(PathString path)
        => (path.Value ?? string.Empty).Split('/', StringSplitOptions.RemoveEmptyEntries);
}
