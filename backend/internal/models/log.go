package models

import "time"

type Log struct {
	ID        string    `json:"id"`
	Timestamp time.Time `json:"timestamp"`
	Level     string    `json:"level"`
	Source    string    `json:"source"`
	Message   string    `json:"message"`
	Service   string    `json:"service"`
}

type LogFilter struct {
	Search  string
	Level   string
	Service string
	Start   *time.Time
	End     *time.Time
	Limit   int
	Offset  int
}

type PaginatedLogsResponse struct {
	Page        int   `json:"page"`
	Limit       int   `json:"limit"`
	Count       int   `json:"count"`
	Total       int   `json:"total"`
	TotalPages  int   `json:"total_pages"`
	HasNext     bool  `json:"has_next"`
	HasPrevious bool  `json:"has_previous"`
	Logs        []Log `json:"logs"`
}

type DuplicateGroup struct {
	Message        string    `json:"message"`
	Level          string    `json:"level"`
	Count          int       `json:"count"`
	DuplicateCount int       `json:"duplicate_count"`
	Services       []string  `json:"services"`
	FirstSeen      time.Time `json:"first_seen"`
	LastSeen       time.Time `json:"last_seen"`
	SampleID       string    `json:"sample_id"`
}

type DuplicatesResponse struct {
	DuplicateCount    int              `json:"duplicate_count"`
	TotalLogs         int              `json:"total_logs"`
	UniqueMessages    int              `json:"unique_messages"`
	DeduplicationRate float64          `json:"deduplication_rate"`
	Groups            []DuplicateGroup `json:"groups"`
}

type TimeBucket struct {
	Bucket    string    `json:"bucket"`
	Timestamp time.Time `json:"timestamp"`
	Total     int       `json:"total"`
	Info      int       `json:"info"`
	Warning   int       `json:"warning"`
	Error     int       `json:"error"`
	Debug     int       `json:"debug"`
}

type ServiceStat struct {
	Service  string `json:"service"`
	Total    int    `json:"total"`
	Info     int    `json:"info"`
	Warning  int    `json:"warning"`
	Error    int    `json:"error"`
	Debug    int    `json:"debug"`
}

type ErrorTrend struct {
	RecentTotal       int     `json:"recent_total"`
	RecentErrors      int     `json:"recent_errors"`
	PreviousErrors    int     `json:"previous_errors"`
	RecentErrorRate   float64 `json:"recent_error_rate"`
	ChangePercent     float64 `json:"change_percent"`
	Direction         string  `json:"direction"`
	ThresholdPercent  float64 `json:"threshold_percent"`
	AlertTriggered    bool    `json:"alert_triggered"`
}

type AnalyticsResponse struct {
	TotalLogs      int            `json:"total_logs"`
	DuplicateCount int            `json:"duplicate_count"`
	LevelCounts    map[string]int `json:"level_counts"`
	Services       []ServiceStat  `json:"services"`
	TimeSeries     []TimeBucket   `json:"time_series"`
	ErrorTrend     ErrorTrend     `json:"error_trend"`
}
