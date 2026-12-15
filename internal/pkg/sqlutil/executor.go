package sqlutil

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"
)

var goTimestampRegex = regexp.MustCompile(`(?i)([,(]\s*)(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s*\+\d{4}\s+[A-Za-z]+(\s*[,)])`)

// SanitizeStatement cleans known syntax issues like raw unquoted Go time.Time strings
func SanitizeStatement(stmt string) string {
	if !strings.Contains(stmt, " UTC") && !strings.Contains(stmt, "+0000") {
		return stmt
	}
	for i := 0; i < 2 && goTimestampRegex.MatchString(stmt); i++ {
		stmt = goTimestampRegex.ReplaceAllString(stmt, "$1'$2'$3")
	}
	return stmt
}

// Execer is the minimal database interface required for query execution.
type Execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

// ExecuteStream reads SQL from reader, splits into statements, and executes them in sequence.
// When db is *sql.DB, it pins a single *sql.Conn so session-level statements (USE, SET FOREIGN_KEY_CHECKS) persist.
func ExecuteStream(ctx context.Context, db Execer, reader io.Reader, progressFn func(executed int, totalEstimate int)) (int, error) {
	execTarget := db
	if sqlDB, ok := db.(*sql.DB); ok {
		conn, err := sqlDB.Conn(ctx)
		if err != nil {
			return 0, fmt.Errorf("failed to acquire dedicated SQL connection: %w", err)
		}
		defer conn.Close()
		execTarget = conn
	}

	splitter := NewStatementSplitter(reader)
	executed := 0
	lastProgress := time.Now()

	var batchBuilder strings.Builder
	batchCount := 0
	const maxBatchBytes = 256 * 1024 // 256 KB max per batch
	const maxBatchCount = 50         // 50 statements max per batch

	flushBatch := func() error {
		if batchCount == 0 {
			return nil
		}
		batchSQL := batchBuilder.String()
		batchBuilder.Reset()
		currentBatchCount := batchCount
		batchCount = 0

		if _, err := execTarget.ExecContext(ctx, batchSQL); err != nil {
			return fmt.Errorf("failed executing SQL batch around statement %d: %w", executed+1, err)
		}
		executed += currentBatchCount

		if progressFn != nil && time.Since(lastProgress) > 300*time.Millisecond {
			progressFn(executed, 0)
			lastProgress = time.Now()
		}
		return nil
	}

	for {
		if err := ctx.Err(); err != nil {
			return executed, err
		}

		stmt, err := splitter.NextStatement()
		if err != nil {
			if err == io.EOF {
				break
			}
			return executed, err
		}

		trimmed := strings.TrimSpace(stmt)
		if trimmed == "" {
			continue
		}
		trimmed = SanitizeStatement(trimmed)

		// Some statements like DELIMITER, or large statements (e.g. > maxBatchBytes) should execute individually
		upper := strings.ToUpper(trimmed)
		isDDL := strings.HasPrefix(upper, "CREATE ") ||
			strings.HasPrefix(upper, "ALTER ") ||
			strings.HasPrefix(upper, "DROP ") ||
			strings.HasPrefix(upper, "LOCK ") ||
			strings.HasPrefix(upper, "UNLOCK ") ||
			strings.HasPrefix(upper, "SET ") ||
			strings.HasPrefix(trimmed, "/*!") ||
			len(trimmed) > maxBatchBytes/2

		if isDDL {
			// Flush any pending batch first
			if err := flushBatch(); err != nil {
				return executed, err
			}
			// Execute DDL statement individually
			if _, err := execTarget.ExecContext(ctx, trimmed); err != nil {
				return executed, fmt.Errorf("error executing statement %d (%s...): %w", executed+1, truncate(trimmed, 60), err)
			}
			executed++
			if progressFn != nil && time.Since(lastProgress) > 300*time.Millisecond {
				progressFn(executed, 0)
				lastProgress = time.Now()
			}
			continue
		}

		// Append to batch
		batchBuilder.WriteString(trimmed)
		batchBuilder.WriteString(";\n")
		batchCount++

		if batchBuilder.Len() >= maxBatchBytes || batchCount >= maxBatchCount {
			if err := flushBatch(); err != nil {
				return executed, err
			}
		}
	}

	// Flush remaining batch
	if err := flushBatch(); err != nil {
		return executed, err
	}

	if progressFn != nil {
		progressFn(executed, 0)
	}

	return executed, nil
}

func truncate(s string, maxLen int) string {
	s = strings.ReplaceAll(s, "\n", " ")
	s = strings.ReplaceAll(s, "\r", "")
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen] + "..."
}
