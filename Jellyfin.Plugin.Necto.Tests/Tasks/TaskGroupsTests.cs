using System.Linq;
using System.Runtime.CompilerServices;
using Jellyfin.Plugin.Necto.Tasks;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Tasks;

/// <summary>
/// Necto's built-in tasks sit in Jellyfin's own groups, beside Jellyfin's tasks of the same kind.
/// </summary>
public sealed class TaskGroupsTests
{
    /// <summary>
    /// Every built-in task lists under Jellyfin's Maintenance, Library, or Application group.
    /// True: Scheduled Tasks shows no Necto, Requests, or Issues group.
    /// False: a task opens a group of its own.
    /// </summary>
    [Fact]
    public void EveryTask_IsInAJellyfinGroup()
    {
        var jellyfin = new[] { "Maintenance", "Library", "Application" };
        var tasks = typeof(TaskGroups).Assembly.GetTypes()
            .Where(t => t is { IsClass: true, IsAbstract: false } && typeof(PluginScheduledTask).IsAssignableFrom(t))
            .ToList();

        Assert.True(tasks.Count >= 16);
        foreach (var type in tasks)
        {
            var task = (PluginScheduledTask)RuntimeHelpers.GetUninitializedObject(type);
            Assert.True(jellyfin.Contains(task.Category), type.Name + " is in " + task.Category);
        }
    }
}
