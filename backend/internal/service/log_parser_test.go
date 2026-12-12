package service

import (
	"strings"
	"testing"
)

func TestParseRawLog(t *testing.T) {
	raw := "2026-12-11 23:30:00 INFO auth-service User login successful"

	log, err := ParseRawLog(raw)

	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if log.Level != "INFO" {
		t.Errorf("expected INFO, got %s", log.Level)
	}

	if log.Source != "auth-service" {
		t.Errorf("expected auth-service, got %s", log.Source)
	}

	if log.Message != "User login successful" {
		t.Errorf("unexpected message: %s", log.Message)
	}

	if log.ID == "" {
		t.Error("log ID should not be empty")
	}

	if log.Service != "auth-service" {
		t.Errorf("unexpected service: %s", log.Service)
	}
}

func TestParseRawLogInvalidFormat(t *testing.T) {
	_, err := ParseRawLog("INFO auth-service User login")

	if err == nil {
		t.Error("expected an error for invalid log format")
	}
}

func TestParseRawLogInvalidTimestamp(t *testing.T) {
	_, err := ParseRawLog("invalid-date 23:30:00 INFO auth-service User login")

	if err == nil {
		t.Error("expected an error for invalid timestamp")
	}
}

func TestParseRawLogUniqueIDs(t *testing.T) {
	raw := "2026-12-11 23:30:00 INFO auth-service User login successful"

	first, err := ParseRawLog(raw)
	if err != nil {
		t.Fatal(err)
	}

	second, err := ParseRawLog(raw)
	if err != nil {
		t.Fatal(err)
	}

	if first.ID == second.ID {
		t.Error("expected unique IDs for separate logs")
	}

	if !strings.HasPrefix(first.ID, "LOG-") {
		t.Errorf("unexpected ID format: %s", first.ID)
	}
}
