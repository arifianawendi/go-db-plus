package keyring

import (
	"testing"
)

func TestKeyringManager(t *testing.T) {
	km := NewKeyringManager()

	connID := "conn-1234"
	pwd := "super_secret_db_password"

	// 1. Set and Get DB password
	if err := km.SetPassword(connID, pwd); err != nil {
		t.Fatalf("SetPassword failed: %v", err)
	}

	got, err := km.GetPassword(connID)
	if err != nil {
		t.Fatalf("GetPassword failed: %v", err)
	}
	if got != pwd {
		t.Errorf("Expected password '%s', got '%s'", pwd, got)
	}

	// 2. Set and Get SSH Passphrase
	sshPass := "ssh_pass_value"
	if err := km.SetSSHPassphrase(connID, sshPass); err != nil {
		t.Fatalf("SetSSHPassphrase failed: %v", err)
	}

	gotSSH, err := km.GetSSHPassphrase(connID)
	if err != nil {
		t.Fatalf("GetSSHPassphrase failed: %v", err)
	}
	if gotSSH != sshPass {
		t.Errorf("Expected ssh passphrase '%s', got '%s'", sshPass, gotSSH)
	}

	// 3. Delete
	if err := km.DeletePassword(connID); err != nil {
		t.Fatalf("DeletePassword failed: %v", err)
	}
	if err := km.DeleteSSHPassphrase(connID); err != nil {
		t.Fatalf("DeleteSSHPassphrase failed: %v", err)
	}
}
