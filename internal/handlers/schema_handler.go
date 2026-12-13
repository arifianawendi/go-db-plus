package handlers

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"io"
	"os"

	"godbplus/internal/domain"
	"godbplus/internal/services"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type SchemaHandler struct {
	ctx       context.Context
	schemaSvc *services.SchemaService
}

func NewSchemaHandler(schemaSvc *services.SchemaService) *SchemaHandler {
	return &SchemaHandler{
		schemaSvc: schemaSvc,
	}
}

func (h *SchemaHandler) Startup(ctx context.Context) {
	h.ctx = ctx
}

func (h *SchemaHandler) GetDatabases(sessionID string) ([]string, error) {
	return h.schemaSvc.GetDatabases(h.ctx, sessionID)
}

func (h *SchemaHandler) GetSchemas(sessionID, dbName string) ([]string, error) {
	return h.schemaSvc.GetSchemas(h.ctx, sessionID, dbName)
}

func (h *SchemaHandler) GetTables(sessionID, schema string) ([]domain.TableInfo, error) {
	return h.schemaSvc.GetTables(h.ctx, sessionID, schema)
}

func (h *SchemaHandler) GetTableStructure(sessionID, schema, table string) (*domain.TableStructure, error) {
	return h.schemaSvc.GetTableStructure(h.ctx, sessionID, schema, table)
}

func (h *SchemaHandler) GetSchemaCompletion(sessionID, schema string) (map[string][]string, error) {
	return h.schemaSvc.GetSchemaCompletion(h.ctx, sessionID, schema)
}

func (h *SchemaHandler) progressCtx() context.Context {
	return domain.WithProgress(h.ctx, func(msg string) {
		runtime.EventsEmit(h.ctx, "db:progress", msg)
	})
}

func (h *SchemaHandler) DumpDatabase(sessionID, version string, includeStructure, includeData, noOwner, clean, compress bool) (string, error) {
	return h.schemaSvc.DumpDatabase(h.progressCtx(), sessionID, version, includeStructure, includeData, noOwner, clean, compress)
}

func (h *SchemaHandler) DumpDatabaseCustom(sessionID string, format, version string, clean, noOwner bool) (string, error) {
	return h.schemaSvc.DumpDatabaseCustom(h.progressCtx(), sessionID, format, version, clean, noOwner)
}

func (h *SchemaHandler) DumpDatabaseToPath(sessionID, version, targetPath, format string, includeStructure, includeData, noOwner, clean, compress bool) error {
	return h.schemaSvc.DumpDatabaseToPath(h.progressCtx(), sessionID, version, targetPath, format, includeStructure, includeData, noOwner, clean, compress)
}

func (h *SchemaHandler) PickSaveDumpFile(defaultFilename string) (string, error) {
	filePath, err := runtime.SaveFileDialog(h.ctx, runtime.SaveDialogOptions{
		DefaultFilename: defaultFilename,
		Title:           "Save Database Backup",
		Filters: []runtime.FileFilter{
			{DisplayName: "All Supported (*.sql, *.dump, *.gz)", Pattern: "*.sql;*.dump;*.gz"},
			{DisplayName: "SQL Files (*.sql)", Pattern: "*.sql"},
			{DisplayName: "GZ Compressed (*.gz, *.sql.gz)", Pattern: "*.gz"},
			{DisplayName: "PostgreSQL Dump (*.dump)", Pattern: "*.dump"},
		},
	})
	if err != nil || filePath == "" {
		return "", err
	}
	return filePath, nil
}

func (h *SchemaHandler) RestoreDatabaseCustom(sessionID string, version, base64Content string, clean, noOwner bool) (string, error) {
	return h.schemaSvc.RestoreDatabaseCustom(h.progressCtx(), sessionID, version, base64Content, clean, noOwner)
}

func (h *SchemaHandler) RestoreDatabase(sessionID, version string, sqlContent string) error {
	return h.schemaSvc.RestoreDatabase(h.progressCtx(), sessionID, version, sqlContent)
}

func (h *SchemaHandler) PickRestoreFile() (string, error) {
	filePath, err := runtime.OpenFileDialog(h.ctx, runtime.OpenDialogOptions{
		Title: "Select Database Backup File",
		Filters: []runtime.FileFilter{
			{DisplayName: "All Supported (*.sql, *.dump, *.gz)", Pattern: "*.sql;*.dump;*.gz"},
			{DisplayName: "SQL Files (*.sql)", Pattern: "*.sql"},
			{DisplayName: "GZ Compressed (*.gz, *.sql.gz)", Pattern: "*.gz"},
			{DisplayName: "PostgreSQL Dump (*.dump)", Pattern: "*.dump"},
		},
	})
	if err != nil || filePath == "" {
		return "", err
	}
	return filePath, nil
}

func (h *SchemaHandler) RestoreDatabaseFromFile(sessionID, version, filePath string) error {
	return h.schemaSvc.RestoreDatabaseFromFile(h.progressCtx(), sessionID, version, filePath)
}




func (h *SchemaHandler) SaveFile(defaultFilename, base64Content string) (string, error) {
	filePath, err := runtime.SaveFileDialog(h.ctx, runtime.SaveDialogOptions{
		DefaultFilename: defaultFilename,
		Title:           "Save File",
	})
	if err != nil || filePath == "" {
		return "", err
	}

	data, err := base64.StdEncoding.DecodeString(base64Content)
	if err != nil {
		return "", err
	}

	if err := os.WriteFile(filePath, data, 0644); err != nil {
		return "", err
	}
	return filePath, nil
}

func (h *SchemaHandler) DecompressGzip(base64Gzip string) (string, error) {
	data, err := base64.StdEncoding.DecodeString(base64Gzip)
	if err != nil {
		return "", err
	}
	gr, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	defer gr.Close()

	out, err := io.ReadAll(gr)
	if err != nil {
		return "", err
	}
	return string(out), nil
}
