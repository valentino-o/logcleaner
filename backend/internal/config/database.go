package config

import (
	"bufio"
	"context"
	"fmt"
	"net/url"
	"os"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/jackc/pgx/v5/pgxpool"
)

// AsiaKolkataLocation returns the Asia/Kolkata timezone, falling back to fixed IST (+05:30).
func AsiaKolkataLocation() *time.Location {
	loc, err := time.LoadLocation("Asia/Kolkata")
	if err != nil {
		return time.FixedZone("IST", 5*60*60+30*60)
	}
	return loc
}

// LoadEnvFile loads key=value pairs from a .env file without overriding already-set variables.
func LoadEnvFile(paths ...string) {
	for _, path := range paths {
		f, err := os.Open(path)
		if err != nil {
			continue
		}

		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}

			key, val, ok := strings.Cut(line, "=")
			if !ok {
				continue
			}

			key = strings.TrimSpace(key)
			val = strings.TrimSpace(val)
			val = strings.Trim(val, `"'`)

			if key == "" {
				continue
			}

			if _, exists := os.LookupEnv(key); !exists {
				_ = os.Setenv(key, val)
			}
		}

		_ = f.Close()
		break
	}
}

// ConnectDB establishes a PostgreSQL connection pool from DATABASE_URL or DB_* environment variables.
func ConnectDB() (*pgxpool.Pool, error) {
	connString := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if connString == "" {
		host := strings.TrimSpace(os.Getenv("DB_HOST"))
		port := strings.TrimSpace(os.Getenv("DB_PORT"))
		user := strings.TrimSpace(os.Getenv("DB_USER"))
		password := os.Getenv("DB_PASSWORD")
		dbname := strings.TrimSpace(os.Getenv("DB_NAME"))
		sslmode := strings.TrimSpace(os.Getenv("DB_SSLMODE"))
		if sslmode == "" {
			sslmode = "disable"
		}

		if host == "" || port == "" || user == "" || dbname == "" {
			return nil, fmt.Errorf("database configuration is incomplete (set DATABASE_URL or DB_HOST, DB_PORT, DB_USER, DB_NAME)")
		}

		u := &url.URL{
			Scheme:   "postgres",
			User:     url.UserPassword(user, password),
			Host:     fmt.Sprintf("%s:%s", host, port),
			Path:     dbname,
			RawQuery: "sslmode=" + url.QueryEscape(sslmode),
		}
		connString = u.String()
	}

	poolCfg, err := pgxpool.ParseConfig(connString)
	if err != nil {
		return nil, fmt.Errorf("failed to parse database configuration: %w", err)
	}

	poolCfg.MaxConns = 15
	poolCfg.MinConns = 2
	poolCfg.MaxConnLifetime = time.Hour
	poolCfg.MaxConnIdleTime = 15 * time.Minute
	poolCfg.HealthCheckPeriod = time.Minute

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to PostgreSQL: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("PostgreSQL ping failed: %w", err)
	}

	return pool, nil
}

// EnsureSchema creates the logs table and supporting indexes if they do not exist.
func EnsureSchema(ctx context.Context, pool *pgxpool.Pool) error {
	ddl := `
		CREATE TABLE IF NOT EXISTS logs (
			id VARCHAR(100) PRIMARY KEY,
			timestamp TIMESTAMPTZ NOT NULL,
			level VARCHAR(20) NOT NULL,
			source VARCHAR(255),
			message TEXT NOT NULL,
			service VARCHAR(255),
			created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON logs (timestamp DESC, id DESC);
		CREATE INDEX IF NOT EXISTS idx_logs_level ON logs (level);
		CREATE INDEX IF NOT EXISTS idx_logs_service ON logs (service);
	`
	_, err := pool.Exec(ctx, ddl)
	return err
}
