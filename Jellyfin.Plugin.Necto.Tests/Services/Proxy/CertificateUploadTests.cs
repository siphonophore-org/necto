using System.IO;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// An uploaded certificate takes the route's place only once kept, and a refused save leaves the route's own files.
/// </summary>
public class CertificateUploadTests
{
    /// <summary>
    /// A staged upload that is never kept leaves the route's files as they were and deletes itself.
    /// True: a refused save keeps the certificate the stored route points at.
    /// False: the stored route would serve files it was never saved with.
    /// </summary>
    [Fact]
    public void Dispose_WithoutKeep_LeavesTheRoutesFiles()
    {
        using var folder = new TempFolder();
        var slot = new CertificatePaths(folder.Path);
        File.WriteAllText(slot.UploadedFile, "old cert");
        File.WriteAllText(slot.UploadedKeyFile, "old key");

        var upload = CertificateUpload.Stage(slot, new byte[] { 1 }, new byte[] { 2 });
        Assert.Equal("old cert", File.ReadAllText(slot.UploadedFile));
        upload.Dispose();

        Assert.Equal("old cert", File.ReadAllText(slot.UploadedFile));
        Assert.Equal("old key", File.ReadAllText(slot.UploadedKeyFile));
        Assert.False(File.Exists(upload.PendingFile));
        Assert.False(File.Exists(upload.PendingKeyFile));
    }

    /// <summary>
    /// A kept upload takes the route's place, and a certificate with its key inside drops the old key file.
    /// True: a saved route serves the files uploaded for it.
    /// False: the route would keep the old certificate, or pair the new one with an old key.
    /// </summary>
    [Fact]
    public void Keep_MovesTheFilesIntoPlace()
    {
        using var folder = new TempFolder();
        var slot = new CertificatePaths(folder.Path);
        File.WriteAllText(slot.UploadedFile, "old cert");
        File.WriteAllText(slot.UploadedKeyFile, "old key");

        using (var upload = CertificateUpload.Stage(slot, new byte[] { 7 }, null))
        {
            upload.Keep();
        }

        Assert.Equal(new byte[] { 7 }, File.ReadAllBytes(slot.UploadedFile));
        Assert.False(File.Exists(slot.UploadedKeyFile));
    }
}
