package sshtunnel

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"strings"
	"time"
)

// HasRemoteCommand checks if a given binary (e.g. mysqldump, pg_dump) is available in the remote PATH.
func (t *SSHTunnel) HasRemoteCommand(ctx context.Context, binaryName string) bool {
	if t.client == nil {
		return false
	}
	out, err := t.RunRemoteCommand(ctx, fmt.Sprintf("command -v %s || which %s", binaryName, binaryName))
	if err != nil {
		return false
	}
	trimmed := strings.TrimSpace(out)
	return len(trimmed) > 0 && strings.Contains(trimmed, binaryName)
}

// RunRemoteCommand runs a shell command on the remote server and returns stdout.
func (t *SSHTunnel) RunRemoteCommand(ctx context.Context, cmd string) (string, error) {
	if t.client == nil {
		return "", fmt.Errorf("ssh client is not connected")
	}

	session, err := t.client.NewSession()
	if err != nil {
		return "", fmt.Errorf("failed to create ssh session: %w", err)
	}
	defer session.Close()

	done := make(chan struct{})
	defer close(done)

	go func() {
		select {
		case <-ctx.Done():
			_ = session.Close()
		case <-done:
		}
	}()

	var stdout, stderr bytes.Buffer
	session.Stdout = &stdout
	session.Stderr = &stderr

	err = session.Run(cmd)
	if err != nil {
		errStr := strings.TrimSpace(stderr.String())
		if errStr != "" {
			return stdout.String(), fmt.Errorf("%w: %s", err, errStr)
		}
		return stdout.String(), err
	}

	return stdout.String(), nil
}

// StreamRemoteCommand executes cmd on the remote server and streams stdout directly into targetWriter.
// It reports progress (total bytes written and speed) via progressFn.
func (t *SSHTunnel) StreamRemoteCommand(ctx context.Context, cmd string, targetWriter io.Writer, progressFn func(bytesWritten int64, speedBytesPerSec int64)) error {
	if t.client == nil {
		return fmt.Errorf("ssh client is not connected")
	}

	session, err := t.client.NewSession()
	if err != nil {
		return fmt.Errorf("failed to create ssh session: %w", err)
	}
	defer session.Close()

	done := make(chan struct{})
	defer close(done)

	go func() {
		select {
		case <-ctx.Done():
			_ = session.Close()
		case <-done:
		}
	}()

	stdout, err := session.StdoutPipe()
	if err != nil {
		return fmt.Errorf("failed to get ssh stdout pipe: %w", err)
	}

	var stderrBuf bytes.Buffer
	session.Stderr = &stderrBuf

	if err := session.Start(cmd); err != nil {
		return fmt.Errorf("failed to start remote command: %w", err)
	}

	buf := make([]byte, 64*1024)
	var totalBytes int64
	lastReport := time.Now()
	var lastBytes int64

	for {
		n, readErr := stdout.Read(buf)
		if n > 0 {
			if _, writeErr := targetWriter.Write(buf[:n]); writeErr != nil {
				_ = session.Close()
				return fmt.Errorf("failed writing to target file: %w", writeErr)
			}
			totalBytes += int64(n)

			if progressFn != nil && time.Since(lastReport) >= 300*time.Millisecond {
				now := time.Now()
				elapsed := now.Sub(lastReport).Seconds()
				if elapsed > 0 {
					speed := int64(float64(totalBytes-lastBytes) / elapsed)
					progressFn(totalBytes, speed)
				}
				lastReport = now
				lastBytes = totalBytes
			}
		}

		if readErr != nil {
			if readErr == io.EOF {
				break
			}
			return fmt.Errorf("ssh read error: %w", readErr)
		}
	}

	if progressFn != nil {
		progressFn(totalBytes, 0)
	}

	if err := session.Wait(); err != nil {
		errStr := strings.TrimSpace(stderrBuf.String())
		if errStr != "" {
			return fmt.Errorf("remote command failed (%w): %s", err, errStr)
		}
		return fmt.Errorf("remote command failed: %w", err)
	}

	return nil
}
