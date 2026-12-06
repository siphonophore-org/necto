using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Linq;
using System.IO;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Scripts;

/// <summary>
/// Normalizes and validates incoming plugin configuration before it is persisted. The dashboard enforces the
/// same rules in the browser, but configuration can arrive from any API client, so they are enforced server
/// side as well.
/// </summary>
public static partial class ConfigurationValidator
{
    /// <summary>The longest a command may run, in seconds.</summary>
    public const int MaxTimeoutSeconds = 3600;

    /// <summary>The longest cooldown, in seconds (one day).</summary>
    public const int MaxCooldownSeconds = 86_400;

    /// <summary>The longest a "for a while" playback trigger may wait, in minutes (one day).</summary>
    public const int MaxDurationMinutes = 1440;

    /// <summary>The longest schedule interval, in minutes (one week).</summary>
    public const int MaxIntervalMinutes = 10_080;

    /// <summary>The most runs that may execute at once.</summary>
    public const int MaxConcurrentRuns = 32;

    /// <summary>The most runs the history may keep.</summary>
    public const int MaxHistorySize = 5000;

    /// <summary>The most items or users one event may run a script for.</summary>
    public const int MaxForEachLimit = 500;

    /// <summary>The most streams a stream or transcode count trigger may wait for.</summary>
    public const int MaxStreamCount = 100;

    /// <summary>How many random bytes a webhook token is made from.</summary>
    public const int WebhookTokenBytes = 24;

    private static readonly HashSet<string> HttpMethods = new(StringComparer.OrdinalIgnoreCase) { "GET", "POST", "PUT", "PATCH", "DELETE" };

    /// <summary>
    /// Fills in what a client may leave out: new scripts get an ID, names and values are trimmed, duplicate
    /// triggers and kinds are dropped, and each script keeps one kind of trigger.
    /// </summary>
    /// <param name="config">The incoming configuration.</param>
    public static void Normalize(ScriptSettings config)
    {
        ArgumentNullException.ThrowIfNull(config);
        config.Scripts ??= new List<ScriptDefinition>();
        foreach (var script in config.Scripts)
        {
            Normalize(script);
        }
    }

    /// <summary>
    /// Fills in what a client may leave out of one script.
    /// </summary>
    /// <param name="script">The script.</param>
    public static void Normalize(ScriptDefinition script)
    {
        ArgumentNullException.ThrowIfNull(script);
        if (script.Id == Guid.Empty)
        {
            script.Id = Guid.NewGuid();
        }

        script.Name = (script.Name ?? string.Empty).Trim();
        script.Description = (script.Description ?? string.Empty).Trim();

        // Run now is how an administrator starts any script, never a trigger one listens for. A script runs on a
        // webhook alone, a schedule alone, or events, so a mix keeps the webhook, then the schedule, then the events.
        script.Triggers = TriggerKinds.OneKind(script.Triggers);
        script.OnFailureScriptId = (script.OnFailureScriptId ?? string.Empty).Trim();
        script.WebhookToken = (script.WebhookToken ?? string.Empty).Trim();
        if (script.WebhookToken.Length == 0 && script.Triggers.Contains(ScriptTrigger.Webhook))
        {
            script.WebhookToken = NewWebhookToken();
        }

        script.ItemKinds = (script.ItemKinds ?? new()).Distinct().ToList();
        script.ScheduleDays = (script.ScheduleDays ?? new()).Distinct().ToList();
        script.ScheduleTime = (script.ScheduleTime ?? string.Empty).Trim();
        script.Secrets ??= new List<ScriptSecret>();
        foreach (var secret in script.Secrets)
        {
            secret.Name = (secret.Name ?? string.Empty).Trim().ToUpperInvariant();
            secret.Value ??= string.Empty;
        }

        script.Conditions ??= new List<ScriptCondition>();
        script.Operations ??= new List<ScriptOperation>();
        foreach (var operation in script.Operations)
        {
            operation.OutputName = (operation.OutputName ?? string.Empty).Trim().ToUpperInvariant();
            operation.OutputJsonPath = (operation.OutputJsonPath ?? string.Empty).Trim();
            operation.OnlyIfVariable = ConditionEvaluator.StepVariable(operation.OnlyIfVariable);
            operation.OnlyIfValue ??= string.Empty;
        }

        foreach (var condition in script.Conditions)
        {
            condition.Values = (condition.Values ?? new())
                .Where(v => !string.IsNullOrWhiteSpace(v))
                .Select(v => v.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
    }

    /// <summary>
    /// Makes a webhook token: random, and long enough that it cannot be guessed.
    /// </summary>
    /// <returns>The token, in lowercase hexadecimal.</returns>
    public static string NewWebhookToken()
        => Convert.ToHexString(RandomNumberGenerator.GetBytes(WebhookTokenBytes)).ToLowerInvariant();

    /// <summary>
    /// Validates a configuration, throwing when it must not be persisted.
    /// </summary>
    /// <param name="config">The incoming configuration.</param>
    /// <param name="language">The language of the refusal, such as de, or <c>null</c> for US English.</param>
    /// <exception cref="ArgumentException">When a setting or a script is invalid.</exception>
    public static void Validate(ScriptSettings config, string? language = null)
    {
        ArgumentNullException.ThrowIfNull(config);
        SettingRange(config.MaxConcurrentRuns, 1, MaxConcurrentRuns, TranslationKeys.ScriptsLabelRunsAtOnce, language);
        SettingRange(config.DefaultTimeoutSeconds, 1, MaxTimeoutSeconds, TranslationKeys.ScriptsLabelDefaultTimeout, language);
        SettingRange(config.HistorySize, 0, MaxHistorySize, TranslationKeys.ScriptsLabelHistorySize, language);

        var ids = new HashSet<Guid>();
        var tokens = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var script in config.Scripts)
        {
            if (!ids.Add(script.Id))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidDuplicateId, script.Id.ToString("N", CultureInfo.InvariantCulture));
            }

            if (script.WebhookToken.Length > 0 && !tokens.Add(script.WebhookToken))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidWebhookTaken, script.Name);
            }

            Validate(script, language);
        }
    }

    /// <summary>
    /// Validates one script, throwing when it must not be saved or run.
    /// </summary>
    /// <param name="script">The script.</param>
    /// <param name="language">The language of the refusal, such as de, or <c>null</c> for US English.</param>
    /// <exception cref="ArgumentException">When the script is invalid.</exception>
    public static void Validate(ScriptDefinition script, string? language = null)
    {
        ArgumentNullException.ThrowIfNull(script);
        if (script.Name.Length == 0)
        {
            throw Refuse(language, TranslationKeys.ScriptsValidateNameMissing);
        }

        var name = script.Name;
        if (script.Name.Length > 200)
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidNameTooLong, name);
        }

        if (script.Description.Length > 500)
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidDescriptionTooLong, name);
        }

        if (script.Triggers.Any(t => !Enum.IsDefined(t)))
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidUnknownTrigger, name);
        }

        if (!TriggerKinds.OneKind(script.Triggers).SequenceEqual(script.Triggers.Where(t => t != ScriptTrigger.Manual).Distinct()))
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidTriggerMix, name);
        }

        if (script.ItemKinds.Any(k => !Enum.IsDefined(k)))
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidUnknownItemKind, name);
        }

        if (!Enum.IsDefined(script.Match))
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidUnknownMatch, name);
        }

        ScriptRange(script.CooldownSeconds, 0, MaxCooldownSeconds, TranslationKeys.ScriptsRangeCooldown, name, language);

        if (script.Triggers.Contains(ScriptTrigger.PlaybackPausedFor))
        {
            ScriptRange(script.PausedForMinutes, 1, MaxDurationMinutes, TranslationKeys.ScriptsRangePausedFor, name, language);
        }

        if (script.Triggers.Contains(ScriptTrigger.PlaybackPlayingFor))
        {
            ScriptRange(script.PlayingForMinutes, 1, MaxDurationMinutes, TranslationKeys.ScriptsRangePlayingFor, name, language);
        }

        if (script.Triggers.Contains(ScriptTrigger.Schedule))
        {
            if (!Enum.IsDefined(script.ScheduleMode))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidUnknownScheduleMode, name);
            }

            if (script.ScheduleMode == ScheduleMode.Interval)
            {
                ScriptRange(script.ScheduleIntervalMinutes, 1, MaxIntervalMinutes, TranslationKeys.ScriptsRangeScheduleInterval, name, language);
            }
            else if (script.ScheduleMode != ScheduleMode.None && !ScheduleTimes.TryParse(script.ScheduleTime, out _))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidScheduleTime, name);
            }

            if (script.ScheduleMode == ScheduleMode.Monthly)
            {
                ScriptRange(script.ScheduleMonthDay, 1, 31, TranslationKeys.ScriptsRangeScheduleMonthDay, name, language);
            }

            if (script.ScheduleDays.Any(d => !Enum.IsDefined(d)))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidUnknownScheduleDay, name);
            }
        }

        if (script.Triggers.Contains(ScriptTrigger.StreamCountReached))
        {
            ScriptRange(script.StreamCountThreshold, 1, MaxStreamCount, TranslationKeys.ScriptsRangeStreamCount, name, language);
        }

        if (script.Triggers.Contains(ScriptTrigger.TranscodeCountReached))
        {
            ScriptRange(script.TranscodeCountThreshold, 1, MaxStreamCount, TranslationKeys.ScriptsRangeTranscodeCount, name, language);
        }

        if (script.Triggers.Contains(ScriptTrigger.PlaybackProgressReached))
        {
            ScriptRange(script.ProgressPercentThreshold, 1, 99, TranslationKeys.ScriptsRangeProgressPercent, name, language);
        }

        if (script.Triggers.Contains(ScriptTrigger.Webhook) && !WebhookToken().IsMatch(script.WebhookToken))
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidWebhookToken, name);
        }

        if (!Enum.IsDefined(script.ForEach))
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidUnknownForEach, name);
        }

        if (script.ForEach != ForEachMode.None)
        {
            ScriptRange(script.ForEachLimit, 1, MaxForEachLimit, TranslationKeys.ScriptsRangeForEachLimit, name, language);
        }

        // Without a kind, "every item" would also mean every person, genre, studio, and folder.
        if (script.ForEach == ForEachMode.Items && script.ItemKinds.Count == 0)
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidForEachItemKind, name);
        }

        if (script.OnFailureScriptId.Length > 0)
        {
            if (!Guid.TryParse(script.OnFailureScriptId, out var handler))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidFailureScript, name);
            }

            if (handler == script.Id)
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidFailureSelf, name);
            }
        }

        foreach (var condition in script.Conditions)
        {
            ValidateCondition(condition, name, language);
        }

        var secretNames = new HashSet<string>(StringComparer.Ordinal);
        foreach (var secret in script.Secrets)
        {
            if (!SecretName().IsMatch(secret.Name))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidSecretName, name, secret.Name);
            }

            if (!secretNames.Add(secret.Name))
            {
                throw Refuse(language, TranslationKeys.ScriptsInvalidSecretDuplicate, name, secret.Name);
            }
        }

        for (var i = 0; i < script.Operations.Count; i++)
        {
            ValidateOperation(script.Operations[i], script.Id, new StepLabel(name, i + 1, language));
        }
    }

    [SuppressMessage("Security", "CA3012:Review code for regex injection vulnerabilities", Justification = "Administrators only, and every pattern runs with a timeout.")]
    private static void ValidateCondition(ScriptCondition condition, string name, string? language)
    {
        if (!Enum.IsDefined(condition.Field) || !Enum.IsDefined(condition.Operator))
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidUnknownCondition, name);
        }

        if (condition.Values.Count == 0)
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidConditionNoValue, name, condition.Field);
        }

        if (condition.Operator is ConditionOperator.AtLeast or ConditionOperator.AtMost)
        {
            foreach (var number in condition.Values)
            {
                if (!double.TryParse(number, NumberStyles.Float, CultureInfo.InvariantCulture, out _))
                {
                    throw Refuse(language, TranslationKeys.ScriptsInvalidConditionNumber, name, number);
                }
            }

            return;
        }

        if (condition.Operator != ConditionOperator.MatchesRegex)
        {
            return;
        }

        foreach (var pattern in condition.Values)
        {
            try
            {
                _ = new Regex(pattern, RegexOptions.None, ConditionEvaluator.RegexTimeout);
            }
            catch (ArgumentException ex)
            {
                throw new ArgumentException(StolonTranslations.Format(TranslationKeys.ScriptsInvalidConditionPattern, language, name, pattern), ex);
            }
        }
    }

    [SuppressMessage("Security", "CA3012:Review code for regex injection vulnerabilities", Justification = "Administrators only, and every pattern runs with a timeout.")]
    private static void ValidateStepExtras(ScriptOperation op, StepLabel step)
    {
        if (op.OutputName.Length > 0)
        {
            if (op.Type is not (OperationType.RunCommand or OperationType.HttpRequest))
            {
                throw step.Refuse(TranslationKeys.ScriptsInvalidStepNoOutput);
            }

            if (!SecretName().IsMatch(op.OutputName))
            {
                throw step.Refuse(TranslationKeys.ScriptsInvalidStepOutputName);
            }

            if (TriggerCatalog.IsReserved(op.OutputName) || TriggerCatalog.IsReserved(op.OutputName + "_STATUS") || op.OutputName is "SCRIPT_NAME" or "EVENT_JSON")
            {
                throw step.Refuse(TranslationKeys.ScriptsInvalidStepOutputTaken, op.OutputName);
            }

            if (!OutputCapture.IsValidPath(op.OutputJsonPath))
            {
                throw step.Refuse(TranslationKeys.ScriptsInvalidStepJsonPath, op.OutputJsonPath);
            }
        }

        if (op.OnlyIfVariable.Length == 0)
        {
            return;
        }

        if (!StepVariableName().IsMatch(op.OnlyIfVariable))
        {
            throw step.Refuse(TranslationKeys.ScriptsInvalidStepConditionVariable);
        }

        if (!Enum.IsDefined(op.OnlyIfOperator))
        {
            throw step.Refuse(TranslationKeys.ScriptsInvalidStepUnknownCondition);
        }

        // A value holding a placeholder is only known at run time.
        var value = op.OnlyIfValue.Trim();
        if (Placeholders.Names(value).Any())
        {
            return;
        }

        if (op.OnlyIfOperator is ConditionOperator.AtLeast or ConditionOperator.AtMost
            && !double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out _))
        {
            throw step.Refuse(TranslationKeys.ScriptsInvalidStepConditionNumber);
        }

        if (op.OnlyIfOperator == ConditionOperator.MatchesRegex)
        {
            try
            {
                _ = new Regex(value, RegexOptions.None, ConditionEvaluator.RegexTimeout);
            }
            catch (ArgumentException ex)
            {
                throw new ArgumentException(step.Text(TranslationKeys.ScriptsInvalidStepConditionPattern), ex);
            }
        }
    }

    private static void ValidateOperation(ScriptOperation op, Guid scriptId, StepLabel step)
    {
        ValidateStepExtras(op, step);
        switch (op.Type)
        {
            case OperationType.RunCommand:
                if (string.IsNullOrWhiteSpace(op.Command))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepCommand);
                }

                step.Range(op.TimeoutSeconds, 0, MaxTimeoutSeconds, TranslationKeys.ScriptsRangeTimeout);
                break;
            case OperationType.HttpRequest:
                var url = (op.Url ?? string.Empty).Trim();
                if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepUrl);
                }

                if (!string.IsNullOrWhiteSpace(op.ContentType) && !MediaTypeHeaderValue.TryParse(op.ContentType, out _))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepContentType);
                }

                step.Range(op.Retries, 0, OperationExecutor.MaxRetries, TranslationKeys.ScriptsRangeRetries);

                if (!HttpMethods.Contains(op.Method ?? string.Empty))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepMethod);
                }

                break;
            case OperationType.SendNotification:
                if (string.IsNullOrWhiteSpace(op.Text))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepMessageText);
                }

                break;
            case OperationType.SendMessage:
                if (string.IsNullOrWhiteSpace(op.Text))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepMessageText);
                }

                if (!Enum.IsDefined(op.Target))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepMessageTarget);
                }

                step.Range(op.DisplaySeconds, 0, 300, TranslationKeys.ScriptsRangeDisplayTime);
                break;
            case OperationType.StopPlayback:
                step.Range(op.DisplaySeconds, 0, 300, TranslationKeys.ScriptsRangeDisplayTime);
                break;
            case OperationType.RunScheduledTask:
                if (string.IsNullOrWhiteSpace(op.TaskKey))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepTask);
                }

                break;
            case OperationType.Wait:
                step.Range(op.WaitSeconds, 1, OperationExecutor.MaxWaitSeconds, TranslationKeys.ScriptsRangeWait);
                break;
            case OperationType.AddTag:
            case OperationType.RemoveTag:
                if (string.IsNullOrWhiteSpace(op.Tag))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepTag);
                }

                break;
            case OperationType.AddToCollection:
            case OperationType.RemoveFromCollection:
                if (!Guid.TryParse(op.CollectionId, out _))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepCollection);
                }

                break;
            case OperationType.RunScript:
                if (!Guid.TryParse(op.ScriptId, out var target))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepScript);
                }

                if (target == scriptId)
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepOwnScript);
                }

                break;
            case OperationType.AppendToFile:
                if (string.IsNullOrWhiteSpace(op.FilePath) || !Path.IsPathRooted(op.FilePath.Trim()))
                {
                    throw step.Refuse(TranslationKeys.ScriptsInvalidStepFilePath);
                }

                break;
            case OperationType.RefreshMetadata:
            case OperationType.WriteActivityLog:
            case OperationType.PausePlayback:
            case OperationType.MarkPlayed:
            case OperationType.MarkUnplayed:
            case OperationType.SetFavorite:
            case OperationType.SetUserDisabled:
            case OperationType.SignOutUser:
            case OperationType.ScanLibraries:
            case OperationType.StopScript:
                break;
            default:
                throw step.Refuse(TranslationKeys.ScriptsInvalidStepUnknownType);
        }
    }

    [GeneratedRegex("^[A-Z0-9_]{1,40}$", RegexOptions.CultureInvariant)]
    private static partial Regex SecretName();

    [GeneratedRegex("^[A-Z0-9_]{1,80}$", RegexOptions.CultureInvariant)]
    private static partial Regex StepVariableName();

    [GeneratedRegex("^[A-Fa-f0-9]{32,64}$", RegexOptions.CultureInvariant)]
    private static partial Regex WebhookToken();

    // Builds a refusal in the caller's language, since the page shows it as the reason a save or test failed.
    private static ArgumentException Refuse(string? language, string key, params object?[] args)
        => new(StolonTranslations.Format(key, language, args));

    private static void SettingRange(int value, int min, int max, string labelKey, string? language)
    {
        if (value < min || value > max)
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidSettingRange, StolonTranslations.Get(labelKey, language), min, max);
        }
    }

    private static void ScriptRange(int value, int min, int max, string nounKey, string name, string? language)
    {
        if (value < min || value > max)
        {
            throw Refuse(language, TranslationKeys.ScriptsInvalidScriptRange, name, StolonTranslations.Get(nounKey, language), min, max);
        }
    }

    // Names one step of a script in its refusals, as the script's name and the step's number from 1.
    private sealed record StepLabel(string Name, int Number, string? Language)
    {
        public string Text(string key, params object?[] args)
            => StolonTranslations.Format(key, Language, new object?[] { Name, Number }.Concat(args).ToArray());

        public ArgumentException Refuse(string key, params object?[] args) => new(Text(key, args));

        public void Range(int value, int min, int max, string nounKey)
        {
            if (value < min || value > max)
            {
                throw Refuse(TranslationKeys.ScriptsInvalidStepRange, StolonTranslations.Get(nounKey, Language), min, max);
            }
        }
    }
}
