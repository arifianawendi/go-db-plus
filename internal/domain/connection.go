package domain

import (
	"time"
)

type DriverType string

const (
	DriverMySQL    DriverType = "mysql"
	DriverPostgres DriverType = "postgres"
)

type SSLMode string

const (
	SSLDisable    SSLMode = "disable"
	SSLRequire    SSLMode = "require"
	SSLVerifyCA   SSLMode = "verify-ca"
	SSLVerifyFull SSLMode = "verify-full"
)

type SSHAuthType string

const (
	SSHAuthPassword SSHAuthType = "password"
	SSHAuthKey      SSHAuthType = "key"
)

type SSHTunnelConfig struct {
	Enabled    bool        `json:"enabled"`
	Host       string      `json:"host"`
	Port       int         `json:"port"`
	User       string      `json:"user"`
	AuthType   SSHAuthType `json:"authType"`
	KeyPath    string      `json:"keyPath,omitempty"`
	Passphrase string      `json:"passphrase,omitempty"` // Memory only
	Password   string      `json:"password,omitempty"`   // Memory only
}

type ConnectionConfig struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Driver      DriverType      `json:"driver"`
	Host        string          `json:"host"`
	Port        int             `json:"port"`
	User        string          `json:"user"`
	Password    string          `json:"password,omitempty"` // Retrieved from OS Keyring, omitted in DB json
	Database    string          `json:"database"`
	Schema      string          `json:"schema,omitempty"` // For Postgres (default "public")
	SSLMode     SSLMode         `json:"sslMode"`
	ColorTag    string          `json:"colorTag"`    // e.g. "red", "green", "blue", "yellow", "purple", "gray"
	Environment string          `json:"environment"` // e.g. "production", "staging", "development", "local"
	Group       string          `json:"group,omitempty"`       // e.g. "Work", "Personal", "Production"
	SocketPath  string          `json:"socketPath,omitempty"`
	SSH         SSHTunnelConfig `json:"ssh"`
	CreatedAt   time.Time       `json:"createdAt"`
	UpdatedAt   time.Time       `json:"updatedAt"`
}

type TestConnectionResult struct {
	Success       bool   `json:"success"`
	LatencyMs     int64  `json:"latencyMs"`
	ServerVersion string `json:"serverVersion,omitempty"`
	Message       string `json:"message,omitempty"`
}

type SessionInfo struct {
	SessionID      string     `json:"sessionId"`
	ConnectionID   string     `json:"connectionId"`
	ConnectionName string     `json:"connectionName"`
	Driver         DriverType `json:"driver"`
	Database       string     `json:"database"`
	Schema         string     `json:"schema,omitempty"`
	ConnectedAt    time.Time  `json:"connectedAt"`
}

type ImportConnectionsResult struct {
	Count    int    `json:"count"`
	FilePath string `json:"filePath"`
}

type ImportFileInfo struct {
	FilePath    string `json:"filePath"`
	FileName    string `json:"fileName"`
	IsEncrypted bool   `json:"isEncrypted"`
	Size        int64  `json:"size"`
}

