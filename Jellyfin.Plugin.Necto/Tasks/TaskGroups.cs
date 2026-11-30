using Jellyfin.Plugin.Necto.Services.Ddns;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Tasks;

/// <summary>
/// The groups Necto's scheduled tasks list under. They are Jellyfin's own, in the server's language, so each task
/// sits beside Jellyfin's tasks of the same kind.
/// </summary>
public static class TaskGroups
{
    /// <summary>Gets Jellyfin's Maintenance group, for tasks that clean up or expire what Necto keeps.</summary>
    public static string Maintenance => ServerText.Get(TranslationKeys.TasksMaintenanceCategory);

    /// <summary>Gets Jellyfin's Library group, for tasks that follow requested media into the library.</summary>
    public static string Library => ServerText.Get(TranslationKeys.TasksLibraryCategory);

    /// <summary>Gets Jellyfin's Application group, for tasks that keep the server reachable and healthy.</summary>
    public static string Application => ServerText.Get(TranslationKeys.TasksApplicationCategory);
}
