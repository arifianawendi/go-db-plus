package postgres

import (
	"context"
	"math/big"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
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

func TestFormatSQLValuePG(t *testing.T) {
	uuidBytes := [16]byte{1, 160, 244, 255, 204, 54, 113, 124, 174, 29, 128, 84, 192, 13, 249, 142}
	if got := formatSQLValuePG(uuidBytes); got != "'01a0f4ff-cc36-717c-ae1d-8054c00df98e'" {
		t.Errorf("UUID [16]byte failed: got %s", got)
	}

	pgUUID := pgtype.UUID{Bytes: uuidBytes, Valid: true}
	if got := formatSQLValuePG(pgUUID); got != "'01a0f4ff-cc36-717c-ae1d-8054c00df98e'" {
		t.Errorf("pgtype.UUID failed: got %s", got)
	}

	if got := formatSQLValuePG(pgtype.UUID{Valid: false}); got != "NULL" {
		t.Errorf("invalid pgtype.UUID should be NULL, got %s", got)
	}

	if got := formatSQLValuePG([]byte{0xde, 0xad, 0xbe, 0xef}); got != "'\\xdeadbeef'" {
		t.Errorf("bytea failed: got %s", got)
	}

	if got := formatSQLValuePGWithType(uuidBytes[:], "uuid"); got != "'01a0f4ff-cc36-717c-ae1d-8054c00df98e'" {
		t.Errorf("uuid []byte with colType failed: got %s", got)
	}

	if got := formatSQLValuePG(map[string]interface{}{"role": "admin"}); got != "'{\"role\":\"admin\"}'" {
		t.Errorf("jsonb map failed: got %s", got)
	}

	num := pgtype.Numeric{Int: big.NewInt(12345), Exp: -2, Valid: true}
	if got := formatSQLValuePG(num); got != "123.45" {
		t.Errorf("pgtype.Numeric failed: got %s", got)
	}

	if got := formatSQLValuePG([]string{"a", "b,c"}); got != "'{\"a\",\"b,c\"}'" {
		t.Errorf("[]string array failed: got %s", got)
	}

	if got := formatSQLValuePG([]int64{10, 20}); got != "'{10,20}'" {
		t.Errorf("[]int64 array failed: got %s", got)
	}

	dt := time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC)
	if got := formatSQLValuePGWithType(dt, "date"); got != "'2026-12-15'" {
		t.Errorf("date formatting failed: got %s", got)
	}

	if got := formatSQLValuePG("O'Reilly"); got != "'O''Reilly'" {
		t.Errorf("string escaping failed: got %s", got)
	}
}

func TestPostgresPreviewSQLNullWhereAndEmptyUpdate(t *testing.T) {
	d := &PostgresDriver{}
	ctx := context.Background()

	stmts, err := d.PreviewSQL(ctx, []domain.RowMutation{
		{
			Type:        domain.MutationUpdate,
			Table:       "logs",
			Schema:      "public",
			PrimaryKeys: map[string]interface{}{"id": 10, "deleted_at": nil},
			Values:      map[string]interface{}{"msg": "updated"},
		},
		{
			Type:        domain.MutationDelete,
			Table:       "logs",
			Schema:      "public",
			PrimaryKeys: map[string]interface{}{"id": 10, "deleted_at": nil},
		},
	})
	if err != nil {
		t.Fatalf("PreviewSQL failed: %v", err)
	}
	if stmts[0] != `UPDATE "public"."logs" SET "msg" = 'updated' WHERE "deleted_at" IS NULL AND "id" = 10;` {
		t.Errorf("Unexpected UPDATE with NULL where: %s", stmts[0])
	}
	if stmts[1] != `DELETE FROM "public"."logs" WHERE "deleted_at" IS NULL AND "id" = 10;` {
		t.Errorf("Unexpected DELETE with NULL where: %s", stmts[1])
	}

	_, err = d.PreviewSQL(ctx, []domain.RowMutation{
		{
			Type:        domain.MutationUpdate,
			Table:       "logs",
			PrimaryKeys: map[string]interface{}{"id": 10},
			Values:      map[string]interface{}{},
		},
	})
	if err == nil {
		t.Fatalf("Expected error for empty UPDATE values, got nil")
	}
}
