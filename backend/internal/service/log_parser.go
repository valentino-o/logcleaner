package service

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"
	"time"

	"logcleaner/internal/config"
	"logcleaner/internal/models"
)

// generateLogID creates a unique random log ID.
func generateLogID() (string, error) {
	randomBytes := make([]byte, 16)

	if _, err := rand.Read(randomBytes); err != nil {
		return "", fmt.Errorf("failed to generate log ID: %w", err)
	}

	return "LOG-" + hex.EncodeToString(randomBytes), nil
}

// ParseRawLog converts a raw text log into a structured Log.
// Supported formats:
//   - "YYYY-MM-DD HH:MM:SS LEVEL SOURCE MESSAGE..."
//   - "YYYY-MM-DDTHH:MM:SSZ LEVEL SOURCE MESSAGE..." (RFC3339)
func ParseRawLog(raw string) (models.Log, error) {
	fields := strings.Fields(raw)

	if len(fields) == 0 {
		return models.Log{}, fmt.Errorf("invalid log format")
	}

	istLoc := config.AsiaKolkataLocation()

	var (
		timestamp time.Time
		err       error
		idx       int
	)

	// Try RFC3339 timestamp in first field first.
	if ts, parseErr := time.Parse(time.RFC3339, fields[0]); parseErr == nil {
		if len(fields) < 4 {
			return models.Log{}, fmt.Errorf("invalid log format: expected TIMESTAMP LEVEL SOURCE MESSAGE")
		}
		timestamp = ts.In(istLoc)
		idx = 1
	} else {
		if len(fields) < 5 {
			return models.Log{}, fmt.Errorf("invalid log format: expected YYYY-MM-DD HH:MM:SS LEVEL SOURCE MESSAGE")
		}
		timestampText := fields[0] + " " + fields[1]
		timestamp, err = time.ParseInLocation("2006-01-02 15:04:05", timestampText, istLoc)
		if err != nil {
			return models.Log{}, fmt.Errorf("invalid timestamp: %w", err)
		}
		idx = 2
	}

	level := strings.ToUpper(fields[idx])
	source := fields[idx+1]
	message := strings.Join(fields[idx+2:], " ")

	id, err := generateLogID()
	if err != nil {
		return models.Log{}, err
	}

	return models.Log{
		ID:        id,
		Timestamp: timestamp,
		Level:     level,
		Source:    source,
		Message:   message,
		Service:   source,
	}, nil
}
