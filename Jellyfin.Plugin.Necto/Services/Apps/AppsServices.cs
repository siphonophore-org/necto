using System;
using System.IO;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Registers the services Apps needs.
/// </summary>
public static class AppsServices
{
    private const string FolderName = "necto-apps";

    /// <summary>
    /// Registers the apps, the audiobooks they show, and each listener's places. One instance holds each file.
    /// </summary>
    /// <param name="services">The service collection.</param>
    public static void Register(IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);

        services.AddSingleton(provider => new AppStore(Folder(provider), provider.GetRequiredService<ILogger<AppStore>>(), TimeProvider.System));
        services.AddSingleton(provider => new PlaceStore(Path.Combine(Folder(provider), "places"), provider.GetRequiredService<ILogger<PlaceStore>>(), TimeProvider.System));
        services.AddSingleton<CoverShapes>();
        services.AddSingleton<BookLibrary>();
    }

    private static string Folder(IServiceProvider provider) => Path.Combine(provider.GetRequiredService<IApplicationPaths>().DataPath, FolderName);
}
