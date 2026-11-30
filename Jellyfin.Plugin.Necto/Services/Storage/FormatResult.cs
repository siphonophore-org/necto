namespace Jellyfin.Plugin.Necto.Services.Storage;

/// <summary>
/// What came of formatting a disk.
/// </summary>
/// <param name="Formatted">Whether the disk was formatted.</param>
/// <param name="MountPoint">Where it was mounted, when the formatter knows, else <c>null</c> and the new mount is found.</param>
/// <param name="Error">What the OS said went wrong, when it did.</param>
/// <param name="ErrorKey">The string key of why the formatter refused or failed, such as ErrorFormatNotAllowed, when it words the reason itself.</param>
public sealed record FormatResult(bool Formatted, string? MountPoint = null, string? Error = null, string? ErrorKey = null)
{
    /// <summary>
    /// The result of a format the OS failed.
    /// </summary>
    /// <param name="error">What the OS said.</param>
    /// <returns>The result.</returns>
    public static FormatResult Failed(string error) => new(false, null, error);

    /// <summary>
    /// The result of a format the formatter refused or could not run, with a reason the pages translate.
    /// </summary>
    /// <param name="errorKey">The string key without its Storage prefix, such as ErrorFormatNotAllowed.</param>
    /// <returns>The result.</returns>
    public static FormatResult Refused(string errorKey) => new(false, null, null, errorKey);
}
