package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"

	"golang.org/x/crypto/pbkdf2"
)

const (
	BackupFormatEncrypted = "encrypted_connections_backup"
	BackupVersion         = "2.0"
	pbkdf2Iterations      = 100000
	additionalAuthData    = "GoDBPlusBackupV2"
)

type EncryptedBackupPayload struct {
	App        string `json:"app"`
	Format     string `json:"format"`
	Version    string `json:"version"`
	KDF        string `json:"kdf"`
	Iterations int    `json:"iterations"`
	Salt       string `json:"salt"`
	Nonce      string `json:"nonce"`
	Ciphertext string `json:"ciphertext"`
	ExportedAt string `json:"exportedAt"`
}

// EncryptBackup encrypts plaintext using AES-256-GCM with a key derived from passphrase via PBKDF2-SHA256.
func EncryptBackup(plaintext []byte, passphrase string) ([]byte, error) {
	if passphrase == "" {
		return nil, errors.New("encryption passphrase cannot be empty")
	}

	salt := make([]byte, 16)
	if _, err := io.ReadFull(rand.Reader, salt); err != nil {
		return nil, fmt.Errorf("failed to generate random salt: %w", err)
	}

	key := pbkdf2.Key([]byte(passphrase), salt, pbkdf2Iterations, 32, sha256.New)

	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("failed to create cipher block: %w", err)
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("failed to create GCM: %w", err)
	}

	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, fmt.Errorf("failed to generate nonce: %w", err)
	}

	ciphertext := gcm.Seal(nil, nonce, plaintext, []byte(additionalAuthData))

	payload := EncryptedBackupPayload{
		App:        "GoDBPlus",
		Format:     BackupFormatEncrypted,
		Version:    BackupVersion,
		KDF:        "PBKDF2-SHA256",
		Iterations: pbkdf2Iterations,
		Salt:       base64.StdEncoding.EncodeToString(salt),
		Nonce:      base64.StdEncoding.EncodeToString(nonce),
		Ciphertext: base64.StdEncoding.EncodeToString(ciphertext),
		ExportedAt: time.Now().UTC().Format(time.RFC3339),
	}

	return json.MarshalIndent(payload, "", "  ")
}

// DecryptBackup decrypts an EncryptedBackupPayload using the provided passphrase.
func DecryptBackup(data []byte, passphrase string) ([]byte, error) {
	var payload EncryptedBackupPayload
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, fmt.Errorf("invalid backup format: %w", err)
	}

	if payload.Format != BackupFormatEncrypted {
		return nil, errors.New("not an encrypted backup payload")
	}

	if passphrase == "" {
		return nil, errors.New("passphrase is required to decrypt this backup")
	}

	salt, err := base64.StdEncoding.DecodeString(payload.Salt)
	if err != nil || len(salt) == 0 {
		return nil, errors.New("corrupted salt in backup file")
	}

	nonce, err := base64.StdEncoding.DecodeString(payload.Nonce)
	if err != nil || len(nonce) == 0 {
		return nil, errors.New("corrupted nonce in backup file")
	}

	ciphertext, err := base64.StdEncoding.DecodeString(payload.Ciphertext)
	if err != nil || len(ciphertext) == 0 {
		return nil, errors.New("corrupted ciphertext in backup file")
	}

	iterations := payload.Iterations
	if iterations <= 0 {
		iterations = pbkdf2Iterations
	}

	key := pbkdf2.Key([]byte(passphrase), salt, iterations, 32, sha256.New)

	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("cipher init failed: %w", err)
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("GCM init failed: %w", err)
	}

	plaintext, err := gcm.Open(nil, nonce, ciphertext, []byte(additionalAuthData))
	if err != nil {
		return nil, errors.New("incorrect passphrase or corrupted backup file")
	}

	return plaintext, nil
}

// IsEncryptedBackup checks whether the provided data is an encrypted GoDBPlus backup.
func IsEncryptedBackup(data []byte) bool {
	var payload struct {
		Format string `json:"format"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return false
	}
	return payload.Format == BackupFormatEncrypted
}
