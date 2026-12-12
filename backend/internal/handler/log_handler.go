package handler

import (
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"logcleaner/internal/config"
	"logcleaner/internal/models"
	"logcleaner/internal/service"
)

const (
	maxSingleBodyBytes = 2 << 20  // 2 MB
	maxBulkBodyBytes   = 10 << 20 // 10 MB
	maxBulkLines       = 5000
	maxExportRows      = 5000
)

type LogHandler struct {
	logService *service.LogService
}

func NewLogHandler(logService *service.LogService) *LogHandler {
	return &LogHandler{logService: logService}
}

func writeJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func parsePagination(r *http.Request) (int, int, error) {
	query := r.URL.Query()
	page := 1
	limit := 10

	if p := query.Get("page"); p != "" {
		value, err := strconv.Atoi(p)
		if err != nil || value < 1 {
			return 0, 0, fmt.Errorf("page must be a positive integer")
		}
		page = value
	}

	if l := query.Get("limit"); l != "" {
		value, err := strconv.Atoi(l)
		if err != nil || value < 1 || value > 100 {
			return 0, 0, fmt.Errorf("limit must be between 1 and 100")
		}
		limit = value
	}

	return page, limit, nil
}

func parseDateRange(r *http.Request) (*time.Time, *time.Time, error) {
	query := r.URL.Query()
	startValue := strings.TrimSpace(query.Get("start"))
	endValue := strings.TrimSpace(query.Get("end"))

	istLoc := config.AsiaKolkataLocation()
	var startPtr, endPtr *time.Time

	if startValue != "" {
		parsed, err := time.ParseInLocation("2006-01-02", startValue, istLoc)
		if err != nil {
			return nil, nil, fmt.Errorf("invalid start date: use YYYY-MM-DD")
		}
		startPtr = &parsed
	}

	if endValue != "" {
		parsed, err := time.ParseInLocation("2006-01-02", endValue, istLoc)
		if err != nil {
			return nil, nil, fmt.Errorf("invalid end date: use YYYY-MM-DD")
		}
		// Include the entire end date in Asia/Kolkata by advancing to next midnight.
		exclusiveEnd := parsed.AddDate(0, 0, 1)
		endPtr = &exclusiveEnd
	}

	if startPtr != nil && endPtr != nil && !endPtr.After(*startPtr) {
		return nil, nil, fmt.Errorf("end date must be on or after start date")
	}

	return startPtr, endPtr, nil
}

func (h *LogHandler) CreateLog(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxSingleBodyBytes)
	defer r.Body.Close()

	var entry models.Log
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	if err := dec.Decode(&entry); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "Request body too large")
			return
		}
		writeError(w, http.StatusBadRequest, "Invalid JSON payload: "+err.Error())
		return
	}

	// Reject trailing data after first JSON object.
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		writeError(w, http.StatusBadRequest, "Request body must contain a single JSON object")
		return
	}

	created, err := h.logService.AddLogAndReturn(entry)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"message": "Log created successfully",
		"log":     created,
	})
}

func (h *LogHandler) GetLogs(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	page, limit, err := parsePagination(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	startPtr, endPtr, err := parseDateRange(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	query := r.URL.Query()
	filter := models.LogFilter{
		Search:  strings.TrimSpace(query.Get("search")),
		Level:   strings.TrimSpace(query.Get("level")),
		Service: strings.TrimSpace(query.Get("service")),
		Start:   startPtr,
		End:     endPtr,
		Limit:   limit,
		Offset:  (page - 1) * limit,
	}

	if filter.Level != "" && !service.IsValidLevel(filter.Level) {
		writeError(w, http.StatusBadRequest, "Invalid log level: use INFO, WARNING, ERROR, or DEBUG")
		return
	}

	logs, total, err := h.logService.QueryLogs(filter)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to retrieve logs")
		return
	}

	if logs == nil {
		logs = make([]models.Log, 0)
	}

	totalPages := 0
	if total > 0 {
		totalPages = (total + limit - 1) / limit
	}

	resp := models.PaginatedLogsResponse{
		Page:        page,
		Limit:       limit,
		Count:       len(logs),
		Total:       total,
		TotalPages:  totalPages,
		HasNext:     page < totalPages,
		HasPrevious: page > 1,
		Logs:        logs,
	}

	writeJSON(w, http.StatusOK, resp)
}

func (h *LogHandler) GetLogByID(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeError(w, http.StatusBadRequest, "Log ID is required")
		return
	}

	entry, err := h.logService.GetLogByID(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to retrieve log")
		return
	}
	if entry == nil {
		writeError(w, http.StatusNotFound, "Log not found")
		return
	}

	writeJSON(w, http.StatusOK, entry)
}

func (h *LogHandler) GetDuplicateCount(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	limit := 50
	if l := r.URL.Query().Get("limit"); l != "" {
		val, err := strconv.Atoi(l)
		if err != nil || val < 1 || val > 200 {
			writeError(w, http.StatusBadRequest, "Limit must be between 1 and 200")
			return
		}
		limit = val
	}

	duplicates, err := h.logService.GetDuplicateGroups(limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to compute duplicate logs")
		return
	}

	writeJSON(w, http.StatusOK, duplicates)
}

func (h *LogHandler) GetLevelStats(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	stats, err := h.logService.GetLevelStats()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to fetch log statistics")
		return
	}

	writeJSON(w, http.StatusOK, stats)
}

func (h *LogHandler) GetServices(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	services, err := h.logService.GetDistinctServices()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to fetch services")
		return
	}
	if services == nil {
		services = make([]string, 0)
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"services": services,
	})
}

func (h *LogHandler) GetAnalytics(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	startPtr, endPtr, err := parseDateRange(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	threshold := 20.0
	if th := r.URL.Query().Get("threshold"); th != "" {
		val, parseErr := strconv.ParseFloat(th, 64)
		if parseErr != nil || val <= 0 || val > 100 {
			writeError(w, http.StatusBadRequest, "Threshold must be between 0 and 100")
			return
		}
		threshold = val
	}

	analytics, err := h.logService.GetAnalytics(startPtr, endPtr, threshold)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to compute analytics")
		return
	}

	writeJSON(w, http.StatusOK, analytics)
}

func (h *LogHandler) ExportCSV(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	startPtr, endPtr, err := parseDateRange(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	query := r.URL.Query()
	filter := models.LogFilter{
		Search:  strings.TrimSpace(query.Get("search")),
		Level:   strings.TrimSpace(query.Get("level")),
		Service: strings.TrimSpace(query.Get("service")),
		Start:   startPtr,
		End:     endPtr,
		Limit:   maxExportRows,
		Offset:  0,
	}

	if filter.Level != "" && !service.IsValidLevel(filter.Level) {
		writeError(w, http.StatusBadRequest, "Invalid log level: use INFO, WARNING, ERROR, or DEBUG")
		return
	}

	logs, _, err := h.logService.QueryLogs(filter)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to export logs")
		return
	}

	istLoc := config.AsiaKolkataLocation()
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="logcleaner-export.csv"`)

	writer := csv.NewWriter(w)
	_ = writer.Write([]string{"ID", "Timestamp (IST)", "Level", "Source", "Service", "Message"})
	for _, entry := range logs {
		_ = writer.Write([]string{
			entry.ID,
			entry.Timestamp.In(istLoc).Format("2006-01-02 15:04:05 -07:00"),
			entry.Level,
			entry.Source,
			entry.Service,
			entry.Message,
		})
	}
	writer.Flush()
}

func (h *LogHandler) StreamLogs(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "Streaming unsupported")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	ch := h.logService.Broker().Subscribe()
	defer h.logService.Broker().Unsubscribe(ch)

	_, _ = fmt.Fprint(w, ": connected\n\n")
	flusher.Flush()

	heartbeat := time.NewTicker(25 * time.Second)
	defer heartbeat.Stop()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case payload, open := <-ch:
			if !open {
				return
			}
			_, _ = fmt.Fprintf(w, "event: log\ndata: %s\n\n", payload)
			flusher.Flush()
		case <-heartbeat.C:
			_, _ = fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}

func (h *LogHandler) IngestRawLog(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxSingleBodyBytes)
	defer r.Body.Close()

	raw, err := io.ReadAll(r.Body)
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "Request body too large")
			return
		}
		writeError(w, http.StatusBadRequest, "Unable to read request body")
		return
	}

	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		writeError(w, http.StatusBadRequest, "Raw log line cannot be empty")
		return
	}

	parsedLog, err := service.ParseRawLog(trimmed)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	created, err := h.logService.AddLogAndReturn(parsedLog)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	writeJSON(w, http.StatusCreated, created)
}

func (h *LogHandler) IngestBulkLogs(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxBulkBodyBytes)
	defer r.Body.Close()

	raw, err := io.ReadAll(r.Body)
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeError(w, http.StatusRequestEntityTooLarge, "Bulk payload exceeds 10MB limit")
			return
		}
		writeError(w, http.StatusBadRequest, "Unable to read request body")
		return
	}

	lines := strings.Split(string(raw), "\n")
	parsedLogs := make([]models.Log, 0, len(lines))

	for lineNumber, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}

		if len(parsedLogs) >= maxBulkLines {
			writeError(w, http.StatusBadRequest, fmt.Sprintf("Bulk ingest exceeds maximum of %d lines per request", maxBulkLines))
			return
		}

		parsedLog, err := service.ParseRawLog(line)
		if err != nil {
			writeError(
				w,
				http.StatusBadRequest,
				fmt.Sprintf("Invalid log on line %d: %v", lineNumber+1, err),
			)
			return
		}

		parsedLogs = append(parsedLogs, parsedLog)
	}

	if len(parsedLogs) == 0 {
		writeError(w, http.StatusBadRequest, "No log lines provided")
		return
	}

	createdLogs, err := h.logService.AddLogsAndReturn(parsedLogs)
	if err != nil {
		status := http.StatusBadRequest
		if !strings.Contains(err.Error(), "invalid") && !strings.Contains(err.Error(), "empty") && !strings.Contains(err.Error(), "exceeds") {
			status = http.StatusInternalServerError
		}
		writeError(w, status, "Failed to save bulk logs: "+err.Error())
		return
	}

	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"message":        "Bulk logs ingested successfully",
		"total_ingested": len(createdLogs),
		"logs":           createdLogs,
	})
}
