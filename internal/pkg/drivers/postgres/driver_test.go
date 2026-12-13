package postgres

import (
	"context"
	"testing"

	"godbplus/internal/domain"
)

func TestPostgresPreviewSQL(t *testing.T) {
	d := &PostgresDriver{}
	ctx := context.Background()

	mutations := []domain.RowMutation{
		{
			Type:   domain.MutationInsert,
			Table:  "products",
			Schema: "public",
			Values: map[string]interface{}{
				"title": "Mechanical Keyboard",
				"price": 129.99,
			},
		},
		{
			Type:   domain.MutationUpdate,
			Table:  "products",
			Schema: "public",
			PrimaryKeys: map[string]interface{}{
				"id": "prod-101",
			},
			Values: map[string]interface{}{
				"price": 99.99,
			},
		},
		{
			Type:   domain.MutationDelete,
			Table:  "products",
			Schema: "public",
			PrimaryKeys: map[string]interface{}{
				"id": "prod-102",
			},
		},
	}

	statements, err := d.PreviewSQL(ctx, mutations)
	if err != nil {
		t.Fatalf("PreviewSQL failed: %v", err)
	}

	if len(statements) != 3 {
		t.Fatalf("Expected 3 statements, got %d", len(statements))
	}

	if statements[0] != "INSERT INTO \"public\".\"products\" (\"price\", \"title\") VALUES (129.99, 'Mechanical Keyboard');" {
		t.Errorf("Unexpected insert statement: %s", statements[0])
	}
	if statements[1] != "UPDATE \"public\".\"products\" SET \"price\" = 99.99 WHERE \"id\" = 'prod-101';" {
		t.Errorf("Unexpected update statement: %s", statements[1])
	}
	if statements[2] != "DELETE FROM \"public\".\"products\" WHERE \"id\" = 'prod-102';" {
		t.Errorf("Unexpected delete statement: %s", statements[2])
	}

	// Test empty values (DEFAULT VALUES) and _tempKey ignored
	tempKeyMutations := []domain.RowMutation{
		{
			Type:   domain.MutationInsert,
			Table:  "products",
			Schema: "public",
			Values: map[string]interface{}{
				"_tempKey": "new_12345",
			},
		},
		{
			Type:   domain.MutationInsert,
			Table:  "products",
			Schema: "public",
			Values: map[string]interface{}{
				"_tempKey": "new_12345",
				"title":    "New Item",
			},
		},
	}
	tempKeyStmts, err := d.PreviewSQL(ctx, tempKeyMutations)
	if err != nil {
		t.Fatalf("PreviewSQL for tempKeyMutations failed: %v", err)
	}
	if len(tempKeyStmts) != 2 {
		t.Fatalf("Expected 2 statements, got %d", len(tempKeyStmts))
	}
	if tempKeyStmts[0] != "INSERT INTO \"public\".\"products\" DEFAULT VALUES;" {
		t.Errorf("Expected DEFAULT VALUES statement, got %s", tempKeyStmts[0])
	}
	if tempKeyStmts[1] != "INSERT INTO \"public\".\"products\" (\"title\") VALUES ('New Item');" {
		t.Errorf("Expected insert statement without _tempKey, got %s", tempKeyStmts[1])
	}

	// Test missing primary key for delete
	invalidMutations := []domain.RowMutation{
		{
			Type:        domain.MutationDelete,
			Table:       "products",
			PrimaryKeys: map[string]interface{}{},
		},
	}
	_, err = d.PreviewSQL(ctx, invalidMutations)
	if err != domain.ErrMissingPrimaryKey {
		t.Errorf("Expected ErrMissingPrimaryKey, got %v", err)
	}
}
