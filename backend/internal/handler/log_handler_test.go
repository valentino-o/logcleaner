package handler

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"logcleaner/internal/config"
	"logcleaner/internal/models"
	"logcleaner/internal/service"
)

type mockLogStore struct {
	logs []models.Log
}

func (m *mockLogStore) AddLog(entry models.Log) error {
	m.logs = append(m.logs, entry)
	return nil
}

func (m *mockLogStore) AddLogs(entries []models.Log) error {
	m.logs = append(m.logs, entries...)
	return nil
}

func (m *mockLogStore) GetLogByID(id string) (*models.Log, error) {
	for i := range m.logs {
		if m.logs[i].ID == id {
			cp := m.logs[i]
			return &cp, nil
		}
	}
	return nil, nil
}

func (m *mockLogStore) QueryLogs(filter models.LogFilter) ([]models.Log, int, error) {
	matched := make([]models.Log, 0)
	for _, entry := range m.logs {
		if filter.Level != "" && strings.ToUpper(entry.Level) != strings.ToUpper(filter.Level) {
			continue
		}
		if filter.Service != "" && entry.Service != filter.Service {
			continue
		}
		if filter.Search != "" {
			q := strings.ToLower(filter.Search)
			if !strings.Contains(strings.ToLower(entry.Message), q) &&
				!strings.Contains(strings.ToLower(entry.Source), q) &&
				!strings.Contains(strings.ToLower(entry.Service), q) &&
				!strings.Contains(strings.ToLower(entry.ID), q) {
				continue
			}
		}
		if filter.Start != nil && entry.Timestamp.Before(*filter.Start) {
			continue
		}
		if filter.End != nil && !entry.Timestamp.Before(*filter.End) {
			continue
		}
		matched = append(matched, entry)
	}

	total := len(matched)
	if filter.Offset >= total {
		return make([]models.Log, 0), total, nil
	}
	end := filter.Offset + filter.Limit
	if end > total {
		end = total
	}
	return matched[filter.Offset:end], total, nil
}

func (m *mockLogStore) GetAllLogs(limit, offset int) ([]models.Log, error) {
	logs, _, err := m.QueryLogs(models.LogFilter{Limit: limit, Offset: offset})
	return logs, err
}

func (m *mockLogStore) CountLogs() (int, error) { return len(m.logs), nil }

func (m *mockLogStore) FilterByLevel(level string, limit, offset int) ([]models.Log, error) {
	logs, _, err := m.QueryLogs(models.LogFilter{Level: level, Limit: limit, Offset: offset})
	return logs, err
}

func (m *mockLogStore) CountLogsByLevel(level string) (int, error) {
	_, total, err := m.QueryLogs(models.LogFilter{Level: level, Limit: 100})
	return total, err
}

func (m *mockLogStore) Search(query string, limit, offset int) ([]models.Log, error) {
	logs, _, err := m.QueryLogs(models.LogFilter{Search: query, Limit: limit, Offset: offset})
	return logs, err
}

func (m *mockLogStore) CountSearchResults(query string) (int, error) {
	_, total, err := m.QueryLogs(models.LogFilter{Search: query, Limit: 100})
	return total, err
}

func (m *mockLogStore) GetLogsByDateRange(start, end time.Time, limit, offset int) ([]models.Log, error) {
	logs, _, err := m.QueryLogs(models.LogFilter{Start: &start, End: &end, Limit: limit, Offset: offset})
	return logs, err
}

func (m *mockLogStore) CountLogsByDateRange(start, end time.Time) (int, error) {
	_, total, err := m.QueryLogs(models.LogFilter{Start: &start, End: &end, Limit: 100})
	return total, err
}

func (m *mockLogStore) CountDuplicates() (int, error) {
	resp, err := m.GetDuplicateGroups(50)
	return resp.DuplicateCount, err
}

func (m *mockLogStore) GetDuplicateGroups(limit int) (models.DuplicatesResponse, error) {
	counts := map[string]int{}
	sample := map[string]models.Log{}
	for _, l := range m.logs {
		key := strings.TrimSpace(l.Message)
		counts[key]++
		sample[key] = l
	}
	dups := len(m.logs) - len(counts)
	groups := make([]models.DuplicateGroup, 0)
	for msg, c := range counts {
		if c > 1 {
			s := sample[msg]
			groups = append(groups, models.DuplicateGroup{
				Message:        msg,
				Level:          s.Level,
				Count:          c,
				DuplicateCount: c - 1,
				Services:       []string{s.Service},
				FirstSeen:      s.Timestamp,
				LastSeen:       s.Timestamp,
				SampleID:       s.ID,
			})
		}
	}
	return models.DuplicatesResponse{
		DuplicateCount: dups,
		TotalLogs:      len(m.logs),
		UniqueMessages: len(counts),
		Groups:         groups,
	}, nil
}

func (m *mockLogStore) GetLevelStats() (map[string]int, error) {
	stats := map[string]int{"INFO": 0, "WARNING": 0, "ERROR": 0, "DEBUG": 0}
	for _, l := range m.logs {
		stats[strings.ToUpper(l.Level)]++
	}
	return stats, nil
}

func (m *mockLogStore) GetDistinctServices() ([]string, error) {
	seen := map[string]bool{}
	out := make([]string, 0)
	for _, l := range m.logs {
		if !seen[l.Service] {
			seen[l.Service] = true
			out = append(out, l.Service)
		}
	}
	return out, nil
}

func (m *mockLogStore) GetAnalytics(start, end *time.Time, thresholdPercent float64) (models.AnalyticsResponse, error) {
	stats, _ := m.GetLevelStats()
	dups, _ := m.CountDuplicates()
	return models.AnalyticsResponse{
		TotalLogs:      len(m.logs),
		DuplicateCount: dups,
		LevelCounts:    stats,
		Services:       make([]models.ServiceStat, 0),
		TimeSeries:     make([]models.TimeBucket, 0),
		ErrorTrend: models.ErrorTrend{
			Direction:        "stable",
			ThresholdPercent: thresholdPercent,
		},
	}, nil
}

func setupHandlerTest() (*LogHandler, *mockLogStore) {
	store := &mockLogStore{}
	svc := service.NewLogService(store)
	return NewLogHandler(svc), store
}

func TestCreateLogValidationAndSuccess(t *testing.T) {
	h, _ := setupHandlerTest()

	// Malformed JSON
	req := httptest.NewRequest(http.MethodPost, "/api/v1/logs", strings.NewReader(`{"level":`))
	rec := httptest.NewRecorder()
	h.CreateLog(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for malformed JSON, got %d", rec.Code)
	}

	// Unknown field rejected
	req = httptest.NewRequest(http.MethodPost, "/api/v1/logs", strings.NewReader(`{"level":"INFO","source":"api","message":"ok","unknown":1}`))
	rec = httptest.NewRecorder()
	h.CreateLog(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for unknown field, got %d", rec.Code)
	}

	// Valid log
	req = httptest.NewRequest(http.MethodPost, "/api/v1/logs", strings.NewReader(`{"level":"error","source":"auth-service","message":"Token expired"}`))
	rec = httptest.NewRecorder()
	h.CreateLog(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 for valid log, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestGetLogsReturnsEmptyArrayNotNull(t *testing.T) {
	h, _ := setupHandlerTest()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/logs?level=ERROR", nil)
	rec := httptest.NewRecorder()
	h.GetLogs(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"logs":[]`) {
		t.Fatalf("expected empty JSON array logs:[], got %s", rec.Body.String())
	}
}

func TestGetLogsCombinedFiltersAndISTDateRange(t *testing.T) {
	h, store := setupHandlerTest()
	ist := config.AsiaKolkataLocation()

	store.logs = []models.Log{
		{
			ID:        "LOG-1",
			Timestamp: time.Date(2026, 12, 11, 23, 50, 0, 0, ist),
			Level:     "ERROR",
			Source:    "payment-service",
			Service:   "payment-service",
			Message:   "Gateway timeout",
		},
		{
			ID:        "LOG-2",
			Timestamp: time.Date(2026, 12, 12, 0, 10, 0, 0, ist),
			Level:     "INFO",
			Source:    "payment-service",
			Service:   "payment-service",
			Message:   "Gateway recovered",
		},
	}

	req := httptest.NewRequest(http.MethodGet, "/api/v1/logs?level=ERROR&service=payment-service&search=Gateway&start=2026-12-11&end=2026-12-11", nil)
	rec := httptest.NewRecorder()
	h.GetLogs(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var resp models.PaginatedLogsResponse
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatal(err)
	}
	if resp.Total != 1 || len(resp.Logs) != 1 || resp.Logs[0].ID != "LOG-1" {
		t.Fatalf("unexpected filtered response: %+v", resp)
	}
}

func TestBulkIngestAndDuplicateGroupsAndCSVExport(t *testing.T) {
	h, _ := setupHandlerTest()

	payload := strings.Join([]string{
		"2026-12-11 23:30:00 ERROR auth-service Invalid token",
		"2026-12-11 23:31:00 ERROR auth-service Invalid token",
		"2026-12-11 23:32:00 INFO api-gateway Request completed",
	}, "\n")

	req := httptest.NewRequest(http.MethodPost, "/api/v1/logs/bulk-ingest", bytes.NewBufferString(payload))
	rec := httptest.NewRecorder()
	h.IngestBulkLogs(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 from bulk ingest, got %d: %s", rec.Code, rec.Body.String())
	}

	// Duplicate groups
	dupReq := httptest.NewRequest(http.MethodGet, "/api/v1/logs/duplicates", nil)
	dupRec := httptest.NewRecorder()
	h.GetDuplicateCount(dupRec, dupReq)
	if dupRec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", dupRec.Code)
	}
	var dupResp models.DuplicatesResponse
	if err := json.NewDecoder(dupRec.Body).Decode(&dupResp); err != nil {
		t.Fatal(err)
	}
	if dupResp.DuplicateCount != 1 || len(dupResp.Groups) != 1 {
		t.Fatalf("expected 1 duplicate and 1 group, got %+v", dupResp)
	}

	// CSV Export
	csvReq := httptest.NewRequest(http.MethodGet, "/api/v1/logs/export?level=ERROR", nil)
	csvRec := httptest.NewRecorder()
	h.ExportCSV(csvRec, csvReq)
	if csvRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for CSV export, got %d", csvRec.Code)
	}
	if ct := csvRec.Header().Get("Content-Type"); !strings.Contains(ct, "text/csv") {
		t.Fatalf("expected text/csv, got %s", ct)
	}
	if !strings.Contains(csvRec.Body.String(), "Invalid token") {
		t.Fatalf("expected exported CSV to contain matching ERROR logs")
	}
}

func TestGetLogByID(t *testing.T) {
	h, store := setupHandlerTest()
	store.logs = []models.Log{{ID: "LOG-abc", Timestamp: time.Now(), Level: "INFO", Source: "api", Service: "api", Message: "Started"}}

	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/logs/{id}", h.GetLogByID)

	req := httptest.NewRequest(http.MethodGet, "/api/v1/logs/LOG-abc", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	req404 := httptest.NewRequest(http.MethodGet, "/api/v1/logs/LOG-missing", nil)
	rec404 := httptest.NewRecorder()
	mux.ServeHTTP(rec404, req404)
	if rec404.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", rec404.Code)
	}
}
