package sqlutil

import (
	"reflect"
	"testing"
)

func TestDeduplicateColumnNames(t *testing.T) {
	tests := []struct {
		name  string
		input []string
		want  []string
	}{
		{
			name:  "all unique",
			input: []string{"id", "name", "email"},
			want:  []string{"id", "name", "email"},
		},
		{
			name:  "join duplicates",
			input: []string{"id", "name", "id", "created_at", "id", "created_at"},
			want:  []string{"id", "name", "id_2", "created_at", "id_3", "created_at_2"},
		},
		{
			name:  "collision with existing suffixed column",
			input: []string{"id", "id_2", "id"},
			want:  []string{"id", "id_2", "id_3"},
		},
		{
			name:  "unnamed and ?column? expressions",
			input: []string{"?column?", "?column?", "", ""},
			want:  []string{"?column?", "?column?_2", "column", "column_2"},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := DeduplicateColumnNames(tc.input)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("DeduplicateColumnNames(%v) = %v, want %v", tc.input, got, tc.want)
			}
		})
	}
}
