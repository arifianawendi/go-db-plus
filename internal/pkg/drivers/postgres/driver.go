package postgres

import (
	"bufio"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"godbplus/internal/domain"
	"godbplus/internal/pkg/drivers"
	"godbplus/internal/pkg/sqlutil"
	"godbplus/internal/pkg/sshtunnel"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type PostgresDriver struct {
	pool   *pgxpool.Pool
	cfg    domain.ConnectionConfig
	mu     sync.RWMutex
	tunnel *sshtunnel.SSHTunnel
}

func NewDriver() drivers.DatabaseDriver {
	return &PostgresDriver{}
}

func (d *PostgresDriver) Connect(ctx context.Context, cfg domain.ConnectionConfig, tunnel *sshtunnel.SSHTunnel) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	d.cfg = cfg
	d.tunnel = tunnel

	sslMode := "disable"
	switch cfg.SSLMode {
	case domain.SSLRequire:
		sslMode = "require"
	case domain.SSLVerifyCA:
		sslMode = "verify-ca"
	case domain.SSLVerifyFull:
		sslMode = "verify-full"
	case domain.SSLDisable:
		sslMode = "disable"
	}

	port := cfg.Port
	if port <= 0 {
		port = 5432
	}

	host := cfg.Host
	if tunnel != nil && (host == "" || host == "localhost") {
		host = "127.0.0.1"
	} else if host == "" {
		host = "127.0.0.1"
	}

	dsn := buildPostgresURL(cfg.User, cfg.Password, host, port, cfg.Database, sslMode)

	poolConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return fmt.Errorf("failed to parse postgres config: %w", err)
	}

	if cfg.Schema != "" {
		poolConfig.ConnConfig.RuntimeParams["search_path"] = cfg.Schema
	}

	if tunnel != nil {
		poolConfig.ConnConfig.DialFunc = func(ctx context.Context, network, addr string) (net.Conn, error) {
			return tunnel.DialContext(ctx, network, addr)
		}
	}

	poolConfig.MaxConns = 10
	poolConfig.MinConns = 2
	poolConfig.MaxConnLifetime = 30 * time.Minute

	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return fmt.Errorf("failed to connect to postgres: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return fmt.Errorf("failed to ping postgres server: %w", err)
	}

	d.pool = pool
	return nil
}

func (d *PostgresDriver) Ping(ctx context.Context) (int64, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	if d.pool == nil {
		return 0, fmt.Errorf("postgres connection is closed")
	}

	start := time.Now()
	if err := d.pool.Ping(ctx); err != nil {
		return 0, err
	}
	return time.Since(start).Milliseconds(), nil
}

func (d *PostgresDriver) Close() error {
	d.mu.Lock()
	defer d.mu.Unlock()

	if d.pool != nil {
		d.pool.Close()
		d.pool = nil
	}
	return nil
}

func (d *PostgresDriver) GetServerVersion(ctx context.Context) (string, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	var version string
	err := d.pool.QueryRow(ctx, "SELECT version()").Scan(&version)
	if err != nil {
		return "", err
	}
	return version, nil
}

func (d *PostgresDriver) GetDatabases(ctx context.Context) ([]string, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	query := `SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname ASC`
	rows, err := d.pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var dbs []string
	for rows.Next() {
		var dbName string
		if err := rows.Scan(&dbName); err != nil {
			return nil, err
		}
		dbs = append(dbs, dbName)
	}
	return dbs, rows.Err()
}

func (d *PostgresDriver) SelectDatabase(ctx context.Context, dbName string) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	if dbName == "" || dbName == d.cfg.Database {
		return nil
	}

	oldCfg := d.cfg
	oldCfg.Database = dbName

	sslMode := "disable"
	switch oldCfg.SSLMode {
	case domain.SSLRequire:
		sslMode = "require"
	case domain.SSLVerifyCA:
		sslMode = "verify-ca"
	case domain.SSLVerifyFull:
		sslMode = "verify-full"
	}

	dsn := buildPostgresURL(oldCfg.User, oldCfg.Password, oldCfg.Host, oldCfg.Port, dbName, sslMode)

	poolConfig, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return fmt.Errorf("failed to parse postgres config: %w", err)
	}

	if oldCfg.Schema != "" {
		poolConfig.ConnConfig.RuntimeParams["search_path"] = oldCfg.Schema
	}

	if d.tunnel != nil {
		poolConfig.ConnConfig.DialFunc = func(ctx context.Context, network, addr string) (net.Conn, error) {
			return d.tunnel.DialContext(ctx, network, addr)
		}
	}

	newPool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return fmt.Errorf("failed to switch postgres database: %w", err)
	}

	if err := newPool.Ping(ctx); err != nil {
		newPool.Close()
		return fmt.Errorf("failed to ping switched database: %w", err)
	}

	if d.pool != nil {
		d.pool.Close()
	}
	d.pool = newPool
	d.cfg = oldCfg
	return nil
}

func (d *PostgresDriver) GetSchemas(ctx context.Context, dbName string) ([]string, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	query := `
		SELECT schema_name 
		FROM information_schema.schemata 
		WHERE schema_name NOT IN ('pg_catalog', 'information_schema') 
		  AND schema_name NOT LIKE 'pg_toast%' 
		  AND schema_name NOT LIKE 'pg_temp%'
		ORDER BY schema_name ASC`

	rows, err := d.pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var schemas []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		schemas = append(schemas, name)
	}
	return schemas, rows.Err()
}

func (d *PostgresDriver) GetTables(ctx context.Context, schema string) ([]domain.TableInfo, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	if schema == "" {
		schema = "public"
	}

	query := `
		SELECT 
			c.relname AS table_name,
			CASE c.relkind 
				WHEN 'r' THEN 'BASE TABLE' 
				WHEN 'v' THEN 'VIEW' 
				WHEN 'm' THEN 'MATERIALIZED VIEW' 
				ELSE 'OTHER' 
			END AS table_type,
			COALESCE(c.reltuples::bigint, 0) AS estimated_rows,
			COALESCE(d.description, '') AS comment
		FROM pg_class c
		JOIN pg_namespace n ON n.oid = c.relnamespace
		LEFT JOIN pg_description d ON d.objoid = c.oid AND d.objsubid = 0
		WHERE n.nspname = $1 AND c.relkind IN ('r', 'v', 'm')
		ORDER BY c.relname ASC`

	rows, err := d.pool.Query(ctx, query, schema)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tables []domain.TableInfo
	for rows.Next() {
		var t domain.TableInfo
		t.Schema = schema
		if err := rows.Scan(&t.Name, &t.Type, &t.RowCount, &t.Comment); err != nil {
			return nil, err
		}
		tables = append(tables, t)
	}
	return tables, rows.Err()
}

func (d *PostgresDriver) GetTableStructure(ctx context.Context, schema, table string) (*domain.TableStructure, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	if schema == "" {
		schema = "public"
	}

	structure := &domain.TableStructure{
		Table: domain.TableInfo{
			Name:   table,
			Schema: schema,
		},
		Columns:     []domain.ColumnInfo{},
		Indexes:     []domain.IndexInfo{},
		ForeignKeys: []domain.ForeignKeyInfo{},
	}

	colQuery := `
		SELECT 
			c.column_name,
			c.data_type,
			c.udt_name,
			c.is_nullable,
			COALESCE(c.column_default, ''),
			c.character_maximum_length,
			c.numeric_precision,
			c.numeric_scale,
			COALESCE(d.description, ''),
			COALESCE((
				SELECT 'PRI' 
				FROM information_schema.table_constraints tc
				JOIN information_schema.key_column_usage kcu 
					ON tc.constraint_name = kcu.constraint_name 
					AND tc.table_schema = kcu.table_schema
				WHERE tc.constraint_type = 'PRIMARY KEY' 
				  AND tc.table_schema = c.table_schema 
				  AND tc.table_name = c.table_name 
				  AND kcu.column_name = c.column_name
				LIMIT 1
			), '') AS key_type
		FROM information_schema.columns c
		JOIN pg_class cl ON cl.relname = c.table_name
		JOIN pg_namespace ns ON ns.oid = cl.relnamespace AND ns.nspname = c.table_schema
		LEFT JOIN pg_description d ON d.objoid = cl.oid AND d.objsubid = c.ordinal_position
		WHERE c.table_schema = $1 AND c.table_name = $2
		ORDER BY c.ordinal_position ASC`

	colRows, err := d.pool.Query(ctx, colQuery, schema, table)
	if err != nil {
		return nil, fmt.Errorf("failed to query postgres columns: %w", err)
	}
	defer colRows.Close()

	for colRows.Next() {
		var (
			colName, dataType, udtName, isNullable, colDefault, comment, keyType string
			charMax                                                              *int64
			numPrec, numScale                                                    *int
		)

		err := colRows.Scan(
			&colName, &dataType, &udtName, &isNullable, &colDefault,
			&charMax, &numPrec, &numScale, &comment, &keyType,
		)
		if err != nil {
			return nil, err
		}

		info := domain.ColumnInfo{
			Name:             colName,
			DataType:         dataType,
			FormattedType:    udtName,
			IsNullable:       strings.ToUpper(isNullable) == "YES",
			IsPrimaryKey:     keyType == "PRI",
			CharMaxLength:    charMax,
			NumericPrecision: numPrec,
			NumericScale:     numScale,
			Comment:          comment,
		}
		if colDefault != "" {
			info.DefaultValue = &colDefault
			if strings.Contains(strings.ToLower(colDefault), "nextval(") {
				info.Extra = "auto_increment"
			}
		}

		structure.Columns = append(structure.Columns, info)
	}

	// Fetch Indexes
	idxQuery := `
		SELECT 
			i.relname AS index_name,
			ix.indisunique AS is_unique,
			ix.indisprimary AS is_primary,
			am.amname AS index_type,
			ARRAY_TO_STRING(ARRAY_AGG(a.attname ORDER BY array_position(ix.indkey, a.attnum)), ',') AS columns
		FROM pg_index ix
		JOIN pg_class t ON t.oid = ix.indrelid
		JOIN pg_class i ON i.oid = ix.indexrelid
		JOIN pg_namespace n ON n.oid = t.relnamespace
		JOIN pg_am am ON am.oid = i.relam
		JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
		WHERE n.nspname = $1 AND t.relname = $2
		GROUP BY i.relname, ix.indisunique, ix.indisprimary, am.amname`

	idxRows, err := d.pool.Query(ctx, idxQuery, schema, table)
	if err == nil {
		defer idxRows.Close()
		for idxRows.Next() {
			var idx domain.IndexInfo
			var colsStr string
			if err := idxRows.Scan(&idx.Name, &idx.IsUnique, &idx.IsPrimary, &idx.IndexType, &colsStr); err == nil {
				idx.Columns = strings.Split(colsStr, ",")
				structure.Indexes = append(structure.Indexes, idx)
			}
		}
	}

	// Fetch Foreign Keys
	fkQuery := `
		SELECT
			tc.constraint_name,
			kcu.column_name,
			ccu.table_name AS foreign_table_name,
			ccu.column_name AS foreign_column_name,
			rc.update_rule,
			rc.delete_rule
		FROM information_schema.table_constraints AS tc
		JOIN information_schema.key_column_usage AS kcu
			ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
		JOIN information_schema.constraint_column_usage AS ccu
			ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
		JOIN information_schema.referential_constraints AS rc
			ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
		WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = $1 AND tc.table_name = $2`

	fkRows, err := d.pool.Query(ctx, fkQuery, schema, table)
	if err == nil {
		defer fkRows.Close()
		for fkRows.Next() {
			var fk domain.ForeignKeyInfo
			if err := fkRows.Scan(&fk.Name, &fk.ColumnName, &fk.ForeignTable, &fk.ForeignColumn, &fk.OnUpdate, &fk.OnDelete); err == nil {
				structure.ForeignKeys = append(structure.ForeignKeys, fk)
			}
		}
	}

	return structure, nil
}

func (d *PostgresDriver) getPool() (*pgxpool.Pool, error) {
	d.mu.RLock()
	pool := d.pool
	d.mu.RUnlock()
	if pool == nil {
		return nil, fmt.Errorf("postgres connection pool is closed")
	}
	return pool, nil
}

func shellQuotePG(arg string) string {
	return "'" + strings.ReplaceAll(arg, "'", "'\\''") + "'"
}

func formatPGWhereClauses(keys []string, vals map[string]interface{}, startIdx int, args *[]interface{}) []string {
	clauses := make([]string, 0, len(keys))
	idx := startIdx
	for _, k := range keys {
		v := vals[k]
		if v == nil {
			clauses = append(clauses, fmt.Sprintf("\"%s\" IS NULL", escapeIdentifierPG(k)))
		} else {
			clauses = append(clauses, fmt.Sprintf("\"%s\" = $%d", escapeIdentifierPG(k), idx))
			*args = append(*args, v)
			idx++
		}
	}
	return clauses
}

func (d *PostgresDriver) GetTableData(ctx context.Context, req domain.DataRequest) (*domain.DataResponse, error) {
	pool, err := d.getPool()
	if err != nil {
		return nil, err
	}

	start := time.Now()
	schema := req.Schema
	if schema == "" {
		schema = "public"
	}

	var whereClauses []string
	var args []interface{}
	argIdx := 1

	for _, f := range req.Filters {
		col := fmt.Sprintf("\"%s\"", escapeIdentifierPG(f.Column))
		op := strings.ToUpper(strings.TrimSpace(f.Operator))
		switch op {
		case "IS NULL":
			whereClauses = append(whereClauses, fmt.Sprintf("%s IS NULL", col))
		case "IS NOT NULL":
			whereClauses = append(whereClauses, fmt.Sprintf("%s IS NOT NULL", col))
		case "LIKE":
			whereClauses = append(whereClauses, fmt.Sprintf("%s LIKE $%d", col, argIdx))
			args = append(args, f.Value)
			argIdx++
		case "ILIKE":
			whereClauses = append(whereClauses, fmt.Sprintf("%s ILIKE $%d", col, argIdx))
			args = append(args, f.Value)
			argIdx++
		case "=", "!=", ">", "<", ">=", "<=":
			whereClauses = append(whereClauses, fmt.Sprintf("%s %s $%d", col, op, argIdx))
			args = append(args, f.Value)
			argIdx++
		default:
			whereClauses = append(whereClauses, fmt.Sprintf("%s = $%d", col, argIdx))
			args = append(args, f.Value)
			argIdx++
		}
	}

	whereSQL := ""
	if len(whereClauses) > 0 {
		whereSQL = " WHERE " + strings.Join(whereClauses, " AND ")
	}

	// Count total rows
	var totalRows int64
	countSQL := fmt.Sprintf("SELECT COUNT(*) FROM \"%s\".\"%s\"%s", escapeIdentifierPG(schema), escapeIdentifierPG(req.Table), whereSQL)
	if countErr := pool.QueryRow(ctx, countSQL, args...).Scan(&totalRows); countErr != nil {
		return nil, fmt.Errorf("failed to count postgres rows: %w", countErr)
	}

	// Order by
	var orderClauses []string
	for _, s := range req.Sorts {
		dir := "ASC"
		if strings.ToUpper(string(s.Direction)) == "DESC" {
			dir = "DESC"
		}
		orderClauses = append(orderClauses, fmt.Sprintf("\"%s\" %s", escapeIdentifierPG(s.Column), dir))
	}
	orderSQL := ""
	if len(orderClauses) > 0 {
		orderSQL = " ORDER BY " + strings.Join(orderClauses, ", ")
	}

	limit := req.PageSize
	if limit <= 0 {
		limit = 100
	}
	offset := (req.Page - 1) * limit
	if offset < 0 {
		offset = 0
	}

	selectSQL := fmt.Sprintf("SELECT * FROM \"%s\".\"%s\"%s%s LIMIT $%d OFFSET $%d",
		escapeIdentifierPG(schema), escapeIdentifierPG(req.Table), whereSQL, orderSQL, argIdx, argIdx+1)
	args = append(args, limit, offset)

	rows, err := pool.Query(ctx, selectSQL, args...)
	if err != nil {
		return nil, fmt.Errorf("postgres query failed: %w", err)
	}
	defer rows.Close()

	fieldDescriptions := rows.FieldDescriptions()
	columnMetas := make([]domain.ColumnMetadata, len(fieldDescriptions))
	colNames := make([]string, len(fieldDescriptions))
	colTypes := make([]string, len(fieldDescriptions))
	typeMap := pgtype.NewMap()

	for i, fd := range fieldDescriptions {
		colNames[i] = string(fd.Name)
		typeName := ""
		if dt, ok := typeMap.TypeForOID(fd.DataTypeOID); ok {
			typeName = dt.Name
		}
		colTypes[i] = typeName
		columnMetas[i] = domain.ColumnMetadata{
			Name:         string(fd.Name),
			DatabaseType: typeName,
		}
	}

	var resultRows []map[string]interface{}
	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			return nil, err
		}
		rowMap := make(map[string]interface{})
		for i, col := range colNames {
			rowMap[col] = formatPGValue(values[i], colTypes[i])
		}
		resultRows = append(resultRows, rowMap)
	}

	return &domain.DataResponse{
		Columns:         columnMetas,
		Rows:            resultRows,
		TotalRows:       totalRows,
		Page:            req.Page,
		PageSize:        limit,
		ExecutionTimeMs: time.Since(start).Milliseconds(),
	}, rows.Err()
}

func (d *PostgresDriver) ExecuteQuery(ctx context.Context, query string) ([]domain.QueryResult, error) {
	pool, err := d.getPool()
	if err != nil {
		return nil, err
	}

	query = strings.TrimSpace(query)
	if query == "" {
		return nil, domain.ErrEmptyQuery
	}

	splitter := sqlutil.NewStatementSplitter(strings.NewReader(query))
	splitter.SetPostgresMode(true)
	typeMap := pgtype.NewMap()

	var results []domain.QueryResult
	stmtIdx := 0

	for {
		stmt, splitErr := splitter.NextStatement()
		if splitErr != nil {
			if splitErr == io.EOF {
				break
			}
			results = append(results, domain.QueryResult{
				StatementIndex: stmtIdx,
				Error:          splitErr.Error(),
			})
			break
		}

		trimmed := strings.TrimSpace(stmt)
		if trimmed == "" {
			continue
		}

		stmtStart := time.Now()
		rows, qErr := pool.Query(ctx, trimmed)
		if qErr != nil {
			results = append(results, domain.QueryResult{
				StatementIndex:  stmtIdx,
				Error:           qErr.Error(),
				ExecutionTimeMs: time.Since(stmtStart).Milliseconds(),
			})
			break
		}

		fds := rows.FieldDescriptions()
		rawColNames := make([]string, len(fds))
		for i, fd := range fds {
			rawColNames[i] = string(fd.Name)
		}
		colNames := sqlutil.DeduplicateColumnNames(rawColNames)
		colMetas := make([]domain.ColumnMetadata, len(fds))
		colTypes := make([]string, len(fds))

		for i, fd := range fds {
			typeName := ""
			if dt, ok := typeMap.TypeForOID(fd.DataTypeOID); ok {
				typeName = dt.Name
			}
			colTypes[i] = typeName
			colMetas[i] = domain.ColumnMetadata{
				Name:         colNames[i],
				DatabaseType: typeName,
			}
		}

		var resultRows []map[string]interface{}
		var rowErr error
		for rows.Next() {
			values, valErr := rows.Values()
			if valErr != nil {
				rowErr = valErr
				break
			}
			rowMap := make(map[string]interface{})
			for i, col := range colNames {
				rowMap[col] = formatPGValue(values[i], colTypes[i])
			}
			resultRows = append(resultRows, rowMap)
		}
		if rowErr == nil {
			rowErr = rows.Err()
		}
		tag := rows.CommandTag()
		rows.Close()

		if rowErr != nil {
			results = append(results, domain.QueryResult{
				StatementIndex:  stmtIdx,
				Error:           rowErr.Error(),
				ExecutionTimeMs: time.Since(stmtStart).Milliseconds(),
			})
			break
		}

		results = append(results, domain.QueryResult{
			StatementIndex:  stmtIdx,
			Columns:         colMetas,
			Rows:            resultRows,
			RowsAffected:    tag.RowsAffected(),
			ExecutionTimeMs: time.Since(stmtStart).Milliseconds(),
		})
		stmtIdx++
	}

	return results, nil
}

func (d *PostgresDriver) PreviewSQL(ctx context.Context, mutations []domain.RowMutation) ([]string, error) {
	var statements []string
	for _, m := range mutations {
		schema := m.Schema
		if schema == "" {
			schema = "public"
		}
		tbl := fmt.Sprintf("\"%s\".\"%s\"", escapeIdentifierPG(schema), escapeIdentifierPG(m.Table))

		switch m.Type {
		case domain.MutationInsert:
			var sortedKeys []string
			for k := range m.Values {
				if k != "_tempKey" {
					sortedKeys = append(sortedKeys, k)
				}
			}
			sort.Strings(sortedKeys)

			if len(sortedKeys) == 0 {
				stmt := fmt.Sprintf("INSERT INTO %s DEFAULT VALUES;", tbl)
				statements = append(statements, stmt)
			} else {
				var cols, vals []string
				for _, k := range sortedKeys {
					cols = append(cols, fmt.Sprintf("\"%s\"", escapeIdentifierPG(k)))
					vals = append(vals, formatSQLValuePG(m.Values[k]))
				}
				stmt := fmt.Sprintf("INSERT INTO %s (%s) VALUES (%s);", tbl, strings.Join(cols, ", "), strings.Join(vals, ", "))
				statements = append(statements, stmt)
			}

		case domain.MutationUpdate:
			var sortedKeys []string
			for k := range m.Values {
				if k != "_tempKey" {
					sortedKeys = append(sortedKeys, k)
				}
			}
			sort.Strings(sortedKeys)

			var sortedPKs []string
			for k := range m.PrimaryKeys {
				if k != "_tempKey" {
					sortedPKs = append(sortedPKs, k)
				}
			}
			sort.Strings(sortedPKs)

			var setClauses, whereClauses []string
			for _, k := range sortedKeys {
				setClauses = append(setClauses, fmt.Sprintf("\"%s\" = %s", escapeIdentifierPG(k), formatSQLValuePG(m.Values[k])))
			}
			if len(setClauses) == 0 {
				return nil, fmt.Errorf("no columns specified to update for table %s", m.Table)
			}
			for _, k := range sortedPKs {
				if m.PrimaryKeys[k] == nil {
					whereClauses = append(whereClauses, fmt.Sprintf("\"%s\" IS NULL", escapeIdentifierPG(k)))
				} else {
					whereClauses = append(whereClauses, fmt.Sprintf("\"%s\" = %s", escapeIdentifierPG(k), formatSQLValuePG(m.PrimaryKeys[k])))
				}
			}
			if len(whereClauses) == 0 {
				return nil, domain.ErrMissingPrimaryKey
			}
			stmt := fmt.Sprintf("UPDATE %s SET %s WHERE %s;", tbl, strings.Join(setClauses, ", "), strings.Join(whereClauses, " AND "))
			statements = append(statements, stmt)

		case domain.MutationDelete:
			var sortedPKs []string
			for k := range m.PrimaryKeys {
				if k != "_tempKey" {
					sortedPKs = append(sortedPKs, k)
				}
			}
			sort.Strings(sortedPKs)

			var whereClauses []string
			for _, k := range sortedPKs {
				if m.PrimaryKeys[k] == nil {
					whereClauses = append(whereClauses, fmt.Sprintf("\"%s\" IS NULL", escapeIdentifierPG(k)))
				} else {
					whereClauses = append(whereClauses, fmt.Sprintf("\"%s\" = %s", escapeIdentifierPG(k), formatSQLValuePG(m.PrimaryKeys[k])))
				}
			}
			if len(whereClauses) == 0 {
				return nil, domain.ErrMissingPrimaryKey
			}
			stmt := fmt.Sprintf("DELETE FROM %s WHERE %s;", tbl, strings.Join(whereClauses, " AND "))
			statements = append(statements, stmt)
		}
	}
	return statements, nil
}

func (d *PostgresDriver) ApplyMutations(ctx context.Context, mutations []domain.RowMutation) error {
	pool, err := d.getPool()
	if err != nil {
		return err
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin postgres transaction: %w", err)
	}
	defer func() {
		if tx != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	for _, m := range mutations {
		schema := m.Schema
		if schema == "" {
			schema = "public"
		}
		tbl := fmt.Sprintf("\"%s\".\"%s\"", escapeIdentifierPG(schema), escapeIdentifierPG(m.Table))

		switch m.Type {
		case domain.MutationInsert:
			var sortedKeys []string
			for k := range m.Values {
				if k != "_tempKey" {
					sortedKeys = append(sortedKeys, k)
				}
			}
			sort.Strings(sortedKeys)

			var sqlStr string
			var args []interface{}
			if len(sortedKeys) == 0 {
				sqlStr = fmt.Sprintf("INSERT INTO %s DEFAULT VALUES", tbl)
			} else {
				var cols, placeholders []string
				idx := 1
				for _, k := range sortedKeys {
					cols = append(cols, fmt.Sprintf("\"%s\"", escapeIdentifierPG(k)))
					placeholders = append(placeholders, fmt.Sprintf("$%d", idx))
					args = append(args, m.Values[k])
					idx++
				}
				sqlStr = fmt.Sprintf("INSERT INTO %s (%s) VALUES (%s)", tbl, strings.Join(cols, ", "), strings.Join(placeholders, ", "))
			}
			if _, err := tx.Exec(ctx, sqlStr, args...); err != nil {
				return fmt.Errorf("postgres insert failed: %w", err)
			}

		case domain.MutationUpdate:
			var sortedKeys []string
			for k := range m.Values {
				if k != "_tempKey" {
					sortedKeys = append(sortedKeys, k)
				}
			}
			sort.Strings(sortedKeys)

			var sortedPKs []string
			for k := range m.PrimaryKeys {
				if k != "_tempKey" {
					sortedPKs = append(sortedPKs, k)
				}
			}
			sort.Strings(sortedPKs)

			var setClauses []string
			var args []interface{}
			idx := 1
			for _, k := range sortedKeys {
				setClauses = append(setClauses, fmt.Sprintf("\"%s\" = $%d", escapeIdentifierPG(k), idx))
				args = append(args, m.Values[k])
				idx++
			}
			if len(setClauses) == 0 {
				return fmt.Errorf("no columns specified to update for table %s", m.Table)
			}
			whereClauses := formatPGWhereClauses(sortedPKs, m.PrimaryKeys, idx, &args)
			if len(whereClauses) == 0 {
				return domain.ErrMissingPrimaryKey
			}
			sqlStr := fmt.Sprintf("UPDATE %s SET %s WHERE %s", tbl, strings.Join(setClauses, ", "), strings.Join(whereClauses, " AND "))
			if _, err := tx.Exec(ctx, sqlStr, args...); err != nil {
				return fmt.Errorf("postgres update failed: %w", err)
			}

		case domain.MutationDelete:
			var sortedPKs []string
			for k := range m.PrimaryKeys {
				if k != "_tempKey" {
					sortedPKs = append(sortedPKs, k)
				}
			}
			sort.Strings(sortedPKs)

			var args []interface{}
			whereClauses := formatPGWhereClauses(sortedPKs, m.PrimaryKeys, 1, &args)
			if len(whereClauses) == 0 {
				return domain.ErrMissingPrimaryKey
			}
			sqlStr := fmt.Sprintf("DELETE FROM %s WHERE %s", tbl, strings.Join(whereClauses, " AND "))
			if _, err := tx.Exec(ctx, sqlStr, args...); err != nil {
				return fmt.Errorf("postgres delete failed: %w", err)
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("failed to commit postgres transaction: %w", err)
	}
	tx = nil
	return nil
}

func escapeIdentifierPG(ident string) string {
	return strings.ReplaceAll(ident, "\"", "\"\"")
}

func formatUUIDBytes(b [16]byte) string {
	return fmt.Sprintf("%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
		b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15])
}

func quotePGString(s string) string {
	return fmt.Sprintf("'%s'", strings.ReplaceAll(s, "'", "''"))
}

func formatSQLValuePG(v interface{}) string {
	return formatSQLValuePGWithType(v, "")
}

func formatSQLValuePGWithType(v interface{}, colType string) string {
	if v == nil {
		return "NULL"
	}
	normType := strings.ToLower(strings.TrimSpace(colType))

	switch val := v.(type) {
	case [16]byte:
		return quotePGString(formatUUIDBytes(val))
	case pgtype.UUID:
		if !val.Valid {
			return "NULL"
		}
		return quotePGString(formatUUIDBytes(val.Bytes))
	case *pgtype.UUID:
		if val == nil || !val.Valid {
			return "NULL"
		}
		return quotePGString(formatUUIDBytes(val.Bytes))
	case []byte:
		if len(val) == 16 && strings.Contains(normType, "uuid") {
			var b [16]byte
			copy(b[:], val)
			return quotePGString(formatUUIDBytes(b))
		}
		return fmt.Sprintf("'\\x%x'", val)
	case pgtype.Numeric:
		if !val.Valid {
			return "NULL"
		}
		if jsonBytes, err := val.MarshalJSON(); err == nil {
			s := strings.Trim(string(jsonBytes), "\"")
			if s == "null" {
				return "NULL"
			}
			return s
		}
		if val.Int != nil {
			return val.Int.String()
		}
		return "NULL"
	case *pgtype.Numeric:
		if val == nil || !val.Valid {
			return "NULL"
		}
		return formatSQLValuePGWithType(*val, colType)
	case map[string]interface{}, []interface{}:
		if b, err := json.Marshal(val); err == nil {
			return quotePGString(string(b))
		}
		return "NULL"
	case netip.Addr:
		if !val.IsValid() {
			return "NULL"
		}
		return quotePGString(val.String())
	case netip.Prefix:
		if !val.IsValid() {
			return "NULL"
		}
		return quotePGString(val.String())
	case net.IP:
		if val == nil {
			return "NULL"
		}
		return quotePGString(val.String())
	case *net.IPNet:
		if val == nil {
			return "NULL"
		}
		return quotePGString(val.String())
	case net.IPNet:
		return quotePGString(val.String())
	case time.Time:
		if normType == "date" {
			return quotePGString(val.Format("2006-01-02"))
		}
		if normType == "time" || normType == "time without time zone" {
			return quotePGString(val.Format("15:04:05.000000"))
		}
		if normType == "timetz" || normType == "time with time zone" {
			return quotePGString(val.Format("15:04:05.000000-07"))
		}
		if normType == "timestamp" || normType == "timestamp without time zone" {
			return quotePGString(val.Format("2006-01-02 15:04:05.000000"))
		}
		return quotePGString(val.Format("2006-01-02 15:04:05.000000-07"))
	case *time.Time:
		if val == nil {
			return "NULL"
		}
		return formatSQLValuePGWithType(*val, colType)
	case string:
		return quotePGString(val)
	case bool:
		if val {
			return "TRUE"
		}
		return "FALSE"
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64, float32, float64:
		return fmt.Sprintf("%v", val)
	case fmt.Stringer:
		return quotePGString(val.String())
	}

	rv := reflect.ValueOf(v)
	if rv.Kind() == reflect.Ptr {
		if rv.IsNil() {
			return "NULL"
		}
		return formatSQLValuePGWithType(rv.Elem().Interface(), colType)
	}
	if rv.Kind() == reflect.Array && rv.Len() == 16 && rv.Type().Elem().Kind() == reflect.Uint8 {
		var b [16]byte
		for i := 0; i < 16; i++ {
			b[i] = byte(rv.Index(i).Uint())
		}
		return quotePGString(formatUUIDBytes(b))
	}
	if rv.Kind() == reflect.Slice || rv.Kind() == reflect.Array {
		elems := make([]string, rv.Len())
		for i := 0; i < rv.Len(); i++ {
			elems[i] = formatPGArrayElement(rv.Index(i).Interface())
		}
		return quotePGString("{" + strings.Join(elems, ",") + "}")
	}

	return fmt.Sprintf("%v", v)
}

func formatPGArrayElement(elem interface{}) string {
	if elem == nil {
		return "NULL"
	}
	switch v := elem.(type) {
	case string:
		escaped := strings.ReplaceAll(v, "\\", "\\\\")
		escaped = strings.ReplaceAll(escaped, "\"", "\\\"")
		return `"` + escaped + `"`
	case [16]byte:
		return formatUUIDBytes(v)
	case bool:
		if v {
			return "t"
		}
		return "f"
	default:
		rv := reflect.ValueOf(elem)
		if rv.Kind() == reflect.Array && rv.Len() == 16 && rv.Type().Elem().Kind() == reflect.Uint8 {
			var b [16]byte
			for i := 0; i < 16; i++ {
				b[i] = byte(rv.Index(i).Uint())
			}
			return formatUUIDBytes(b)
		}
		s := fmt.Sprintf("%v", elem)
		if strings.ContainsAny(s, ",{}\"\\ \t\n") {
			escaped := strings.ReplaceAll(s, "\\", "\\\\")
			escaped = strings.ReplaceAll(escaped, "\"", "\\\"")
			return `"` + escaped + `"`
		}
		return s
	}
}

func buildPostgresURL(user, password, host string, port int, database, sslMode string) string {
	u := &url.URL{
		Scheme: "postgres",
		User:   url.UserPassword(user, password),
		Host:   net.JoinHostPort(host, fmt.Sprintf("%d", port)),
		Path:   "/" + database,
	}
	q := u.Query()
	q.Set("sslmode", sslMode)
	u.RawQuery = q.Encode()
	return u.String()
}

func formatPGValue(val interface{}, colType string) interface{} {
	if val == nil {
		return nil
	}

	// 1. Direct type checks
	switch v := val.(type) {
	case [16]byte:
		return fmt.Sprintf("%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
			v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11], v[12], v[13], v[14], v[15])
	case []byte:
		if len(v) == 16 && (strings.EqualFold(colType, "uuid") || strings.Contains(strings.ToLower(colType), "uuid")) {
			return fmt.Sprintf("%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
				v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11], v[12], v[13], v[14], v[15])
		}
		return string(v)
	case map[string]interface{}, []interface{}:
		b, err := json.Marshal(v)
		if err == nil {
			return string(b)
		}
	case time.Time:
		normType := strings.ToLower(strings.TrimSpace(colType))
		if normType == "date" || (strings.Contains(normType, "date") && !strings.Contains(normType, "time")) {
			return v.Format("2006-01-02")
		}
		if normType == "time" || normType == "time without time zone" {
			if v.Nanosecond() > 0 {
				return v.Format("15:04:05.999999")
			}
			return v.Format("15:04:05")
		}
		if normType == "timetz" || normType == "time with time zone" {
			if v.Nanosecond() > 0 {
				return v.Format("15:04:05.999999-07:00")
			}
			return v.Format("15:04:05-07:00")
		}
		if normType == "timestamp" || normType == "timestamp without time zone" {
			if v.Nanosecond() > 0 {
				return v.Format("2006-01-02 15:04:05.999999")
			}
			return v.Format("2006-01-02 15:04:05")
		}
		if normType == "timestamptz" || (strings.Contains(normType, "timestamp") && strings.Contains(normType, "with time zone")) {
			if v.Nanosecond() > 0 {
				return v.Format("2006-01-02 15:04:05.999999-07:00")
			}
			return v.Format("2006-01-02 15:04:05-07:00")
		}
		// Fallback: if zero time components, format as date; else YYYY-MM-DD HH:mm:ss
		if v.Hour() == 0 && v.Minute() == 0 && v.Second() == 0 && v.Nanosecond() == 0 {
			return v.Format("2006-01-02")
		}
		if v.Nanosecond() > 0 {
			return v.Format("2006-01-02 15:04:05.999999")
		}
		return v.Format("2006-01-02 15:04:05")
	case fmt.Stringer:
		return v.String()
	}

	// 2. Reflection check for fixed-size 16-element byte/uint8 array (UUID in pgx)
	rv := reflect.ValueOf(val)
	if rv.Kind() == reflect.Array && rv.Len() == 16 && rv.Type().Elem().Kind() == reflect.Uint8 {
		var b [16]byte
		for i := 0; i < 16; i++ {
			b[i] = byte(rv.Index(i).Uint())
		}
		return fmt.Sprintf("%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
			b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15])
	}

	// 3. Fallback for json/jsonb columns if returned as object or struct
	if strings.Contains(strings.ToLower(colType), "json") {
		b, err := json.Marshal(val)
		if err == nil {
			return string(b)
		}
	}

	return val
}

func (d *PostgresDriver) GetSchemaCompletion(ctx context.Context, _ string) (map[string][]string, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	query := `
		SELECT table_schema, table_name, column_name 
		FROM information_schema.columns 
		WHERE table_schema NOT IN ('pg_catalog', 'information_schema') 
		  AND table_schema NOT LIKE 'pg_toast%' 
		  AND table_schema NOT LIKE 'pg_temp%'
		ORDER BY table_schema, table_name, ordinal_position
	`
	rows, err := d.pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make(map[string][]string)
	schemaTables := make(map[string]map[string]bool)

	for rows.Next() {
		var sch, tbl, col string
		if err := rows.Scan(&sch, &tbl, &col); err != nil {
			return nil, err
		}

		// 1. schema.table -> [col1, col2]
		fullTbl := fmt.Sprintf("%s.%s", sch, tbl)
		result[fullTbl] = append(result[fullTbl], col)

		// 2. table -> [col1, col2]
		result[tbl] = append(result[tbl], col)

		// Record table under schema
		if _, ok := schemaTables[sch]; !ok {
			schemaTables[sch] = make(map[string]bool)
		}
		schemaTables[sch][tbl] = true
	}

	// 3. schema -> [table1, table2]
	for sch, tblMap := range schemaTables {
		var tblList []string
		for t := range tblMap {
			tblList = append(tblList, t)
		}
		result[sch] = tblList
	}

	return result, rows.Err()
}

func formatBytes(b int64) string {
	const unit = 1024
	if b < unit {
		return fmt.Sprintf("%d B", b)
	}
	div, exp := int64(unit), 0
	for n := b / unit; n >= unit; exp++ {
		div *= unit
		n /= unit
	}
	return fmt.Sprintf("%.1f %cB", float64(b)/float64(div), "KMGTPE"[exp])
}

func (d *PostgresDriver) DumpDatabase(ctx context.Context, version string, includeStructure, includeData, noOwner, clean, compress bool) (string, error) {
	tempFile, err := os.CreateTemp("", "godbplus_dump_*.sql")
	if err != nil {
		return "", err
	}
	tempPath := tempFile.Name()
	tempFile.Close()
	defer os.Remove(tempPath)

	if err := d.DumpDatabaseToPath(ctx, version, tempPath, "sql", includeStructure, includeData, noOwner, clean, compress); err != nil {
		return "", err
	}

	raw, err := os.ReadFile(tempPath)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(raw), nil
}

func (d *PostgresDriver) DumpDatabaseCustom(ctx context.Context, format, version string, clean, noOwner bool) (string, error) {
	tempFile, err := os.CreateTemp("", "godbplus_dump_*.dump")
	if err != nil {
		return "", err
	}
	tempPath := tempFile.Name()
	tempFile.Close()
	defer os.Remove(tempPath)

	if err := d.DumpDatabaseToPath(ctx, version, tempPath, "custom", true, true, noOwner, clean, false); err != nil {
		return "", err
	}

	raw, err := os.ReadFile(tempPath)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(raw), nil
}

func (d *PostgresDriver) DumpDatabaseToPath(ctx context.Context, version, targetPath, format string, includeStructure, includeData, noOwner, clean, compress bool) error {
	d.mu.RLock()
	cfg := d.cfg
	tunnel := d.tunnel
	d.mu.RUnlock()

	if strings.HasSuffix(strings.ToLower(targetPath), ".gz") {
		compress = true
	}

	isCustom := format == "custom" || strings.HasSuffix(strings.ToLower(targetPath), ".dump")

	// Handle Custom Binary Format (.dump)
	if isCustom {
		// 1. Remote SSH Streaming Dump
		if tunnel != nil && tunnel.HasRemoteCommand(ctx, "pg_dump") {
			domain.ReportProgress(ctx, "Discovered native pg_dump on remote server. Initiating remote stream (custom format)...")
			remoteHost := cfg.Host
			if remoteHost == "" {
				remoteHost = "127.0.0.1"
			}
			remotePort := cfg.Port
			if remotePort <= 0 {
				remotePort = 5432
			}
			remoteArgs := []string{
				"pg_dump",
				"-h", shellQuotePG(remoteHost),
				"-p", fmt.Sprintf("%d", remotePort),
				"-U", shellQuotePG(cfg.User),
				"-d", shellQuotePG(cfg.Database),
				"-F", "c",
				"-b",
				"-v",
			}
			if clean {
				remoteArgs = append(remoteArgs, "-c")
			}
			if noOwner {
				remoteArgs = append(remoteArgs, "-O")
			}
			remoteCmdStr := strings.Join(remoteArgs, " ")
			if cfg.Password != "" {
				remoteCmdStr = fmt.Sprintf("PGPASSWORD=%s %s", shellQuotePG(cfg.Password), remoteCmdStr)
			}

			outFile, err := os.OpenFile(targetPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
			if err != nil {
				return fmt.Errorf("failed to create target file: %w", err)
			}
			defer outFile.Close()

			domain.ReportProgress(ctx, "Executing remote pg_dump stream...")
			err = tunnel.StreamRemoteCommand(ctx, remoteCmdStr, outFile, func(bytesWritten, speedBytesPerSec int64) {
				domain.ReportProgress(ctx, fmt.Sprintf("Streaming from remote: %s (%s/s)", formatBytes(bytesWritten), formatBytes(speedBytesPerSec)))
			})
			if err == nil {
				domain.ReportProgress(ctx, fmt.Sprintf("Remote custom dump completed successfully: %s", targetPath))
				return nil
			}
			domain.ReportProgress(ctx, fmt.Sprintf("Remote custom dump encountered error (%v). Falling back to local pg_dump...", err))
			_ = outFile.Truncate(0)
			_, _ = outFile.Seek(0, io.SeekStart)
		}

		// 2. Local pg_dump CLI
		pgDumpPath, err := locatePostgresBinary("pg_dump", version)
		if err != nil {
			return err
		}
		host := cfg.Host
		port := cfg.Port
		if port <= 0 {
			port = 5432
		}
		if tunnel != nil {
			remoteAddr := fmt.Sprintf("%s:%d", host, port)
			localPort, closeTunnel, err := tunnel.ForwardLocal(remoteAddr)
			if err != nil {
				return fmt.Errorf("failed to forward ssh tunnel: %w", err)
			}
			defer closeTunnel()
			host = "127.0.0.1"
			port = localPort
		}

		args := []string{
			"-h", host,
			"-p", fmt.Sprintf("%d", port),
			"-U", cfg.User,
			"-d", cfg.Database,
			"-F", "c",
			"-b",
			"-v",
			"-f", targetPath,
		}
		if clean {
			args = append(args, "-c")
		}
		if noOwner {
			args = append(args, "-O")
		}

		domain.ReportProgress(ctx, fmt.Sprintf("Starting local pg_dump for %s via %s...", cfg.Database, pgDumpPath))
		cmd := exec.CommandContext(ctx, pgDumpPath, args...)
		cmd.Env = append(os.Environ(), fmt.Sprintf("PGPASSWORD=%s", cfg.Password))

		stderr, err := cmd.StderrPipe()
		if err == nil {
			go func() {
				scanner := bufio.NewScanner(stderr)
				for scanner.Scan() {
					line := strings.TrimSpace(scanner.Text())
					if line != "" {
						domain.ReportProgress(ctx, line)
					}
				}
			}()
		}

		if err := cmd.Run(); err != nil {
			return fmt.Errorf("pg_dump failed: %w", err)
		}
		domain.ReportProgress(ctx, fmt.Sprintf("pg_dump completed successfully: %s", targetPath))
		return nil
	}

	// Plain SQL / GZIP Dump Format
	// 1. Remote SSH Streaming Dump
	if tunnel != nil && tunnel.HasRemoteCommand(ctx, "pg_dump") {
		domain.ReportProgress(ctx, "Discovered native pg_dump on remote server. Initiating remote stream (SQL format)...")
		remoteHost := cfg.Host
		if remoteHost == "" {
			remoteHost = "127.0.0.1"
		}
		remotePort := cfg.Port
		if remotePort <= 0 {
			remotePort = 5432
		}
		remoteArgs := []string{
			"pg_dump",
			"-h", shellQuotePG(remoteHost),
			"-p", fmt.Sprintf("%d", remotePort),
			"-U", shellQuotePG(cfg.User),
			"-d", shellQuotePG(cfg.Database),
			"-F", "p",
			"-v",
		}
		if clean {
			remoteArgs = append(remoteArgs, "-c")
		}
		if noOwner {
			remoteArgs = append(remoteArgs, "-O")
		}
		if !includeStructure {
			remoteArgs = append(remoteArgs, "-a")
		}
		if !includeData {
			remoteArgs = append(remoteArgs, "-s")
		}
		remoteCmdStr := strings.Join(remoteArgs, " ")
		if cfg.Password != "" {
			remoteCmdStr = fmt.Sprintf("PGPASSWORD=%s %s", shellQuotePG(cfg.Password), remoteCmdStr)
		}
		if compress {
			remoteCmdStr = fmt.Sprintf("%s | gzip -c", remoteCmdStr)
		}

		outFile, err := os.OpenFile(targetPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
		if err != nil {
			return fmt.Errorf("failed to create target file: %w", err)
		}
		defer outFile.Close()

		domain.ReportProgress(ctx, "Executing remote pg_dump stream...")
		err = tunnel.StreamRemoteCommand(ctx, remoteCmdStr, outFile, func(bytesWritten, speedBytesPerSec int64) {
			domain.ReportProgress(ctx, fmt.Sprintf("Streaming from remote: %s (%s/s)", formatBytes(bytesWritten), formatBytes(speedBytesPerSec)))
		})
		if err == nil {
			domain.ReportProgress(ctx, fmt.Sprintf("Remote backup completed successfully: %s", targetPath))
			return nil
		}
		domain.ReportProgress(ctx, fmt.Sprintf("Remote stream encountered error (%v). Falling back to local pipeline...", err))
		_ = outFile.Truncate(0)
		_, _ = outFile.Seek(0, io.SeekStart)
	}

	// 2. Local pg_dump CLI fallback
	if pgDumpPath, err := locatePostgresBinary("pg_dump", version); err == nil {
		domain.ReportProgress(ctx, fmt.Sprintf("Starting local native pg_dump via %s...", pgDumpPath))
		host := cfg.Host
		port := cfg.Port
		if port <= 0 {
			port = 5432
		}
		if tunnel != nil {
			remoteAddr := fmt.Sprintf("%s:%d", host, port)
			localPort, closeTunnel, err := tunnel.ForwardLocal(remoteAddr)
			if err == nil {
				defer closeTunnel()
				host = "127.0.0.1"
				port = localPort
			}
		}

		args := []string{
			"-h", host,
			"-p", fmt.Sprintf("%d", port),
			"-U", cfg.User,
			"-d", cfg.Database,
			"-F", "p",
			"-v",
		}
		if clean {
			args = append(args, "-c")
		}
		if noOwner {
			args = append(args, "-O")
		}
		if !includeStructure {
			args = append(args, "-a")
		}
		if !includeData {
			args = append(args, "-s")
		}

		outFile, err := os.OpenFile(targetPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
		if err != nil {
			return fmt.Errorf("failed to create destination file: %w", err)
		}
		defer outFile.Close()

		var outWriter io.Writer = outFile
		var gw *gzip.Writer
		if compress {
			gw = gzip.NewWriter(outFile)
			outWriter = gw
		}

		cmd := exec.CommandContext(ctx, pgDumpPath, args...)
		cmd.Env = append(os.Environ(), fmt.Sprintf("PGPASSWORD=%s", cfg.Password))
		cmd.Stdout = outWriter

		stderr, pipeErr := cmd.StderrPipe()
		if pipeErr == nil {
			go func() {
				scanner := bufio.NewScanner(stderr)
				for scanner.Scan() {
					line := strings.TrimSpace(scanner.Text())
					if line != "" {
						domain.ReportProgress(ctx, line)
					}
				}
			}()
		}

		if err := cmd.Run(); err == nil {
			if gw != nil {
				_ = gw.Close()
			}
			domain.ReportProgress(ctx, fmt.Sprintf("Local pg_dump completed successfully: %s", targetPath))
			return nil
		}
		if gw != nil {
			_ = gw.Close()
		}
		domain.ReportProgress(ctx, "Local pg_dump failed, falling back to streaming SQL generator...")
	}

	// 3. Built-in Streaming Generator with multi-row inserts (Zero Memory)
	return d.streamPGDumpToFile(ctx, targetPath, includeStructure, includeData, noOwner, clean, compress)
}

var pgNextvalSeqRegex = regexp.MustCompile(`nextval\('([^']+)'::regclass\)`)

func formatPGColumnType(col domain.ColumnInfo) string {
	dt := strings.ToLower(strings.TrimSpace(col.DataType))
	switch dt {
	case "character varying", "varchar", "character", "char":
		if col.CharMaxLength != nil && *col.CharMaxLength > 0 {
			return fmt.Sprintf("%s(%d)", col.DataType, *col.CharMaxLength)
		}
	case "numeric", "decimal":
		if col.NumericPrecision != nil && *col.NumericPrecision > 0 {
			if col.NumericScale != nil && *col.NumericScale >= 0 {
				return fmt.Sprintf("%s(%d,%d)", col.DataType, *col.NumericPrecision, *col.NumericScale)
			}
			return fmt.Sprintf("%s(%d)", col.DataType, *col.NumericPrecision)
		}
	case "array":
		if col.FormattedType != "" {
			return strings.TrimPrefix(col.FormattedType, "_") + "[]"
		}
	case "user-defined":
		if col.FormattedType != "" {
			return fmt.Sprintf("\"%s\"", escapeIdentifierPG(col.FormattedType))
		}
	}
	return col.DataType
}

func (d *PostgresDriver) streamPGDumpToFile(ctx context.Context, targetPath string, includeStructure, includeData, noOwner, clean, compress bool) error {
	schemas, err := d.GetSchemas(ctx, d.cfg.Database)
	if err != nil {
		return err
	}

	outFile, err := os.OpenFile(targetPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return fmt.Errorf("failed to open output file: %w", err)
	}
	defer outFile.Close()

	var w io.Writer = outFile
	var gw *gzip.Writer
	if compress {
		gw = gzip.NewWriter(outFile)
		defer gw.Close()
		w = gw
	}

	bw := bufio.NewWriterSize(w, 256*1024)
	defer bw.Flush()

	_, _ = bw.WriteString(fmt.Sprintf("-- GoDBPlus PostgreSQL Full Database Dump\n-- Database: %s\n-- Generated: %s\n\n",
		d.cfg.Database, time.Now().Format(time.RFC3339)))
	_, _ = bw.WriteString("BEGIN;\n\n")

	typeMap := pgtype.NewMap()
	var deferredConstraints []string
	var deferredIndexes []string
	var deferredSequences []string

	for _, schema := range schemas {
		_, _ = bw.WriteString(fmt.Sprintf("-- -----------------------------------------------------\n-- Schema: %s\n-- -----------------------------------------------------\n", schema))
		_, _ = bw.WriteString(fmt.Sprintf("CREATE SCHEMA IF NOT EXISTS \"%s\";\n\n", escapeIdentifierPG(schema)))

		if includeStructure {
			seqQuery := `
				SELECT sequence_name, data_type, start_value, increment
				FROM information_schema.sequences
				WHERE sequence_schema = $1
				ORDER BY sequence_name ASC`
			if seqRows, seqErr := d.pool.Query(ctx, seqQuery, schema); seqErr == nil {
				for seqRows.Next() {
					var seqName, seqType, startVal, incVal string
					if err := seqRows.Scan(&seqName, &seqType, &startVal, &incVal); err == nil {
						_, _ = bw.WriteString(fmt.Sprintf(
							"CREATE SEQUENCE IF NOT EXISTS \"%s\".\"%s\" AS %s INCREMENT BY %s START WITH %s;\n",
							escapeIdentifierPG(schema), escapeIdentifierPG(seqName), seqType, incVal, startVal,
						))
					}
				}
				seqRows.Close()
				_, _ = bw.WriteString("\n")
			}
		}

		tables, err := d.GetTables(ctx, schema)
		if err != nil {
			continue
		}

		for i, t := range tables {
			if t.Type == "VIEW" || t.Type == "MATERIALIZED VIEW" {
				continue
			}
			tableName := t.Name
			domain.ReportProgress(ctx, fmt.Sprintf("Dumping [%d/%d]: %s.%s", i+1, len(tables), schema, tableName))

			if clean {
				_, _ = bw.WriteString(fmt.Sprintf("DROP TABLE IF EXISTS \"%s\".\"%s\" CASCADE;\n", escapeIdentifierPG(schema), escapeIdentifierPG(tableName)))
			}

			if includeStructure {
				structInfo, err := d.GetTableStructure(ctx, schema, tableName)
				if err == nil && structInfo != nil {
					_, _ = bw.WriteString(fmt.Sprintf("CREATE TABLE \"%s\".\"%s\" (\n", escapeIdentifierPG(schema), escapeIdentifierPG(tableName)))

					var colDefs []string
					var pkCols []string
					for _, col := range structInfo.Columns {
						def := fmt.Sprintf("    \"%s\" %s", escapeIdentifierPG(col.Name), formatPGColumnType(col))
						if !col.IsNullable {
							def += " NOT NULL"
						}
						if col.DefaultValue != nil && *col.DefaultValue != "" {
							def += fmt.Sprintf(" DEFAULT %s", *col.DefaultValue)
							if m := pgNextvalSeqRegex.FindStringSubmatch(*col.DefaultValue); len(m) == 2 {
								seqRef := m[1]
								if !strings.Contains(seqRef, ".") {
									seqRef = fmt.Sprintf("\"%s\".\"%s\"", escapeIdentifierPG(schema), escapeIdentifierPG(seqRef))
								}
								deferredSequences = append(deferredSequences, fmt.Sprintf(
									"SELECT pg_catalog.setval('%s', COALESCE((SELECT MAX(\"%s\") FROM \"%s\".\"%s\"), 1), (SELECT EXISTS (SELECT 1 FROM \"%s\".\"%s\")));",
									strings.ReplaceAll(seqRef, "'", "''"),
									escapeIdentifierPG(col.Name), escapeIdentifierPG(schema), escapeIdentifierPG(tableName),
									escapeIdentifierPG(schema), escapeIdentifierPG(tableName),
								))
							}
						}
						colDefs = append(colDefs, def)
						if col.IsPrimaryKey {
							pkCols = append(pkCols, fmt.Sprintf("\"%s\"", escapeIdentifierPG(col.Name)))
						}
					}
					if len(pkCols) > 0 {
						colDefs = append(colDefs, fmt.Sprintf("    PRIMARY KEY (%s)", strings.Join(pkCols, ", ")))
					}
					_, _ = bw.WriteString(strings.Join(colDefs, ",\n"))
					_, _ = bw.WriteString("\n);\n")

					if !noOwner && d.cfg.User != "" {
						_, _ = bw.WriteString(fmt.Sprintf("ALTER TABLE \"%s\".\"%s\" OWNER TO \"%s\";\n", escapeIdentifierPG(schema), escapeIdentifierPG(tableName), escapeIdentifierPG(d.cfg.User)))
					}
					_, _ = bw.WriteString("\n")

					// Collect Unique & Foreign Key constraints to apply after data load
					conQuery := `
						SELECT c.conname, pg_get_constraintdef(c.oid, true)
						FROM pg_constraint c
						JOIN pg_class t ON t.oid = c.conrelid
						JOIN pg_namespace n ON n.oid = t.relnamespace
						WHERE n.nspname = $1 AND t.relname = $2 AND c.contype IN ('u', 'f')
						ORDER BY c.contype DESC, c.conname ASC`
					if conRows, conErr := d.pool.Query(ctx, conQuery, schema, tableName); conErr == nil {
						for conRows.Next() {
							var conName, conDef string
							if err := conRows.Scan(&conName, &conDef); err == nil {
								deferredConstraints = append(deferredConstraints, fmt.Sprintf(
									"ALTER TABLE \"%s\".\"%s\" ADD CONSTRAINT \"%s\" %s;",
									escapeIdentifierPG(schema), escapeIdentifierPG(tableName), escapeIdentifierPG(conName), conDef,
								))
							}
						}
						conRows.Close()
					}

					// Collect non-constraint indexes
					idxQuery := `
						SELECT indexdef
						FROM pg_indexes
						WHERE schemaname = $1 AND tablename = $2
						  AND indexname NOT IN (
							SELECT c.conname
							FROM pg_constraint c
							JOIN pg_class t ON t.oid = c.conrelid
							JOIN pg_namespace n ON n.oid = t.relnamespace
							WHERE n.nspname = $1 AND t.relname = $2 AND c.contype IN ('p', 'u')
						  )
						ORDER BY indexname ASC`
					if idxRows, idxErr := d.pool.Query(ctx, idxQuery, schema, tableName); idxErr == nil {
						for idxRows.Next() {
							var idxDef string
							if err := idxRows.Scan(&idxDef); err == nil {
								deferredIndexes = append(deferredIndexes, idxDef+";")
							}
						}
						idxRows.Close()
					}
				}
			}

			if includeData {
				dataRows, err := d.pool.Query(ctx, fmt.Sprintf("SELECT * FROM \"%s\".\"%s\"", escapeIdentifierPG(schema), escapeIdentifierPG(tableName)))
				if err == nil {
					fds := dataRows.FieldDescriptions()
					cols := make([]string, len(fds))
					colNames := make([]string, len(fds))
					colTypes := make([]string, len(fds))
					for i, fd := range fds {
						cols[i] = string(fd.Name)
						colNames[i] = fmt.Sprintf("\"%s\"", escapeIdentifierPG(string(fd.Name)))
						if dt, ok := typeMap.TypeForOID(fd.DataTypeOID); ok {
							colTypes[i] = dt.Name
						}
					}
					if len(cols) > 0 {
						header := fmt.Sprintf("INSERT INTO \"%s\".\"%s\" (%s) VALUES\n", escapeIdentifierPG(schema), escapeIdentifierPG(tableName), strings.Join(colNames, ", "))
						batchCount := 0
						const maxRowsPerInsert = 500

						var rowScanErr error
						for dataRows.Next() {
							vals, err := dataRows.Values()
							if err != nil {
								rowScanErr = err
								break
							}
							valStrs := make([]string, len(vals))
							for i, v := range vals {
								valStrs[i] = formatSQLValuePGWithType(v, colTypes[i])
							}
							rowVal := fmt.Sprintf("(%s)", strings.Join(valStrs, ", "))

							if batchCount == 0 {
								_, _ = bw.WriteString(header)
								_, _ = bw.WriteString(rowVal)
								batchCount = 1
							} else {
								_, _ = bw.WriteString(",\n")
								_, _ = bw.WriteString(rowVal)
								batchCount++
							}

							if batchCount >= maxRowsPerInsert {
								_, _ = bw.WriteString(";\n")
								batchCount = 0
							}
						}
						if rowScanErr == nil {
							rowScanErr = dataRows.Err()
						}
						dataRows.Close()
						if rowScanErr != nil {
							return fmt.Errorf("failed dumping data from %s.%s: %w", schema, tableName, rowScanErr)
						}

						if batchCount > 0 {
							_, _ = bw.WriteString(";\n")
						}
						_, _ = bw.WriteString("\n")
					} else {
						dataRows.Close()
					}
				}
			}
			_ = bw.Flush()
		}
	}

	if len(deferredConstraints) > 0 {
		_, _ = bw.WriteString("-- -----------------------------------------------------\n-- Constraints & Foreign Keys\n-- -----------------------------------------------------\n")
		for _, stmt := range deferredConstraints {
			_, _ = bw.WriteString(stmt + "\n")
		}
		_, _ = bw.WriteString("\n")
	}

	if len(deferredIndexes) > 0 {
		_, _ = bw.WriteString("-- -----------------------------------------------------\n-- Indexes\n-- -----------------------------------------------------\n")
		for _, stmt := range deferredIndexes {
			_, _ = bw.WriteString(stmt + "\n")
		}
		_, _ = bw.WriteString("\n")
	}

	if len(deferredSequences) > 0 {
		_, _ = bw.WriteString("-- -----------------------------------------------------\n-- Sequence Values\n-- -----------------------------------------------------\n")
		for _, stmt := range deferredSequences {
			_, _ = bw.WriteString(stmt + "\n")
		}
		_, _ = bw.WriteString("\n")
	}

	_, _ = bw.WriteString("COMMIT;\n")
	if err := bw.Flush(); err != nil {
		return fmt.Errorf("failed flushing dump buffer: %w", err)
	}
	if gw != nil {
		if err := gw.Close(); err != nil {
			return fmt.Errorf("failed finalizing gzip dump: %w", err)
		}
	}

	domain.ReportProgress(ctx, fmt.Sprintf("SQL dump completed successfully: %s", targetPath))
	return nil
}

func locatePostgresBinary(binaryName, version string) (string, error) {
	var candidates []string

	if version != "" && version != "auto" {
		candidates = append(candidates,
			fmt.Sprintf("/opt/homebrew/opt/postgresql@%s/bin/%s", version, binaryName),
			fmt.Sprintf("/usr/local/opt/postgresql@%s/bin/%s", version, binaryName),
			fmt.Sprintf("/Applications/Postgres.app/Contents/Versions/%s/bin/%s", version, binaryName),
			fmt.Sprintf("/Library/PostgreSQL/%s/bin/%s", version, binaryName),
		)
	}

	if path, err := exec.LookPath(binaryName); err == nil {
		candidates = append(candidates, path)
	}

	candidates = append(candidates,
		fmt.Sprintf("/opt/homebrew/opt/libpq/bin/%s", binaryName),
		fmt.Sprintf("/usr/local/opt/libpq/bin/%s", binaryName),
		fmt.Sprintf("/opt/homebrew/bin/%s", binaryName),
		fmt.Sprintf("/usr/local/bin/%s", binaryName),
		fmt.Sprintf("/Applications/Postgres.app/Contents/Versions/latest/bin/%s", binaryName),
		fmt.Sprintf("/opt/local/bin/%s", binaryName),
		fmt.Sprintf("/usr/bin/%s", binaryName),
	)

	for _, p := range candidates {
		if fi, err := os.Stat(p); err == nil && !fi.IsDir() {
			return p, nil
		}
	}

	return "", fmt.Errorf("%s executable not found on system. Please ensure PostgreSQL client tools are installed (e.g. 'brew install libpq')", binaryName)
}

func (d *PostgresDriver) RestoreDatabaseCustom(ctx context.Context, version, base64Content string, clean, noOwner bool) (string, error) {
	d.mu.RLock()
	cfg := d.cfg
	tunnel := d.tunnel
	d.mu.RUnlock()

	pgRestorePath, err := locatePostgresBinary("pg_restore", version)
	if err != nil {
		return "", err
	}

	dumpBytes, err := base64.StdEncoding.DecodeString(base64Content)
	if err != nil {
		return "", fmt.Errorf("failed to decode dump content: %w", err)
	}

	tempFile, err := os.CreateTemp("", "godbplus_restore_*.dump")
	if err != nil {
		return "", fmt.Errorf("failed to create temporary file for restore: %w", err)
	}
	tempFilePath := tempFile.Name()
	defer os.Remove(tempFilePath)

	if _, err := tempFile.Write(dumpBytes); err != nil {
		tempFile.Close()
		return "", fmt.Errorf("failed to write restore content: %w", err)
	}
	tempFile.Close()

	host := cfg.Host
	port := cfg.Port
	if port <= 0 {
		port = 5432
	}
	if tunnel != nil {
		remoteAddr := fmt.Sprintf("%s:%d", host, port)
		localPort, closeTunnel, err := tunnel.ForwardLocal(remoteAddr)
		if err != nil {
			return "", fmt.Errorf("failed to forward ssh tunnel: %w", err)
		}
		defer closeTunnel()
		host = "127.0.0.1"
		port = localPort
	}

	args := []string{
		"-h", host,
		"-p", fmt.Sprintf("%d", port),
		"-U", cfg.User,
		"-d", cfg.Database,
		"--exit-on-error",
		"-v",
	}
	if clean {
		args = append(args, "-c", "--if-exists")
	}
	if noOwner {
		args = append(args, "-O", "-x")
	}
	args = append(args, tempFilePath)

	domain.ReportProgress(ctx, fmt.Sprintf("Starting pg_restore for %s via %s...", cfg.Database, pgRestorePath))

	cmd := exec.CommandContext(ctx, pgRestorePath, args...)
	cmd.Env = append(os.Environ(), fmt.Sprintf("PGPASSWORD=%s", cfg.Password))

	stderr, err := cmd.StderrPipe()
	if err == nil {
		go func() {
			scanner := bufio.NewScanner(stderr)
			for scanner.Scan() {
				line := strings.TrimSpace(scanner.Text())
				if line != "" {
					domain.ReportProgress(ctx, line)
				}
			}
		}()
	}

	if err := cmd.Start(); err != nil {
		return "", fmt.Errorf("failed to start pg_restore: %w", err)
	}

	if err := cmd.Wait(); err != nil {
		return "", fmt.Errorf("pg_restore failed: %w", err)
	}

	domain.ReportProgress(ctx, "pg_restore completed.")
	return "pg_restore completed successfully.", nil
}

func (d *PostgresDriver) execPGSQLStream(ctx context.Context, pool *pgxpool.Pool, reader io.Reader) error {
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("failed to acquire postgres connection: %w", err)
	}
	defer conn.Release()

	tx, err := conn.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin postgres restore transaction: %w", err)
	}
	defer func() {
		if tx != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	splitter := sqlutil.NewStatementSplitter(reader)
	splitter.SetPostgresMode(true)
	executed := 0
	lastProgress := time.Now()

	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		stmt, err := splitter.NextStatement()
		if err != nil {
			if err == io.EOF {
				break
			}
			return fmt.Errorf("failed parsing SQL stream at statement %d: %w", executed+1, err)
		}

		trimmed := strings.TrimSpace(stmt)
		if trimmed == "" {
			continue
		}

		upper := strings.ToUpper(trimmed)
		if upper == "BEGIN" || upper == "BEGIN TRANSACTION" || upper == "COMMIT" {
			continue
		}

		isNonTx := strings.HasPrefix(upper, "CREATE DATABASE ") ||
			strings.HasPrefix(upper, "DROP DATABASE ") ||
			strings.HasPrefix(upper, "VACUUM") ||
			strings.Contains(upper, "CONCURRENTLY")

		if isNonTx {
			if tx != nil {
				if err := tx.Commit(ctx); err != nil {
					return fmt.Errorf("failed to commit transaction before non-tx statement %d: %w", executed+1, err)
				}
				tx = nil
			}
			if _, err := conn.Exec(ctx, trimmed); err != nil {
				preview := trimmed
				if len(preview) > 120 {
					preview = preview[:120] + "..."
				}
				return fmt.Errorf("error at statement %d (%s): %w", executed+1, preview, err)
			}
			tx, err = conn.Begin(ctx)
			if err != nil {
				return fmt.Errorf("failed to resume postgres restore transaction: %w", err)
			}
		} else {
			if _, err := tx.Exec(ctx, trimmed); err != nil {
				preview := trimmed
				if len(preview) > 120 {
					preview = preview[:120] + "..."
				}
				return fmt.Errorf("error at statement %d (%s): %w", executed+1, preview, err)
			}
		}
		executed++

		if time.Since(lastProgress) > 300*time.Millisecond {
			domain.ReportProgress(ctx, fmt.Sprintf("Restoring: %d statements executed...", executed))
			lastProgress = time.Now()
		}
	}

	if tx != nil {
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("failed to commit postgres restore transaction: %w", err)
		}
		tx = nil
	}
	domain.ReportProgress(ctx, fmt.Sprintf("SQL restore completed: %d statements executed successfully.", executed))
	return nil
}

func (d *PostgresDriver) RestoreDatabase(ctx context.Context, version string, sqlContent string) error {
	pool, err := d.getPool()
	if err != nil {
		return err
	}

	domain.ReportProgress(ctx, fmt.Sprintf("Restoring SQL into database %s...", d.cfg.Database))
	return d.execPGSQLStream(ctx, pool, strings.NewReader(sqlContent))
}

func (d *PostgresDriver) RestoreDatabaseFromFile(ctx context.Context, version, filePath string) error {
	pool, err := d.getPool()
	if err != nil {
		return err
	}

	d.mu.RLock()
	cfg := d.cfg
	tunnel := d.tunnel
	d.mu.RUnlock()

	if strings.HasSuffix(strings.ToLower(filePath), ".dump") {
		pgRestorePath, err := locatePostgresBinary("pg_restore", version)
		if err != nil {
			return err
		}

		host := cfg.Host
		port := cfg.Port
		if port <= 0 {
			port = 5432
		}
		if tunnel != nil {
			remoteAddr := fmt.Sprintf("%s:%d", host, port)
			localPort, closeTunnel, err := tunnel.ForwardLocal(remoteAddr)
			if err != nil {
				return fmt.Errorf("failed to forward ssh tunnel: %w", err)
			}
			defer closeTunnel()
			host = "127.0.0.1"
			port = localPort
		}

		args := []string{
			"-h", host,
			"-p", fmt.Sprintf("%d", port),
			"-U", cfg.User,
			"-d", cfg.Database,
			"--exit-on-error",
			"-v",
			"-c", "--if-exists",
			"-O", "-x",
			filePath,
		}

		domain.ReportProgress(ctx, fmt.Sprintf("Starting direct pg_restore from %s via %s...", filePath, pgRestorePath))
		cmd := exec.CommandContext(ctx, pgRestorePath, args...)
		cmd.Env = append(os.Environ(), fmt.Sprintf("PGPASSWORD=%s", cfg.Password))

		stderr, err := cmd.StderrPipe()
		if err == nil {
			go func() {
				scanner := bufio.NewScanner(stderr)
				for scanner.Scan() {
					line := strings.TrimSpace(scanner.Text())
					if line != "" {
						domain.ReportProgress(ctx, line)
					}
				}
			}()
		}

		if err := cmd.Start(); err != nil {
			return fmt.Errorf("failed to start pg_restore: %w", err)
		}

		if err := cmd.Wait(); err != nil {
			return fmt.Errorf("pg_restore failed: %w", err)
		}

		domain.ReportProgress(ctx, "Direct pg_restore completed successfully.")
		return nil
	}

	// SQL or SQL.GZ
	file, err := os.Open(filePath)
	if err != nil {
		return fmt.Errorf("failed to open file: %w", err)
	}
	defer file.Close()

	var reader io.Reader = file
	if strings.HasSuffix(strings.ToLower(filePath), ".gz") {
		gr, err := gzip.NewReader(file)
		if err != nil {
			return fmt.Errorf("failed to decompress gzip file: %w", err)
		}
		defer gr.Close()
		reader = gr
	}

	domain.ReportProgress(ctx, fmt.Sprintf("Executing streaming SQL restore into database %s...", cfg.Database))
	return d.execPGSQLStream(ctx, pool, reader)
}


