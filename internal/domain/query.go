package domain

import "time"

type SortDirection string

const (
	SortAsc  SortDirection = "ASC"
	SortDesc SortDirection = "DESC"
)

type SortClause struct {
	Column    string        `json:"column"`
	Direction SortDirection `json:"direction"`
}

type FilterCondition struct {
	Column   string `json:"column"`
	Operator string `json:"operator"` // "=", "!=", ">", "<", ">=", "<=", "LIKE", "ILIKE", "IN", "IS NULL", "IS NOT NULL"
	Value    string `json:"value"`
}

type DataRequest struct {
	Schema   string            `json:"schema,omitempty"`
	Table    string            `json:"table"`
	Page     int               `json:"page"`
	PageSize int               `json:"pageSize"`
	Filters  []FilterCondition `json:"filters,omitempty"`
	Sorts    []SortClause      `json:"sorts,omitempty"`
}

type ColumnMetadata struct {
	Name         string `json:"name"`
	DatabaseType string `json:"databaseType"`
	GoType       string `json:"goType"`
}

type DataResponse struct {
	Columns         []ColumnMetadata         `json:"columns"`
	Rows            []map[string]interface{} `json:"rows"`
	TotalRows       int64                    `json:"totalRows"`
	Page            int                      `json:"page"`
	PageSize        int                      `json:"pageSize"`
	ExecutionTimeMs int64                    `json:"executionTimeMs"`
}

type QueryResult struct {
	StatementIndex  int                      `json:"statementIndex"`
	Columns         []ColumnMetadata         `json:"columns"`
	Rows            []map[string]interface{} `json:"rows"`
	RowsAffected    int64                    `json:"rowsAffected"`
	LastInsertID    int64                    `json:"lastInsertId"`
	ExecutionTimeMs int64                    `json:"executionTimeMs"`
	Error           string                   `json:"error,omitempty"`
}

type SavedQuery struct {
	ID           string    `json:"id"`
	Title        string    `json:"title"`
	QueryText    string    `json:"queryText"`
	Driver       string    `json:"driver"`
	DatabaseName string    `json:"databaseName"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
}
