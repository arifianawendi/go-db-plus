package domain

type TableInfo struct {
	Name      string `json:"name"`
	Schema    string `json:"schema"`
	Type      string `json:"type"` // "BASE TABLE" or "VIEW"
	RowCount  int64  `json:"rowCount"`
	Comment   string `json:"comment,omitempty"`
}

type ColumnInfo struct {
	Name             string  `json:"name"`
	DataType         string  `json:"dataType"`
	FormattedType    string  `json:"formattedType"`
	IsNullable       bool    `json:"isNullable"`
	IsPrimaryKey     bool    `json:"isPrimaryKey"`
	DefaultValue     *string `json:"defaultValue,omitempty"`
	CharMaxLength    *int64  `json:"charMaxLength,omitempty"`
	NumericPrecision *int    `json:"numericPrecision,omitempty"`
	NumericScale     *int    `json:"numericScale,omitempty"`
	Comment          string  `json:"comment,omitempty"`
	Extra            string  `json:"extra,omitempty"` // e.g. auto_increment
}

type IndexInfo struct {
	Name      string   `json:"name"`
	Columns   []string `json:"columns"`
	IsUnique  bool     `json:"isUnique"`
	IsPrimary bool     `json:"isPrimary"`
	IndexType string   `json:"indexType"` // BTREE, GIN, HASH, etc.
}

type ForeignKeyInfo struct {
	Name          string `json:"name"`
	ColumnName    string `json:"columnName"`
	ForeignTable  string `json:"foreignTable"`
	ForeignColumn string `json:"foreignColumn"`
	OnUpdate      string `json:"onUpdate"`
	OnDelete      string `json:"onDelete"`
}

type TableStructure struct {
	Table       TableInfo        `json:"table"`
	Columns     []ColumnInfo     `json:"columns"`
	Indexes     []IndexInfo      `json:"indexes"`
	ForeignKeys []ForeignKeyInfo `json:"foreignKeys"`
	Engine      string           `json:"engine,omitempty"`    // MySQL specific
	Collation   string           `json:"collation,omitempty"` // Collation
}
