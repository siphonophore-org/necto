using System;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Scripts;

/// <summary>
/// Runs one process with a timeout, capturing its output.
/// </summary>
public static class CommandRunner
{
    /// <summary>The most output kept from one process, in characters.</summary>
    public const int MaxOutputChars = 64 * 1024;

    /// <summary>How long output may keep arriving after the process exits.</summary>
    public static readonly TimeSpan OutputGrace = TimeSpan.FromSeconds(5);

    /// <summary>
    /// Starts a process and waits for it to exit or time out. On timeout the whole process tree is killed.
    /// </summary>
    /// <param name="startInfo">What to start. Redirection and window settings are applied here.</param>
    /// <param name="timeout">How long the process may run.</param>
    /// <param name="cancellationToken">Cancels the wait and kills the process.</param>
    /// <returns>The outcome.</returns>
    public static async Task<CommandResult> RunAsync(ProcessStartInfo startInfo, TimeSpan timeout, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(startInfo);
        var result = await ProcessRunner.RunAsync(startInfo, new ProcessRunOptions { Timeout = timeout, MaxOutputChars = MaxOutputChars, OutputGrace = OutputGrace }, cancellationToken).ConfigureAwait(false);
        return new CommandResult(result.ExitCode, result.TimedOut, result.Output, result.StartError);
    }
}
