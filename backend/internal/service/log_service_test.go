package service

import (
	"testing"

	"logcleaner/internal/models"
)

func TestPrepareLog(t *testing.T) {
	tests := []struct {
		name        string
		log         models.Log
		expectError bool
	}{
		{
			name: "valid log",
			log: models.Log{
				Level:   "INFO",
				Source:  "auth-service",
				Message: "User logged in",
			},
			expectError: false,
		},
		{
			name: "empty message",
			log: models.Log{
				Level:  "INFO",
				Source: "auth-service",
			},
			expectError: true,
		},
		{
			name: "empty source",
			log: models.Log{
				Level:   "INFO",
				Message: "User logged in",
			},
			expectError: true,
		},
		{
			name: "invalid log level",
			log: models.Log{
				Level:   "TRACE",
				Source:  "auth-service",
				Message: "User logged in",
			},
			expectError: true,
		},
		{
			name: "lowercase log level",
			log: models.Log{
				Level:   "error",
				Source:  "payment-service",
				Message: "Payment failed",
			},
			expectError: false,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, err := prepareLog(test.log)

			if test.expectError && err == nil {
				t.Error("expected an error, but got none")
			}

			if !test.expectError && err != nil {
				t.Errorf("unexpected error: %v", err)
			}
		})
	}
}
