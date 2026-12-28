using System;
using System.Collections.Generic;
using System.Linq;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Keeps the passwords and keys of an app's services on the server.
/// </summary>
public static class AppSecrets
{
    /// <summary>
    /// Puts a mark in place of each secret, for the builder.
    /// </summary>
    /// <param name="app">The app as it is kept.</param>
    /// <returns>The app without its secrets.</returns>
    public static AppDefinition Hide(AppDefinition app)
    {
        ArgumentNullException.ThrowIfNull(app);
        return app with { Services = (app.Services ?? []).Select(s => s with { Secret = SecretProtector.HasSecret(s.Secret) ? SecretProtector.KeptSentinel : string.Empty }).ToList() };
    }

    /// <summary>
    /// Encrypts new secrets, and puts the kept ones back in place of their mark. A kept secret only goes to the address it was entered for.
    /// </summary>
    /// <param name="app">The app as the builder sent it.</param>
    /// <param name="kept">The app as it is kept, or <c>null</c> for a new one.</param>
    /// <param name="secrets">What encrypts them.</param>
    /// <param name="problem">The key of a sentence saying why it cannot be done, or <c>null</c>.</param>
    /// <returns>The app to keep.</returns>
    public static AppDefinition Restore(AppDefinition app, AppDefinition? kept, SecretProtector? secrets, out string? problem)
    {
        ArgumentNullException.ThrowIfNull(app);
        problem = null;
        var services = new List<AppService>();
        foreach (var service in app.Services ?? [])
        {
            var isKept = string.Equals(service.Secret, SecretProtector.KeptSentinel, StringComparison.Ordinal);
            var before = isKept ? (kept?.Services ?? []).FirstOrDefault(s => s.Id == service.Id && IsSamePlace(s.Url, service.Url)) : null;
            if (isKept && before is null)
            {
                problem = TranslationKeys.AppsErrorServiceSecret;
            }

            services.Add(service with { Secret = isKept ? before?.Secret ?? string.Empty : secrets?.Protect(service.Secret) ?? service.Secret });
        }

        return app with { Services = services };
    }

    /// <summary>
    /// Tells whether two addresses lead to the same program.
    /// </summary>
    /// <param name="one">An address.</param>
    /// <param name="other">Another address.</param>
    /// <returns><c>true</c> when the scheme, the name, and the port are the same.</returns>
    public static bool IsSamePlace(string? one, string? other)
        => Uri.TryCreate(one, UriKind.Absolute, out var a) && Uri.TryCreate(other, UriKind.Absolute, out var b)
            && Uri.Compare(a, b, UriComponents.SchemeAndServer, UriFormat.UriEscaped, StringComparison.OrdinalIgnoreCase) == 0;
}
