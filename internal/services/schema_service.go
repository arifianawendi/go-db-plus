package services

import (
	"context"
	"fmt"

	"godbplus/internal/domain"
)

type SchemaService struct {
	connSvc *ConnectionService
}

func NewSchemaService(connSvc *ConnectionService) *SchemaService {
	return &SchemaService{connSvc: connSvc}
}

func (s *SchemaService) GetDatabases(ctx context.Context, sessionID string) ([]string, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	return driver.GetDatabases(ctx)
}

func (s *SchemaService) GetSchemas(ctx context.Context, sessionID, dbName string) ([]string, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	return driver.GetSchemas(ctx, dbName)
}

func (s *SchemaService) GetTables(ctx context.Context, sessionID, schema string) ([]domain.TableInfo, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	return driver.GetTables(ctx, schema)
}

func (s *SchemaService) GetTableStructure(ctx context.Context, sessionID, schema, table string) (*domain.TableStructure, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	if table == "" {
		return nil, fmt.Errorf("table name is required")
	}
	return driver.GetTableStructure(ctx, schema, table)
}

func (s *SchemaService) GetSchemaCompletion(ctx context.Context, sessionID, schema string) (map[string][]string, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	return driver.GetSchemaCompletion(ctx, schema)
}

func (s *SchemaService) DumpDatabase(ctx context.Context, sessionID, version string, includeStructure, includeData, noOwner, clean, compress bool) (string, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return "", err
	}
	return driver.DumpDatabase(ctx, version, includeStructure, includeData, noOwner, clean, compress)
}

func (s *SchemaService) DumpDatabaseCustom(ctx context.Context, sessionID, format, version string, clean, noOwner bool) (string, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return "", err
	}
	return driver.DumpDatabaseCustom(ctx, format, version, clean, noOwner)
}

func (s *SchemaService) DumpDatabaseToPath(ctx context.Context, sessionID, version, targetPath, format string, includeStructure, includeData, noOwner, clean, compress bool) error {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return err
	}
	return driver.DumpDatabaseToPath(ctx, version, targetPath, format, includeStructure, includeData, noOwner, clean, compress)
}

func (s *SchemaService) RestoreDatabaseCustom(ctx context.Context, sessionID, version, base64Content string, clean, noOwner bool) (string, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return "", err
	}
	return driver.RestoreDatabaseCustom(ctx, version, base64Content, clean, noOwner)
}

func (s *SchemaService) RestoreDatabase(ctx context.Context, sessionID, version string, sqlContent string) error {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return err
	}
	return driver.RestoreDatabase(ctx, version, sqlContent)
}

func (s *SchemaService) RestoreDatabaseFromFile(ctx context.Context, sessionID, version, filePath string) error {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return err
	}
	return driver.RestoreDatabaseFromFile(ctx, version, filePath)
}



