package handlers

import (
	"context"

	"godbplus/internal/domain"
	"godbplus/internal/services"
)

type QueryHandler struct {
	ctx      context.Context
	querySvc *services.QueryService
}

func NewQueryHandler(querySvc *services.QueryService) *QueryHandler {
	return &QueryHandler{
		querySvc: querySvc,
	}
}

func (h *QueryHandler) Startup(ctx context.Context) {
	h.ctx = ctx
}

func (h *QueryHandler) GetTableData(sessionID string, req domain.DataRequest) (*domain.DataResponse, error) {
	return h.querySvc.GetTableData(h.ctx, sessionID, req)
}

func (h *QueryHandler) ExecuteQuery(sessionID, query string) ([]domain.QueryResult, error) {
	return h.querySvc.ExecuteQuery(h.ctx, sessionID, query)
}

func (h *QueryHandler) GetSavedQueries() ([]domain.SavedQuery, error) {
	return h.querySvc.GetSavedQueries()
}

func (h *QueryHandler) SaveQuery(q domain.SavedQuery) (*domain.SavedQuery, error) {
	return h.querySvc.SaveQuery(q)
}

func (h *QueryHandler) DeleteSavedQuery(id string) error {
	return h.querySvc.DeleteSavedQuery(id)
}

