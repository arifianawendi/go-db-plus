package crypto_test

import (
	"godbplus/internal/pkg/crypto"
	"testing"
)

func TestEncryptDecryptBackup(t *testing.T) {
	sample := []byte(`{"connections":[{"name":"prod-db","host":"10.0.0.1"}]}`)
	passphrase := "SecretPassw0rd!#123"

	encrypted, err := crypto.EncryptBackup(sample, passphrase)
	if err != nil {
		t.Fatalf("encryption failed: %v", err)
	}

	if !crypto.IsEncryptedBackup(encrypted) {
		t.Fatalf("expected IsEncryptedBackup to return true")
	}

	// Decrypt with correct passphrase
	decrypted, err := crypto.DecryptBackup(encrypted, passphrase)
	if err != nil {
		t.Fatalf("decryption failed: %v", err)
	}

	if string(decrypted) != string(sample) {
		t.Fatalf("expected decrypted %s, got %s", sample, decrypted)
	}

	// Decrypt with incorrect passphrase
	_, err = crypto.DecryptBackup(encrypted, "WrongPassword")
	if err == nil {
		t.Fatalf("expected decryption with wrong password to fail")
	}
}
