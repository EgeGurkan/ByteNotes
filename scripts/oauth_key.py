"""Prints the built-in Google client secret in the form the apps read (XOR with a fixed key, base64).
Used only by the release workflow: the secret comes from the repository secret BN_GOOGLE_CLIENT_SECRET
(environment variable) and is never written to a file or the repository. Empty input -> empty output."""
import base64, os, sys

KEY = b"ByteNotes-OAuth-v1"  # same as desktop/BuiltinGoogle.cs and android BuiltinGoogle.java

secret = os.environ.get("BN_GOOGLE_CLIENT_SECRET", "").strip().encode("utf-8")
if not secret:
    sys.exit(0)
print(base64.b64encode(bytes(b ^ KEY[i % len(KEY)] for i, b in enumerate(secret))).decode("ascii"))
