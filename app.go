package main

import (
	"context"
	"database/sql"
	"log"

	"godbplus/internal/handlers"
	"godbplus/internal/pkg/keyring"
	"godbplus/internal/repository"
	"godbplus/internal/services"
)

type App struct {
	ctx             context.Context
	sqliteDB        *sql.DB
	ConnHandler     *handlers.ConnectionHandler
	SchemaHandler   *handlers.SchemaHandler
	QueryHandler    *handlers.QueryHandler
	MutationHandler *handlers.MutationHandler
}

func NewApp() *App {
	db, err := repository.InitDB("")
	if err != nil {
		log.Fatalf("Failed to initialize local sqlite database: %v", err)
	}

	connRepo := repository.NewConnectionRepository(db)
	queryRepo := repository.NewQueryRepository(db)
	keyringMgr := keyring.NewKeyringManager()

	connSvc := services.NewConnectionService(connRepo, keyringMgr)
	schemaSvc := services.NewSchemaService(connSvc)
	querySvc := services.NewQueryService(connSvc, queryRepo)
	mutationSvc := services.NewMutationService(connSvc)

	connHandler := handlers.NewConnectionHandler(connSvc)
	schemaHandler := handlers.NewSchemaHandler(schemaSvc)
	queryHandler := handlers.NewQueryHandler(querySvc)
	mutationHandler := handlers.NewMutationHandler(mutationSvc)

	return &App{
		sqliteDB:        db,
		ConnHandler:     connHandler,
		SchemaHandler:   schemaHandler,
		QueryHandler:    queryHandler,
		MutationHandler: mutationHandler,
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.ConnHandler.Startup(ctx)
	a.SchemaHandler.Startup(ctx)
	a.QueryHandler.Startup(ctx)
	a.MutationHandler.Startup(ctx)
}

func (a *App) shutdown(ctx context.Context) {
	// Disconnect all sessions on shutdown
	for _, sess := range a.ConnHandler.GetActiveSessions() {
		_ = a.ConnHandler.Disconnect(sess.SessionID)
	}
	if a.sqliteDB != nil {
		_ = a.sqliteDB.Close()
	}
}
