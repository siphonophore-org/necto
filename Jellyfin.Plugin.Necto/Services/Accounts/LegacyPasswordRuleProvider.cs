using System;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Services.Configuration;
using MediaBrowser.Controller.Authentication;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Model.Cryptography;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;
using NectoProvider = Jellyfin.Plugin.Necto.Services.Accounts.PasswordRuleAuthenticationProvider;

namespace Jellyfin.Plugin.UserManagement.Services;

/// <summary>
/// Answers for the password rule provider of the User Management plugin Necto replaced. Jellyfin finds a user's
/// provider by its full type name, so users the older plugin moved onto its provider sign in through Necto's
/// password rules until Apply password rules moves them onto Necto's own provider.
/// </summary>
[Jellyfin.Plugin.Necto.Services.PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IAuthenticationProvider))]
public sealed class PasswordRuleAuthenticationProvider : IAuthenticationProvider, IRequiresResolvedUser
{
    private readonly NectoProvider _inner;

    /// <summary>
    /// Initializes a new instance of the <see cref="PasswordRuleAuthenticationProvider"/> class.
    /// </summary>
    /// <param name="cryptoProvider">Checks and hashes passwords as Jellyfin's own provider does.</param>
    /// <param name="store">Reads the groups and their password rules.</param>
    /// <param name="activity">Writes an entry for each refused change.</param>
    /// <param name="serverConfig">Gives the server's language for the messages.</param>
    /// <param name="logger">Writes the server log.</param>
    /// <param name="httpContextAccessor">Tells who asked for the change.</param>
    public PasswordRuleAuthenticationProvider(
        ICryptoProvider cryptoProvider,
        IConfigurationStore store,
        ActivityLogger activity,
        IServerConfigurationManager serverConfig,
        ILogger<NectoProvider> logger,
        IHttpContextAccessor? httpContextAccessor = null)
    {
        _inner = new NectoProvider(cryptoProvider, store, activity, serverConfig, logger, httpContextAccessor);
    }

    /// <summary>The full type name of this provider, the id the older plugin wrote on each user it moved.</summary>
    public static string Id { get; } = typeof(PasswordRuleAuthenticationProvider).FullName!;

    /// <inheritdoc />
    public string Name => _inner.Name;

    /// <inheritdoc />
    public bool IsEnabled => true;

    /// <inheritdoc />
    public Task<ProviderAuthenticationResult> Authenticate(string username, string password) => _inner.Authenticate(username, password);

    /// <inheritdoc />
    public Task<ProviderAuthenticationResult> Authenticate(string username, string password, User? resolvedUser) => _inner.Authenticate(username, password, resolvedUser);

    /// <inheritdoc />
    public Task ChangePassword(User user, string newPassword) => _inner.ChangePassword(user, newPassword);
}
