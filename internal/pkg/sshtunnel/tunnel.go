package sshtunnel

import (
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"time"

	"godbplus/internal/domain"
	"golang.org/x/crypto/ssh"
	"sync"
	"sync/atomic"
)

type SSHTunnel struct {
	client        *ssh.Client
	config        domain.SSHTunnelConfig
	stopKeepAlive chan struct{}
	closeOnce     sync.Once
	isAlive       atomic.Bool
}

func Open(cfg domain.SSHTunnelConfig) (*SSHTunnel, error) {
	if !cfg.Enabled {
		return nil, fmt.Errorf("ssh tunnel is not enabled")
	}

	port := cfg.Port
	if port <= 0 {
		port = 22
	}

	var authMethods []ssh.AuthMethod

	switch cfg.AuthType {
	case domain.SSHAuthPassword:
		if cfg.Password != "" {
			authMethods = append(authMethods, ssh.Password(cfg.Password))
			// Also add keyboard-interactive fallback for PAM / two-factor Linux servers
			authMethods = append(authMethods, ssh.KeyboardInteractive(func(user, instruction string, questions []string, echos []bool) ([]string, error) {
				answers := make([]string, len(questions))
				for i := range answers {
					answers[i] = cfg.Password
				}
				return answers, nil
			}))
		}
	case domain.SSHAuthKey:
		if cfg.KeyPath == "" {
			return nil, fmt.Errorf("ssh private key path is required")
		}
		keyBytes, err := os.ReadFile(cfg.KeyPath)
		if err != nil {
			return nil, fmt.Errorf("failed to read ssh private key: %w", err)
		}

		var signer ssh.Signer
		if cfg.Passphrase != "" {
			signer, err = ssh.ParsePrivateKeyWithPassphrase(keyBytes, []byte(cfg.Passphrase))
		} else {
			signer, err = ssh.ParsePrivateKey(keyBytes)
		}
		if err != nil {
			return nil, fmt.Errorf("failed to parse ssh private key: %w", err)
		}
		authMethods = append(authMethods, ssh.PublicKeys(signer))
	default:
		return nil, fmt.Errorf("unsupported ssh auth type: %s", cfg.AuthType)
	}

	sshConfig := &ssh.ClientConfig{
		User:            cfg.User,
		Auth:            authMethods,
		HostKeyCallback: ssh.InsecureIgnoreHostKey(),
		Timeout:         10 * time.Second,
	}

	addr := fmt.Sprintf("%s:%d", cfg.Host, port)
	client, err := ssh.Dial("tcp", addr, sshConfig)
	if err != nil {
		return nil, fmt.Errorf("ssh dial failed: %w", err)
	}

	t := &SSHTunnel{
		client:        client,
		config:        cfg,
		stopKeepAlive: make(chan struct{}),
	}
	t.isAlive.Store(true)
	go t.startKeepAlive(20 * time.Second)

	return t, nil
}

// Test tests the SSH tunnel connectivity and returns latency and server version
func Test(cfg domain.SSHTunnelConfig) (*domain.TestConnectionResult, error) {
	start := time.Now()
	tunnel, err := Open(cfg)
	if err != nil {
		return &domain.TestConnectionResult{
			Success: false,
			Message: fmt.Sprintf("SSH connection failed: %v", err),
		}, err
	}
	defer tunnel.Close()

	latency := time.Since(start).Milliseconds()
	serverVersion := string(tunnel.client.ServerVersion())

	return &domain.TestConnectionResult{
		Success:       true,
		LatencyMs:     latency,
		ServerVersion: serverVersion,
		Message:       fmt.Sprintf("SSH tunnel connected successfully (%d ms, %s)", latency, serverVersion),
	}, nil
}

// sshConn wraps net.Conn to safely no-op SetDeadline/SetReadDeadline/SetWriteDeadline,
// which are not supported by ssh.tcpChan and would otherwise cause errors in database drivers.
type sshConn struct {
	net.Conn
}

func (c *sshConn) SetDeadline(t time.Time) error {
	return nil
}

func (c *sshConn) SetReadDeadline(t time.Time) error {
	return nil
}

func (c *sshConn) SetWriteDeadline(t time.Time) error {
	return nil
}

func (t *SSHTunnel) Dial(network, addr string) (net.Conn, error) {
	if t.client == nil {
		return nil, fmt.Errorf("ssh client is not connected")
	}
	conn, err := t.client.Dial(network, addr)
	if err != nil {
		return nil, err
	}
	return &sshConn{Conn: conn}, nil
}

func (t *SSHTunnel) DialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	type dialResult struct {
		conn net.Conn
		err  error
	}

	ch := make(chan dialResult, 1)
	go func() {
		conn, err := t.Dial(network, addr)
		ch <- dialResult{conn: conn, err: err}
	}()

	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case res := <-ch:
		return res.conn, res.err
	}
}

func (t *SSHTunnel) startKeepAlive(interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-t.stopKeepAlive:
			return
		case <-ticker.C:
			if t.client == nil {
				t.isAlive.Store(false)
				return
			}
			// Send keepalive request to keep SSH connection active through NAT / server timeouts
			_, _, err := t.client.SendRequest("keepalive@openssh.com", true, nil)
			if err != nil {
				t.isAlive.Store(false)
			} else {
				t.isAlive.Store(true)
			}
		}
	}
}

func (t *SSHTunnel) IsAlive() bool {
	return t.isAlive.Load() && t.client != nil
}

func (t *SSHTunnel) Close() error {
	var err error
	t.closeOnce.Do(func() {
		t.isAlive.Store(false)
		close(t.stopKeepAlive)
		if t.client != nil {
			err = t.client.Close()
		}
	})
	return err
}

// ForwardLocal opens a local TCP listener on 127.0.0.1:0 and forwards traffic to remoteAddr via SSH.
// It returns the local port and a cleanup function to close the listener.
func (t *SSHTunnel) ForwardLocal(remoteAddr string) (int, func(), error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, nil, fmt.Errorf("failed to open local forward listener: %w", err)
	}

	tcpAddr, ok := listener.Addr().(*net.TCPAddr)
	if !ok {
		listener.Close()
		return 0, nil, fmt.Errorf("failed to obtain local TCP address")
	}
	localPort := tcpAddr.Port

	stop := make(chan struct{})
	go func() {
		for {
			localConn, err := listener.Accept()
			if err != nil {
				select {
				case <-stop:
					return
				default:
					return
				}
			}

			go func(c net.Conn) {
				defer c.Close()
				remoteConn, err := t.Dial("tcp", remoteAddr)
				if err != nil {
					return
				}
				defer remoteConn.Close()

				done := make(chan struct{}, 2)
				go func() {
					io.Copy(remoteConn, c)
					done <- struct{}{}
				}()
				go func() {
					io.Copy(c, remoteConn)
					done <- struct{}{}
				}()
				<-done
			}(localConn)
		}
	}()

	closeFn := func() {
		close(stop)
		listener.Close()
	}

	return localPort, closeFn, nil
}

