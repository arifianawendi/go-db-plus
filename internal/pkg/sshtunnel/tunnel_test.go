package sshtunnel

import (
	"net"
	"testing"
	"time"
)

type mockRawConn struct {
	net.Conn
}

func (m *mockRawConn) SetDeadline(t time.Time) error {
	return net.UnknownNetworkError("deadline not supported")
}

func (m *mockRawConn) SetReadDeadline(t time.Time) error {
	return net.UnknownNetworkError("deadline not supported")
}

func (m *mockRawConn) SetWriteDeadline(t time.Time) error {
	return net.UnknownNetworkError("deadline not supported")
}

func TestSSHConnDeadlineNoOp(t *testing.T) {
	raw := &mockRawConn{}
	wrapped := &sshConn{Conn: raw}

	now := time.Now()
	if err := wrapped.SetDeadline(now); err != nil {
		t.Errorf("SetDeadline failed: %v", err)
	}
	if err := wrapped.SetReadDeadline(now); err != nil {
		t.Errorf("SetReadDeadline failed: %v", err)
	}
	if err := wrapped.SetWriteDeadline(now); err != nil {
		t.Errorf("SetWriteDeadline failed: %v", err)
	}
}
