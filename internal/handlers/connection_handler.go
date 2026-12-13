package handlers

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"godbplus/internal/domain"
	"godbplus/internal/pkg/crypto"
	"godbplus/internal/services"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type ConnectionHandler struct {
	ctx     context.Context
	connSvc *services.ConnectionService
}

func NewConnectionHandler(connSvc *services.ConnectionService) *ConnectionHandler {
	return &ConnectionHandler{
		connSvc: connSvc,
	}
}

func (h *ConnectionHandler) Startup(ctx context.Context) {
	h.ctx = ctx
}

func (h *ConnectionHandler) TestConnection(cfg domain.ConnectionConfig) (*domain.TestConnectionResult, error) {
	return h.connSvc.TestConnection(h.ctx, cfg)
}

func (h *ConnectionHandler) TestSSH(cfg domain.SSHTunnelConfig) (*domain.TestConnectionResult, error) {
	return h.connSvc.TestSSH(h.ctx, cfg)
}

func (h *ConnectionHandler) Connect(cfg domain.ConnectionConfig) (*domain.SessionInfo, error) {
	return h.connSvc.Connect(h.ctx, cfg)
}

func (h *ConnectionHandler) Disconnect(sessionID string) error {
	return h.connSvc.Disconnect(sessionID)
}

func (h *ConnectionHandler) GetActiveSessions() []domain.SessionInfo {
	return h.connSvc.GetActiveSessions()
}

func (h *ConnectionHandler) SaveConnection(cfg domain.ConnectionConfig) (string, error) {
	return h.connSvc.SaveConnection(cfg)
}

func (h *ConnectionHandler) GetSavedConnections() ([]domain.ConnectionConfig, error) {
	return h.connSvc.GetSavedConnections()
}

func (h *ConnectionHandler) DeleteSavedConnection(id string) error {
	return h.connSvc.DeleteSavedConnection(id)
}

func (h *ConnectionHandler) SelectDatabase(sessionID, dbName string) error {
	return h.connSvc.SelectDatabase(h.ctx, sessionID, dbName)
}

func (h *ConnectionHandler) ReconnectConnection(sessionID string) (*domain.SessionInfo, error) {
	return h.connSvc.Reconnect(h.ctx, sessionID)
}

func (h *ConnectionHandler) OpenDatabaseSession(sessionID, newDatabase string) (*domain.SessionInfo, error) {
	return h.connSvc.OpenDatabaseSession(h.ctx, sessionID, newDatabase)
}

func (h *ConnectionHandler) ExportConnections(includePasswords bool) (string, error) {
	return h.connSvc.ExportConnections(includePasswords)
}

func (h *ConnectionHandler) ExportConnectionsEncrypted(passphrase string, includePasswords bool) (string, error) {
	return h.connSvc.ExportConnectionsEncrypted(passphrase, includePasswords)
}

func (h *ConnectionHandler) ImportConnections(jsonData string, passphrase string) (int, error) {
	return h.connSvc.ImportConnections(jsonData, passphrase)
}

func (h *ConnectionHandler) ExportConnectionsToFile(includePasswords bool) (string, error) {
	return h.ExportConnectionsEncryptedToFile("", includePasswords)
}

func (h *ConnectionHandler) ExportConnectionsEncryptedToFile(passphrase string, includePasswords bool) (string, error) {
	data, err := h.connSvc.ExportConnectionsEncrypted(passphrase, includePasswords)
	if err != nil {
		return "", err
	}

	ext := "godbplus"
	if passphrase == "" {
		ext = "json"
	}
	defaultFilename := fmt.Sprintf("godbplus_connections_backup_%s.%s", time.Now().Format("2006-01-02"), ext)
	filePath, err := runtime.SaveFileDialog(h.ctx, runtime.SaveDialogOptions{
		DefaultFilename: defaultFilename,
		Title:           "Export Connections Backup",
		Filters: []runtime.FileFilter{
			{DisplayName: "GoDBPlus Encrypted Backup (*.godbplus, *.godb)", Pattern: "*.godbplus;*.godb"},
			{DisplayName: "JSON Files (*.json)", Pattern: "*.json"},
			{DisplayName: "All Files (*.*)", Pattern: "*.*"},
		},
	})
	if err != nil || filePath == "" {
		return "", err
	}

	if err := os.WriteFile(filePath, []byte(data), 0644); err != nil {
		return "", err
	}

	return filePath, nil
}

func (h *ConnectionHandler) PickImportFile() (*domain.ImportFileInfo, error) {
	filePath, err := runtime.OpenFileDialog(h.ctx, runtime.OpenDialogOptions{
		Title: "Select Connections Backup File",
		Filters: []runtime.FileFilter{
			{DisplayName: "All Supported Backups (*.godbplus, *.godb, *.json)", Pattern: "*.godbplus;*.godb;*.json"},
			{DisplayName: "GoDBPlus Encrypted Backup (*.godbplus, *.godb)", Pattern: "*.godbplus;*.godb"},
			{DisplayName: "JSON Files (*.json)", Pattern: "*.json"},
			{DisplayName: "All Files (*.*)", Pattern: "*.*"},
		},
	})
	if err != nil || filePath == "" {
		return nil, err
	}

	info, err := os.Stat(filePath)
	if err != nil {
		return nil, err
	}

	data, err := os.ReadFile(filePath)
	if err != nil {
		return nil, err
	}

	isEncrypted := crypto.IsEncryptedBackup(data)
	return &domain.ImportFileInfo{
		FilePath:    filePath,
		FileName:    filepath.Base(filePath),
		IsEncrypted: isEncrypted,
		Size:        info.Size(),
	}, nil
}

func (h *ConnectionHandler) ImportConnectionsFromFile(filePath string, passphrase string) (*domain.ImportConnectionsResult, error) {
	if filePath == "" {
		// Fallback: prompt dialog if path not passed
		fileInfo, err := h.PickImportFile()
		if err != nil || fileInfo == nil || fileInfo.FilePath == "" {
			return nil, err
		}
		filePath = fileInfo.FilePath
	}

	data, err := os.ReadFile(filePath)
	if err != nil {
		return nil, err
	}

	count, err := h.connSvc.ImportConnections(string(data), passphrase)
	if err != nil {
		return nil, err
	}

	return &domain.ImportConnectionsResult{
		Count:    count,
		FilePath: filePath,
	}, nil
}



