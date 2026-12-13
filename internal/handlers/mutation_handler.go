package handlers

import (
	"context"

	"godbplus/internal/domain"
	"godbplus/internal/services"
)

type MutationHandler struct {
	ctx         context.Context
	mutationSvc *services.MutationService
}

func NewMutationHandler(mutationSvc *services.MutationService) *MutationHandler {
	return &MutationHandler{
		mutationSvc: mutationSvc,
	}
}

func (h *MutationHandler) Startup(ctx context.Context) {
	h.ctx = ctx
}

func (h *MutationHandler) PreviewSQL(sessionID string, mutations []domain.RowMutation) ([]string, error) {
	return h.mutationSvc.PreviewSQL(h.ctx, sessionID, mutations)
}

func (h *MutationHandler) ApplyMutations(sessionID string, mutations []domain.RowMutation) error {
	return h.mutationSvc.ApplyMutations(h.ctx, sessionID, mutations)
}
