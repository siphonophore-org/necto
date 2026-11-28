using System;
using System.Collections.Generic;
using Jellyfin.Data.Enums;

namespace Jellyfin.Plugin.Necto.Configuration.Scripts;

/// <summary>
/// A configured script: the events it runs on, the filters that narrow them, and the steps it performs.
/// </summary>
public class ScriptDefinition
{
    /// <summary>Gets or sets the stable ID, assigned on first save.</summary>
    public Guid Id { get; set; }

    /// <summary>Gets or sets the display name.</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>Gets or sets what the script is for. Shown under its name, and as its scheduled task's description.</summary>
    public string Description { get; set; } = string.Empty;

    /// <summary>Gets or sets a value indicating whether the script runs on events.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>
    /// Gets or sets what the script runs on, all of one <see cref="TriggerKind"/>: <see cref="ScriptTrigger.Webhook"/>
    /// alone, <see cref="ScriptTrigger.Schedule"/> alone, or server events.
    /// </summary>
    public List<ScriptTrigger> Triggers { get; set; } = new();

    /// <summary>
    /// Gets or sets a value indicating whether the script runs for every user, in any group or none. False runs it only
    /// for the members of <see cref="GroupIds"/>. Null marks a stored script whose groups are still on the groups, which
    /// <see cref="Services.Scripts.ScriptGroupFilter.Migrate"/> moves here.
    /// </summary>
    public bool? AllGroups { get; set; }

    /// <summary>
    /// Gets or sets the groups whose members the script runs for while <see cref="AllGroups"/> is off. Everyone stands
    /// for the users in no group.
    /// </summary>
    public List<Guid> GroupIds { get; set; } = new();

    /// <summary>
    /// Gets or sets the item kinds the script runs for. Empty runs for every kind. Only events that carry an
    /// item are filtered; sign ins and scheduled tasks ignore it.
    /// </summary>
    public List<BaseItemKind> ItemKinds { get; set; } = new();


    /// <summary>Gets or sets how the conditions combine.</summary>
    public ConditionMatch Match { get; set; } = ConditionMatch.All;

    /// <summary>Gets or sets the conditions. Empty always matches.</summary>
    public List<ScriptCondition> Conditions { get; set; } = new();

    /// <summary>Gets or sets how long a session must stay paused for <see cref="ScriptTrigger.PlaybackPausedFor"/>.</summary>
    public int PausedForMinutes { get; set; } = 10;

    /// <summary>
    /// Gets or sets how long a session must play, not counting pauses, for <see cref="ScriptTrigger.PlaybackPlayingFor"/>.
    /// </summary>
    public int PlayingForMinutes { get; set; } = 60;

    /// <summary>Gets or sets how <see cref="ScriptTrigger.Schedule"/> comes due.</summary>
    public ScheduleMode ScheduleMode { get; set; } = ScheduleMode.None;

    /// <summary>Gets or sets the minutes between runs in <see cref="ScheduleMode.Interval"/> mode.</summary>
    public int ScheduleIntervalMinutes { get; set; } = 60;

    /// <summary>Gets or sets the server's local time of day, <c>HH:mm</c>, in <see cref="ScheduleMode.Daily"/> and <see cref="ScheduleMode.Monthly"/> modes.</summary>
    public string ScheduleTime { get; set; } = "03:00";

    /// <summary>
    /// Gets or sets the day of the month a monthly schedule runs on, 1 to 31. A month without that day runs on its
    /// last day instead.
    /// </summary>
    public int ScheduleMonthDay { get; set; } = 1;

    /// <summary>Gets or sets the days a daily schedule runs on. Empty runs every day.</summary>
    public List<DayOfWeek> ScheduleDays { get; set; } = new();

    /// <summary>Gets or sets the script's secrets, encrypted at rest.</summary>
    public List<ScriptSecret> Secrets { get; set; } = new();

    /// <summary>Gets or sets the steps, run in order.</summary>
    public List<ScriptOperation> Operations { get; set; } = new();

    /// <summary>
    /// Gets or sets the seconds after a run during which the same script does not run again for the same trigger,
    /// user, and item. Zero disables the cooldown.
    /// </summary>
    public int CooldownSeconds { get; set; }

    /// <summary>
    /// Gets or sets what the script runs once for when its event has no item or user of its own. Items are chosen
    /// by <see cref="ItemKinds"/> and <see cref="Conditions"/>, users by their groups and the conditions.
    /// </summary>
    public ForEachMode ForEach { get; set; }

    /// <summary>Gets or sets the most items or users one event may run the script for.</summary>
    public int ForEachLimit { get; set; } = 50;

    /// <summary>Gets or sets the script that runs when this one fails. Empty runs none.</summary>
    public string OnFailureScriptId { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the token in the script's webhook address. It picks the script; the request must also carry a
    /// Jellyfin API key.
    /// </summary>
    public string WebhookToken { get; set; } = string.Empty;

    /// <summary>Gets or sets how many active streams <see cref="ScriptTrigger.StreamCountReached"/> waits for.</summary>
    public int StreamCountThreshold { get; set; } = 3;

    /// <summary>Gets or sets how many transcoding streams <see cref="ScriptTrigger.TranscodeCountReached"/> waits for.</summary>
    public int TranscodeCountThreshold { get; set; } = 2;

    /// <summary>Gets or sets the percentage <see cref="ScriptTrigger.PlaybackProgressReached"/> waits for.</summary>
    public int ProgressPercentThreshold { get; set; } = 90;
}
