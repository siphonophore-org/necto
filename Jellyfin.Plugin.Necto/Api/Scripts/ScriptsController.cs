using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Mime;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data.Enums;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Siphonophore.Stolon;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Tasks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.Necto.Api.Scripts;

/// <summary>
/// The routes of the Scripts tool: what the editor offers, the script names, test runs, runs now, webhooks, the run
/// history, and path checks. Every route is for administrators.
/// </summary>
[ApiController]
[Route("Scripts")]
[Authorize(Policy = "RequiresElevation")]
[Produces(MediaTypeNames.Application.Json)]
public class ScriptsController : ControllerBase
{
    private readonly ILibraryManager _libraryManager;
    private readonly IUserManager _userManager;
    private readonly ITaskManager _taskManager;
    private readonly EventContextBuilder _builder;
    private readonly ScriptRunner _runner;
    private readonly HistoryStore _history;
    private readonly SecretProtector _secrets;
    private readonly SecretVault _vault;
    private readonly ScriptDispatcher _dispatcher;
    private readonly TimeProvider _time;

    /// <summary>
    /// Initializes a new instance of the <see cref="ScriptsController"/> class.
    /// </summary>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="userManager">The user manager.</param>
    /// <param name="taskManager">The scheduled task manager.</param>
    /// <param name="builder">The event context builder.</param>
    /// <param name="runner">The script runner.</param>
    /// <param name="history">The run history.</param>
    /// <param name="secrets">Encrypts secrets sent with a test run.</param>
    /// <param name="vault">The stored secret values.</param>
    /// <param name="dispatcher">Queues a script a webhook asked for.</param>
    /// <param name="time">The clock the history chart counts its days by.</param>
    public ScriptsController(
        ILibraryManager libraryManager,
        IUserManager userManager,
        ITaskManager taskManager,
        EventContextBuilder builder,
        ScriptRunner runner,
        HistoryStore history,
        SecretProtector secrets,
        SecretVault vault,
        ScriptDispatcher dispatcher,
        TimeProvider time)
    {
        _dispatcher = dispatcher;
        _time = time ?? throw new ArgumentNullException(nameof(time));
        _secrets = secrets;
        _vault = vault;
        _libraryManager = libraryManager;
        _userManager = userManager;
        _taskManager = taskManager;
        _builder = builder;
        _runner = runner;
        _history = history;
    }

    /// <summary>
    /// Gets what the editor offers: the triggers and their variables, which condition fields apply to which
    /// triggers, every item kind, and the server's users, libraries, and scheduled tasks.
    /// </summary>
    /// <returns>The catalog, in the page's language.</returns>
    [HttpGet("Catalog")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<object> GetCatalog()
    {
        var language = StolonTranslations.RequestLanguage(Request);
        var triggers = TriggerCatalog.All.Where(t => t.Selectable).Select(t => new
        {
            Key = t.Trigger.ToString(),
            Label = StolonTranslations.Get(t.LabelKey, language),
            Category = StolonTranslations.Get(t.CategoryKey, language),
            Description = StolonTranslations.Get(t.DescriptionKey, language),
            t.HasItem,
            t.HasSession,
            t.HasUser,
            Variables = t.Variables.Select(v => new { v.Name, Description = v.DescriptionIn(language) })
        });

        var fields = Enum.GetValues<ConditionField>().Select(f => new
        {
            Key = f.ToString(),
            Variable = TriggerCatalog.VariableFor(f),
            Triggers = TriggerCatalog.All.Where(t => TriggerCatalog.Supplies(t.Trigger, f)).Select(t => t.Trigger.ToString()),
            ForEach = new[] { ForEachMode.Items, ForEachMode.Users }
                .Where(mode => TriggerCatalog.ForEachVariables(mode).Any(v => v.Name == TriggerCatalog.VariableFor(f)))
                .Select(mode => mode.ToString())
        });

        var libraries = _libraryManager.GetVirtualFolders()
            .Select(f => new { Id = NormalizeId(f.ItemId), f.Name })
            .OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase);

        var users = _userManager.GetUsers()
            .Select(u => new { Id = u.Id.ToString("N", CultureInfo.InvariantCulture), Name = u.Username })
            .OrderBy(u => u.Name, StringComparer.OrdinalIgnoreCase);

        var collections = _libraryManager.GetItemList(new InternalItemsQuery { IncludeItemTypes = new[] { BaseItemKind.BoxSet }, Recursive = true })
            .Select(c => new { Id = c.Id.ToString("N", CultureInfo.InvariantCulture), c.Name })
            .OrderBy(c => c.Name, StringComparer.OrdinalIgnoreCase);

        var tasks = _taskManager.ScheduledTasks
            .Select(t => new { t.ScheduledTask.Key, t.Name, t.Category })
            .OrderBy(t => t.Name, StringComparer.OrdinalIgnoreCase);

        return Ok(new
        {
            Triggers = triggers,
            Fields = fields,
            ItemKinds = Enum.GetValues<BaseItemKind>()
                .Select(k => new { Value = k.ToString(), Label = ItemKindLabels.For(k, language) })
                .OrderBy(k => k.Label, StringComparer.OrdinalIgnoreCase),
            Collections = collections,
            Libraries = libraries,
            Users = users,
            Tasks = tasks,
            ForEachVariables = new
            {
                Items = TriggerCatalog.ForEachVariables(ForEachMode.Items).Select(v => new { v.Name, Description = v.DescriptionIn(language) }),
                Users = TriggerCatalog.ForEachVariables(ForEachMode.Users).Select(v => new { v.Name, Description = v.DescriptionIn(language) })
            },
            FailureVariables = TriggerCatalog.FailureVariables.Select(v => new { v.Name, Description = v.DescriptionIn(language) })
        });
    }

    /// <summary>
    /// Lists every script by id and name, for the Scripts section of the group editor.
    /// </summary>
    /// <returns>The scripts, by name.</returns>
    [HttpGet("Names")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<object> GetNames()
        => Ok((ScriptConfig.Current()?.Scripts ?? new List<ScriptDefinition>()).Select(s => new { Id = s.Id.ToString("N", CultureInfo.InvariantCulture), s.Name })
            .OrderBy(s => s.Name, StringComparer.OrdinalIgnoreCase));

    /// <summary>
    /// Runs a script's steps now, with sample values for the chosen trigger. The script is taken from the
    /// request, so unsaved edits can be tried. Its filters are not applied, since the values are samples.
    /// </summary>
    /// <param name="request">The script and the trigger to imitate.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The run record, or an error in the page's language.</returns>
    [HttpPost("Test")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<ScriptRun>> Test([FromBody] TestRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var language = StolonTranslations.RequestLanguage(Request);
        if (!ToolSwitches.IsOn(ToolSwitches.Scripts))
        {
            return BadRequest(new ApiError(StolonTranslations.Get(TranslationKeys.ScriptsErrorOff, language)));
        }

        if (request.Script is null || !Enum.IsDefined(request.Trigger))
        {
            return BadRequest(new ApiError(StolonTranslations.Get(TranslationKeys.ScriptsErrorScriptAndTriggerRequired, language)));
        }

        try
        {
            ConfigurationValidator.Normalize(request.Script);
            ConfigurationValidator.Validate(request.Script, language);

            // Untouched secrets arrive as the kept sentinel, so they resolve against the saved script's vault.
            var stored = ScriptConfig.Current()?.Scripts.FirstOrDefault(s => s.Id == request.Script.Id);
            ScriptSecrets.Resolve(request.Script, stored, _vault.Load(), _secrets);
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new ApiError(ex.Message));
        }

        var context = _builder.Sample(request.Trigger, request.Script.ForEach);
        context.TesterId = Caller.UserId(User);
        return await _runner.RunAsync(request.Script, context, true, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Runs a saved script now, whatever its triggers, filters, and cooldown say. The run is queued like any
    /// other and shows up in the history.
    /// </summary>
    /// <param name="id">The script's ID.</param>
    /// <returns>Accepted when queued, or an error in the page's language.</returns>
    [HttpPost("Run/{id}")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public ActionResult RunNow([FromRoute] Guid id)
    {
        var language = StolonTranslations.RequestLanguage(Request);
        if (!ToolSwitches.IsOn(ToolSwitches.Scripts))
        {
            return BadRequest(new ApiError(StolonTranslations.Get(TranslationKeys.ScriptsErrorOff, language)));
        }

        var script = ScriptConfig.Current()?.Scripts.FirstOrDefault(s => s.Id == id);
        if (script is null)
        {
            return NotFound(new ApiError(StolonTranslations.Get(TranslationKeys.ScriptsErrorScriptNotSaved, language)));
        }

        var userId = Caller.UserId(User);
        var user = userId != Guid.Empty ? _userManager.GetUserById(userId) : null;
        return _runner.TryEnqueue(new ScriptJob(script, _builder.FromManual(user)))
            ? Accepted()
            : StatusCode(StatusCodes.Status503ServiceUnavailable, new ApiError(StolonTranslations.Get(TranslationKeys.ScriptsErrorTooManyRuns, language)));
    }

    /// <summary>
    /// Runs the script a webhook token belongs to. The caller must also be authorized as an administrator, which
    /// for another service means sending a Jellyfin API key: the token only picks the script. The script's groups,
    /// conditions, and cooldown still apply.
    /// </summary>
    /// <param name="token">The script's webhook token.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>Accepted, saying whether a run was queued.</returns>
    [HttpPost("Webhook/{token}")]
    [RequestSizeLimit(WebhookVariables.MaxBodyBytes)]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    public async Task<ActionResult<object>> Webhook([FromRoute] string token, CancellationToken cancellationToken)
    {
        var script = FindByWebhookToken(token);
        if (script is null || !ToolSwitches.IsOn(ToolSwitches.Scripts))
        {
            return NotFound();
        }

        // The body is read by hand and capped, whatever its content type, so any service's payload is accepted.
        var buffer = new char[WebhookVariables.MaxBodyBytes + 1];
        int read;
        using (var reader = new StreamReader(Request.Body, Encoding.UTF8))
        {
            read = await reader.ReadBlockAsync(buffer.AsMemory(), cancellationToken).ConfigureAwait(false);
        }

        if (read > WebhookVariables.MaxBodyBytes)
        {
            return StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        var query = Request.Query.Select(q => new KeyValuePair<string, string>(q.Key, q.Value.ToString()));
        var values = WebhookVariables.Read(new string(buffer, 0, read), query);
        var remote = HttpContext.Connection.RemoteIpAddress;
        var context = _builder.FromWebhook(values, (remote is { IsIPv4MappedToIPv6: true } ? remote.MapToIPv4() : remote)?.ToString());
        return Accepted(new { Queued = _dispatcher.DispatchTo(context, script), Script = script.Name });
    }

    /// <summary>
    /// Gets each script's most recent run, for the script list.
    /// </summary>
    /// <returns>One entry per script that has run.</returns>
    [HttpGet("Status")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<object> GetStatus()
        => Ok(_history.LastRuns().Select(r => new
        {
            ScriptId = r.ScriptId.ToString("N", CultureInfo.InvariantCulture),
            r.StartedUtc,
            r.Succeeded
        }));

    /// <summary>
    /// Gets a page of the run history, newest first.
    /// </summary>
    /// <param name="query">The paging, search, and filter: <c>failed</c>, <c>test</c>, or a script ID.</param>
    /// <returns>The page.</returns>
    [HttpGet("History")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<PagedResult<ScriptRun>> GetHistory([FromQuery] PagedQuery query)
        => _history.Query(query ?? new PagedQuery());

    /// <summary>
    /// Counts the runs of each of the last 14 days, for the History chart.
    /// </summary>
    /// <returns>The days, oldest first, with the runs that succeeded and failed on each.</returns>
    [HttpGet("History/Days")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<HistoryDays> GetHistoryDays()
        => _history.Days(_time.GetLocalNow().DateTime, 14);

    /// <summary>
    /// Deletes the run history.
    /// </summary>
    /// <returns>No content.</returns>
    [HttpDelete("History")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public ActionResult ClearHistory()
    {
        _history.Clear();
        return NoContent();
    }

    /// <summary>
    /// Checks a path from the server's side, so the editor can say whether Jellyfin can reach a script before
    /// it runs. In Docker this is the container's view, which differs from the host's.
    /// </summary>
    /// <param name="path">The path to check.</param>
    /// <returns>Whether it exists, what it is, and whether it is executable, in the page's language.</returns>
    [HttpGet("CheckPath")]
    [SuppressMessage("Security", "CA3003:Review code for file path injection vulnerabilities", Justification = "Administrators only. Reporting what the server can see at a path the administrator typed is the purpose of this route.")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<PathCheck> CheckPath([FromQuery] string? path)
    {
        var language = StolonTranslations.RequestLanguage(Request);
        var check = new PathCheck { Path = path ?? string.Empty };
        if (string.IsNullOrWhiteSpace(path))
        {
            check.Message = StolonTranslations.Get(TranslationKeys.ScriptsPathEnter, language);
            return check;
        }

        try
        {
            var full = Path.GetFullPath(path.Trim());
            check.Path = full;
            if (Directory.Exists(full))
            {
                check.Exists = true;
                check.IsDirectory = true;
                check.Message = StolonTranslations.Get(TranslationKeys.ScriptsPathIsFolder, language);
                return check;
            }

            if (!System.IO.File.Exists(full))
            {
                check.Message = StolonTranslations.Get(TranslationKeys.ScriptsPathFileMissing, language);
                return check;
            }

            check.Exists = true;
            if (OperatingSystem.IsWindows())
            {
                check.IsExecutable = true;
                check.Message = StolonTranslations.Get(TranslationKeys.ScriptsPathVisible, language);
                return check;
            }

            const UnixFileMode ExecuteBits = UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute;
            check.IsExecutable = (System.IO.File.GetUnixFileMode(full) & ExecuteBits) != 0;
            check.Message = check.IsExecutable
                ? StolonTranslations.Get(TranslationKeys.ScriptsPathExecutable, language)
                : StolonTranslations.Get(TranslationKeys.ScriptsPathNotExecutable, language);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            check.Message = StolonTranslations.Format(TranslationKeys.ScriptsPathCheckFailed, language, ex.Message);
        }

        return check;
    }

    /// <summary>
    /// Finds the enabled webhook script a token belongs to. Every script is compared in constant time, so a response's
    /// timing says nothing about how close a guessed token came.
    /// </summary>
    /// <param name="token">The token the caller sent, in any case.</param>
    /// <returns>The script, or <c>null</c> when no script has the token.</returns>
    internal static ScriptDefinition? FindByWebhookToken(string? token)
    {
        ScriptDefinition? found = null;
        foreach (var script in ScriptDispatcher.ScriptsFor(ScriptTrigger.Webhook))
        {
            if (SecretCompare.FixedTimeEquals(script.WebhookToken, token, StringComparison.OrdinalIgnoreCase))
            {
                found = script;
            }
        }

        return found;
    }

    private static string NormalizeId(string? id)
        => Guid.TryParse(id, out var guid) ? guid.ToString("N", CultureInfo.InvariantCulture) : id ?? string.Empty;
}
