using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Configuration.Scripts;

namespace Jellyfin.Plugin.Necto.Services.Scripts;

/// <summary>
/// Keeps each script to one kind of trigger: a webhook alone, a schedule alone, or server events.
/// </summary>
public static class TriggerKinds
{
    /// <summary>
    /// Gets the kind of trigger a list of triggers makes. A webhook wins, then a schedule with no event beside it,
    /// and anything else is events.
    /// </summary>
    /// <param name="triggers">The script's triggers.</param>
    /// <returns>The kind.</returns>
    public static TriggerKind KindOf(IEnumerable<ScriptTrigger>? triggers)
    {
        var list = (triggers ?? Enumerable.Empty<ScriptTrigger>()).Where(t => t != ScriptTrigger.Manual).ToList();
        if (list.Contains(ScriptTrigger.Webhook))
        {
            return TriggerKind.Webhook;
        }

        return list.Count > 0 && list.All(t => t == ScriptTrigger.Schedule) ? TriggerKind.Schedule : TriggerKind.Events;
    }

    /// <summary>
    /// Gets a script's kind of trigger.
    /// </summary>
    /// <param name="script">The script.</param>
    /// <returns>The kind.</returns>
    public static TriggerKind KindOf(ScriptDefinition script)
    {
        ArgumentNullException.ThrowIfNull(script);
        return KindOf(script.Triggers);
    }

    /// <summary>
    /// Keeps the triggers of one kind: the webhook alone, the schedule alone, or the events without either.
    /// </summary>
    /// <param name="triggers">The triggers as stored or sent.</param>
    /// <returns>The triggers the script runs on, each once.</returns>
    public static List<ScriptTrigger> OneKind(IEnumerable<ScriptTrigger>? triggers)
    {
        var list = (triggers ?? Enumerable.Empty<ScriptTrigger>()).Where(t => t != ScriptTrigger.Manual).Distinct().ToList();
        return KindOf(list) switch
        {
            TriggerKind.Webhook => new List<ScriptTrigger> { ScriptTrigger.Webhook },
            TriggerKind.Schedule => new List<ScriptTrigger> { ScriptTrigger.Schedule },
            _ => list.Where(t => t != ScriptTrigger.Webhook && t != ScriptTrigger.Schedule).ToList()
        };
    }

    /// <summary>
    /// Gets whether a script runs as its own scheduled task.
    /// </summary>
    /// <param name="script">The script.</param>
    /// <returns><c>true</c> for a script whose kind is <see cref="TriggerKind.Schedule"/>.</returns>
    public static bool IsScheduled(ScriptDefinition script) => KindOf(script) == TriggerKind.Schedule;
}
