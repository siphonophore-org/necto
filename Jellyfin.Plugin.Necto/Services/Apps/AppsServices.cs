using System;
using System.IO;
using System.Net.Http;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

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

        services.AddSingleton(provider => new AppStore(Folder(provider), provider.GetRequiredService<ILogger<AppStore>>(), TimeProvider.System, provider.GetRequiredService<SecretProtector>()));
        services.AddSingleton(provider => new PlaceStore(Path.Combine(Folder(provider), "places"), provider.GetRequiredService<ILogger<PlaceStore>>(), TimeProvider.System));
        services.AddSingleton<AppCaller>();

        // One instance holds each list behind its own gate, so two would drop each other's writes.
        services.AddSingleton<IStoreService, StoreService>();

        // A call never follows a redirect, so its login stays with the service it names.
        services
            .AddHttpClient(ServiceForwarder.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(30))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false })
            .SetHandlerLifetime(TimeSpan.FromMinutes(5));
        services.AddSingleton<CoverShapes>();
        services.AddSingleton<BookLibrary>();
    }

    private static string Folder(IServiceProvider provider) => Path.Combine(provider.GetRequiredService<IApplicationPaths>().DataPath, FolderName);
}
