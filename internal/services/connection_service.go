package services

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"godbplus/internal/domain"
	"godbplus/internal/pkg/crypto"
	"godbplus/internal/pkg/drivers"
	"godbplus/internal/pkg/drivers/mysql"
	"godbplus/internal/pkg/drivers/postgres"
	"godbplus/internal/pkg/keyring"
	"godbplus/internal/pkg/sshtunnel"
	"godbplus/internal/repository"

	"github.com/google/uuid"
)

type activeSession struct {
	info   domain.SessionInfo
	config domain.ConnectionConfig
	driver drivers.DatabaseDriver
	tunnel *sshtunnel.SSHTunnel
}

type ConnectionService struct {
	repo    *repository.ConnectionRepository
	keyring *keyring.KeyringManager

	mu       sync.RWMutex
	sessions map[string]*activeSession
}

func NewConnectionService(repo *repository.ConnectionRepository, km *keyring.KeyringManager) *ConnectionService {
	return &ConnectionService{
		repo:     repo,
		keyring:  km,
		sessions: make(map[string]*activeSession),
	}
}

func (s *ConnectionService) createDriver(driverType domain.DriverType) (drivers.DatabaseDriver, error) {
	switch driverType {
	case domain.DriverMySQL:
		return mysql.NewDriver(), nil
	case domain.DriverPostgres:
		return postgres.NewDriver(), nil
	default:
		return nil, fmt.Errorf("%w: %s", domain.ErrUnsupportedDriver, driverType)
	}
}

func (s *ConnectionService) TestConnection(ctx context.Context, cfg domain.ConnectionConfig) (*domain.TestConnectionResult, error) {
	// If password is empty but ID is present, retrieve from keyring
	if cfg.Password == "" && cfg.ID != "" {
		if pwd, err := s.keyring.GetPassword(cfg.ID); err == nil {
			cfg.Password = pwd
		}
	}
	if cfg.SSH.Enabled && cfg.ID != "" {
		if cfg.SSH.AuthType == domain.SSHAuthPassword && cfg.SSH.Password == "" {
			if sshPwd, err := s.keyring.GetSSHPassphrase(cfg.ID); err == nil {
				cfg.SSH.Password = sshPwd
			}
		} else if cfg.SSH.AuthType == domain.SSHAuthKey && cfg.SSH.Passphrase == "" {
			if sshPass, err := s.keyring.GetSSHPassphrase(cfg.ID); err == nil {
				cfg.SSH.Passphrase = sshPass
			}
		}
	}

	driver, err := s.createDriver(cfg.Driver)
	if err != nil {
		return &domain.TestConnectionResult{Success: false, Message: err.Error()}, err
	}

	var tunnel *sshtunnel.SSHTunnel
	if cfg.SSH.Enabled {
		t, err := sshtunnel.Open(cfg.SSH)
		if err != nil {
			return &domain.TestConnectionResult{
				Success: false,
				Message: fmt.Sprintf("SSH tunnel error: %v", err),
			}, err
		}
		tunnel = t
		defer tunnel.Close()
	}

	if err := driver.Connect(ctx, cfg, tunnel); err != nil {
		return &domain.TestConnectionResult{
			Success: false,
			Message: fmt.Sprintf("Database connect error: %v", err),
		}, err
	}
	defer driver.Close()

	latency, err := driver.Ping(ctx)
	if err != nil {
		return &domain.TestConnectionResult{
			Success: false,
			Message: fmt.Sprintf("Ping error: %v", err),
		}, err
	}

	version, _ := driver.GetServerVersion(ctx)

	return &domain.TestConnectionResult{
		Success:       true,
		LatencyMs:     latency,
		ServerVersion: version,
		Message:       "Connection successful",
	}, nil
}

func (s *ConnectionService) TestSSH(ctx context.Context, cfg domain.SSHTunnelConfig) (*domain.TestConnectionResult, error) {
	return sshtunnel.Test(cfg)
}

func (s *ConnectionService) Connect(ctx context.Context, cfg domain.ConnectionConfig) (*domain.SessionInfo, error) {
	// If password is not provided in cfg, attempt to fetch from OS Keyring
	if cfg.Password == "" && cfg.ID != "" {
		if pwd, err := s.keyring.GetPassword(cfg.ID); err == nil {
			cfg.Password = pwd
		}
	}
	if cfg.SSH.Enabled && cfg.ID != "" {
		if cfg.SSH.AuthType == domain.SSHAuthPassword && cfg.SSH.Password == "" {
			if sshPwd, err := s.keyring.GetSSHPassphrase(cfg.ID); err == nil {
				cfg.SSH.Password = sshPwd
			}
		} else if cfg.SSH.AuthType == domain.SSHAuthKey && cfg.SSH.Passphrase == "" {
			if sshPass, err := s.keyring.GetSSHPassphrase(cfg.ID); err == nil {
				cfg.SSH.Passphrase = sshPass
			}
		}
	}

	var tunnel *sshtunnel.SSHTunnel
	if cfg.SSH.Enabled {
		t, err := sshtunnel.Open(cfg.SSH)
		if err != nil {
			return nil, fmt.Errorf("failed to open ssh tunnel: %w", err)
		}
		tunnel = t
	}

	driver, err := s.createDriver(cfg.Driver)
	if err != nil {
		if tunnel != nil {
			_ = tunnel.Close()
		}
		return nil, err
	}

	if err := driver.Connect(ctx, cfg, tunnel); err != nil {
		if tunnel != nil {
			_ = tunnel.Close()
		}
		return nil, fmt.Errorf("failed to connect to database: %w", err)
	}

	sessionID := uuid.New().String()
	info := domain.SessionInfo{
		SessionID:      sessionID,
		ConnectionID:   cfg.ID,
		ConnectionName: cfg.Name,
		Driver:         cfg.Driver,
		Database:       cfg.Database,
		Schema:         cfg.Schema,
		ConnectedAt:    time.Now(),
	}

	s.mu.Lock()
	s.sessions[sessionID] = &activeSession{
		info:   info,
		config: cfg,
		driver: driver,
		tunnel: tunnel,
	}
	s.mu.Unlock()

	return &info, nil
}

func (s *ConnectionService) Disconnect(sessionID string) error {
	s.mu.Lock()
	session, exists := s.sessions[sessionID]
	if exists {
		delete(s.sessions, sessionID)
	}
	s.mu.Unlock()

	if !exists {
		return domain.ErrSessionNotFound
	}

	var driverErr, tunnelErr error
	if session.driver != nil {
		driverErr = session.driver.Close()
	}
	if session.tunnel != nil {
		tunnelErr = session.tunnel.Close()
	}

	if driverErr != nil {
		return driverErr
	}
	return tunnelErr
}

func (s *ConnectionService) SelectDatabase(ctx context.Context, sessionID, dbName string) error {
	driver, err := s.GetDriver(sessionID)
	if err != nil {
		return err
	}
	if err := driver.SelectDatabase(ctx, dbName); err != nil {
		return err
	}
	s.mu.Lock()
	if sess, exists := s.sessions[sessionID]; exists {
		sess.info.Database = dbName
		sess.config.Database = dbName
	}
	s.mu.Unlock()
	return nil
}

func (s *ConnectionService) Reconnect(ctx context.Context, sessionID string) (*domain.SessionInfo, error) {
	s.mu.RLock()
	sess, exists := s.sessions[sessionID]
	if !exists {
		s.mu.RUnlock()
		return nil, domain.ErrSessionNotFound
	}
	cfg := sess.config
	currentDB := sess.info.Database
	if currentDB != "" {
		cfg.Database = currentDB
	}
	oldDriver := sess.driver
	oldTunnel := sess.tunnel
	s.mu.RUnlock()

	// Clean up old resources
	if oldDriver != nil {
		_ = oldDriver.Close()
	}
	if oldTunnel != nil {
		_ = oldTunnel.Close()
	}

	// Re-establish SSH tunnel if configured
	var newTunnel *sshtunnel.SSHTunnel
	if cfg.SSH.Enabled {
		t, err := sshtunnel.Open(cfg.SSH)
		if err != nil {
			return nil, fmt.Errorf("failed to re-open ssh tunnel: %w", err)
		}
		newTunnel = t
	}

	newDriver, err := s.createDriver(cfg.Driver)
	if err != nil {
		if newTunnel != nil {
			_ = newTunnel.Close()
		}
		return nil, err
	}

	if err := newDriver.Connect(ctx, cfg, newTunnel); err != nil {
		if newTunnel != nil {
			_ = newTunnel.Close()
		}
		return nil, fmt.Errorf("failed to reconnect database: %w", err)
	}

	if currentDB != "" {
		_ = newDriver.SelectDatabase(ctx, currentDB)
	}

	s.mu.Lock()
	if currentSess, ok := s.sessions[sessionID]; ok {
		currentSess.driver = newDriver
		currentSess.tunnel = newTunnel
		currentSess.config = cfg
		currentSess.info.ConnectedAt = time.Now()
		currentSess.info.Database = currentDB
		s.mu.Unlock()
		return &currentSess.info, nil
	}
	s.mu.Unlock()

	_ = newDriver.Close()
	if newTunnel != nil {
		_ = newTunnel.Close()
	}
	return nil, domain.ErrSessionNotFound
}

func (s *ConnectionService) OpenDatabaseSession(ctx context.Context, sessionID, newDatabase string) (*domain.SessionInfo, error) {
	s.mu.RLock()
	sess, exists := s.sessions[sessionID]
	if !exists {
		s.mu.RUnlock()
		return nil, domain.ErrSessionNotFound
	}
	cfg := sess.config
	s.mu.RUnlock()

	cfg.Database = newDatabase
	return s.Connect(ctx, cfg)
}

func (s *ConnectionService) GetDriver(sessionID string) (drivers.DatabaseDriver, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	session, exists := s.sessions[sessionID]
	if !exists || session.driver == nil {
		return nil, domain.ErrSessionNotFound
	}
	return session.driver, nil
}

func (s *ConnectionService) GetActiveSessions() []domain.SessionInfo {
	s.mu.RLock()
	defer s.mu.RUnlock()

	var list []domain.SessionInfo
	for _, sess := range s.sessions {
		list = append(list, sess.info)
	}
	return list
}

func (s *ConnectionService) SaveConnection(cfg domain.ConnectionConfig) (string, error) {
	if cfg.ID == "" {
		cfg.ID = uuid.New().String()
	}

	// Store password in keyring if present
	if cfg.Password != "" {
		if err := s.keyring.SetPassword(cfg.ID, cfg.Password); err != nil {
			return "", fmt.Errorf("failed to save password to keyring: %w", err)
		}
	}
	if cfg.SSH.Password != "" {
		_ = s.keyring.SetSSHPassphrase(cfg.ID, cfg.SSH.Password)
	} else if cfg.SSH.Passphrase != "" {
		_ = s.keyring.SetSSHPassphrase(cfg.ID, cfg.SSH.Passphrase)
	}

	// Save to SQLite
	if err := s.repo.Save(cfg); err != nil {
		return "", err
	}

	return cfg.ID, nil
}

func (s *ConnectionService) GetSavedConnections() ([]domain.ConnectionConfig, error) {
	connections, err := s.repo.GetAll()
	if err != nil {
		return nil, err
	}

	// Populate password and SSH credentials from keyring for each connection
	for i := range connections {
		if pwd, err := s.keyring.GetPassword(connections[i].ID); err == nil {
			connections[i].Password = pwd
		}
		if sshSecret, err := s.keyring.GetSSHPassphrase(connections[i].ID); err == nil {
			if connections[i].SSH.AuthType == domain.SSHAuthPassword {
				connections[i].SSH.Password = sshSecret
			} else {
				connections[i].SSH.Passphrase = sshSecret
			}
		}
	}

	return connections, nil
}

func (s *ConnectionService) DeleteSavedConnection(id string) error {
	_ = s.keyring.DeletePassword(id)
	_ = s.keyring.DeleteSSHPassphrase(id)
	return s.repo.Delete(id)
}

func (s *ConnectionService) ExportConnections(includePasswords bool) (string, error) {
	return s.ExportConnectionsEncrypted("", includePasswords)
}

func (s *ConnectionService) ExportConnectionsEncrypted(passphrase string, includePasswords bool) (string, error) {
	connections, err := s.repo.GetAll()
	if err != nil {
		return "", err
	}

	if includePasswords {
		for i := range connections {
			if pwd, err := s.keyring.GetPassword(connections[i].ID); err == nil {
				connections[i].Password = pwd
			}
			if sshSecret, err := s.keyring.GetSSHPassphrase(connections[i].ID); err == nil {
				if connections[i].SSH.AuthType == domain.SSHAuthPassword {
					connections[i].SSH.Password = sshSecret
				} else {
					connections[i].SSH.Passphrase = sshSecret
				}
			}
		}
	} else {
		for i := range connections {
			connections[i].Password = ""
			connections[i].SSH.Password = ""
			connections[i].SSH.Passphrase = ""
		}
	}

	exportData := struct {
		App         string                    `json:"app"`
		Version     string                    `json:"version"`
		ExportedAt  time.Time                 `json:"exportedAt"`
		Connections []domain.ConnectionConfig `json:"connections"`
	}{
		App:         "GoDBPlus",
		Version:     "2.0.0",
		ExportedAt:  time.Now(),
		Connections: connections,
	}

	bytes, err := json.MarshalIndent(exportData, "", "  ")
	if err != nil {
		return "", fmt.Errorf("failed to marshal connections: %w", err)
	}

	if passphrase != "" {
		encrypted, err := crypto.EncryptBackup(bytes, passphrase)
		if err != nil {
			return "", fmt.Errorf("failed to encrypt connections backup: %w", err)
		}
		return string(encrypted), nil
	}

	return string(bytes), nil
}

func (s *ConnectionService) ImportConnections(jsonData string, passphrase string) (int, error) {
	dataBytes := []byte(jsonData)
	if crypto.IsEncryptedBackup(dataBytes) {
		if passphrase == "" {
			return 0, fmt.Errorf("backup file is encrypted; please provide passphrase to decrypt")
		}
		decrypted, err := crypto.DecryptBackup(dataBytes, passphrase)
		if err != nil {
			return 0, err
		}
		dataBytes = decrypted
	}

	var payload struct {
		App         string                    `json:"app"`
		Connections []domain.ConnectionConfig `json:"connections"`
	}

	// Try unmarshaling wrapped structure first
	if err := json.Unmarshal(dataBytes, &payload); err != nil || len(payload.Connections) == 0 {
		// Fallback: try raw array of ConnectionConfig
		var rawList []domain.ConnectionConfig
		if err2 := json.Unmarshal(dataBytes, &rawList); err2 != nil {
			return 0, fmt.Errorf("invalid backup format: %w", err)
		}
		payload.Connections = rawList
	}

	importedCount := 0
	for _, conn := range payload.Connections {
		if conn.Name == "" || conn.Driver == "" || conn.Host == "" {
			continue
		}
		conn.ID = uuid.New().String()
		if _, err := s.SaveConnection(conn); err == nil {
			importedCount++
		}
	}

	return importedCount, nil
}

