package domain

import "errors"

var (
	ErrConnectionNotFound = errors.New("connection not found")
	ErrSessionNotFound    = errors.New("session not found")
	ErrUnsupportedDriver  = errors.New("unsupported database driver")
	ErrMissingPrimaryKey  = errors.New("cannot perform mutation without primary key")
	ErrEmptyQuery         = errors.New("empty query string")
	ErrSSHConnectionFail  = errors.New("failed to establish SSH tunnel")
	ErrAuthFailed         = errors.New("authentication failed")
)
