package domain

import "context"

type progressKey struct{}

// WithProgress returns a new context with a progress reporting callback.
func WithProgress(ctx context.Context, fn func(string)) context.Context {
	if fn == nil {
		return ctx
	}
	return context.WithValue(ctx, progressKey{}, fn)
}

// ReportProgress calls the progress callback attached to ctx, if present.
func ReportProgress(ctx context.Context, msg string) {
	if ctx == nil {
		return
	}
	if fn, ok := ctx.Value(progressKey{}).(func(string)); ok && fn != nil {
		fn(msg)
	}
}
