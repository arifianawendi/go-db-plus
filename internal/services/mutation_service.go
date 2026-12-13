package services

import (
	"context"

	"godbplus/internal/domain"
)

type MutationService struct {
	connSvc *ConnectionService
}

func NewMutationService(connSvc *ConnectionService) *MutationService {
	return &MutationService{connSvc: connSvc}
}

func (s *MutationService) PreviewSQL(ctx context.Context, sessionID string, mutations []domain.RowMutation) ([]string, error) {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return nil, err
	}
	return driver.PreviewSQL(ctx, mutations)
}

func (s *MutationService) ApplyMutations(ctx context.Context, sessionID string, mutations []domain.RowMutation) error {
	driver, err := s.connSvc.GetDriver(sessionID)
	if err != nil {
		return err
	}
	return driver.ApplyMutations(ctx, mutations)
}
