package drivers

import (
	"context"

	"godbplus/internal/domain"
	"godbplus/internal/pkg/sshtunnel"
)

// DatabaseDriver defines the contract for all supported database engines.
type DatabaseDriver interface {
	Connect(ctx context.Context, cfg domain.ConnectionConfig, tunnel *sshtunnel.SSHTunnel) error
	Ping(ctx context.Context) (int64, error)
	Close() error
	GetServerVersion(ctx context.Context) (string, error)

	// Schema & Metadata Explorer
	GetDatabases(ctx context.Context) ([]string, error)
	GetSchemas(ctx context.Context, dbName string) ([]string, error)
	SelectDatabase(ctx context.Context, dbName string) error
	GetTables(ctx context.Context, schema string) ([]domain.TableInfo, error)
	GetTableStructure(ctx context.Context, schema, table string) (*domain.TableStructure, error)
	GetSchemaCompletion(ctx context.Context, schema string) (map[string][]string, error)

	// Data & Query Execution
	GetTableData(ctx context.Context, req domain.DataRequest) (*domain.DataResponse, error)
	ExecuteQuery(ctx context.Context, query string) ([]domain.QueryResult, error)
	DumpDatabase(ctx context.Context, version string, includeStructure, includeData, noOwner, clean, compress bool) (string, error)
	DumpDatabaseCustom(ctx context.Context, format, version string, clean, noOwner bool) (string, error)
	DumpDatabaseToPath(ctx context.Context, version, targetPath, format string, includeStructure, includeData, noOwner, clean, compress bool) error
	RestoreDatabaseCustom(ctx context.Context, version, base64Content string, clean, noOwner bool) (string, error)
	RestoreDatabase(ctx context.Context, version, sqlContent string) error
	RestoreDatabaseFromFile(ctx context.Context, version, filePath string) error

	// Mutations (Staged Changes)
	PreviewSQL(ctx context.Context, mutations []domain.RowMutation) ([]string, error)
	ApplyMutations(ctx context.Context, mutations []domain.RowMutation) error
}
