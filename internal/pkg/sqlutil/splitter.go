package sqlutil

import (
	"bufio"
	"bytes"
	"io"
	"strings"
)

// StatementSplitter parses an SQL stream into individual executable statements.
// It handles single/double quotes, backticks, comments, and dynamic DELIMITER commands.
type StatementSplitter struct {
	reader         *bufio.Reader
	delimiter      string
	delimiterBytes []byte
	postgresMode   bool
}

// NewStatementSplitter creates a new StatementSplitter from an io.Reader.
func NewStatementSplitter(r io.Reader) *StatementSplitter {
	return &StatementSplitter{
		reader:         bufio.NewReaderSize(r, 64*1024),
		delimiter:      ";",
		delimiterBytes: []byte(";"),
	}
}

// SetPostgresMode configures PostgreSQL-specific lexing (literal backslashes in single quotes, no '#' line comments).
func (s *StatementSplitter) SetPostgresMode(enabled bool) {
	s.postgresMode = enabled
}

// NextStatement returns the next SQL statement from the stream.
// It returns io.EOF when the end of stream is reached and no statement remains.
func (s *StatementSplitter) NextStatement() (string, error) {
	var stmt bytes.Buffer

	inSingleQuote := false
	inDoubleQuote := false
	inBacktick := false
	inLineComment := false
	inBlockComment := false
	dollarTag := ""
	var dollarTagBytes []byte

	for {
		ch, err := s.reader.ReadByte()
		if err != nil {
			if err == io.EOF {
				trimmed := strings.TrimSpace(stmt.String())
				if len(trimmed) > 0 {
					return trimmed, nil
				}
				return "", io.EOF
			}
			return "", err
		}

		// Handle Line Comments (-- or #)
		if inLineComment {
			if ch == '\n' {
				inLineComment = false
				stmt.WriteByte(ch)
			}
			continue
		}

		// Handle Block Comments (/* ... */)
		if inBlockComment {
			if ch == '*' {
				next, err := s.reader.Peek(1)
				if err == nil && next[0] == '/' {
					_, _ = s.reader.ReadByte() // consume '/'
					inBlockComment = false
				}
			}
			continue
		}

		// Handle PostgreSQL Dollar-Quoted Strings ($$...$$ or $tag$...$tag$) before comments/quotes
		if dollarTag != "" {
			stmt.WriteByte(ch)
			if ch == '$' && bytes.HasSuffix(stmt.Bytes(), dollarTagBytes) {
				dollarTag = ""
				dollarTagBytes = nil
			}
			continue
		}

		// Handle Quoted Strings & Escapes
		if inSingleQuote {
			stmt.WriteByte(ch)
			if ch == '\\' && !s.postgresMode {
				// Escape next character inside string (MySQL backslash escapes)
				if esc, err := s.reader.ReadByte(); err == nil {
					stmt.WriteByte(esc)
				}
			} else if ch == '\'' {
				// Check for escaped single quote via ''
				next, err := s.reader.Peek(1)
				if err == nil && next[0] == '\'' {
					_, _ = s.reader.ReadByte()
					stmt.WriteByte('\'')
				} else {
					inSingleQuote = false
				}
			}
			continue
		}

		if inDoubleQuote {
			stmt.WriteByte(ch)
			if ch == '\\' && !s.postgresMode {
				if esc, err := s.reader.ReadByte(); err == nil {
					stmt.WriteByte(esc)
				}
			} else if ch == '"' {
				next, err := s.reader.Peek(1)
				if err == nil && next[0] == '"' {
					_, _ = s.reader.ReadByte()
					stmt.WriteByte('"')
				} else {
					inDoubleQuote = false
				}
			}
			continue
		}

		if inBacktick {
			stmt.WriteByte(ch)
			if ch == '`' {
				next, err := s.reader.Peek(1)
				if err == nil && next[0] == '`' {
					_, _ = s.reader.ReadByte()
					stmt.WriteByte('`')
				} else {
					inBacktick = false
				}
			}
			continue
		}

		// Check start of Line Comment (-- or # in MySQL)
		if ch == '#' && !s.postgresMode {
			inLineComment = true
			continue
		}
		if ch == '-' {
			next, err := s.reader.Peek(1)
			if err == nil && next[0] == '-' {
				_, _ = s.reader.ReadByte()
				inLineComment = true
				continue
			}
		}

		// Check start of Block Comment (/* ... */)
		if ch == '/' {
			next, err := s.reader.Peek(1)
			if err == nil && next[0] == '*' {
				_, _ = s.reader.ReadByte()
				next2, err2 := s.reader.Peek(1)
				if err2 == nil && next2[0] == '!' {
					// MySQL conditional execution comment, keep it as SQL
					stmt.WriteString("/*!")
					_, _ = s.reader.ReadByte()
					continue
				} else {
					inBlockComment = true
					continue
				}
			}
		}

		// Check start of Quotes
		if ch == '\'' {
			inSingleQuote = true
			stmt.WriteByte(ch)
			continue
		}
		if ch == '"' {
			inDoubleQuote = true
			stmt.WriteByte(ch)
			continue
		}
		if ch == '`' {
			inBacktick = true
			stmt.WriteByte(ch)
			continue
		}
		if ch == '$' {
			if tag, ok := s.tryReadDollarTag(); ok {
				dollarTag = tag
				dollarTagBytes = []byte(tag)
				stmt.WriteString(tag)
				continue
			}
		}

		stmt.WriteByte(ch)

		// Check DELIMITER command only on newline for short lines (O(1) on large INSERTs)
		if ch == '\n' && stmt.Len() <= 128 {
			trimmedCurr := strings.TrimSpace(stmt.String())
			if len(trimmedCurr) >= 10 && strings.EqualFold(trimmedCurr[:10], "DELIMITER ") {
				parts := strings.Fields(trimmedCurr)
				if len(parts) >= 2 {
					s.delimiter = parts[1]
					s.delimiterBytes = []byte(s.delimiter)
				}
				stmt.Reset()
				continue
			}
		}

		// Check Delimiter match only when the last byte matches (zero-copy via stmt.Bytes())
		if len(s.delimiterBytes) > 0 && ch == s.delimiterBytes[len(s.delimiterBytes)-1] {
			bufBytes := stmt.Bytes()
			if bytes.HasSuffix(bufBytes, s.delimiterBytes) {
				raw := string(bufBytes[:len(bufBytes)-len(s.delimiterBytes)])
				trimmed := strings.TrimSpace(raw)
				if len(trimmed) > 0 {
					return trimmed, nil
				}
				stmt.Reset()
			}
		}
	}
}

func (s *StatementSplitter) tryReadDollarTag() (string, bool) {
	// Peek ahead up to 64 bytes to check for $tag$ (tag: [A-Za-z_][A-Za-z0-9_]* or empty for $$)
	peekBytes, err := s.reader.Peek(64)
	if err != nil && len(peekBytes) == 0 {
		return "", false
	}

	tagLen := -1
	for i, b := range peekBytes {
		if b == '$' {
			tagLen = i
			break
		}
		if i == 0 {
			if !((b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || b == '_') {
				return "", false
			}
		} else {
			if !((b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') || b == '_') {
				return "", false
			}
		}
	}
	if tagLen < 0 {
		return "", false
	}

	var tag bytes.Buffer
	tag.WriteByte('$')
	for i := 0; i <= tagLen; i++ {
		b, err := s.reader.ReadByte()
		if err != nil {
			return "", false
		}
		tag.WriteByte(b)
	}
	return tag.String(), true
}

