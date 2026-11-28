namespace Jellyfin.Plugin.Necto.Configuration.Scripts;

/// <summary>
/// The one kind of trigger a script runs on. It follows from the script's <see cref="ScriptDefinition.Triggers"/>.
/// </summary>
public enum TriggerKind
{
    /// <summary>Server events, any of the ones the script lists.</summary>
    Events,

    /// <summary>The script's own Jellyfin scheduled task, alone.</summary>
    Schedule,

    /// <summary>A request to the script's own webhook address, alone.</summary>
    Webhook
}
