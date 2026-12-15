package sqlutil

import (
	"io"
	"strings"
	"testing"
)

func TestStatementSplitter(t *testing.T) {
	sqlInput := `
-- GoDBPlus Sample Dump
# Another line comment
/* Header block comment */

SET NAMES utf8mb4;
/*!40101 SET @saved_cs_client = @@character_set_client */;

DROP TABLE IF EXISTS "users";
CREATE TABLE "users" (
    "id" INT PRIMARY KEY,
    "name" VARCHAR(255) NOT NULL,
    "bio" TEXT
);

-- Insert with semicolon inside string literals and escaped quotes
INSERT INTO "users" ("id", "name", "bio") VALUES (1, 'John; Doe', 'He said, \'Hello; World\' and "welcome"');
INSERT INTO "users" ("id", "name", "bio") VALUES (2, 'Jane ''D''', 'Backslash \\ test');

DELIMITER //
CREATE PROCEDURE GetUsers()
BEGIN
    SELECT * FROM "users";
END //
DELIMITER ;

SELECT 1;
`

	splitter := NewStatementSplitter(strings.NewReader(sqlInput))
	var statements []string

	for {
		stmt, err := splitter.NextStatement()
		if err != nil {
			if err == io.EOF {
				break
			}
			t.Fatalf("unexpected error reading statement: %v", err)
		}
		statements = append(statements, stmt)
	}

	expectedCount := 8
	if len(statements) != expectedCount {
		t.Fatalf("expected %d statements, got %d:\n%s", expectedCount, len(statements), strings.Join(statements, "\n---\n"))
	}

	// Verify delimiter inside string literal wasn't split
	if !strings.Contains(statements[4], "'John; Doe'") {
		t.Errorf("expected statement 4 to contain string literal with semicolon, got: %s", statements[4])
	}

	// Verify DELIMITER block procedure was captured as one statement
	if !strings.Contains(statements[6], "CREATE PROCEDURE GetUsers()") || !strings.Contains(statements[6], "END") {
		t.Errorf("expected statement 6 to be full procedure, got: %s", statements[6])
	}

	// Verify last statement
	if statements[7] != "SELECT 1" {
		t.Errorf("expected statement 7 to be 'SELECT 1', got: %s", statements[7])
	}
}

func TestSanitizeStatement(t *testing.T) {
	input := "INSERT INTO `ad_groups` VALUES (617, 2026-10-18 20:52:20 +0000 UTC), (618, '1', 'ad35212ebd738f34a22aba25cfe75eb1', 543, 1286, 2026-10-18 20:52:20 +0000 UTC);"
	expected := "INSERT INTO `ad_groups` VALUES (617, '2026-10-18 20:52:20'), (618, '1', 'ad35212ebd738f34a22aba25cfe75eb1', 543, 1286, '2026-10-18 20:52:20');"
	res := SanitizeStatement(input)
	if res != expected {
		t.Errorf("Sanitize failed.\nExpected: %s\nGot:      %s", expected, res)
	}
}

func TestStatementSplitterDollarQuoting(t *testing.T) {
	pgSQL := `
CREATE OR REPLACE FUNCTION test_fn() RETURNS void AS $$
BEGIN
    RAISE NOTICE 'hello; world';
    PERFORM 1;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION tagged_fn() RETURNS text AS $body$
BEGIN
    RETURN 'a;b';
END;
$body$ LANGUAGE plpgsql;

SELECT $1;
`
	splitter := NewStatementSplitter(strings.NewReader(pgSQL))
	var stmts []string
	for {
		s, err := splitter.NextStatement()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		stmts = append(stmts, s)
	}

	if len(stmts) != 3 {
		t.Fatalf("expected 3 statements, got %d:\n%s", len(stmts), strings.Join(stmts, "\n---\n"))
	}
	if !strings.Contains(stmts[0], "PERFORM 1;") {
		t.Errorf("expected $$ body preserved in statement 0, got: %s", stmts[0])
	}
	if !strings.Contains(stmts[1], "RETURN 'a;b';") {
		t.Errorf("expected $body$ body preserved in statement 1, got: %s", stmts[1])
	}
	if stmts[2] != "SELECT $1" {
		t.Errorf("expected 'SELECT $1', got: %s", stmts[2])
	}
}

