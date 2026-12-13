package keyring

import (
	"fmt"
	"sync"

	"github.com/zalando/go-keyring"
)

const ServiceName = "godbplus"

type KeyringManager struct {
	mu       sync.RWMutex
	fallback map[string]string // Fallback when system keychain is unavailable (e.g. CI or Linux without SecretService)
}

func NewKeyringManager() *KeyringManager {
	return &KeyringManager{
		fallback: make(map[string]string),
	}
}

func (k *KeyringManager) SetPassword(connectionID, password string) error {
	user := fmt.Sprintf("conn_pwd_%s", connectionID)
	err := keyring.Set(ServiceName, user, password)
	if err != nil {
		k.mu.Lock()
		k.fallback[user] = password
		k.mu.Unlock()
		return nil
	}
	return nil
}

func (k *KeyringManager) GetPassword(connectionID string) (string, error) {
	user := fmt.Sprintf("conn_pwd_%s", connectionID)
	val, err := keyring.Get(ServiceName, user)
	if err == nil {
		return val, nil
	}

	k.mu.RLock()
	fallbackVal, exists := k.fallback[user]
	k.mu.RUnlock()
	if exists {
		return fallbackVal, nil
	}

	return "", err
}

func (k *KeyringManager) DeletePassword(connectionID string) error {
	user := fmt.Sprintf("conn_pwd_%s", connectionID)
	_ = keyring.Delete(ServiceName, user)
	k.mu.Lock()
	delete(k.fallback, user)
	k.mu.Unlock()
	return nil
}

func (k *KeyringManager) SetSSHPassphrase(connectionID, passphrase string) error {
	user := fmt.Sprintf("ssh_pass_%s", connectionID)
	err := keyring.Set(ServiceName, user, passphrase)
	if err != nil {
		k.mu.Lock()
		k.fallback[user] = passphrase
		k.mu.Unlock()
		return nil
	}
	return nil
}

func (k *KeyringManager) GetSSHPassphrase(connectionID string) (string, error) {
	user := fmt.Sprintf("ssh_pass_%s", connectionID)
	val, err := keyring.Get(ServiceName, user)
	if err == nil {
		return val, nil
	}

	k.mu.RLock()
	fallbackVal, exists := k.fallback[user]
	k.mu.RUnlock()
	if exists {
		return fallbackVal, nil
	}

	return "", err
}

func (k *KeyringManager) DeleteSSHPassphrase(connectionID string) error {
	user := fmt.Sprintf("ssh_pass_%s", connectionID)
	_ = keyring.Delete(ServiceName, user)
	k.mu.Lock()
	delete(k.fallback, user)
	k.mu.Unlock()
	return nil
}
