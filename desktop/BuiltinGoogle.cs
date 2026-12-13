using System.Reflection;
using System.Text;

namespace ByteNotes;

/// <summary>
/// Built-in Google sign-in ("Sign in with Google" without typing a Client ID / Secret).
/// The values are NOT in the source code: the release build reads them from the GitHub repository secrets
/// BN_GOOGLE_CLIENT_ID / BN_GOOGLE_CLIENT_SECRET (see .github/workflows/build-apk.yml). A local build without
/// them simply has no built-in sign-in (the manual Client ID / Secret fields keep working).
/// The secret never goes to the web layer: the page only knows the client ID and passes an empty secret,
/// and this class fills in the real one right before talking to Google.
/// </summary>
internal static class BuiltinGoogle
{
    // Same key as scripts/oauth_key.py and android BuiltinGoogle.java (only keeps the value from being plain text)
    private const string ObfKey = "ByteNotes-OAuth-v1";

    private static string Meta(string key)
    {
        try
        {
            foreach (var a in typeof(BuiltinGoogle).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>())
                if (a.Key == key) return (a.Value ?? "").Trim();
        }
        catch { }
        return "";
    }

    public static string ClientId
    {
        get
        {
            var id = Meta("BnGoogleClientId").ToLowerInvariant();
            return id.EndsWith(".apps.googleusercontent.com", StringComparison.Ordinal) ? id : "";
        }
    }

    public static bool IsBuiltin(string? clientId)
    {
        var id = ClientId;
        return id.Length > 0 && string.Equals(id, (clientId ?? "").Trim(), StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>The built-in client always uses its own secret; any other client keeps the one the user typed.</summary>
    public static string SecretFor(string? clientId, string? given)
    {
        if (!IsBuiltin(clientId)) return given ?? "";
        try
        {
            var raw = Convert.FromBase64String(Meta("BnGoogleClientKey"));
            var key = Encoding.UTF8.GetBytes(ObfKey);
            for (var i = 0; i < raw.Length; i++) raw[i] ^= key[i % key.Length];
            return Encoding.UTF8.GetString(raw);
        }
        catch { return ""; }
    }
}
