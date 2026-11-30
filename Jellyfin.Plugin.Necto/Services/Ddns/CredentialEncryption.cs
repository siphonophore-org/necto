using System;
using System.Collections.Generic;
using Jellyfin.Plugin.Necto.Configuration.Ddns;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Ddns;

/// <summary>
/// Encrypts record credentials in place. Shared by every path that can persist the configuration, so a
/// plaintext secret is caught at the door no matter which endpoint delivered it.
/// </summary>
public static class CredentialEncryption
{
    /// <summary>
    /// What the person is told when credentials cannot be encrypted. They are never stored in the clear instead.
    /// </summary>
    public static string KeyStoreUnavailable => ServerText.Get(TranslationKeys.DdnsErrorKeyStoreUnavailable);

    /// <summary>Whether a stored value is a credential in the clear: not empty and not encrypted.</summary>
    /// <param name="value">The stored value.</param>
    /// <returns>True for a plaintext credential.</returns>
    public static bool IsPlaintext(string? value) => !string.IsNullOrEmpty(value) && !SecretProtector.IsProtected(value);

    /// <summary>
    /// Clears every credential held in the clear. Used while the key store is unavailable, so none stays on disk
    /// unencrypted. Encrypted values are kept for when the keys are back.
    /// </summary>
    /// <param name="records">The records, changed in place.</param>
    /// <returns>Whether any value was cleared.</returns>
    public static bool DropPlaintext(IEnumerable<DNSRecord> records)
    {
        ArgumentNullException.ThrowIfNull(records);
        var changed = false;
        foreach (var record in records)
        {
            if (IsPlaintext(record.Login))
            {
                record.Login = string.Empty;
                changed = true;
            }

            if (IsPlaintext(record.Password))
            {
                record.Password = string.Empty;
                changed = true;
            }
        }

        return changed;
    }

    /// <summary>
    /// Protects the login and password of every record. Values that are already encrypted, or empty,
    /// pass through unchanged.
    /// </summary>
    /// <param name="records">The records to protect.</param>
    /// <param name="secrets">The secret protector.</param>
    /// <returns>Whether any value changed.</returns>
    public static bool ProtectAll(IEnumerable<DNSRecord> records, SecretProtector secrets)
    {
        ArgumentNullException.ThrowIfNull(records);
        ArgumentNullException.ThrowIfNull(secrets);

        var changed = false;
        foreach (var record in records)
        {
            var login = secrets.Protect(record.Login);
            if (!string.Equals(login, record.Login, StringComparison.Ordinal))
            {
                record.Login = login;
                changed = true;
            }

            var password = secrets.Protect(record.Password);
            if (!string.Equals(password, record.Password, StringComparison.Ordinal))
            {
                record.Password = password;
                changed = true;
            }
        }

        return changed;
    }
}
