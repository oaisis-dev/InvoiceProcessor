"""Tests for AES-256-GCM token encryption utility."""

from __future__ import annotations

import os

import pytest
from src.utils.token_encryption import decrypt_token, encrypt_token

# Fixed test key: 32 random bytes as hex (64 chars)
TEST_KEY_HEX = "a1b2c3d4e5f6071829304a5b6c7d8e9f0011223344556677aabbccddeeff0011"


class TestEncryptDecryptRoundTrip:
    def test_basic_roundtrip(self) -> None:
        plaintext = "ya29.a0AfH6SMBx-some-access-token"
        encrypted = encrypt_token(plaintext, TEST_KEY_HEX)
        assert decrypt_token(encrypted, TEST_KEY_HEX) == plaintext

    def test_empty_string(self) -> None:
        encrypted = encrypt_token("", TEST_KEY_HEX)
        assert decrypt_token(encrypted, TEST_KEY_HEX) == ""

    def test_unicode_content(self) -> None:
        plaintext = "token-with-unicode-\u00e9\u00e0\u00fc"
        encrypted = encrypt_token(plaintext, TEST_KEY_HEX)
        assert decrypt_token(encrypted, TEST_KEY_HEX) == plaintext

    def test_long_token(self) -> None:
        plaintext = "x" * 4096
        encrypted = encrypt_token(plaintext, TEST_KEY_HEX)
        assert decrypt_token(encrypted, TEST_KEY_HEX) == plaintext


class TestEncryptionUniqueness:
    def test_different_ciphertext_each_call(self) -> None:
        """Each encryption uses a random nonce, so outputs differ."""
        plaintext = "same-token-value"
        a = encrypt_token(plaintext, TEST_KEY_HEX)
        b = encrypt_token(plaintext, TEST_KEY_HEX)
        assert a != b
        # But both decrypt to the same value
        assert decrypt_token(a, TEST_KEY_HEX) == plaintext
        assert decrypt_token(b, TEST_KEY_HEX) == plaintext


class TestKeyValidation:
    def test_short_key_rejected(self) -> None:
        with pytest.raises(ValueError, match="32 bytes"):
            encrypt_token("test", "aabbccdd")

    def test_long_key_rejected(self) -> None:
        with pytest.raises(ValueError, match="32 bytes"):
            encrypt_token("test", "aa" * 33)

    def test_odd_hex_chars_rejected(self) -> None:
        with pytest.raises(ValueError):
            encrypt_token("test", "abc")


class TestDecryptionFailure:
    def test_wrong_key_fails(self) -> None:
        other_key = "ff" * 32
        encrypted = encrypt_token("secret", TEST_KEY_HEX)
        with pytest.raises(Exception):
            decrypt_token(encrypted, other_key)

    def test_corrupted_ciphertext_fails(self) -> None:
        encrypted = encrypt_token("secret", TEST_KEY_HEX)
        # Flip a character in the middle of the base64 string
        corrupted = encrypted[:10] + ("A" if encrypted[10] != "A" else "B") + encrypted[11:]
        with pytest.raises(Exception):
            decrypt_token(corrupted, TEST_KEY_HEX)


class TestOutputFormat:
    def test_output_is_base64(self) -> None:
        encrypted = encrypt_token("test", TEST_KEY_HEX)
        # Should be valid base64 — no exceptions
        import base64

        raw = base64.b64decode(encrypted)
        # Nonce (12) + ciphertext (at least 4 for "test") + tag (16)
        assert len(raw) >= 12 + 4 + 16

    def test_random_key_roundtrip(self) -> None:
        """Integration-style: generate a real random key and roundtrip."""
        key_hex = os.urandom(32).hex()
        plaintext = "1//0abc-refresh-token-value"
        encrypted = encrypt_token(plaintext, key_hex)
        assert decrypt_token(encrypted, key_hex) == plaintext
