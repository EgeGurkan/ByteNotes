package com.bytenotes.app;

import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * Built-in Google sign-in ("Sign in with Google" without typing a Client ID / Secret).
 * The values are not in the source code: the release build reads them from the GitHub repository secrets
 * (BN_GOOGLE_CLIENT_ID / BN_GOOGLE_CLIENT_SECRET, see .github/workflows/build-apk.yml). The page only learns the
 * client ID; the secret is filled in here, right before talking to Google, and is never stored.
 */
final class BuiltinGoogle {
    // Same key as scripts/oauth_key.py and desktop/BuiltinGoogle.cs (only keeps the value from being plain text)
    private static final String OBF_KEY = "ByteNotes-OAuth-v1";

    private BuiltinGoogle() {}

    static String clientId() {
        String id = BuildConfig.BN_GOOGLE_CLIENT_ID == null ? "" : BuildConfig.BN_GOOGLE_CLIENT_ID.trim().toLowerCase(Locale.ROOT);
        return id.endsWith(".apps.googleusercontent.com") ? id : "";
    }

    static boolean isBuiltin(String cid) {
        String id = clientId();
        return !id.isEmpty() && cid != null && id.equalsIgnoreCase(cid.trim());
    }

    /** The built-in client always uses its own secret; any other client keeps the one the user typed. */
    static String secretFor(String cid, String given) {
        if (!isBuiltin(cid)) return given != null ? given : "";
        try {
            byte[] raw = Base64.decode(BuildConfig.BN_GOOGLE_CLIENT_KEY, Base64.DEFAULT);
            byte[] key = OBF_KEY.getBytes(StandardCharsets.UTF_8);
            for (int i = 0; i < raw.length; i++) raw[i] = (byte) (raw[i] ^ key[i % key.length]);
            return new String(raw, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        }
    }
}
