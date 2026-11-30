using System;
using System.IO;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Proxy;

/// <summary>
/// An uploaded certificate waiting beside a route's files under temporary names. It takes the place of the route's
/// files only once the route is saved, and is deleted otherwise, so a refused save leaves the files the route had.
/// </summary>
public sealed class CertificateUpload : IDisposable
{
    private readonly CertificatePaths _slot;
    private readonly bool _hasKey;
    private bool _done;

    private CertificateUpload(CertificatePaths slot, bool hasKey)
    {
        _slot = slot;
        _hasKey = hasKey;
    }

    /// <summary>Gets where the certificate waits until it is kept.</summary>
    public string PendingFile => _slot.UploadedFile + ".pending";

    /// <summary>Gets where the key waits until it is kept.</summary>
    public string PendingKeyFile => _slot.UploadedKeyFile + ".pending";

    /// <summary>
    /// Writes the files under their temporary names, readable only by Jellyfin's account.
    /// </summary>
    /// <param name="slot">The route's certificate folder.</param>
    /// <param name="certificate">The .pfx file or PEM chain.</param>
    /// <param name="key">The PEM key, or <c>null</c> when the certificate file holds it.</param>
    /// <returns>The waiting upload.</returns>
    public static CertificateUpload Stage(CertificatePaths slot, byte[] certificate, byte[]? key)
    {
        ArgumentNullException.ThrowIfNull(slot);
        ArgumentNullException.ThrowIfNull(certificate);
        Directory.CreateDirectory(slot.Directory);
        var upload = new CertificateUpload(slot, key is not null);
        AtomicFile.WriteAllBytes(upload.PendingFile, certificate, ownerOnly: true);
        if (key is not null)
        {
            AtomicFile.WriteAllBytes(upload.PendingKeyFile, key, ownerOnly: true);
        }

        return upload;
    }

    /// <summary>
    /// Moves the files into the route's place, the key first so the certificate never pairs with an old key. A
    /// certificate with its key inside deletes the old key file.
    /// </summary>
    public void Keep()
    {
        if (_done)
        {
            return;
        }

        _done = true;
        if (_hasKey)
        {
            File.Move(PendingKeyFile, _slot.UploadedKeyFile, overwrite: true);
        }
        else if (File.Exists(_slot.UploadedKeyFile))
        {
            File.Delete(_slot.UploadedKeyFile);
        }

        File.Move(PendingFile, _slot.UploadedFile, overwrite: true);
    }

    /// <summary>
    /// Deletes the waiting files unless they were kept.
    /// </summary>
    public void Dispose()
    {
        if (_done)
        {
            return;
        }

        _done = true;
        File.Delete(PendingFile);
        File.Delete(PendingKeyFile);
    }
}
