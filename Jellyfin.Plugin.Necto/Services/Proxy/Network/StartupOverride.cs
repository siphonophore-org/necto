using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Network;

/// <summary>
/// Jellyfin's PublishedServerUrl startup setting. When it is set, through the JELLYFIN_PublishedServerUrl variable or
/// the --published-server-url argument, Jellyfin gives every client that one address and ignores the published
/// addresses in its network settings, so home and internet clients cannot be given addresses of their own.
/// </summary>
public static class StartupOverride
{
    /// <summary>The environment variable Jellyfin reads the setting from.</summary>
    public const string Variable = "JELLYFIN_PublishedServerUrl";

    /// <summary>The command line argument Jellyfin reads the setting from.</summary>
    public const string Argument = "--published-server-url";

    /// <summary>
    /// The address the startup setting gives every client.
    /// </summary>
    /// <returns>The address, or empty when the setting is not used.</returns>
    public static string PublishedServerUrl() => Find(Environment.GetEnvironmentVariable(Variable), Environment.GetCommandLineArgs());

    /// <summary>
    /// The address from a variable's value and the command line, the argument winning as it does in Jellyfin.
    /// </summary>
    /// <param name="variable">The variable's value, or null.</param>
    /// <param name="arguments">The command line.</param>
    /// <returns>The address, or empty when neither sets it.</returns>
    public static string Find(string? variable, IReadOnlyList<string> arguments)
    {
        ArgumentNullException.ThrowIfNull(arguments);
        for (var i = 0; i < arguments.Count; i++)
        {
            var arg = arguments[i];
            if (arg.StartsWith(Argument + "=", StringComparison.OrdinalIgnoreCase))
            {
                return arg[(Argument.Length + 1)..].Trim();
            }

            if (string.Equals(arg, Argument, StringComparison.OrdinalIgnoreCase) && i + 1 < arguments.Count)
            {
                return arguments[i + 1].Trim();
            }
        }

        return (variable ?? string.Empty).Trim();
    }
}
