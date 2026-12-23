using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Security;
using System.Threading;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Proxy;

/// <summary>
/// Holds one certificate per route and picks the one for each TLS handshake by the name the client asked for. An
/// exact name beats a wildcard, so <c>media.example.com</c> wins over <c>*.example.com</c>.
/// </summary>
public sealed class CertificateSet : IDisposable
{
    private readonly ProxyPaths _paths;
    private readonly SecretProtector _secrets;
    private readonly ILoggerFactory _loggerFactory;
    private readonly ActivityLogger? _activity;
    private readonly object _configureLock = new();

    // Swapped whole and never changed in place, so a handshake reads it without waiting on the certificate files
    // being read while the settings are applied.
    private Dictionary<string, Entry> _entries = new(StringComparer.Ordinal);
    private bool _disposed;

    /// <summary>
    /// Initializes a new instance of the <see cref="CertificateSet"/> class.
    /// </summary>
    /// <param name="paths">The proxy's data paths.</param>
    /// <param name="secrets">Decrypts certificate passwords.</param>
    /// <param name="loggerFactory">Makes each route's logger.</param>
    /// <param name="activity">The activity log writer.</param>
    public CertificateSet(ProxyPaths paths, SecretProtector secrets, ILoggerFactory loggerFactory, ActivityLogger? activity = null)
    {
        ArgumentNullException.ThrowIfNull(paths);
        ArgumentNullException.ThrowIfNull(loggerFactory);
        _paths = paths;
        _secrets = secrets;
        _loggerFactory = loggerFactory;
        _activity = activity;
    }

    /// <summary>Raised when any route's certificate becomes available or stops being available.</summary>
    public event EventHandler? AvailabilityChanged;

    /// <summary>Gets a value indicating whether any route has a certificate, which decides whether the HTTPS listener runs.</summary>
    public bool HasCertificate => Volatile.Read(ref _entries).Values.Any(e => e.Store.HasCertificate);

    /// <summary>Gets the self-signed root, once a route uses a self-signed certificate.</summary>
    public RootCertificate? Root => Volatile.Read(ref _entries).Values.Select(e => e.Store.Root).FirstOrDefault(r => r is not null);

    /// <summary>
    /// Brings the set in line with the routes: a store per enabled route with a certificate source, and none for a
    /// removed one.
    /// </summary>
    /// <param name="routes">The proxy's routes.</param>
    /// <param name="hostsOf">The names a route's certificate covers, such as only the names Let's Encrypt can check.</param>
    public void Configure(IEnumerable<ProxyRoute> routes, Func<ProxyRoute, IReadOnlyList<string>> hostsOf)
    {
        ArgumentNullException.ThrowIfNull(routes);
        ArgumentNullException.ThrowIfNull(hostsOf);
        var wanted = routes.Where(r => r is { Enabled: true } && r.Certificate.Mode != CertificateMode.None && HostnameMatcher.Normalize(r.Host).Length > 0).ToList();
        var rootNames = wanted.Where(r => r.Certificate.Mode == CertificateMode.SelfSigned)
            .Select(r => HostnameMatcher.Normalize(r.Host))
            .Distinct(StringComparer.Ordinal)
            .OrderBy(n => n, StringComparer.Ordinal)
            .ToList();
        List<CertificateStore> removed;
        lock (_configureLock)
        {
            if (_disposed)
            {
                return;
            }

            var next = new Dictionary<string, Entry>(StringComparer.Ordinal);
            foreach (var route in wanted)
            {
                var store = _entries.GetValueOrDefault(route.Id)?.Store;
                if (store is null)
                {
                    store = new CertificateStore(_paths.ForRoute(route.Id), _paths, _secrets, _loggerFactory.CreateLogger<CertificateStore>(), _activity);
                    store.AvailabilityChanged += OnStoreChanged;
                }

                var names = hostsOf(route);
                var host = HostnameMatcher.Normalize(route.Host);
                store.Configure(route.Certificate, names, rootNames);
                next[route.Id] = new Entry(store, host, names.Append(host).Where(n => n.Length > 0).Distinct(StringComparer.Ordinal).ToList(), route.IsJellyfin);
            }

            removed = _entries.Where(e => !next.ContainsKey(e.Key)).Select(e => e.Value.Store).ToList();
            Volatile.Write(ref _entries, next);
        }

        foreach (var store in removed)
        {
            store.AvailabilityChanged -= OnStoreChanged;
            store.Dispose();
        }
    }

    /// <summary>
    /// Gives one route's store.
    /// </summary>
    /// <param name="routeId">The route.</param>
    /// <returns>The store, or <c>null</c> when the route has no certificate source.</returns>
    public CertificateStore? For(string routeId) => Volatile.Read(ref _entries).GetValueOrDefault(routeId)?.Store;

    /// <summary>
    /// Describes one route's certificate.
    /// </summary>
    /// <param name="routeId">The route.</param>
    /// <returns>The status, which is empty when the route has no certificate source.</returns>
    public CertificateStatus StatusOf(string routeId) => For(routeId)?.Status ?? new CertificateStatus { Mode = CertificateMode.None };

    /// <summary>
    /// Picks the certificate for a TLS handshake. A route whose name matches the one asked for is first, then a
    /// certificate that covers it, such as a wildcard another route shares. A local
    /// client that names no route, such as one using this server's address, gets the first Jellyfin route's
    /// certificate, then any certificate loaded.
    /// </summary>
    /// <param name="serverName">The SNI name, if any.</param>
    /// <param name="local">Whether the client is on the local network or a trusted network.</param>
    /// <returns>The certificate, or <c>null</c> to refuse the handshake.</returns>
    public SslStreamCertificateContext? Select(string? serverName, bool local)
    {
        var entries = Volatile.Read(ref _entries).Values;
        var host = HostnameMatcher.Normalize(serverName);
        // A route's own name first, then a name its certificate covers, such as one under a wildcard.
        var match = entries.Where(e => host.Length > 0 && e.Names.Any(n => HostnameMatcher.Matches(host, n)))
            .OrderBy(e => HostnameMatcher.Matches(host, e.Host) && !e.Host.StartsWith('*') ? 0 : e.Names.Any(n => n == host) ? 1 : 2)
            .Select(e => e.Store.Select(serverName, local))
            .FirstOrDefault(c => c is not null);
        if (match is not null || !local)
        {
            return match;
        }

        return entries.OrderByDescending(e => e.IsJellyfin)
            .Select(e => e.Store.Select(serverName, true))
            .FirstOrDefault(c => c is not null);
    }

    /// <summary>
    /// Reloads every route's certificate from its files.
    /// </summary>
    public void Refresh()
    {
        foreach (var store in Volatile.Read(ref _entries).Values.Select(e => e.Store))
        {
            store.Refresh();
        }
    }

    /// <inheritdoc />
    public void Dispose()
    {
        List<CertificateStore> stores;
        lock (_configureLock)
        {
            _disposed = true;
            stores = _entries.Values.Select(e => e.Store).ToList();
            Volatile.Write(ref _entries, new Dictionary<string, Entry>(StringComparer.Ordinal));
        }

        foreach (var store in stores)
        {
            store.AvailabilityChanged -= OnStoreChanged;
            store.Dispose();
        }
    }

    private void OnStoreChanged(object? sender, EventArgs e) => AvailabilityChanged?.Invoke(this, EventArgs.Empty);

    private sealed record Entry(CertificateStore Store, string Host, IReadOnlyList<string> Names, bool IsJellyfin);
}
