using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Services.Ddns;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Siphonophore.Stolon;
using MediaBrowser.Controller.Collections;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Providers;
using MediaBrowser.Controller.Session;
using MediaBrowser.Model.IO;
using MediaBrowser.Model.Session;
using MediaBrowser.Model.Tasks;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Scripts;

/// <summary>
/// Performs one step of a script.
/// </summary>
public partial class OperationExecutor
{
    /// <summary>The longest a single wait step may pause, in seconds.</summary>
    public const int MaxWaitSeconds = 3600;

    /// <summary>The most times an HTTP step may retry.</summary>
    public const int MaxRetries = 5;

    private const int MaxResponseChars = 4096;

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ISessionManager _sessionManager;
    private readonly IProviderManager _providerManager;
    private readonly ITaskManager _taskManager;
    private readonly IFileSystem _fileSystem;
    private readonly ActivityLogger _activityLogger;
    private readonly IUserManager _userManager;
    private readonly IUserDataManager _userDataManager;
    private readonly ILibraryManager _libraryManager;
    private readonly ICollectionManager _collectionManager;
    private readonly INotifier _notifier;
    private readonly ILogger<OperationExecutor> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="OperationExecutor"/> class.
    /// </summary>
    /// <param name="httpClientFactory">The HTTP client factory.</param>
    /// <param name="sessionManager">The session manager.</param>
    /// <param name="providerManager">The metadata provider manager.</param>
    /// <param name="taskManager">The scheduled task manager.</param>
    /// <param name="fileSystem">The file system.</param>
    /// <param name="activityLogger">The activity log writer.</param>
    /// <param name="userManager">The user manager.</param>
    /// <param name="userDataManager">The user data manager.</param>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="collectionManager">The collection manager.</param>
    /// <param name="notifier">Sends the Send notification step to Notifications.</param>
    /// <param name="logger">The logger.</param>
    public OperationExecutor(
        IHttpClientFactory httpClientFactory,
        ISessionManager sessionManager,
        IProviderManager providerManager,
        ITaskManager taskManager,
        IFileSystem fileSystem,
        ActivityLogger activityLogger,
        IUserManager userManager,
        IUserDataManager userDataManager,
        ILibraryManager libraryManager,
        ICollectionManager collectionManager,
        INotifier notifier,
        ILogger<OperationExecutor> logger)
    {
        // HTTP steps carry secrets in headers, so their client follows a redirect only on the same server.
        _httpClientFactory = httpClientFactory is null ? null! : new Services.Ddns.Providers.ProviderHttpClientFactory(httpClientFactory);
        _sessionManager = sessionManager;
        _providerManager = providerManager;
        _taskManager = taskManager;
        _fileSystem = fileSystem;
        _activityLogger = activityLogger;
        _userManager = userManager;
        _userDataManager = userDataManager;
        _libraryManager = libraryManager;
        _collectionManager = collectionManager;
        _notifier = notifier;
        _logger = logger;
    }

    /// <summary>
    /// Performs a step.
    /// </summary>
    /// <param name="operation">The step.</param>
    /// <param name="state">The run it belongs to.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The outcome.</returns>
    public Task<OperationResult> ExecuteAsync(ScriptOperation operation, RunState state, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(operation);
        ArgumentNullException.ThrowIfNull(state);

        return operation.Type switch
        {
            OperationType.RunCommand => RunCommandAsync(operation, state, cancellationToken),
            OperationType.HttpRequest => HttpRequestAsync(operation, state, cancellationToken),
            OperationType.SendMessage => SendMessageAsync(operation, state, cancellationToken),
            OperationType.StopPlayback => StopPlaybackAsync(operation, state, cancellationToken),
            OperationType.RefreshMetadata => Task.FromResult(RefreshMetadata(operation, state)),
            OperationType.RunScheduledTask => Task.FromResult(RunScheduledTask(operation, state)),
            OperationType.WriteActivityLog => Task.FromResult(WriteActivityLog(operation, state)),
            OperationType.SendNotification => SendNotificationAsync(operation, state, cancellationToken),
            OperationType.Wait => WaitAsync(operation, cancellationToken),
            OperationType.PausePlayback => PausePlaybackAsync(state, cancellationToken),
            OperationType.MarkPlayed => Task.FromResult(SetPlayed(state, true)),
            OperationType.MarkUnplayed => Task.FromResult(SetPlayed(state, false)),
            OperationType.SetFavorite => Task.FromResult(SetFavorite(operation, state, cancellationToken)),
            OperationType.AddTag => ChangeTagAsync(operation, state, true, cancellationToken),
            OperationType.RemoveTag => ChangeTagAsync(operation, state, false, cancellationToken),
            OperationType.AddToCollection => ChangeCollectionAsync(operation, state, true),
            OperationType.RemoveFromCollection => ChangeCollectionAsync(operation, state, false),
            OperationType.SetUserDisabled => SetUserDisabledAsync(operation, state),
            OperationType.SignOutUser => SignOutUserAsync(state),
            OperationType.ScanLibraries => Task.FromResult(ScanLibraries()),
            OperationType.AppendToFile => AppendToFileAsync(operation, state, cancellationToken),
            OperationType.RunScript => Task.FromResult(Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepRunScriptByRunner))),
            OperationType.StopScript => Task.FromResult(Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepStopped))),
            _ => Task.FromResult(Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepUnknownType)))
        };
    }

    [SuppressMessage("Security", "CA3006:Review code for process command injection vulnerabilities", Justification = "Running the command an administrator configured is the purpose of this step. Event values never reach a shell line.")]
    [SuppressMessage("Security", "CA3003:Review code for file path injection vulnerabilities", Justification = "The path is the administrator's own script, checked so a missing file gets a clear message.")]
    private async Task<OperationResult> RunCommandAsync(ScriptOperation op, RunState state, CancellationToken cancellationToken)
    {
        var startInfo = new ProcessStartInfo();
        string? scriptFile = null;
        if (op.RunThroughShell)
        {
            // The shell line is never filled with placeholders: event values such as an item or device name
            // could otherwise carry shell syntax. They reach the shell as environment variables instead.
            // On Windows the line is handed to cmd verbatim: ArgumentList would escape its quotes with
            // backslashes, which cmd does not understand. cmd expands %JF_...% before it parses the line, so
            // there event values can carry cmd syntax. The docs say to read them inside a script instead.
            if (OperatingSystem.IsWindows())
            {
                startInfo.FileName = "cmd.exe";
                startInfo.Arguments = "/d /s /c \"" + op.Command + "\"";
            }
            else
            {
                startInfo.FileName = "/bin/sh";
                startInfo.ArgumentList.Add("-c");
                startInfo.ArgumentList.Add(op.Command);
            }
        }
        else
        {
            // Event values may fill the command, but never steer it to another program: a device name or a typed
            // username holding a path could otherwise pick what runs.
            var steering = Placeholders.Names(op.Command).FirstOrDefault(name => SteersPath(state.Variables.GetValueOrDefault(name)));
            if (steering is not null)
            {
                return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepPathInValue, "{{" + steering + "}}"));
            }

            var command = Placeholders.Fill(op.Command, state.Variables).Trim();
            if (IsPath(command))
            {
                // The script lives wherever the administrator keeps it, so say plainly when the server cannot
                // see it rather than surfacing the platform's start error.
                if (!File.Exists(command))
                {
                    return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepFileMissing, command));
                }

                scriptFile = Path.GetFullPath(command);
                command = scriptFile;
            }

            startInfo.FileName = command;
            foreach (var line in Lines(op.Arguments))
            {
                startInfo.ArgumentList.Add(Placeholders.Fill(line, state.Variables));
            }

            // Windows runs a .bat or .cmd file through cmd, which does not honour the quoting ArgumentList
            // applies, so an argument holding cmd syntax could break out. Such a run is refused rather than risked.
            if (OperatingSystem.IsWindows() && IsBatchFile(command) && startInfo.ArgumentList.Any(a => a.IndexOfAny(CmdSpecialChars) >= 0))
            {
                return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepBatchSyntax));
            }
        }

        var workingDirectory = Placeholders.Fill(op.WorkingDirectory, state.Variables).Trim();
        if (workingDirectory.Length > 0)
        {
            if (!Directory.Exists(workingDirectory))
            {
                return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepWorkingFolderMissing, workingDirectory));
            }

            startInfo.WorkingDirectory = workingDirectory;
        }
        else if (scriptFile is not null)
        {
            startInfo.WorkingDirectory = Path.GetDirectoryName(scriptFile) ?? string.Empty;
        }

        foreach (var (name, value) in state.Environment)
        {
            startInfo.Environment[name] = value;
        }

        var seconds = op.TimeoutSeconds > 0 ? op.TimeoutSeconds : state.DefaultTimeoutSeconds;
        var result = await CommandRunner.RunAsync(startInfo, TimeSpan.FromSeconds(seconds), cancellationToken).ConfigureAwait(false);

        if (result.StartError is not null)
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepStartFailed, startInfo.FileName, result.StartError));
        }

        if (result.TimedOut)
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepTimedOut, Number(seconds)), result.Output);
        }

        var finished = result.ExitCode == 0
            ? Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepExited, Number(0)), result.Output)
            : Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepExited, Number(result.ExitCode ?? -1)), result.Output);
        finished.Captured = result.Output;
        finished.CapturedStatus = Number(result.ExitCode ?? -1);
        return finished;
    }

    private async Task<OperationResult> HttpRequestAsync(ScriptOperation op, RunState state, CancellationToken cancellationToken)
    {
        var url = Placeholders.Fill(op.Url, state.Variables).Trim();
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepNotHttp, url));
        }

        var headers = new List<KeyValuePair<string, string>>();
        foreach (var line in Lines(op.Headers))
        {
            var colon = line.IndexOf(':', StringComparison.Ordinal);
            if (colon > 0)
            {
                headers.Add(new(line[..colon].Trim(), Placeholders.Fill(line[(colon + 1)..].Trim(), state.Variables)));
            }
        }

        var body = string.IsNullOrEmpty(op.Body) ? null : Placeholders.Fill(op.Body, state.Variables);
        // The body is always sent as UTF-8, so parameters such as "; charset=utf-8" are dropped rather than passed
        // to a constructor that accepts only the media type.
        var mediaType = (op.ContentType ?? string.Empty).Split(';')[0].Trim();
        var contentType = mediaType.Length == 0 ? "application/json" : mediaType;
        var method = new HttpMethod(string.IsNullOrWhiteSpace(op.Method) ? "POST" : op.Method.Trim().ToUpperInvariant());

        // StolonHttp never throws, so a response worth retrying (no answer, a 5xx, or a 429) is turned into the
        // HttpRequestException RetryPolicy treats as transient. The last one is caught and reported below.
        // The last answer is kept, so when the retries run out the step still reports its status and body.
        var retries = Math.Clamp(op.Retries, 0, MaxRetries);
        HttpResult? last = null;
        HttpResult response;
        try
        {
            response = await RetryPolicy.ExecuteWithRetryAsync(
                async ct =>
                {
                    var result = await StolonHttp.SendAsync(_httpClientFactory, method, uri.ToString(), ct, headers, body, contentType).ConfigureAwait(false);
                    last = result;
                    if (retries > 0 && (result.Status == 0 || result.Status >= 500 || result.Status == 429))
                    {
                        throw new HttpRequestException(result.Status == 0 ? result.Body : "HTTP " + Number(result.Status), null, result.Status == 0 ? null : (HttpStatusCode)result.Status);
                    }

                    return result;
                },
                retries,
                _logger,
                "Scripts HTTP request to " + uri.Host,
                cancellationToken).ConfigureAwait(false);
        }
        catch (HttpRequestException ex)
        {
            if (last is null)
            {
                return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepFailedAfter, Number(retries + 1), ex.Message));
            }

            response = last;
        }

        var text = response.Body.Length > MaxResponseChars ? response.Body[..MaxResponseChars] + "\n" + Text(TranslationKeys.ScriptsStepResponseTruncated) : response.Body;

        if (response.Status == 0)
        {
            return Result(OperationStatus.Failed, retries > 0 ? Text(TranslationKeys.ScriptsStepNoResponseAfter, Number(retries + 1), text) : Text(TranslationKeys.ScriptsStepNoResponse, text));
        }

        var message = !response.Ok && retries > 0
            ? Text(TranslationKeys.ScriptsStepAnsweredAfter, method, uri.Host, Number(response.Status), Number(retries + 1))
            : Text(TranslationKeys.ScriptsStepAnswered, method, uri.Host, Number(response.Status));
        var answered = Result(response.Ok ? OperationStatus.Succeeded : OperationStatus.Failed, message, text);
        answered.Captured = response.Body;
        answered.CapturedStatus = Number(response.Status);
        return answered;
    }

    private async Task<OperationResult> SendMessageAsync(ScriptOperation op, RunState state, CancellationToken cancellationToken)
    {
        if (op.Target == MessageTarget.EventSession)
        {
            if (string.IsNullOrEmpty(state.Context.SessionId))
            {
                return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepNoSessionForMessage));
            }

            await _sessionManager.SendMessageCommand(null, state.Context.SessionId, Message(op, state), cancellationToken).ConfigureAwait(false);
            return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepMessageSent, Describe(state)));
        }

        if (op.Target == MessageTarget.UserSessions && state.Context.UserIds.Count == 0)
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepNoUserForMessage));
        }

        // A test never messages other people: its message for every session or every administrator goes only to
        // the sessions of the administrator running it.
        var tester = state.Context.TesterId;
        var sessions = _sessionManager.Sessions
            .Where(s => s.IsActive && s.SupportsRemoteControl)
            .Where(s => tester is { } testerId
                ? s.UserId == testerId
                : op.Target switch
                {
                    MessageTarget.UserSessions => state.Context.UserIds.Contains(s.UserId),
                    MessageTarget.AdminSessions => IsAdministrator(s.UserId),
                    _ => true
                })
            .ToList();
        if (sessions.Count == 0)
        {
            return Result(OperationStatus.Skipped, tester is null ? Text(TranslationKeys.ScriptsStepNoSessionReceives) : Text(TranslationKeys.ScriptsStepTestNoOwnSession));
        }

        var message = Message(op, state);
        var sent = 0;
        foreach (var session in sessions)
        {
            try
            {
                await _sessionManager.SendMessageCommand(null, session.Id, message, cancellationToken).ConfigureAwait(false);
                sent++;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // One client refusing the message does not stop the others.
                _logger.LogDebug(ex, "Scripts: could not send a message to session {Session}", session.Id);
            }
        }

        return Result(
            sent > 0 ? OperationStatus.Succeeded : OperationStatus.Failed,
            tester is null
                ? Text(TranslationKeys.ScriptsStepMessageSentCount, Number(sent), Number(sessions.Count))
                : Text(TranslationKeys.ScriptsStepMessageSentTestCount, Number(sent), Number(sessions.Count)));
    }

    private async Task<OperationResult> StopPlaybackAsync(ScriptOperation op, RunState state, CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(state.Context.SessionId))
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepNoSessionToStop));
        }

        if (!string.IsNullOrWhiteSpace(op.Text))
        {
            await _sessionManager.SendMessageCommand(null, state.Context.SessionId, Message(op, state), cancellationToken).ConfigureAwait(false);
        }

        var request = new PlaystateRequest { Command = PlaystateCommand.Stop };
        await _sessionManager.SendPlaystateCommand(null, state.Context.SessionId, request, cancellationToken).ConfigureAwait(false);
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepPlaybackStopped, Describe(state)));
    }

    private OperationResult RefreshMetadata(ScriptOperation op, RunState state)
    {
        if (state.Context.ItemId is not { } itemId)
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepNoItemToRefresh));
        }

        var mode = op.FullRefresh ? MetadataRefreshMode.FullRefresh : MetadataRefreshMode.Default;
        var options = new MetadataRefreshOptions(new DirectoryService(_fileSystem))
        {
            MetadataRefreshMode = mode,
            ImageRefreshMode = mode,
            ReplaceAllMetadata = op.ReplaceAll,
            ReplaceAllImages = op.ReplaceAll
        };

        _providerManager.QueueRefresh(itemId, options, RefreshPriority.Normal);
        return Result(OperationStatus.Succeeded, op.FullRefresh ? Text(TranslationKeys.ScriptsStepRefreshFull, state.Context.Get("ITEM_NAME")) : Text(TranslationKeys.ScriptsStepRefreshStandard, state.Context.Get("ITEM_NAME")));
    }

    private OperationResult RunScheduledTask(ScriptOperation op, RunState state)
    {
        var key = op.TaskKey.Trim();
        var worker = _taskManager.ScheduledTasks.FirstOrDefault(t => string.Equals(t.ScheduledTask.Key, key, StringComparison.OrdinalIgnoreCase));
        if (worker is null)
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepNoTask, key));
        }

        // A task starting or finishing that queues itself would repeat forever, and so would tasks that queue
        // each other. A task a script queued therefore never queues another.
        var isTaskEvent = state.Context.Trigger is ScriptTrigger.TaskStarted or ScriptTrigger.TaskCompleted;
        if (isTaskEvent && string.Equals(state.Context.Get("TASK_KEY"), key, StringComparison.OrdinalIgnoreCase))
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepTaskLoop));
        }

        if (state.Context.QueuedByScript)
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepTaskChain));
        }

        TaskChains.MarkQueued(worker.ScheduledTask.Key);
        _taskManager.QueueScheduledTask(worker.ScheduledTask, new TaskOptions());
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepTaskQueued, worker.Name));
    }

    private OperationResult WriteActivityLog(ScriptOperation op, RunState state)
    {
        var name = Placeholders.Fill(op.Title, state.Variables).Trim();
        var overview = Placeholders.Fill(op.Text, state.Variables).Trim();
        _activityLogger.Log(name.Length > 0 ? name : state.Script.Name, "Scripts.Script", overview.Length > 0 ? overview : null);
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepActivityWritten));
    }

    private async Task<OperationResult> SendNotificationAsync(ScriptOperation op, RunState state, CancellationToken cancellationToken)
    {
        var title = Placeholders.Fill(op.Title, state.Variables).Trim();
        var body = Placeholders.Fill(op.Text, state.Variables).Trim();
        if (body.Length == 0)
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepNotificationEmpty));
        }

        var notification = new NectoEvent(ScriptsEvents.Notification, title.Length > 0 ? title : state.Script.Name, body)
        {
            Data = new Dictionary<string, string> { ["script"] = state.Script.Name }
        };
        await _notifier.SendAsync(notification, cancellationToken).ConfigureAwait(false);
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepNotificationSent));
    }

    private static async Task<OperationResult> WaitAsync(ScriptOperation op, CancellationToken cancellationToken)
    {
        var seconds = Math.Clamp(op.WaitSeconds, 0, MaxWaitSeconds);
        await Task.Delay(TimeSpan.FromSeconds(seconds), cancellationToken).ConfigureAwait(false);
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepWaited, Number(seconds)));
    }

    private static MessageCommand Message(ScriptOperation op, RunState state)
    {
        var title = Placeholders.Fill(op.Title, state.Variables).Trim();
        return new MessageCommand
        {
            Header = title.Length > 0 ? title : null,
            Text = Placeholders.Fill(op.Text, state.Variables),
            TimeoutMs = op.DisplaySeconds > 0 ? op.DisplaySeconds * 1000L : null
        };
    }

    private static readonly char[] CmdSpecialChars = { '%', '"', '&', '|', '<', '>', '^' };

    private static bool SteersPath(string? value)
        => value is not null && (value.Contains('/', StringComparison.Ordinal) || value.Contains('\\', StringComparison.Ordinal) || value.Contains("..", StringComparison.Ordinal));

    private static bool IsBatchFile(string command)
        => command.EndsWith(".bat", StringComparison.OrdinalIgnoreCase) || command.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase);

    private static bool IsPath(string command)
        => Path.IsPathRooted(command) || command.Contains('/', StringComparison.Ordinal) || command.Contains('\\', StringComparison.Ordinal);

    private static string Describe(RunState state)
    {
        var device = state.Context.Get("DEVICE_NAME");
        return device.Length > 0 ? device : Text(TranslationKeys.ScriptsStepTheSession);
    }

    private static IEnumerable<string> Lines(string? text)
        => (text ?? string.Empty).Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Trim().Length > 0);

    private static string Number(long value) => value.ToString(CultureInfo.InvariantCulture);

    private static OperationResult Result(OperationStatus status, string message, string output = "")
        => new() { Status = status, Message = message, Output = output };

    // A step's result is stored in the run history, so it reads in the server's language.
    private static string Text(string key, params object?[] args) => ServerText.Format(key, args);
}
