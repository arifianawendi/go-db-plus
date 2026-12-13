package repository

import (
	"database/sql"
	"fmt"
	"time"

	"godbplus/internal/domain"

	"github.com/google/uuid"
)

type QueryRepository struct {
	db *sql.DB
}

func NewQueryRepository(db *sql.DB) *QueryRepository {
	return &QueryRepository{db: db}
}

func (r *QueryRepository) GetAll() ([]domain.SavedQuery, error) {
	rows, err := r.db.Query(`
		SELECT id, title, query_text, driver, database_name, created_at, updated_at
		FROM saved_queries
		ORDER BY updated_at DESC
	`)
	if err != nil {
		return nil, fmt.Errorf("failed to query saved_queries: %w", err)
	}
	defer rows.Close()

	var queries []domain.SavedQuery
	for rows.Next() {
		var q domain.SavedQuery
		var createdAt, updatedAt string
		if err := rows.Scan(&q.ID, &q.Title, &q.QueryText, &q.Driver, &q.DatabaseName, &createdAt, &updatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan saved_query: %w", err)
		}
		q.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		if q.CreatedAt.IsZero() {
			q.CreatedAt, _ = time.Parse("2006-01-02 15:04:05", createdAt)
		}
		q.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
		if q.UpdatedAt.IsZero() {
			q.UpdatedAt, _ = time.Parse("2006-01-02 15:04:05", updatedAt)
		}
		queries = append(queries, q)
	}

	if queries == nil {
		queries = []domain.SavedQuery{}
	}

	return queries, nil
}

func (r *QueryRepository) Save(q domain.SavedQuery) (*domain.SavedQuery, error) {
	now := time.Now()
	if q.ID == "" {
		q.ID = uuid.New().String()
		q.CreatedAt = now
		q.UpdatedAt = now
		_, err := r.db.Exec(`
			INSERT INTO saved_queries (id, title, query_text, driver, database_name, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)
		`, q.ID, q.Title, q.QueryText, q.Driver, q.DatabaseName, now.Format(time.RFC3339), now.Format(time.RFC3339))
		if err != nil {
			return nil, fmt.Errorf("failed to insert saved_query: %w", err)
		}
	} else {
		q.UpdatedAt = now
		_, err := r.db.Exec(`
			UPDATE saved_queries
			SET title = ?, query_text = ?, driver = ?, database_name = ?, updated_at = ?
			WHERE id = ?
		`, q.Title, q.QueryText, q.Driver, q.DatabaseName, now.Format(time.RFC3339), q.ID)
		if err != nil {
			return nil, fmt.Errorf("failed to update saved_query: %w", err)
		}
	}
	return &q, nil
}

func (r *QueryRepository) Delete(id string) error {
	_, err := r.db.Exec(`DELETE FROM saved_queries WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("failed to delete saved_query: %w", err)
	}
	return nil
}
