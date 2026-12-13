package services

import (
	"context"
	"fmt"

	"godbplus/internal/domain"
	"godbplus/internal/repository"
)

type QueryService struct {
	connSvc   *ConnectionService
	queryRepo *repository.QueryRepository
}

func NewQueryService(connSvc *ConnectionService, queryRepo *repository.QueryRepository) *QueryService {
	return &QueryService{
		connSvc:   connSvc,
		queryRepo: queryRepo,
	}
}

func (s *QueryService) GetTableData(ctx context.Context, sessionID string, req domain.DataRequest) (*domain.DataResponse, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	return driver.GetTableData(ctx, req)
}

func (s *QueryService) ExecuteQuery(ctx context.Context, sessionID, query string) ([]domain.QueryResult, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	return driver.ExecuteQuery(ctx, query)
}

func (s *QueryService) GetSavedQueries() ([]domain.SavedQuery, error) {
	if s.queryRepo == nil {
		return []domain.SavedQuery{}, nil
	}
	return s.queryRepo.GetAll()
}

func (s *QueryService) SaveQuery(q domain.SavedQuery) (*domain.SavedQuery, error) {
	if s.queryRepo == nil {
		return nil, fmt.Errorf("query repository not initialized")
	}
	return s.queryRepo.Save(q)
}

func (s *QueryService) DeleteSavedQuery(id string) error {
	if s.queryRepo == nil {
		return fmt.Errorf("query repository not initialized")
	}
	return s.queryRepo.Delete(id)
}
