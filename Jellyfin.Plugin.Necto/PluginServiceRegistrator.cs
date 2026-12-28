using System;
using System.Collections.Generic;
using System.Reflection;
using Jellyfin.Plugin.Necto.Services;
using Jellyfin.Plugin.Necto.Services.Scripts;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto;

/// <summary>
/// Registers every class marked with <see cref="PluginServiceAttribute"/>, and Stolon's activity logger, secret protector, and notifier.
/// </summary>
public class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        ArgumentNullException.ThrowIfNull(serviceCollection);

        foreach (var (impl, attr) in DiscoverAnnotatedServices(typeof(PluginServiceRegistrator).Assembly))
        {
            serviceCollection.Add(new ServiceDescriptor(attr.ServiceType ?? impl, impl, attr.Lifetime));
        }

        serviceCollection.AddActivityLogger();

        // One protector encrypts every secret Necto keeps at rest, such as DDNS logins, WireGuard keys, script secrets
        // and the logins of services.
        serviceCollection.AddPluginSecretProtector(Plugin.SecretsName);
        ScriptsServices.Register(serviceCollection);
        Services.Storage.StorageServices.Register(serviceCollection);
        serviceCollection.TryAddSingleton(TimeProvider.System);
        Services.Apps.AppsServices.Register(serviceCollection);
        serviceCollection.Configure<MvcOptions>(options => options.Filters.AddService<Services.Security.SecurityFilter>());
        serviceCollection.AddBaseNotifier();
        Services.Ddns.DdnsServices.Register(serviceCollection);
        Services.Proxy.ProxyServices.Register(serviceCollection);
        Services.Notifications.NotificationServices.Register(serviceCollection);
    }

    /// <summary>
    /// Finds every concrete class in the assembly that carries the service attribute.
    /// </summary>
    /// <param name="assembly">The assembly to search.</param>
    /// <returns>Each class with its attribute.</returns>
    public static IEnumerable<(Type Impl, PluginServiceAttribute Attr)> DiscoverAnnotatedServices(Assembly assembly)
    {
        ArgumentNullException.ThrowIfNull(assembly);
        foreach (var type in assembly.GetTypes())
        {
            if (type.IsAbstract || type.IsInterface || type.IsGenericTypeDefinition)
            {
                continue;
            }

            if (type.GetCustomAttribute<PluginServiceAttribute>(inherit: false) is { } attr)
            {
                yield return (type, attr);
            }
        }
    }
}
