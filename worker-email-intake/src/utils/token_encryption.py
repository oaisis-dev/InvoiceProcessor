"""AES-256-GCM encryption for OAuth tokens stored in the database.

Tokens are encrypted with a 32-byte key derived from the
EMAIL_TOKEN_ENCRYPTION_KEY env var. Each ciphertext gets its own
random 12-byte nonce, prepended to the output so decrypt is stateless.

Wire format (base64-encoded):  nonce (12 bytes) || ciphertext || tag (16 bytes)
"""

from __future__ import annotations

import base64
import os
from typing import cast

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def _derive_key(key_hex: str) -> bytes:
    """Decode a 64-char hex string into 32 raw bytes for AES-256."""
    raw = bytes.fromhex(key_hex)
    if len(raw) != 32:
        raise ValueError(
            f"Encryption key must be exactly 32 bytes (64 hex chars), got {len(raw)}"
        )
    return raw


def encrypt_token(plaintext: str, key_hex: str) -> str:
    """Encrypt a plaintext string and return a base64 blob.

    Returns:
        Base64-encoded string containing nonce + ciphertext + tag.
    """
    key = _derive_key(key_hex)
    nonce = os.urandom(12)
    aesgcm = AESGCM(key)
    ciphertext = aesgcm.encrypt(nonce, plaintext.encode("utf-8"), None)
    return base64.b64encode(nonce + ciphertext).decode("ascii")


def decrypt_token(encrypted_b64: str, key_hex: str) -> str:
    """Decrypt a base64 blob back to the original plaintext string."""
    key = _derive_key(key_hex)
    raw = cast(bytes, base64.b64decode(encrypted_b64))
    nonce = raw[:12]
    ciphertext = raw[12:]
    aesgcm = AESGCM(key)
    plaintext_bytes = cast(bytes, aesgcm.decrypt(nonce, ciphertext, None))
    return plaintext_bytes.decode("utf-8")
