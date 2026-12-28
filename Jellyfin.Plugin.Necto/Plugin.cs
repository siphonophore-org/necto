using System;
using System.Collections.Generic;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Jellyfin.Plugin.Necto.Services.WireGuard;
using Jellyfin.Plugin.Necto.Services.Requests;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto;

/// <summary>
/// The Necto plugin. It registers one page in the dashboard menu, which holds every tool in Stolon's tool app.
/// </summary>
public sealed class Plugin : PluginBase<Plugin, PluginConfiguration>
{
    /// <summary>
    /// The stable name Necto's key ring folder, Data Protection application name and purpose come from. Changing it
    /// makes every stored secret unreadable.
    /// </summary>
    public const string SecretsName = "Jellyfin.Plugin.Necto";

    /// <summary>
    /// Gets the key of every tool, in the order the sidebar lists them. Each tool is the page <c>necto_&lt;key&gt;</c> and its script.
    /// </summary>
    public static IReadOnlyList<string> ToolKeys { get; } = new[]
    {
        "dashboard",
        "groups",
        "requests",
        "issues",
        "invites",
        "security",
        "proxy",
        "ddns",
        "wireguard",
        "scripts",
        "apps",
        "storage",
        "settings",
        "troubleshooting"
    };

    /// <summary>
    /// Initializes a new instance of the <see cref="Plugin"/> class.
    /// </summary>
    /// <param name="applicationPaths">Gives the data and cache paths.</param>
    /// <param name="xmlSerializer">Reads and writes the settings file.</param>
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        // The settings file loses what this version has no name for the next time it is saved.
        Services.Apps.CustomPagesCopy.Keep(ConfigurationFilePath, applicationPaths?.DataPath);
    }

    /// <inheritdoc />
    public override string Name => "Necto";

    /// <inheritdoc />
    public override Guid Id => Guid.Parse("a8b5ecb0-fc00-428b-85e8-74b85820166d");

    /// <inheritdoc />
    public override string Description => "Tools to keep your Jellyfin server reachable, secure and healthy.";

    /// <summary>
    /// Prepares a whole configuration save. The parts that change only through their own routes, such as the groups,
    /// invites, DDNS, Proxy, and Notifications, are taken from the stored configuration, and the settings that name a
    /// group keep only groups that exist. The Requests and Issues settings are cleaned too.
    /// </summary>
    /// <param name="incoming">The configuration about to be saved.</param>
    /// <param name="stored">The configuration in effect.</param>
    protected override void OnConfigurationSaving(PluginConfiguration incoming, PluginConfiguration stored)
    {
        ArgumentNullException.ThrowIfNull(incoming);

        // Groups, invites, and password rule records change only through their own routes, which write each change
        // under the lock, so a page's older copy never undoes one.
        incoming.Groups = stored?.Groups ?? new();
        incoming.Everyone = stored?.Everyone ?? PluginConfiguration.NewEveryone();
        incoming.ProviderEnrollments = stored?.ProviderEnrollments ?? new();
        incoming.Invites = stored?.Invites ?? new();
        incoming.InvitePresets = stored?.InvitePresets ?? new();
        GroupNormalizer.Normalize(incoming);
        Services.Scripts.ScriptGroupFilter.Migrate(incoming, stored);
        incoming.WireGuard = WireGuardValidator.Saving(incoming.WireGuard, stored?.WireGuard ?? new());
        incoming.Scripts = ScriptSettingsSaving.Saving(incoming.Scripts, stored?.Scripts ?? new(), ApplicationPaths);
        Services.Storage.AlertOrder.Normalize(incoming.Storage ??= new Configuration.Storage.StorageConfiguration());

        RequestSettingsNormalizer.Normalize(incoming, stored ?? new PluginConfiguration(), RequestSecrets.Current);

        // DDNS and Proxy change only through their own routes, which encrypt credentials and check every change.
        incoming.Ddns = stored?.Ddns ?? new();
        incoming.Proxy = stored?.Proxy ?? new();

        (incoming.Security ??= new()).Clamp();

        // Notifications changes only through its own route, which keeps every stored secret.
        incoming.Notifications = stored?.Notifications ?? new();
    }

    /// <summary>
    /// Puts Jellyfin's own network settings back if the proxy had Jellyfin trust it, so removing the plugin cannot
    /// leave Jellyfin listening on this machine only.
    /// </summary>
    public override void OnUninstalling()
    {
        Services.Proxy.ProxyUninstall.Restore(ApplicationPaths);
        base.OnUninstalling();
    }

    /// <inheritdoc />
    public override IEnumerable<PluginPageInfo> GetPages()
    {
        var ns = typeof(Plugin).Namespace;

        // The one page the menu opens. It holds every tool below in a sidebar and swaps them in place.
        yield return new PluginPageInfo
        {
            Name = "necto",
            EmbeddedResourcePath = $"{ns}.Web.necto.html",
            MenuSection = "server",
            DisplayName = "Necto",
            EnableInMainMenu = true,
            MenuIcon = "admin_panel_settings"
        };

        yield return new PluginPageInfo
        {
            Name = "necto.js",
            EmbeddedResourcePath = $"{ns}.Web.necto.js"
        };

        foreach (var key in ToolKeys)
        {
            yield return new PluginPageInfo
            {
                Name = $"necto_{key}",
                EmbeddedResourcePath = $"{ns}.Web.necto_{key}.html"
            };

            yield return new PluginPageInfo
            {
                Name = $"necto_{key}.js",
                EmbeddedResourcePath = $"{ns}.Web.necto_{key}.js"
            };
        }

        yield return new PluginPageInfo
        {
            Name = "necto_shared.css",
            EmbeddedResourcePath = $"{ns}.Web.necto_shared.css"
        };

        yield return new PluginPageInfo
        {
            Name = "necto_shared.js",
            EmbeddedResourcePath = $"{ns}.Web.necto_shared.js"
        };

        // The Groups sections of Settings and Troubleshooting, which those pages load to fill the registry.
        yield return new PluginPageInfo
        {
            Name = "necto_groups_sections.js",
            EmbeddedResourcePath = $"{ns}.Web.necto_groups_sections.js"
        };

        // Each tool's Settings and Troubleshooting sections, the modules its tool page shares, and the scripts of the
        // user pages.
        foreach (var name in new[]
        {
            "necto_wireguard_sections.js", "necto_wireguard_common.js",
            "necto_scripts_sections.js", "necto_scripts_common.js",
            "necto_storage_sections.js",
            "necto_notifications_sections.js", "necto_invites_sections.js", "necto_groups_templates.js",
            "necto_invite_signup.js", "necto_invites_member.js", "necto_security_page.js",
            "necto_netfields.js", "necto_ddns_sections.js", "necto_proxy_sections.js",
            "necto_requests_sections.js", "necto_security_sections.js", "necto_menulinks_sections.js",
            "necto_apps_model.js", "necto_apps_services.js", "necto_apps_live.js", "necto_apps_style.js", "necto_apps_sections.js", "necto_app_icons.js", "necto_app_style.js", "necto_app_server.js", "necto_app_symbols.json"
        })
        {
            yield return new PluginPageInfo { Name = name, EmbeddedResourcePath = $"{ns}.Web.{name}" };
        }

        foreach (var page in GetSharedPages("necto"))
        {
            yield return page;
        }
    }
}
