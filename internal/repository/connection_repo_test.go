package repository

import (
	"testing"
	"time"

	"godbplus/internal/domain"
)

func TestConnectionRepository(t *testing.T) {
	db, err := InitDB(":memory:")
	if err != nil {
		t.Fatalf("Failed to initialize in-memory sqlite: %v", err)
	}
	defer db.Close()

	repo := NewConnectionRepository(db)

	cfg := domain.ConnectionConfig{
		ID:          "test-conn-1",
		Name:        "Local Postgres",
		Driver:      domain.DriverPostgres,
		Host:        "localhost",
		Port:        5432,
		User:        "postgres",
		Password:    "secret_should_not_be_saved",
		Database:    "testdb",
		Schema:      "public",
		SSLMode:     domain.SSLDisable,
		ColorTag:    "green",
		Environment: "local",
		Group:       "Production",
		SSH: domain.SSHTunnelConfig{
			Enabled:    true,
			Host:       "bastion.example.com",
			Port:       22,
			User:       "ubuntu",
			AuthType:   domain.SSHAuthPassword,
			Password:   "ssh_secret",
			Passphrase: "ssh_passphrase",
		},
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	// 1. Save connection
	if err := repo.Save(cfg); err != nil {
		t.Fatalf("Failed to save connection: %v", err)
	}

	// 2. Get by ID
	retrieved, err := repo.GetByID("test-conn-1")
	if err != nil {
		t.Fatalf("Failed to get connection by ID: %v", err)
	}

	if retrieved.Name != "Local Postgres" {
		t.Errorf("Expected name 'Local Postgres', got '%s'", retrieved.Name)
	}
	if retrieved.Group != "Production" {
		t.Errorf("Expected group 'Production', got '%s'", retrieved.Group)
	}
	if retrieved.Driver != domain.DriverPostgres {
		t.Errorf("Expected driver 'postgres', got '%s'", retrieved.Driver)
	}
	if retrieved.SSH.Enabled != true {
		t.Errorf("Expected SSH enabled to be true")
	}
	// Verify passwords are not saved in SQLite
	if retrieved.Password != "" {
		t.Errorf("Security violation: Password was saved in SQLite: '%s'", retrieved.Password)
	}
	if retrieved.SSH.Password != "" || retrieved.SSH.Passphrase != "" {
		t.Errorf("Security violation: SSH passwords were saved in SQLite")
	}

	// 3. GetAll
	all, err := repo.GetAll()
	if err != nil {
		t.Fatalf("Failed to get all connections: %v", err)
	}
	if len(all) != 1 {
		t.Errorf("Expected 1 connection, got %d", len(all))
	}

	// 4. Delete
	if err := repo.Delete("test-conn-1"); err != nil {
		t.Fatalf("Failed to delete connection: %v", err)
	}

	_, err = repo.GetByID("test-conn-1")
	if err != domain.ErrConnectionNotFound {
		t.Errorf("Expected ErrConnectionNotFound, got %v", err)
	}
}
