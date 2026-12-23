using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.WireGuard;

/// <summary>
/// Makes WireGuard keys. Private keys come from the system's random source, and the public key is derived
/// by wgsidecar, since .NET has no X25519.
/// </summary>
public static class TunnelKeys
{
    private static readonly TimeSpan _deriveTimeout = TimeSpan.FromSeconds(10);

    /// <summary>Makes a new private key, clamped as Curve25519 requires.</summary>
    /// <returns>The key, as base64.</returns>
    public static string NewPrivateKey()
    {
        var key = RandomNumberGenerator.GetBytes(32);
        key[0] &= 248;
        key[31] = (byte)((key[31] & 127) | 64);
        return Convert.ToBase64String(key);
    }

    /// <summary>Makes a new preshared key.</summary>
    /// <returns>The key, as base64.</returns>
    public static string NewPresharedKey() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

    /// <summary>Checks that a key is 32 bytes of base64.</summary>
    /// <param name="key">The key.</param>
    /// <returns>True when the key is well formed.</returns>
    public static bool IsValid(string? key)
    {
        if (string.IsNullOrWhiteSpace(key))
        {
            return false;
        }

        var buffer = new byte[33];
        return Convert.TryFromBase64String(key.Trim(), buffer, out var written) && written == 32;
    }

    /// <summary>Derives a public key by running <c>wgsidecar pubkey</c>.</summary>
    /// <param name="sidecarPath">The sidecar binary.</param>
    /// <param name="privateKey">The private key, as base64.</param>
    /// <param name="cancellationToken">Stops the sidecar.</param>
    /// <returns>The public key, as base64.</returns>
    /// <exception cref="InvalidOperationException">When the sidecar fails.</exception>
    /// <exception cref="Win32Exception">When the sidecar cannot run.</exception>
    public static async Task<string> PublicKeyAsync(string sidecarPath, string privateKey, CancellationToken cancellationToken)
    {
        // The key goes in through standard input, since other users of the system can read a program's arguments.
        var options = new ProcessRunOptions { Timeout = _deriveTimeout, Input = privateKey + "\n", SeparateError = true };
        var result = await ProcessRunner.RunAsync(new ProcessStartInfo(sidecarPath, "pubkey"), options, cancellationToken).ConfigureAwait(false);
        if (result.StartError is { } problem)
        {
            throw new Win32Exception(problem);
        }

        if (result.TimedOut)
        {
            throw new InvalidOperationException("wgsidecar did not derive the public key in time");
        }

        var output = result.Output.Trim();
        if (result.ExitCode != 0 || !IsValid(output))
        {
            throw new InvalidOperationException("wgsidecar could not derive the public key");
        }

        return output;
    }
}
