package mysql

import (
	"context"
	"database/sql"
	"net"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
)

func TestSpecialCharactersPasswordConnector(t *testing.T) {
	testPasswords := []string{
		"p@ss#word!",
		"pass@123#456!789",
		"complex#pass@word!with$symbols",
		"admin!@#$$%^&*()",
	}

	for _, pwd := range testPasswords {
		t.Run(pwd, func(t *testing.T) {
			cfg := mysql.NewConfig()
			cfg.User = "testuser"
			cfg.Passwd = pwd
			cfg.Net = "tcp"
			cfg.Addr = "127.0.0.1:3306"
			cfg.DBName = "testdb"
			cfg.AllowNativePasswords = true
			cfg.AllowCleartextPasswords = true
			cfg.AllowFallbackToPlaintext = true

			connector, err := mysql.NewConnector(cfg)
			if err != nil {
				t.Fatalf("NewConnector failed for password %q: %v", pwd, err)
			}
			db := sql.OpenDB(connector)
			if db == nil {
				t.Fatalf("OpenDB returned nil for password %q", pwd)
			}
			_ = db.Close()
		})
	}
}

func TestConnectorWithDialFunc(t *testing.T) {
	dialCalled := false

	cfg := mysql.NewConfig()
	cfg.User = "myuser"
	cfg.Passwd = "p@ss#w0rd!123"
	cfg.Net = "tcp"
	cfg.Addr = "127.0.0.1:3306"
	cfg.DBName = "mydb"
	cfg.AllowNativePasswords = true
	cfg.AllowCleartextPasswords = true
	cfg.AllowFallbackToPlaintext = true
	cfg.Timeout = 1 * time.Second

	cfg.DialFunc = func(ctx context.Context, network, addr string) (net.Conn, error) {
		dialCalled = true
		t.Logf("DialFunc called with network: %s, addr: %s", network, addr)
		return nil, net.UnknownNetworkError("test dial intercept")
	}

	connector, err := mysql.NewConnector(cfg)
	if err != nil {
		t.Fatalf("NewConnector failed: %v", err)
	}

	db := sql.OpenDB(connector)
	defer db.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	err = db.PingContext(ctx)
	t.Logf("Ping result (expected test dial intercept error): %v", err)

	if !dialCalled {
		t.Errorf("DialFunc was NOT called!")
	} else {
		t.Logf("DialFunc was successfully called!")
	}
}
