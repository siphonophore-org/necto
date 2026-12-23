using System;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Api;
using Jellyfin.Plugin.Necto.Services.WireGuard;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.WireGuard;

/// <summary>
/// The WireGuard routes answer a failure the server meets with a status and a reason the page shows, never a 500.
/// </summary>
public sealed class WireGuardControllerTests
{
    private const string Sidecar = "a stand-in sidecar";

    /// <summary>
    /// A sidecar that cannot be replaced, such as a file Windows holds open, answers 502 with a reason.
    /// True: the page says the file could not be saved, and the tunnels start again on the old one.
    /// False: the request fails with a 500 and no reason.
    /// </summary>
    [Fact]
    public async Task DownloadSidecar_FileCannotBeReplaced_Answers502WithAReason()
    {
        using var h = new WireGuardHarness(StubHttp.Factory(Release));
        Directory.CreateDirectory(Path.Combine(h.Sidecar.BinaryPath, "in-use"));
        var controller = h.Controller();

        var result = await controller.DownloadSidecar(CancellationToken.None);

        var answer = Assert.IsType<ObjectResult>(result.Result);
        Assert.Equal(StatusCodes.Status502BadGateway, answer.StatusCode);
        Assert.Equal("Could not save wireguard-go in Jellyfin's data folder. Check that Jellyfin can write to it.", Assert.IsType<ApiError>(answer.Value).Error);
    }

    /// <summary>
    /// A downloaded sidecar is kept and described.
    /// True: Troubleshooting shows the new version.
    /// False: the download is lost while the tunnels restart.
    /// </summary>
    [Fact]
    public async Task DownloadSidecar_KeepsTheFile()
    {
        using var h = new WireGuardHarness(StubHttp.Factory(Release));
        var controller = h.Controller();

        var result = await controller.DownloadSidecar(CancellationToken.None);

        Assert.True(Assert.IsType<SidecarInfo>(Assert.IsType<OkObjectResult>(result.Result).Value).Installed);
        Assert.Equal(Sidecar, File.ReadAllText(h.Sidecar.BinaryPath));
    }

    /// <summary>
    /// A sidecar the server cannot run, met while making a peer's keys, answers 400 with a reason.
    /// True: the page says to download wireguard-go again.
    /// False: the request fails with a 500 and no reason.
    /// </summary>
    [Fact]
    public async Task AddPeer_SidecarCannotRun_Answers400WithAReason()
    {
        if (OperatingSystem.IsWindows())
        {
            return;
        }

        using var h = new WireGuardHarness();
        var bytes = Encoding.UTF8.GetBytes(Sidecar);
        h.Sidecar.Keep(bytes, Convert.ToHexString(SHA256.HashData(bytes)), "1.0.0");
        var controller = h.Controller();

        var result = await controller.AddPeer(new PeerInput { Name = "Phone", Enabled = true });

        var answer = Assert.IsType<BadRequestObjectResult>(result.Result);
        Assert.Equal("wireguard-go could not run on this server. Download it again in Troubleshooting.", Assert.IsType<ApiError>(answer.Value).Error);
    }

    // Answers as a Necto release does, with SHA256SUMS listing the stand-in file for every platform.
    private static (HttpStatusCode Code, string Body) Release(System.Net.Http.HttpRequestMessage request)
    {
        if (request.RequestUri!.AbsolutePath.EndsWith("SHA256SUMS", StringComparison.Ordinal))
        {
            var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Sidecar))).ToLowerInvariant();
            var file = SidecarRelease.FileName(SidecarRelease.CurrentPlatform()!);
            return (HttpStatusCode.OK, hash + "  " + file + "\n");
        }

        return (HttpStatusCode.OK, Sidecar);
    }
}
