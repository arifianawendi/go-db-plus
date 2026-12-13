package domain

type MutationType string

const (
	MutationInsert MutationType = "insert"
	MutationUpdate MutationType = "update"
	MutationDelete MutationType = "delete"
)

type RowMutation struct {
	Type              MutationType           `json:"type"`
	Table             string                 `json:"table"`
	Schema            string                 `json:"schema,omitempty"`
	PrimaryKeyColumns []string               `json:"primaryKeyColumns"`
	PrimaryKeys       map[string]interface{} `json:"primaryKeys"`
	Values            map[string]interface{} `json:"values,omitempty"`
	OriginalValues    map[string]interface{} `json:"originalValues,omitempty"`
}

type PreviewSQLResult struct {
	SQLStatements []string `json:"sqlStatements"`
}
