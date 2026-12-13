package repository

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	"godbplus/internal/domain"
)

type ConnectionRepository struct {
	db *sql.DB
}

func NewConnectionRepository(db *sql.DB) *ConnectionRepository {
	return &ConnectionRepository{db: db}
}

func (r *ConnectionRepository) Save(cfg domain.ConnectionConfig) error {
	if cfg.CreatedAt.IsZero() {
		cfg.CreatedAt = time.Now()
	}
	cfg.UpdatedAt = time.Now()

	// SSH config to JSON, ensuring password and passphrase are not saved in SQLite
	sshSafe := cfg.SSH
	sshSafe.Password = ""
	sshSafe.Passphrase = ""
	sshBytes, err := json.Marshal(sshSafe)
	if err != nil {
		return fmt.Errorf("failed to marshal ssh config: %w", err)
	}

	query := `
	INSERT INTO connections (
		id, name, driver, host, port, user, database, schema, 
		ssl_mode, color_tag, environment, socket_path, ssh_config, 
		group_name, created_at, updated_at
	) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	ON CONFLICT(id) DO UPDATE SET
		name = excluded.name,
		driver = excluded.driver,
		host = excluded.host,
		port = excluded.port,
		user = excluded.user,
		database = excluded.database,
		schema = excluded.schema,
		ssl_mode = excluded.ssl_mode,
		color_tag = excluded.color_tag,
		environment = excluded.environment,
		socket_path = excluded.socket_path,
		ssh_config = excluded.ssh_config,
		group_name = excluded.group_name,
		updated_at = excluded.updated_at;
	`

	_, err = r.db.Exec(query,
		cfg.ID,
		cfg.Name,
		string(cfg.Driver),
		cfg.Host,
		cfg.Port,
		cfg.User,
		cfg.Database,
		cfg.Schema,
		string(cfg.SSLMode),
		cfg.ColorTag,
		cfg.Environment,
		cfg.SocketPath,
		string(sshBytes),
		cfg.Group,
		cfg.CreatedAt,
		cfg.UpdatedAt,
	)
	if err != nil {
		return fmt.Errorf("failed to save connection config: %w", err)
	}

	return nil
}

func (r *ConnectionRepository) GetAll() ([]domain.ConnectionConfig, error) {
	query := `
	SELECT 
		id, name, driver, host, port, user, database, schema, 
		ssl_mode, color_tag, environment, socket_path, ssh_config, 
		group_name, created_at, updated_at
	FROM connections
	ORDER BY updated_at DESC;
	`

	rows, err := r.db.Query(query)
	if err != nil {
		return nil, fmt.Errorf("failed to query connections: %w", err)
	}
	defer rows.Close()

	var connections []domain.ConnectionConfig
	for rows.Next() {
		var (
			cfg                                domain.ConnectionConfig
			driverStr, sslStr, sshJSON         string
			schema, color, env, socketPath, grp sql.NullString
		)

		err := rows.Scan(
			&cfg.ID,
			&cfg.Name,
			&driverStr,
			&cfg.Host,
			&cfg.Port,
			&cfg.User,
			&cfg.Database,
			&schema,
			&sslStr,
			&color,
			&env,
			&socketPath,
			&sshJSON,
			&grp,
			&cfg.CreatedAt,
			&cfg.UpdatedAt,
		)
		if err != nil {
			return nil, err
		}

		cfg.Driver = domain.DriverType(driverStr)
		cfg.SSLMode = domain.SSLMode(sslStr)
		if schema.Valid {
			cfg.Schema = schema.String
		}
		if color.Valid {
			cfg.ColorTag = color.String
		}
		if env.Valid {
			cfg.Environment = env.String
		}
		if socketPath.Valid {
			cfg.SocketPath = socketPath.String
		}
		if grp.Valid {
			cfg.Group = grp.String
		}

		if sshJSON != "" {
			_ = json.Unmarshal([]byte(sshJSON), &cfg.SSH)
		}

		connections = append(connections, cfg)
	}

	return connections, rows.Err()
}

func (r *ConnectionRepository) GetByID(id string) (*domain.ConnectionConfig, error) {
	query := `
	SELECT 
		id, name, driver, host, port, user, database, schema, 
		ssl_mode, color_tag, environment, socket_path, ssh_config, 
		group_name, created_at, updated_at
	FROM connections
	WHERE id = ? LIMIT 1;
	`

	row := r.db.QueryRow(query, id)

	var (
		cfg                                domain.ConnectionConfig
		driverStr, sslStr, sshJSON         string
		schema, color, env, socketPath, grp sql.NullString
	)

	err := row.Scan(
		&cfg.ID,
		&cfg.Name,
		&driverStr,
		&cfg.Host,
		&cfg.Port,
		&cfg.User,
		&cfg.Database,
		&schema,
		&sslStr,
		&color,
		&env,
		&socketPath,
		&sshJSON,
		&grp,
		&cfg.CreatedAt,
		&cfg.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, domain.ErrConnectionNotFound
	}
	if err != nil {
		return nil, err
	}

	cfg.Driver = domain.DriverType(driverStr)
	cfg.SSLMode = domain.SSLMode(sslStr)
	if schema.Valid {
		cfg.Schema = schema.String
	}
	if color.Valid {
		cfg.ColorTag = color.String
	}
	if env.Valid {
		cfg.Environment = env.String
	}
	if socketPath.Valid {
		cfg.SocketPath = socketPath.String
	}
	if grp.Valid {
		cfg.Group = grp.String
	}

	if sshJSON != "" {
		_ = json.Unmarshal([]byte(sshJSON), &cfg.SSH)
	}

	return &cfg, nil
}

func (r *ConnectionRepository) Delete(id string) error {
	_, err := r.db.Exec("DELETE FROM connections WHERE id = ?", id)
	return err
}
