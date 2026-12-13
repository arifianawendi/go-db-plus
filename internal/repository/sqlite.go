package repository

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

func InitDB(dbPath string) (*sql.DB, error) {
	if dbPath == "" {
		homeDir, err := os.UserHomeDir()
		if err != nil {
			return nil, fmt.Errorf("failed to get user home dir: %w", err)
		}
		appDir := filepath.Join(homeDir, ".godbplus")
		if err := os.MkdirAll(appDir, 0755); err != nil {
			return nil, fmt.Errorf("failed to create app data dir: %w", err)
		}
		dbPath = filepath.Join(appDir, "godbplus.db")
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("failed to open sqlite database: %w", err)
	}

	createTableQuery := `
	CREATE TABLE IF NOT EXISTS connections (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		driver TEXT NOT NULL,
		host TEXT NOT NULL,
		port INTEGER NOT NULL,
		user TEXT NOT NULL,
		database TEXT NOT NULL,
		schema TEXT,
		ssl_mode TEXT NOT NULL,
		color_tag TEXT,
		environment TEXT,
		socket_path TEXT,
		ssh_config TEXT,
		group_name TEXT DEFAULT '',
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	`

	if _, err := db.Exec(createTableQuery); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("failed to migrate sqlite schema: %w", err)
	}

	// Migrate existing database to add group_name if not already present
	_, _ = db.Exec("ALTER TABLE connections ADD COLUMN group_name TEXT DEFAULT '';")

	createSavedQueriesTable := `
	CREATE TABLE IF NOT EXISTS saved_queries (
		id TEXT PRIMARY KEY,
		title TEXT NOT NULL,
		query_text TEXT NOT NULL,
		driver TEXT DEFAULT '',
		database_name TEXT DEFAULT '',
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	`
	if _, err := db.Exec(createSavedQueriesTable); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("failed to migrate saved_queries schema: %w", err)
	}

	return db, nil
}
