using System;
using System.Globalization;
using System.IO;
using System.Net;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Network;

/// <summary>
/// Finds the default gateway of the container Jellyfin runs in, which is the address a container's published ports
/// hand visitors over from. Only Linux containers are read, through <c>/proc/net/route</c>.
/// </summary>
public static class ContainerGateway
{
    private const string RouteTable = "/proc/net/route";

    // The route is up and goes through a gateway.
    private const int UpGateway = 0x0003;

    private static readonly char[] _separators = { '\t', ' ' };

    /// <summary>
    /// Finds the default gateway when Jellyfin runs in a container on Linux.
    /// </summary>
    /// <returns>The gateway, or null outside a Linux container or when the route table cannot be read.</returns>
    public static IPAddress? Detect()
    {
        if (!OperatingSystem.IsLinux() || !InContainer(File.Exists, Environment.GetEnvironmentVariable))
        {
            return null;
        }

        try
        {
            return ParseDefaultGateway(File.ReadAllText(RouteTable));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>
    /// Tells whether this process runs in a container, from the marker files Docker and Podman leave and the variable
    /// .NET's container images set.
    /// </summary>
    /// <param name="exists">Tells whether a file exists.</param>
    /// <param name="variable">Reads an environment variable.</param>
    /// <returns><c>true</c> in a container.</returns>
    public static bool InContainer(Func<string, bool> exists, Func<string, string?> variable)
    {
        ArgumentNullException.ThrowIfNull(exists);
        ArgumentNullException.ThrowIfNull(variable);
        return exists("/.dockerenv")
            || exists("/run/.containerenv")
            || string.Equals(variable("DOTNET_RUNNING_IN_CONTAINER"), "true", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Reads the default gateway from the text of <c>/proc/net/route</c>, whose addresses are hexadecimal in the
    /// machine's own byte order.
    /// </summary>
    /// <param name="table">The route table's text.</param>
    /// <returns>The gateway of the first default route, or null when there is none.</returns>
    public static IPAddress? ParseDefaultGateway(string? table)
    {
        foreach (var line in (table ?? string.Empty).Split('\n'))
        {
            var columns = line.Split(_separators, StringSplitOptions.RemoveEmptyEntries);
            if (columns.Length < 8
                || !uint.TryParse(columns[1], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var destination)
                || !uint.TryParse(columns[2], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var gateway)
                || !int.TryParse(columns[3], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var flags)
                || !uint.TryParse(columns[7], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var mask))
            {
                continue;
            }

            if (destination == 0 && mask == 0 && gateway != 0 && (flags & UpGateway) == UpGateway)
            {
                return new IPAddress(BitConverter.GetBytes(gateway));
            }
        }

        return null;
    }
}
