package mysql

import (
	"context"
	"testing"

	mysqlDriver "github.com/go-sql-driver/mysql"
	"godbplus/internal/domain"
)

func TestMySQLPreviewSQL(t *testing.T) {
	d := &MySQLDriver{}
	ctx := context.Background()

	mutations := []domain.RowMutation{
		{
			Type:   domain.MutationInsert,
			Table:  "users",
			Schema: "mydb",
			Values: map[string]interface{}{
				"name":  "Alice",
				"email": "alice@example.com",
				"age":   28,
			},
		},
		{
			Type:   domain.MutationUpdate,
			Table:  "users",
			Schema: "mydb",
			PrimaryKeys: map[string]interface{}{
				"id": 1,
			},
			Values: map[string]interface{}{
				"name": "Alice Bob",
			},
		},
		{
			Type:   domain.MutationDelete,
			Table:  "users",
			Schema: "mydb",
			PrimaryKeys: map[string]interface{}{
				"id": 2,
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

	if statements[0] != "INSERT INTO `mydb`.`users` (`age`, `email`, `name`) VALUES (28, 'alice@example.com', 'Alice');" {
		t.Errorf("Unexpected insert statement: %s", statements[0])
	}
	if statements[1] != "UPDATE `mydb`.`users` SET `name` = 'Alice Bob' WHERE `id` = 1;" {
		t.Errorf("Unexpected update statement: %s", statements[1])
	}
	if statements[2] != "DELETE FROM `mydb`.`users` WHERE `id` = 2;" {
		t.Errorf("Unexpected delete statement: %s", statements[2])
	}

	// Test empty values and _tempKey ignored
	tempKeyMutations := []domain.RowMutation{
		{
			Type:   domain.MutationInsert,
			Table:  "users",
			Schema: "mydb",
			Values: map[string]interface{}{
				"_tempKey": "new_12345",
			},
		},
		{
			Type:   domain.MutationInsert,
			Table:  "users",
			Schema: "mydb",
			Values: map[string]interface{}{
				"_tempKey": "new_12345",
				"name":     "Bob",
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
	if tempKeyStmts[0] != "INSERT INTO `mydb`.`users` () VALUES ();" {
		t.Errorf("Expected () VALUES () statement, got %s", tempKeyStmts[0])
	}
	if tempKeyStmts[1] != "INSERT INTO `mydb`.`users` (`name`) VALUES ('Bob');" {
		t.Errorf("Expected insert statement without _tempKey, got %s", tempKeyStmts[1])
	}

	// Test missing primary key for update
	invalidMutations := []domain.RowMutation{
		{
			Type:        domain.MutationUpdate,
			Table:       "users",
			PrimaryKeys: map[string]interface{}{},
			Values:      map[string]interface{}{"name": "test"},
		},
	}
	_, err = d.PreviewSQL(ctx, invalidMutations)
	if err != domain.ErrMissingPrimaryKey {
		t.Errorf("Expected ErrMissingPrimaryKey, got %v", err)
	}
}

func TestMySQLPasswordWithSpecialChars(t *testing.T) {
	testPasswords := []string{
		"p@ss#word!123",
		"@admin#123!",
		"pass@@##!!123",
		"p@ss(word)#123!",
		"secret@127.0.0.1#!",
	}

	for _, pwd := range testPasswords {
		cfg := mysqlDriver.NewConfig()
		cfg.User = "root"
		cfg.Passwd = pwd
		cfg.Net = "mysql+ssh+550e8400-e29b-41d4-a716-446655440000"
		cfg.Addr = "127.0.0.1:3306"
		cfg.DBName = "mydb"


		dsn := cfg.FormatDSN()
		t.Logf("Password: %q -> DSN: %s", pwd, dsn)

		parsedCfg, err := mysqlDriver.ParseDSN(dsn)
		if err != nil {
			t.Errorf("Failed to parse DSN for password %q: %v", pwd, err)
			continue
		}

		if parsedCfg.Passwd != pwd {
			t.Errorf("Password mismatch for %q! Got %q", pwd, parsedCfg.Passwd)
		}
	}
}

func TestLocateMySQLBinary(t *testing.T) {
	// Should not panic, returns path or error gracefully
	versions := []string{"auto", "8.4", "8.0", "5.7", "11.4", "10.11"}
	for _, v := range versions {
		path, err := locateMySQLBinary("mysqldump", v)
		t.Logf("mysqldump for version %s: path=%q, err=%v", v, path, err)
	}
}

func TestMySQLPreviewSQLNullWhereAndJSON(t *testing.T) {
	d := &MySQLDriver{}
	ctx := context.Background()

	stmts, err := d.PreviewSQL(ctx, []domain.RowMutation{
		{
			Type:        domain.MutationUpdate,
			Table:       "events",
			Schema:      "mydb",
			PrimaryKeys: map[string]interface{}{"id": 5, "note": nil},
			Values:      map[string]interface{}{"meta": map[string]interface{}{"ok": true}},
		},
	})
	if err != nil {
		t.Fatalf("PreviewSQL failed: %v", err)
	}
	if stmts[0] != "UPDATE `mydb`.`events` SET `meta` = '{\"ok\":true}' WHERE `id` = 5 AND `note` IS NULL;" {
		t.Errorf("Unexpected MySQL UPDATE with NULL/JSON: %s", stmts[0])
	}

	_, err = d.PreviewSQL(ctx, []domain.RowMutation{
		{
			Type:        domain.MutationUpdate,
			Table:       "events",
			PrimaryKeys: map[string]interface{}{"id": 5},
			Values:      map[string]interface{}{},
		},
	})
	if err == nil {
		t.Fatalf("Expected error for empty MySQL UPDATE values, got nil")
	}
}

