package services

import (
	"context"
	"testing"

	"godbplus/internal/domain"
	"godbplus/internal/pkg/keyring"
	"godbplus/internal/repository"
)

func TestConnectionService(t *testing.T) {
	db, err := repository.InitDB(":memory:")
	if err != nil {
		t.Fatalf("InitDB failed: %v", err)
	}
	defer db.Close()

	repo := repository.NewConnectionRepository(db)
	km := keyring.NewKeyringManager()
	svc := NewConnectionService(repo, km)

	// Test 1: Save & Get saved connection
	cfg := domain.ConnectionConfig{
		ID:          "conn-1",
		Name:        "Test MySQL",
		Driver:      domain.DriverMySQL,
		Host:        "127.0.0.1",
		Port:        3306,
		User:        "root",
		Password:    "secret123",
		Database:    "testdb",
		SSLMode:     domain.SSLDisable,
		ColorTag:    "blue",
		Environment: "development",
	}

	savedID, err := svc.SaveConnection(cfg)
	if err != nil {
		t.Fatalf("SaveConnection failed: %v", err)
	}
	if savedID != "conn-1" {
		t.Errorf("Expected ID 'conn-1', got '%s'", savedID)
	}

	savedList, err := svc.GetSavedConnections()
	if err != nil {
		t.Fatalf("GetSavedConnections failed: %v", err)
	}
	if len(savedList) != 1 {
		t.Fatalf("Expected 1 saved connection, got %d", len(savedList))
	}
	if savedList[0].Password != "secret123" {
		t.Errorf("Expected password 'secret123' to be loaded from keyring, got '%s'", savedList[0].Password)
	}

	// Test 2: Connect with unsupported driver returns ErrUnsupportedDriver
	unsupportedCfg := domain.ConnectionConfig{
		Driver: domain.DriverType("sqlite"),
	}
	_, err = svc.Connect(context.Background(), unsupportedCfg)
	if err == nil {
		t.Errorf("Expected error for unsupported driver, got nil")
	}

	// Test 3: Disconnect non-existent session
	err = svc.Disconnect("non-existent-session-id")
	if err != domain.ErrSessionNotFound {
		t.Errorf("Expected ErrSessionNotFound, got %v", err)
	}

	// Test 4: Delete saved connection
	if err := svc.DeleteSavedConnection("conn-1"); err != nil {
		t.Fatalf("DeleteSavedConnection failed: %v", err)
	}
	savedListAfter, _ := svc.GetSavedConnections()
	if len(savedListAfter) != 0 {
		t.Errorf("Expected 0 saved connections after delete, got %d", len(savedListAfter))
	}
}
