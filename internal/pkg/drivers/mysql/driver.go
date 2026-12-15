package mysql

import (
	"bufio"
	"compress/gzip"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"godbplus/internal/domain"
	"godbplus/internal/pkg/drivers"
	"godbplus/internal/pkg/sqlutil"
	"godbplus/internal/pkg/sshtunnel"

	"github.com/go-sql-driver/mysql"
)

type MySQLDriver struct {
	db          *sql.DB
	cfg         domain.ConnectionConfig
	mysqlConfig *mysql.Config
	mu          sync.RWMutex
	tunnel      *sshtunnel.SSHTunnel
}

func NewDriver() drivers.DatabaseDriver {
	return &MySQLDriver{}
}

func (d *MySQLDriver) Connect(ctx context.Context, cfg domain.ConnectionConfig, tunnel *sshtunnel.SSHTunnel) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	d.cfg = cfg
	d.tunnel = tunnel

	tlsConfig := "false"
	switch cfg.SSLMode {
	case domain.SSLRequire, domain.SSLVerifyCA, domain.SSLVerifyFull:
		tlsConfig = "preferred"
	case domain.SSLDisable:
		tlsConfig = "false"
	}

	port := cfg.Port
	if port <= 0 {
		port = 3306
	}

	host := cfg.Host
	if tunnel != nil && (host == "" || host == "localhost") {
		host = "127.0.0.1"
	} else if host == "" {
		host = "127.0.0.1"
	}

	netProtocol := "tcp"
	addr := fmt.Sprintf("%s:%d", host, port)

	mysqlConfig := mysql.NewConfig()
	mysqlConfig.User = cfg.User
	mysqlConfig.Passwd = cfg.Password
	mysqlConfig.Net = netProtocol
	mysqlConfig.Addr = addr
	mysqlConfig.DBName = cfg.Database
	mysqlConfig.TLSConfig = tlsConfig
	mysqlConfig.ParseTime = true
	mysqlConfig.AllowNativePasswords = true
	mysqlConfig.AllowCleartextPasswords = true
	mysqlConfig.AllowFallbackToPlaintext = true
	mysqlConfig.MultiStatements = true
	mysqlConfig.MaxAllowedPacket = 0
	mysqlConfig.InterpolateParams = false
	mysqlConfig.Timeout = 10 * time.Second
	mysqlConfig.ReadTimeout = 60 * time.Second
	mysqlConfig.WriteTimeout = 60 * time.Second

	if cfg.SocketPath != "" {
		mysqlConfig.Net = "unix"
		mysqlConfig.Addr = cfg.SocketPath
	} else if tunnel != nil {
		mysqlConfig.ReadTimeout = 0
		mysqlConfig.WriteTimeout = 0
		mysqlConfig.DialFunc = func(ctx context.Context, network, addr string) (net.Conn, error) {
			return tunnel.DialContext(ctx, "tcp", addr)
		}
	}

	connector, err := mysql.NewConnector(mysqlConfig)
	if err != nil {
		return fmt.Errorf("failed to create mysql connector: %w", err)
	}

	db := sql.OpenDB(connector)
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxIdleTime(2 * time.Minute)
	db.SetConnMaxLifetime(10 * time.Minute)

	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return fmt.Errorf("failed to ping mysql server: %w", err)
	}

	d.db = db
	d.mysqlConfig = mysqlConfig
	return nil
}

func (d *MySQLDriver) Ping(ctx context.Context) (int64, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	if d.db == nil {
		return 0, fmt.Errorf("mysql connection is closed")
	}

	start := time.Now()
	if err := d.db.PingContext(ctx); err != nil {
		return 0, err
	}
	return time.Since(start).Milliseconds(), nil
}

func (d *MySQLDriver) Close() error {
	d.mu.Lock()
	defer d.mu.Unlock()

	var err error
	if d.db != nil {
		err = d.db.Close()
		d.db = nil
	}
	return err
}

func (d *MySQLDriver) GetServerVersion(ctx context.Context) (string, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	var version string
	err := d.db.QueryRowContext(ctx, "SELECT VERSION()").Scan(&version)
	if err != nil {
		return "", err
	}
	return version, nil
}

func (d *MySQLDriver) GetDatabases(ctx context.Context) ([]string, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	rows, err := d.db.QueryContext(ctx, "SHOW DATABASES")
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

func (d *MySQLDriver) SelectDatabase(ctx context.Context, dbName string) error {
	d.mu.Lock()
	defer d.mu.Unlock()

	if d.db == nil {
		return fmt.Errorf("mysql connection is closed")
	}

	_, err := d.db.ExecContext(ctx, fmt.Sprintf("USE `%s`", escapeIdentifier(dbName)))
	if err != nil {
		return err
	}

	d.cfg.Database = dbName
	if d.mysqlConfig != nil {
		d.mysqlConfig.DBName = dbName
		if connector, err := mysql.NewConnector(d.mysqlConfig); err == nil {
			oldDB := d.db
			newDB := sql.OpenDB(connector)
			newDB.SetMaxOpenConns(10)
			newDB.SetMaxIdleConns(5)
			newDB.SetConnMaxIdleTime(2 * time.Minute)
			newDB.SetConnMaxLifetime(10 * time.Minute)
			d.db = newDB
			if oldDB != nil {
				go func(odb *sql.DB) {
					time.Sleep(1 * time.Second)
					_ = odb.Close()
				}(oldDB)
			}
		}
	}
	return nil
}

func (d *MySQLDriver) resolveDatabase(ctx context.Context, schema string) string {
	if schema != "" && schema != "public" {
		return schema
	}
	if d.cfg.Database != "" && d.cfg.Database != "public" {
		return d.cfg.Database
	}
	if d.db != nil {
		var currentDB string
		_ = d.db.QueryRowContext(ctx, "SELECT DATABASE()").Scan(&currentDB)
		if currentDB != "" {
			return currentDB
		}
	}
	return schema
}

func (d *MySQLDriver) GetSchemas(ctx context.Context, dbName string) ([]string, error) {
	return d.GetDatabases(ctx)
}

func (d *MySQLDriver) GetTables(ctx context.Context, schema string) ([]domain.TableInfo, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	dbName := d.resolveDatabase(ctx, schema)

	query := `
		SELECT 
			TABLE_NAME, 
			TABLE_TYPE, 
			COALESCE(TABLE_ROWS, 0), 
			COALESCE(TABLE_COMMENT, '')
		FROM information_schema.TABLES
		WHERE TABLE_SCHEMA = ?
		ORDER BY TABLE_NAME ASC`

	rows, err := d.db.QueryContext(ctx, query, dbName)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tables []domain.TableInfo
	for rows.Next() {
		var t domain.TableInfo
		t.Schema = dbName
		if err := rows.Scan(&t.Name, &t.Type, &t.RowCount, &t.Comment); err != nil {
			return nil, err
		}
		tables = append(tables, t)
	}
	return tables, rows.Err()
}

func (d *MySQLDriver) GetTableStructure(ctx context.Context, schema, table string) (*domain.TableStructure, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	dbName := d.resolveDatabase(ctx, schema)

	structure := &domain.TableStructure{
		Table: domain.TableInfo{
			Name:   table,
			Schema: dbName,
		},
		Columns:     []domain.ColumnInfo{},
		Indexes:     []domain.IndexInfo{},
		ForeignKeys: []domain.ForeignKeyInfo{},
	}

	colQuery := `
		SELECT 
			COLUMN_NAME, 
			DATA_TYPE, 
			COLUMN_TYPE, 
			IS_NULLABLE, 
			COLUMN_KEY, 
			COLUMN_DEFAULT, 
			CHARACTER_MAXIMUM_LENGTH, 
			NUMERIC_PRECISION, 
			NUMERIC_SCALE, 
			EXTRA, 
			COLUMN_COMMENT
		FROM information_schema.COLUMNS
		WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
		ORDER BY ORDINAL_POSITION ASC`

	colRows, err := d.db.QueryContext(ctx, colQuery, dbName, table)
	if err != nil {
		return nil, fmt.Errorf("failed to query columns: %w", err)
	}
	defer colRows.Close()

	for colRows.Next() {
		var (
			colName, dataType, colType, isNullable, colKey, extra, comment string
			colDefault                                                     sql.NullString
			charMax                                                        sql.NullInt64
			numPrec, numScale                                              sql.NullInt64
		)

		err := colRows.Scan(
			&colName, &dataType, &colType, &isNullable, &colKey,
			&colDefault, &charMax, &numPrec, &numScale, &extra, &comment,
		)
		if err != nil {
			return nil, err
		}

		info := domain.ColumnInfo{
			Name:          colName,
			DataType:      dataType,
			FormattedType: colType,
			IsNullable:    strings.ToUpper(isNullable) == "YES",
			IsPrimaryKey:  colKey == "PRI",
			Comment:       comment,
			Extra:         extra,
		}
		if colDefault.Valid {
			info.DefaultValue = &colDefault.String
		}
		if charMax.Valid {
			info.CharMaxLength = &charMax.Int64
		}
		if numPrec.Valid {
			v := int(numPrec.Int64)
			info.NumericPrecision = &v
		}
		if numScale.Valid {
			v := int(numScale.Int64)
			info.NumericScale = &v
		}

		structure.Columns = append(structure.Columns, info)
	}

	// Fetch table engine & collation
	metaQuery := `
		SELECT 
			COALESCE(ENGINE, ''), 
			COALESCE(TABLE_COLLATION, '')
		FROM information_schema.TABLES
		WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? LIMIT 1`
	_ = d.db.QueryRowContext(ctx, metaQuery, dbName, table).Scan(&structure.Engine, &structure.Collation)

	// Fetch Indexes
	idxQuery := `
		SELECT 
			INDEX_NAME, 
			NON_UNIQUE, 
			COLUMN_NAME, 
			INDEX_TYPE
		FROM information_schema.STATISTICS
		WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
		ORDER BY INDEX_NAME, SEQ_IN_INDEX`
	idxRows, err := d.db.QueryContext(ctx, idxQuery, dbName, table)
	if err == nil {
		defer idxRows.Close()
		indexMap := make(map[string]*domain.IndexInfo)
		for idxRows.Next() {
			var idxName, colName, idxType string
			var nonUnique int
			if err := idxRows.Scan(&idxName, &nonUnique, &colName, &idxType); err == nil {
				idx, exists := indexMap[idxName]
				if !exists {
					idx = &domain.IndexInfo{
						Name:      idxName,
						Columns:   []string{},
						IsUnique:  nonUnique == 0,
						IsPrimary: idxName == "PRIMARY",
						IndexType: idxType,
					}
					indexMap[idxName] = idx
				}
				idx.Columns = append(idx.Columns, colName)
			}
		}
		for _, idx := range indexMap {
			structure.Indexes = append(structure.Indexes, *idx)
		}
	}

	// Fetch Foreign Keys
	fkQuery := `
		SELECT 
			k.CONSTRAINT_NAME, 
			k.COLUMN_NAME, 
			k.REFERENCED_TABLE_NAME, 
			k.REFERENCED_COLUMN_NAME,
			COALESCE(r.UPDATE_RULE, 'NO ACTION'),
			COALESCE(r.DELETE_RULE, 'NO ACTION')
		FROM information_schema.KEY_COLUMN_USAGE k
		LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS r 
			ON k.CONSTRAINT_SCHEMA = r.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = r.CONSTRAINT_NAME
		WHERE k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL
		ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION`
	fkRows, err := d.db.QueryContext(ctx, fkQuery, dbName, table)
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

func (d *MySQLDriver) getDB() (*sql.DB, error) {
	d.mu.RLock()
	db := d.db
	d.mu.RUnlock()
	if db == nil {
		return nil, fmt.Errorf("mysql connection is closed")
	}
	return db, nil
}

func formatMySQLWhereClauses(keys []string, vals map[string]interface{}, args *[]interface{}) []string {
	clauses := make([]string, 0, len(keys))
	for _, k := range keys {
		v := vals[k]
		if v == nil {
			clauses = append(clauses, fmt.Sprintf("`%s` IS NULL", escapeIdentifier(k)))
		} else {
			clauses = append(clauses, fmt.Sprintf("`%s` = ?", escapeIdentifier(k)))
			*args = append(*args, v)
		}
	}
	return clauses
}

func (d *MySQLDriver) GetTableData(ctx context.Context, req domain.DataRequest) (*domain.DataResponse, error) {
	db, err := d.getDB()
	if err != nil {
		return nil, err
	}

	start := time.Now()
	dbName := d.resolveDatabase(ctx, req.Schema)

	var whereClauses []string
	var args []interface{}

	for _, f := range req.Filters {
		col := fmt.Sprintf("`%s`", escapeIdentifier(f.Column))
		op := strings.ToUpper(strings.TrimSpace(f.Operator))
		switch op {
		case "IS NULL":
			whereClauses = append(whereClauses, fmt.Sprintf("%s IS NULL", col))
		case "IS NOT NULL":
			whereClauses = append(whereClauses, fmt.Sprintf("%s IS NOT NULL", col))
		case "LIKE":
			whereClauses = append(whereClauses, fmt.Sprintf("%s LIKE ?", col))
			args = append(args, f.Value)
		case "ILIKE":
			whereClauses = append(whereClauses, fmt.Sprintf("LOWER(%s) LIKE LOWER(?)", col))
			args = append(args, f.Value)
		case "=", "!=", ">", "<", ">=", "<=":
			whereClauses = append(whereClauses, fmt.Sprintf("%s %s ?", col, op))
			args = append(args, f.Value)
		default:
			whereClauses = append(whereClauses, fmt.Sprintf("%s = ?", col))
			args = append(args, f.Value)
		}
	}

	whereSQL := ""
	if len(whereClauses) > 0 {
		whereSQL = " WHERE " + strings.Join(whereClauses, " AND ")
	}

	// Count total rows
	var totalRows int64
	countSQL := fmt.Sprintf("SELECT COUNT(*) FROM `%s`.`%s`%s", escapeIdentifier(dbName), escapeIdentifier(req.Table), whereSQL)
	if countErr := db.QueryRowContext(ctx, countSQL, args...).Scan(&totalRows); countErr != nil {
		return nil, fmt.Errorf("failed to count mysql rows: %w", countErr)
	}

	// Order by
	var orderClauses []string
	for _, s := range req.Sorts {
		dir := "ASC"
		if strings.ToUpper(string(s.Direction)) == "DESC" {
			dir = "DESC"
		}
		orderClauses = append(orderClauses, fmt.Sprintf("`%s` %s", escapeIdentifier(s.Column), dir))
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

	selectSQL := fmt.Sprintf("SELECT * FROM `%s`.`%s`%s%s LIMIT ? OFFSET ?", escapeIdentifier(dbName), escapeIdentifier(req.Table), whereSQL, orderSQL)
	queryArgs := append(args, limit, offset)

	rows, err := db.QueryContext(ctx, selectSQL, queryArgs...)
	if err != nil {
		return nil, fmt.Errorf("query failed: %w", err)
	}
	defer rows.Close()

	cols, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	colTypes, err := rows.ColumnTypes()
	if err != nil {
		return nil, err
	}

	columnMetas := make([]domain.ColumnMetadata, len(cols))
	for i, c := range cols {
		typeName := ""
		if i < len(colTypes) {
			typeName = colTypes[i].DatabaseTypeName()
		}
		columnMetas[i] = domain.ColumnMetadata{
			Name:         c,
			DatabaseType: typeName,
		}
	}

	resultRows, err := scanRows(rows, cols, colTypes)
	if err != nil {
		return nil, err
	}

	return &domain.DataResponse{
		Columns:         columnMetas,
		Rows:            resultRows,
		TotalRows:       totalRows,
		Page:            req.Page,
		PageSize:        limit,
		ExecutionTimeMs: time.Since(start).Milliseconds(),
	}, nil
}

func (d *MySQLDriver) ExecuteQuery(ctx context.Context, query string) ([]domain.QueryResult, error) {
	db, err := d.getDB()
	if err != nil {
		return nil, err
	}

	d.mu.RLock()
	activeDB := d.cfg.Database
	d.mu.RUnlock()

	start := time.Now()
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, domain.ErrEmptyQuery
	}

	conn, connErr := db.Conn(ctx)
	if connErr != nil {
		return nil, fmt.Errorf("failed to acquire mysql connection: %w", connErr)
	}
	defer conn.Close()

	if activeDB != "" {
		_, _ = conn.ExecContext(ctx, fmt.Sprintf("USE `%s`", escapeIdentifier(activeDB)))
	}

	// Single non-SELECT DML statement without multi-statement separator: use ExecContext to capture RowsAffected
	upperQuery := strings.ToUpper(query)
	isSingleDML := !strings.Contains(query, ";") || strings.Count(query, ";") == 1 && strings.HasSuffix(query, ";")
	if isSingleDML && (strings.HasPrefix(upperQuery, "INSERT ") || strings.HasPrefix(upperQuery, "UPDATE ") || strings.HasPrefix(upperQuery, "DELETE ") || strings.HasPrefix(upperQuery, "REPLACE ")) {
		res, execErr := conn.ExecContext(ctx, query)
		if execErr != nil {
			return []domain.QueryResult{{
				Error:           execErr.Error(),
				ExecutionTimeMs: time.Since(start).Milliseconds(),
			}}, nil
		}
		affected, _ := res.RowsAffected()
		lastID, _ := res.LastInsertId()
		return []domain.QueryResult{{
			StatementIndex:  0,
			RowsAffected:    affected,
			LastInsertID:    lastID,
			ExecutionTimeMs: time.Since(start).Milliseconds(),
		}}, nil
	}

	rows, err := conn.QueryContext(ctx, query)
	if err != nil {
		return []domain.QueryResult{{
			Error:           err.Error(),
			ExecutionTimeMs: time.Since(start).Milliseconds(),
		}}, nil
	}
	defer rows.Close()

	var results []domain.QueryResult
	stmtIdx := 0

	for {
		rawCols, colErr := rows.Columns()
		if colErr != nil {
			results = append(results, domain.QueryResult{
				StatementIndex:  stmtIdx,
				Error:           colErr.Error(),
				ExecutionTimeMs: time.Since(start).Milliseconds(),
			})
			break
		}
		if len(rawCols) > 0 {
			cols := sqlutil.DeduplicateColumnNames(rawCols)
			colTypes, _ := rows.ColumnTypes()
			colMetas := make([]domain.ColumnMetadata, len(cols))
			for i, c := range cols {
				typeName := ""
				if i < len(colTypes) {
					typeName = colTypes[i].DatabaseTypeName()
				}
				colMetas[i] = domain.ColumnMetadata{
					Name:         c,
					DatabaseType: typeName,
				}
			}
			scanned, scanErr := scanRows(rows, cols, colTypes)
			res := domain.QueryResult{
				StatementIndex:  stmtIdx,
				Columns:         colMetas,
				Rows:            scanned,
				ExecutionTimeMs: time.Since(start).Milliseconds(),
			}
			if scanErr != nil {
				res.Error = scanErr.Error()
			}
			results = append(results, res)
		} else {
			results = append(results, domain.QueryResult{
				StatementIndex:  stmtIdx,
				ExecutionTimeMs: time.Since(start).Milliseconds(),
			})
		}

		stmtIdx++
		if !rows.NextResultSet() {
			if rowsErr := rows.Err(); rowsErr != nil {
				results = append(results, domain.QueryResult{
					StatementIndex:  stmtIdx,
					Error:           rowsErr.Error(),
					ExecutionTimeMs: time.Since(start).Milliseconds(),
				})
			}
			break
		}
	}

	return results, nil
}

func (d *MySQLDriver) PreviewSQL(ctx context.Context, mutations []domain.RowMutation) ([]string, error) {
	var statements []string
	for _, m := range mutations {
		dbName := d.resolveDatabase(ctx, m.Schema)
		tbl := fmt.Sprintf("`%s`", escapeIdentifier(m.Table))
		if dbName != "" {
			tbl = fmt.Sprintf("`%s`.`%s`", escapeIdentifier(dbName), escapeIdentifier(m.Table))
		}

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
				stmt := fmt.Sprintf("INSERT INTO %s () VALUES ();", tbl)
				statements = append(statements, stmt)
			} else {
				var cols, vals []string
				for _, k := range sortedKeys {
					cols = append(cols, fmt.Sprintf("`%s`", escapeIdentifier(k)))
					vals = append(vals, formatSQLValue(m.Values[k]))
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
				setClauses = append(setClauses, fmt.Sprintf("`%s` = %s", escapeIdentifier(k), formatSQLValue(m.Values[k])))
			}
			if len(setClauses) == 0 {
				return nil, fmt.Errorf("no columns specified to update for table %s", m.Table)
			}
			for _, k := range sortedPKs {
				if m.PrimaryKeys[k] == nil {
					whereClauses = append(whereClauses, fmt.Sprintf("`%s` IS NULL", escapeIdentifier(k)))
				} else {
					whereClauses = append(whereClauses, fmt.Sprintf("`%s` = %s", escapeIdentifier(k), formatSQLValue(m.PrimaryKeys[k])))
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
					whereClauses = append(whereClauses, fmt.Sprintf("`%s` IS NULL", escapeIdentifier(k)))
				} else {
					whereClauses = append(whereClauses, fmt.Sprintf("`%s` = %s", escapeIdentifier(k), formatSQLValue(m.PrimaryKeys[k])))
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

func (d *MySQLDriver) ApplyMutations(ctx context.Context, mutations []domain.RowMutation) error {
	db, err := d.getDB()
	if err != nil {
		return err
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer func() {
		if tx != nil {
			_ = tx.Rollback()
		}
	}()

	for _, m := range mutations {
		dbName := d.resolveDatabase(ctx, m.Schema)
		tbl := fmt.Sprintf("`%s`", escapeIdentifier(m.Table))
		if dbName != "" {
			tbl = fmt.Sprintf("`%s`.`%s`", escapeIdentifier(dbName), escapeIdentifier(m.Table))
		}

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
				sqlStr = fmt.Sprintf("INSERT INTO %s () VALUES ()", tbl)
			} else {
				var cols, placeholders []string
				for _, k := range sortedKeys {
					cols = append(cols, fmt.Sprintf("`%s`", escapeIdentifier(k)))
					placeholders = append(placeholders, "?")
					args = append(args, m.Values[k])
				}
				sqlStr = fmt.Sprintf("INSERT INTO %s (%s) VALUES (%s)", tbl, strings.Join(cols, ", "), strings.Join(placeholders, ", "))
			}
			if _, err := tx.ExecContext(ctx, sqlStr, args...); err != nil {
				return fmt.Errorf("failed to insert: %w", err)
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
			for _, k := range sortedKeys {
				setClauses = append(setClauses, fmt.Sprintf("`%s` = ?", escapeIdentifier(k)))
				args = append(args, m.Values[k])
			}
			if len(setClauses) == 0 {
				return fmt.Errorf("no columns specified to update for table %s", m.Table)
			}
			whereClauses := formatMySQLWhereClauses(sortedPKs, m.PrimaryKeys, &args)
			if len(whereClauses) == 0 {
				return domain.ErrMissingPrimaryKey
			}
			sqlStr := fmt.Sprintf("UPDATE %s SET %s WHERE %s", tbl, strings.Join(setClauses, ", "), strings.Join(whereClauses, " AND "))
			if _, err := tx.ExecContext(ctx, sqlStr, args...); err != nil {
				return fmt.Errorf("failed to update: %w", err)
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
			whereClauses := formatMySQLWhereClauses(sortedPKs, m.PrimaryKeys, &args)
			if len(whereClauses) == 0 {
				return domain.ErrMissingPrimaryKey
			}
			sqlStr := fmt.Sprintf("DELETE FROM %s WHERE %s", tbl, strings.Join(whereClauses, " AND "))
			if _, err := tx.ExecContext(ctx, sqlStr, args...); err != nil {
				return fmt.Errorf("failed to delete: %w", err)
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit transaction: %w", err)
	}
	tx = nil
	return nil
}

func escapeIdentifier(ident string) string {
	return strings.ReplaceAll(ident, "`", "``")
}

func formatSQLValue(v interface{}) string {
	if v == nil {
		return "NULL"
	}
	switch val := v.(type) {
	case time.Time:
		if val.Nanosecond() > 0 {
			return fmt.Sprintf("'%s'", val.Format("2006-01-02 15:04:05.000000"))
		}
		return fmt.Sprintf("'%s'", val.Format("2006-01-02 15:04:05"))
	case *time.Time:
		if val == nil {
			return "NULL"
		}
		if val.Nanosecond() > 0 {
			return fmt.Sprintf("'%s'", val.Format("2006-01-02 15:04:05.000000"))
		}
		return fmt.Sprintf("'%s'", val.Format("2006-01-02 15:04:05"))
	case string:
		escaped := strings.ReplaceAll(val, "\\", "\\\\")
		escaped = strings.ReplaceAll(escaped, "'", "\\'")
		escaped = strings.ReplaceAll(escaped, "\r", "\\r")
		escaped = strings.ReplaceAll(escaped, "\n", "\\n")
		escaped = strings.ReplaceAll(escaped, "\x00", "\\0")
		return fmt.Sprintf("'%s'", escaped)
	case []byte:
		if utf8.Valid(val) {
			str := string(val)
			escaped := strings.ReplaceAll(str, "\\", "\\\\")
			escaped = strings.ReplaceAll(escaped, "'", "\\'")
			escaped = strings.ReplaceAll(escaped, "\r", "\\r")
			escaped = strings.ReplaceAll(escaped, "\n", "\\n")
			escaped = strings.ReplaceAll(escaped, "\x00", "\\0")
			return fmt.Sprintf("'%s'", escaped)
		}
		return fmt.Sprintf("0x%x", val)
	case bool:
		if val {
			return "TRUE"
		}
		return "FALSE"
	case map[string]interface{}, []interface{}:
		if b, err := json.Marshal(val); err == nil {
			return formatSQLValue(string(b))
		}
		return "NULL"
	default:
		return fmt.Sprintf("%v", val)
	}
}

func scanRows(rows *sql.Rows, cols []string, colTypes []*sql.ColumnType) ([]map[string]interface{}, error) {
	var result []map[string]interface{}
	for rows.Next() {
		values := make([]interface{}, len(cols))
		valuePtrs := make([]interface{}, len(cols))
		for i := range values {
			valuePtrs[i] = &values[i]
		}

		if err := rows.Scan(valuePtrs...); err != nil {
			return nil, err
		}

		rowMap := make(map[string]interface{})
		for i, col := range cols {
			val := values[i]
			typeName := ""
			if i < len(colTypes) && colTypes[i] != nil {
				typeName = strings.ToUpper(colTypes[i].DatabaseTypeName())
			}

			if val == nil {
				rowMap[col] = nil
				continue
			}

			switch v := val.(type) {
			case []byte:
				strVal := string(v)
				if typeName == "DATE" && len(strVal) >= 10 {
					rowMap[col] = strVal[:10]
				} else {
					rowMap[col] = strVal
				}
			case time.Time:
				if typeName == "DATE" {
					rowMap[col] = v.Format("2006-01-02")
				} else if typeName == "TIME" {
					if v.Nanosecond() > 0 {
						rowMap[col] = v.Format("15:04:05.999999")
					} else {
						rowMap[col] = v.Format("15:04:05")
					}
				} else if typeName == "DATETIME" || typeName == "TIMESTAMP" {
					if v.Nanosecond() > 0 {
						rowMap[col] = v.Format("2006-01-02 15:04:05.999999")
					} else {
						rowMap[col] = v.Format("2006-01-02 15:04:05")
					}
				} else {
					if v.Hour() == 0 && v.Minute() == 0 && v.Second() == 0 && v.Nanosecond() == 0 && strings.Contains(strings.ToLower(typeName), "date") {
						rowMap[col] = v.Format("2006-01-02")
					} else if v.Nanosecond() > 0 {
						rowMap[col] = v.Format("2006-01-02 15:04:05.999999")
					} else {
						rowMap[col] = v.Format("2006-01-02 15:04:05")
					}
				}
			default:
				if typeName == "DATE" {
					strVal := fmt.Sprintf("%v", v)
					if len(strVal) >= 10 && (strVal[4] == '-' || strVal[4] == '/') {
						rowMap[col] = strVal[:10]
					} else {
						rowMap[col] = strVal
					}
				} else {
					rowMap[col] = val
				}
			}
		}
		result = append(result, rowMap)
	}
	return result, rows.Err()
}

func (d *MySQLDriver) GetSchemaCompletion(ctx context.Context, schema string) (map[string][]string, error) {
	d.mu.RLock()
	defer d.mu.RUnlock()

	dbName := d.resolveDatabase(ctx, schema)
	query := `
		SELECT TABLE_NAME, COLUMN_NAME 
		FROM information_schema.COLUMNS 
		WHERE TABLE_SCHEMA = ? 
		ORDER BY TABLE_NAME, ORDINAL_POSITION
	`
	rows, err := d.db.QueryContext(ctx, query, dbName)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make(map[string][]string)
	for rows.Next() {
		var tbl, col string
		if err := rows.Scan(&tbl, &col); err != nil {
			return nil, err
		}
		result[tbl] = append(result[tbl], col)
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

func (d *MySQLDriver) DumpDatabase(ctx context.Context, version string, includeStructure, includeData, noOwner, clean, compress bool) (string, error) {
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

func (d *MySQLDriver) DumpDatabaseToPath(ctx context.Context, version, targetPath, format string, includeStructure, includeData, noOwner, clean, compress bool) error {
	d.mu.RLock()
	defer d.mu.RUnlock()

	dbName := d.resolveDatabase(ctx, "")
	if dbName == "" {
		return fmt.Errorf("no database selected for dump")
	}

	if strings.HasSuffix(strings.ToLower(targetPath), ".gz") {
		compress = true
	}

	// 1. Remote SSH Streaming Dump: If connected via SSH tunnel and remote host has mysqldump
	if d.tunnel != nil && d.tunnel.HasRemoteCommand(ctx, "mysqldump") {
		domain.ReportProgress(ctx, "Discovered native mysqldump on remote server. Initiating remote stream...")

		remoteHost := d.cfg.Host
		if remoteHost == "" {
			remoteHost = "127.0.0.1"
		}
		remotePort := d.cfg.Port
		if remotePort <= 0 {
			remotePort = 3306
		}

		remoteArgs := []string{
			"mysqldump",
			"-h", remoteHost,
			"-P", fmt.Sprintf("%d", remotePort),
			"-u", d.cfg.User,
			"--quick",
			"--single-transaction",
			"--max_allowed_packet=512M",
		}
		if clean {
			remoteArgs = append(remoteArgs, "--add-drop-table")
		}
		if !includeStructure {
			remoteArgs = append(remoteArgs, "--no-create-info")
		}
		if !includeData {
			remoteArgs = append(remoteArgs, "--no-data")
		}
		remoteArgs = append(remoteArgs, dbName)

		remoteCmdStr := strings.Join(remoteArgs, " ")
		if d.cfg.Password != "" {
			escapedPwd := strings.ReplaceAll(d.cfg.Password, "'", "'\\''")
			remoteCmdStr = fmt.Sprintf("MYSQL_PWD='%s' %s", escapedPwd, remoteCmdStr)
		}

		if compress {
			remoteCmdStr = fmt.Sprintf("%s | gzip -c", remoteCmdStr)
		}

		outFile, err := os.OpenFile(targetPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
		if err != nil {
			return fmt.Errorf("failed to create target file: %w", err)
		}
		defer outFile.Close()

		domain.ReportProgress(ctx, "Executing remote mysqldump stream...")
		err = d.tunnel.StreamRemoteCommand(ctx, remoteCmdStr, outFile, func(bytesWritten, speedBytesPerSec int64) {
			domain.ReportProgress(ctx, fmt.Sprintf("Streaming from remote: %s (%s/s)", formatBytes(bytesWritten), formatBytes(speedBytesPerSec)))
		})
		if err == nil {
			domain.ReportProgress(ctx, fmt.Sprintf("Remote backup completed successfully: %s", targetPath))
			return nil
		}
		domain.ReportProgress(ctx, fmt.Sprintf("Remote stream encountered an error (%v). Falling back to local pipeline...", err))
		_ = outFile.Truncate(0)
		_, _ = outFile.Seek(0, io.SeekStart)
	}

	// 2. Local native mysqldump fallback
	if dumpPath, err := locateMySQLBinary("mysqldump", version); err == nil {
		domain.ReportProgress(ctx, fmt.Sprintf("Starting local native mysqldump via %s...", dumpPath))
		host := d.cfg.Host
		port := d.cfg.Port
		if port <= 0 {
			port = 3306
		}
		if d.tunnel != nil {
			remoteAddr := fmt.Sprintf("%s:%d", host, port)
			localPort, closeTunnel, err := d.tunnel.ForwardLocal(remoteAddr)
			if err == nil {
				defer closeTunnel()
				host = "127.0.0.1"
				port = localPort
			}
		}

		args := []string{
			"-h", host,
			"-P", fmt.Sprintf("%d", port),
			"-u", d.cfg.User,
			"--quick",
			"--single-transaction",
			"--max_allowed_packet=512M",
		}
		if clean {
			args = append(args, "--add-drop-table")
		}
		if !includeStructure {
			args = append(args, "--no-create-info")
		}
		if !includeData {
			args = append(args, "--no-data")
		}
		args = append(args, dbName)

		cmd := exec.CommandContext(ctx, dumpPath, args...)
		cmd.Env = append(os.Environ(), fmt.Sprintf("MYSQL_PWD=%s", d.cfg.Password))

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
			domain.ReportProgress(ctx, fmt.Sprintf("Local mysqldump completed successfully: %s", targetPath))
			return nil
		}
		if gw != nil {
			_ = gw.Close()
		}
		domain.ReportProgress(ctx, "Local mysqldump failed, falling back to streaming generator...")
	}

	// 3. Built-in Streaming Generator (Zero Memory, direct-to-disk)
	return d.streamSQLDumpToFile(ctx, dbName, version, targetPath, includeStructure, includeData, clean, compress)
}

func (d *MySQLDriver) streamSQLDumpToFile(ctx context.Context, dbName, version, targetPath string, includeStructure, includeData, clean, compress bool) error {
	tables, err := d.GetTables(ctx, dbName)
	if err != nil {
		return err
	}

	var targetVer string
	if version != "" && version != "auto" {
		targetVer = fmt.Sprintf("MySQL/MariaDB %s", version)
	} else {
		serverVer, _ := d.GetServerVersion(ctx)
		if serverVer != "" {
			targetVer = fmt.Sprintf("Auto-detected (%s)", serverVer)
		} else {
			targetVer = "Standard Compatibility"
		}
	}

	domain.ReportProgress(ctx, fmt.Sprintf("Streaming SQL dump for %s (%s)...", dbName, targetVer))
	domain.ReportProgress(ctx, fmt.Sprintf("Found %d tables to export.", len(tables)))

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

	_, _ = bw.WriteString(fmt.Sprintf("-- GoDBPlus MySQL Dump\n-- Database: %s\n-- Target Version: %s\n-- Generated: %s\n\n",
		dbName, targetVer, time.Now().Format(time.RFC3339)))
	_, _ = bw.WriteString("SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\nSET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';\n\n")

	for i, t := range tables {
		if t.Type == "VIEW" {
			continue
		}
		tableName := t.Name
		domain.ReportProgress(ctx, fmt.Sprintf("Dumping table [%d/%d]: %s", i+1, len(tables), tableName))

		if clean {
			_, _ = bw.WriteString(fmt.Sprintf("DROP TABLE IF EXISTS `%s`;\n", escapeIdentifier(tableName)))
		}

		if includeStructure {
			var tblName, createSQL string
			err := d.db.QueryRowContext(ctx, fmt.Sprintf("SHOW CREATE TABLE `%s`.`%s`", escapeIdentifier(dbName), escapeIdentifier(tableName))).Scan(&tblName, &createSQL)
			if err == nil {
				// Backward-compatibility: MySQL 5.7 does not support utf8mb4_0900 collations
				if version == "5.7" {
					createSQL = strings.ReplaceAll(createSQL, "utf8mb4_0900_ai_ci", "utf8mb4_unicode_ci")
					createSQL = strings.ReplaceAll(createSQL, "utf8mb4_0900_bin", "utf8mb4_bin")
				}
				_, _ = bw.WriteString(createSQL + ";\n\n")
			}
		}

		if includeData {
			dataRows, err := d.db.QueryContext(ctx, fmt.Sprintf("SELECT * FROM `%s`.`%s`", escapeIdentifier(dbName), escapeIdentifier(tableName)))
			if err == nil {
				cols, _ := dataRows.Columns()
				if len(cols) > 0 {
					colNames := make([]string, len(cols))
					for i, c := range cols {
						colNames[i] = fmt.Sprintf("`%s`", escapeIdentifier(c))
					}
					header := fmt.Sprintf("INSERT INTO `%s` (%s) VALUES\n", escapeIdentifier(tableName), strings.Join(colNames, ", "))

					values := make([]interface{}, len(cols))
					valuePtrs := make([]interface{}, len(cols))
					for i := range values {
						valuePtrs[i] = &values[i]
					}

					_, _ = bw.WriteString(fmt.Sprintf("LOCK TABLES `%s` WRITE;\n", escapeIdentifier(tableName)))

					batchCount := 0
					totalRows := 0
					const maxRowsPerInsert = 500
					var rowScanErr error

					for dataRows.Next() {
						if err := dataRows.Scan(valuePtrs...); err != nil {
							rowScanErr = err
							break
						}

						valStrs := make([]string, len(cols))
						for i := range cols {
							valStrs[i] = formatSQLValue(values[i])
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
						totalRows++
					}
					if rowScanErr == nil {
						rowScanErr = dataRows.Err()
					}
					dataRows.Close()
					if rowScanErr != nil {
						return fmt.Errorf("failed dumping data from %s.%s: %w", dbName, tableName, rowScanErr)
					}

					if batchCount > 0 {
						_, _ = bw.WriteString(";\n")
					}
					_, _ = bw.WriteString("UNLOCK TABLES;\n\n")
				} else {
					dataRows.Close()
				}
			}
		}
		_ = bw.Flush()
	}

	_, _ = bw.WriteString("SET FOREIGN_KEY_CHECKS = 1;\n")
	if err := bw.Flush(); err != nil {
		return fmt.Errorf("failed flushing mysql dump buffer: %w", err)
	}
	if gw != nil {
		if err := gw.Close(); err != nil {
			return fmt.Errorf("failed finalizing mysql gzip dump: %w", err)
		}
	}

	domain.ReportProgress(ctx, fmt.Sprintf("SQL dump completed successfully: %s", targetPath))
	return nil
}

func (d *MySQLDriver) DumpDatabaseCustom(ctx context.Context, format, version string, clean, noOwner bool) (string, error) {
	return "", fmt.Errorf("custom binary dump format is only supported for PostgreSQL engines")
}

func (d *MySQLDriver) RestoreDatabaseCustom(ctx context.Context, version, base64Content string, clean, noOwner bool) (string, error) {
	return "", fmt.Errorf("custom binary dump restore is only supported for PostgreSQL engines")
}

func (d *MySQLDriver) RestoreDatabase(ctx context.Context, version, sqlContent string) error {
	d.mu.RLock()
	defer d.mu.RUnlock()

	if d.db == nil {
		return fmt.Errorf("mysql connection is closed")
	}

	dbName := d.resolveDatabase(ctx, "")
	if dbName != "" {
		_, _ = d.db.ExecContext(ctx, fmt.Sprintf("USE `%s`", escapeIdentifier(dbName)))
	}

	// 1. Try mysql client CLI if installed
	if mysqlPath, err := locateMySQLBinary("mysql", version); err == nil {
		host := d.cfg.Host
		port := d.cfg.Port
		if port <= 0 {
			port = 3306
		}
		if d.tunnel != nil {
			remoteAddr := fmt.Sprintf("%s:%d", host, port)
			localPort, closeTunnel, err := d.tunnel.ForwardLocal(remoteAddr)
			if err == nil {
				defer closeTunnel()
				host = "127.0.0.1"
				port = localPort
			}
		}

		args := []string{
			"-h", host,
			"-P", fmt.Sprintf("%d", port),
			"-u", d.cfg.User,
			"--max_allowed_packet=512M",
		}
		if dbName != "" {
			args = append(args, dbName)
		}

		domain.ReportProgress(ctx, fmt.Sprintf("Starting native mysql restore via %s...", mysqlPath))
		cmd := exec.CommandContext(ctx, mysqlPath, args...)
		cmd.Env = append(os.Environ(), fmt.Sprintf("MYSQL_PWD=%s", d.cfg.Password))
		cmd.Stdin = strings.NewReader(sqlContent)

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
			domain.ReportProgress(ctx, "Native mysql restore completed successfully.")
			return nil
		}
	}

	// 2. Direct streaming execution via single pinned connection
	domain.ReportProgress(ctx, fmt.Sprintf("Executing SQL restore script into %s...", dbName))
	count, err := d.execMySQLStream(ctx, dbName, strings.NewReader(sqlContent))
	if err != nil {
		return err
	}
	domain.ReportProgress(ctx, fmt.Sprintf("SQL restore completed: %d statements executed successfully.", count))
	return nil
}

func (d *MySQLDriver) execMySQLStream(ctx context.Context, dbName string, reader io.Reader) (int, error) {
	conn, err := d.db.Conn(ctx)
	if err != nil {
		return 0, fmt.Errorf("failed to acquire mysql connection: %w", err)
	}
	defer conn.Close()

	if dbName != "" {
		if _, err := conn.ExecContext(ctx, fmt.Sprintf("USE `%s`", escapeIdentifier(dbName))); err != nil {
			return 0, fmt.Errorf("failed to select database %s: %w", dbName, err)
		}
	}

	// Ensure foreign key & unique checks are disabled on this exact pinned session during restore
	_, _ = conn.ExecContext(ctx, "SET FOREIGN_KEY_CHECKS = 0")
	_, _ = conn.ExecContext(ctx, "SET UNIQUE_CHECKS = 0")
	defer func() {
		_, _ = conn.ExecContext(context.Background(), "SET UNIQUE_CHECKS = 1")
		_, _ = conn.ExecContext(context.Background(), "SET FOREIGN_KEY_CHECKS = 1")
	}()

	return sqlutil.ExecuteStream(ctx, conn, reader, func(executed, _ int) {
		domain.ReportProgress(ctx, fmt.Sprintf("Restoring: %d statements executed...", executed))
	})
}

func (d *MySQLDriver) RestoreDatabaseFromFile(ctx context.Context, version, filePath string) error {
	if _, err := d.getDB(); err != nil {
		return err
	}

	d.mu.RLock()
	cfg := d.cfg
	tunnel := d.tunnel
	d.mu.RUnlock()

	dbName := d.resolveDatabase(ctx, "")

	file, err := os.Open(filePath)
	if err != nil {
		return fmt.Errorf("failed to open file for restore: %w", err)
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

	// 1. Try mysql client CLI if installed
	if mysqlPath, err := locateMySQLBinary("mysql", version); err == nil {
		host := cfg.Host
		port := cfg.Port
		if port <= 0 {
			port = 3306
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
			"-P", fmt.Sprintf("%d", port),
			"-u", cfg.User,
			"--max_allowed_packet=512M",
		}
		if dbName != "" {
			args = append(args, dbName)
		}

		domain.ReportProgress(ctx, fmt.Sprintf("Starting native mysql restore via %s...", mysqlPath))
		cmd := exec.CommandContext(ctx, mysqlPath, args...)
		cmd.Env = append(os.Environ(), fmt.Sprintf("MYSQL_PWD=%s", cfg.Password))
		cmd.Stdin = reader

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
			domain.ReportProgress(ctx, "Native mysql restore completed successfully.")
			return nil
		}

		// Reset reader for direct streaming fallback if CLI failed
		if _, seekErr := file.Seek(0, io.SeekStart); seekErr == nil {
			if strings.HasSuffix(strings.ToLower(filePath), ".gz") {
				if gr, gzErr := gzip.NewReader(file); gzErr == nil {
					defer gr.Close()
					reader = gr
				}
			} else {
				reader = file
			}
		}
	}

	// 2. Direct streaming execution via single pinned connection
	domain.ReportProgress(ctx, fmt.Sprintf("Executing SQL restore stream into %s...", dbName))
	count, err := d.execMySQLStream(ctx, dbName, reader)
	if err != nil {
		return err
	}
	domain.ReportProgress(ctx, fmt.Sprintf("SQL restore completed: %d statements executed successfully.", count))
	return nil
}

func locateMySQLBinary(binaryName, version string) (string, error) {
	var candidates []string

	if version != "" && version != "auto" {
		cleanVer := strings.TrimPrefix(version, "mysql@")
		cleanVer = strings.TrimPrefix(cleanVer, "mariadb@")
		candidates = append(candidates,
			fmt.Sprintf("/opt/homebrew/opt/mysql@%s/bin/%s", cleanVer, binaryName),
			fmt.Sprintf("/usr/local/opt/mysql@%s/bin/%s", cleanVer, binaryName),
			fmt.Sprintf("/opt/homebrew/opt/mariadb@%s/bin/%s", cleanVer, binaryName),
			fmt.Sprintf("/usr/local/opt/mariadb@%s/bin/%s", cleanVer, binaryName),
		)
	}

	if path, err := exec.LookPath(binaryName); err == nil {
		candidates = append(candidates, path)
	}

	// MariaDB aliases
	if binaryName == "mysqldump" {
		if path, err := exec.LookPath("mariadb-dump"); err == nil {
			candidates = append(candidates, path)
		}
	} else if binaryName == "mysql" {
		if path, err := exec.LookPath("mariadb"); err == nil {
			candidates = append(candidates, path)
		}
	}

	candidates = append(candidates,
		fmt.Sprintf("/opt/homebrew/opt/mysql/bin/%s", binaryName),
		fmt.Sprintf("/usr/local/opt/mysql/bin/%s", binaryName),
		fmt.Sprintf("/opt/homebrew/opt/mariadb/bin/%s", binaryName),
		fmt.Sprintf("/usr/local/opt/mariadb/bin/%s", binaryName),
		fmt.Sprintf("/opt/homebrew/bin/%s", binaryName),
		fmt.Sprintf("/usr/local/bin/%s", binaryName),
		fmt.Sprintf("/usr/bin/%s", binaryName),
		fmt.Sprintf("/Applications/MAMP/Library/bin/%s", binaryName),
		fmt.Sprintf("/Applications/XAMPP/xamppfiles/bin/%s", binaryName),
		fmt.Sprintf("/opt/lampp/bin/%s", binaryName),
	)

	for _, p := range candidates {
		if fi, err := os.Stat(p); err == nil && !fi.IsDir() {
			return p, nil
		}
	}

	return "", fmt.Errorf("%s executable not found", binaryName)
}

