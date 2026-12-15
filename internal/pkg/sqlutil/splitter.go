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
	reader    *bufio.Reader
	delimiter string
}

// NewStatementSplitter creates a new StatementSplitter from an io.Reader.
func NewStatementSplitter(r io.Reader) *StatementSplitter {
	return &StatementSplitter{
		reader:    bufio.NewReaderSize(r, 64*1024),
		delimiter: ";",
	}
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

		// Handle Quoted Strings & Escapes
		if inSingleQuote {
			stmt.WriteByte(ch)
			if ch == '\\' {
				// Escape next character inside string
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
			if ch == '\\' {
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

		// Check start of Line Comment (-- or #)
		if ch == '#' {
			inLineComment = true
			continue
		}
		if ch == '-' {
			next, err := s.reader.Peek(1)
			if err == nil && next[0] == '-' {
				_, _ = s.reader.ReadByte()
				// MySQL requires a space/control char after -- for line comment,
				// but many dump formats adhere to general -- comments
				inLineComment = true
				continue
			}
		}

		// Check start of Block Comment (/* ... */)
		if ch == '/' {
			next, err := s.reader.Peek(1)
			if err == nil && next[0] == '*' {
				_, _ = s.reader.ReadByte()
				// MySQL specific: /*!50001 ... */ conditional comments should be executed or skipped
				// For dump restore, if it starts with /*!, we can preserve it as part of statement!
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

		// Handle PostgreSQL Dollar-Quoted Strings ($$...$$ or $tag$...$tag$)
		if dollarTag != "" {
			stmt.WriteByte(ch)
			if ch == '$' && strings.HasSuffix(stmt.String(), dollarTag) {
				dollarTag = ""
			}
			continue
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
				stmt.WriteString(tag)
				continue
			}
		}

		stmt.WriteByte(ch)

		// Check DELIMITER command at start of statement
		current := stmt.String()
		trimmedCurr := strings.TrimSpace(current)
		if strings.HasPrefix(strings.ToUpper(trimmedCurr), "DELIMITER ") {
			if ch == '\n' {
				parts := strings.Fields(trimmedCurr)
				if len(parts) >= 2 {
					s.delimiter = parts[1]
				}
				stmt.Reset()
				continue
			}
		}

		// Check Delimiter match
		if strings.HasSuffix(current, s.delimiter) {
			raw := current[:len(current)-len(s.delimiter)]
			trimmed := strings.TrimSpace(raw)
			if len(trimmed) > 0 {
				return trimmed, nil
			}
			stmt.Reset()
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

