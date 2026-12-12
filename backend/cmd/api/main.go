package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"logcleaner/internal/config"
	"logcleaner/internal/handler"
	"logcleaner/internal/middleware"
	"logcleaner/internal/repository"
	"logcleaner/internal/service"
)

func main() {
	// Load optional .env files for local development without overriding environment variables.
	config.LoadEnvFile(".env", "../.env")

	// Connect to PostgreSQL
	db, err := config.ConnectDB()
	if err != nil {
		log.Fatal("Database connection failed: ", err)
	}
	defer db.Close()

	schemaCtx, schemaCancel := context.WithTimeout(context.Background(), 10*time.Second)
	if err := config.EnsureSchema(schemaCtx, db); err != nil {
		schemaCancel()
		log.Fatal("Database schema initialization failed: ", err)
	}
	schemaCancel()

	log.Println("Connected to PostgreSQL and verified schema successfully")

	// Initialize repository, service, and handler
	logRepo := repository.NewLogRepository(db)
	logService := service.NewLogService(logRepo)
	logHandler := handler.NewLogHandler(logService)

	// Register API routes
	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusMethodNotAllowed)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "Method not allowed"})
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		w.Header().Set("Content-Type", "application/json")
		if err := db.Ping(ctx); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(w).Encode(map[string]string{
				"status":   "degraded",
				"database": "disconnected",
				"service":  "LogCleaner Backend",
			})
			return
		}

		_ = json.NewEncoder(w).Encode(map[string]string{
			"status":   "online",
			"database": "connected",
			"service":  "LogCleaner Backend",
		})
	})

	mux.HandleFunc("/api/v1/logs", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			logHandler.GetLogs(w, r)
		case http.MethodPost:
			logHandler.CreateLog(w, r)
		default:
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusMethodNotAllowed)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "Method not allowed"})
		}
	})

	mux.HandleFunc("/api/v1/logs/duplicates", logHandler.GetDuplicateCount)
	mux.HandleFunc("/api/v1/logs/stats", logHandler.GetLevelStats)
	mux.HandleFunc("/api/v1/logs/analytics", logHandler.GetAnalytics)
	mux.HandleFunc("/api/v1/logs/services", logHandler.GetServices)
	mux.HandleFunc("/api/v1/logs/export", logHandler.ExportCSV)
	mux.HandleFunc("/api/v1/logs/stream", logHandler.StreamLogs)
	mux.HandleFunc("/api/v1/logs/ingest", logHandler.IngestRawLog)
	mux.HandleFunc("/api/v1/logs/bulk-ingest", logHandler.IngestBulkLogs)
	mux.HandleFunc("/api/v1/logs/{id}", logHandler.GetLogByID)

	allowedOrigins := []string{"http://localhost:4200", "http://127.0.0.1:4200"}
	if envOrigins := strings.TrimSpace(os.Getenv("CORS_ALLOWED_ORIGINS")); envOrigins != "" {
		allowedOrigins = strings.Split(envOrigins, ",")
	}

	rateLimitRPM := 300
	if rawRPM := strings.TrimSpace(os.Getenv("RATE_LIMIT_RPM")); rawRPM != "" {
		if parsed, err := strconv.Atoi(rawRPM); err == nil && parsed > 0 {
			rateLimitRPM = parsed
		}
	}

	wrapped := middleware.Recover(
		middleware.RequestLogger(
			middleware.CORS(allowedOrigins)(
				middleware.RateLimit(rateLimitRPM)(mux),
			),
		),
	)

	port := strings.TrimSpace(os.Getenv("PORT"))
	if port == "" {
		port = "8081"
	}

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           wrapped,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// Listen for shutdown signals for graceful server shutdown.
	sigCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("LogCleaner backend starting at http://localhost:%s", port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("Server error: %v", err)
		}
	}()

	<-sigCtx.Done()
	log.Println("Shutdown signal received, draining active connections...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("Graceful shutdown error: %v", err)
	}
	log.Println("LogCleaner backend stopped cleanly")
}
