using System;
using System.Collections.Concurrent;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.Necto.Services.Issues;

/// <summary>
/// Watches the library for items with open issues being rescanned, replaced or removed, and marks their issues
/// "File changed since the report" for an administrator to look at. A scan touches an item several times, so changes
/// are gathered and checked every few seconds. The cleanup task catches anything changed while the server was off.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IHostedService))]
public sealed class IssueFileWatcher : StolonWorker
{
    private static readonly TimeSpan _tick = TimeSpan.FromSeconds(10);

    private readonly ConcurrentDictionary<Guid, byte> _changed = new();
    private readonly ILibraryManager _libraryManager;
    private readonly IssueService _issues;

    /// <summary>
    /// Initializes a new instance of the <see cref="IssueFileWatcher"/> class.
    /// </summary>
    /// <param name="libraryManager">The library manager.</param>
    /// <param name="issues">The issue service.</param>
    /// <param name="logger">The logger.</param>
    public IssueFileWatcher(ILibraryManager libraryManager, IssueService issues, ILogger<IssueFileWatcher> logger)
        : base(logger)
    {
        _libraryManager = libraryManager;
        _issues = issues;
    }

    /// <inheritdoc />
    protected override TimeSpan? Interval => _tick;

    /// <inheritdoc />
    public override Task StartAsync(CancellationToken cancellationToken)
    {
        _libraryManager.ItemUpdated += OnItemChanged;
        _libraryManager.ItemRemoved += OnItemChanged;
        return base.StartAsync(cancellationToken);
    }

    /// <inheritdoc />
    public override Task StopAsync(CancellationToken cancellationToken)
    {
        _libraryManager.ItemUpdated -= OnItemChanged;
        _libraryManager.ItemRemoved -= OnItemChanged;
        return base.StopAsync(cancellationToken);
    }

    private void OnItemChanged(object? sender, ItemChangeEventArgs e)
    {
        if (e?.Item is { IsFolder: false } item && IssueService.Enabled)
        {
            _changed[item.Id] = 0;
        }
    }

    /// <inheritdoc />
    // Checks what changed since the last look. One that fails is checked again at its next change, or by the cleanup task.
    protected override Task RunOnceAsync(CancellationToken cancellationToken)
    {
        var ids = _changed.Keys.ToList();
        foreach (var id in ids)
        {
            _changed.TryRemove(id, out _);
        }

        if (ids.Count > 0)
        {
            _issues.CheckFiles(ids);
        }

        return Task.CompletedTask;
    }
}
