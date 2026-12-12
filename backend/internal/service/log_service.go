package service

import (
	"fmt"
	"strings"
	"time"

	"logcleaner/internal/config"
	"logcleaner/internal/models"
)

// LogStore defines the persistence operations required by LogService.
type LogStore interface {
	AddLog(log models.Log) error
	AddLogs(logs []models.Log) error
	GetLogByID(id string) (*models.Log, error)
	QueryLogs(filter models.LogFilter) ([]models.Log, int, error)
	GetAllLogs(limit, offset int) ([]models.Log, error)
	CountLogs() (int, error)
	FilterByLevel(level string, limit, offset int) ([]models.Log, error)
	CountLogsByLevel(level string) (int, error)
	Search(query string, limit, offset int) ([]models.Log, error)
	CountSearchResults(query string) (int, error)
	GetLogsByDateRange(start, end time.Time, limit, offset int) ([]models.Log, error)
	CountLogsByDateRange(start, end time.Time) (int, error)
	CountDuplicates() (int, error)
	GetDuplicateGroups(limit int) (models.DuplicatesResponse, error)
	GetLevelStats() (map[string]int, error)
	GetDistinctServices() ([]string, error)
	GetAnalytics(start, end *time.Time, thresholdPercent float64) (models.AnalyticsResponse, error)
}

type LogService struct {
	repo   LogStore
	broker *LogBroker
}

func NewLogService(repo LogStore) *LogService {
	return &LogService{
		repo:   repo,
		broker: NewLogBroker(),
	}
}

func (s *LogService) Broker() *LogBroker {
	return s.broker
}

func IsValidLevel(level string) bool {
	switch strings.ToUpper(strings.TrimSpace(level)) {
	case "INFO", "WARNING", "ERROR", "DEBUG":
		return true
	default:
		return false
	}
}

func prepareLog(entry models.Log) (models.Log, error) {
	entry.Level = strings.ToUpper(strings.TrimSpace(entry.Level))
	entry.Source = strings.TrimSpace(entry.Source)
	entry.Message = strings.TrimSpace(entry.Message)
	entry.Service = strings.TrimSpace(entry.Service)

	if entry.Message == "" {
		return models.Log{}, fmt.Errorf("log message cannot be empty")
	}
	if len(entry.Message) > 10000 {
		return models.Log{}, fmt.Errorf("log message exceeds maximum length of 10000 characters")
	}

	if entry.Source == "" {
		return models.Log{}, fmt.Errorf("log source cannot be empty")
	}
	if len(entry.Source) > 128 {
		return models.Log{}, fmt.Errorf("log source exceeds maximum length of 128 characters")
	}
	if len(entry.Service) > 128 {
		return models.Log{}, fmt.Errorf("log service exceeds maximum length of 128 characters")
	}

	if !IsValidLevel(entry.Level) {
		return models.Log{}, fmt.Errorf("invalid log level: use INFO, WARNING, ERROR, or DEBUG")
	}

	if entry.ID == "" {
		id, err := generateLogID()
		if err != nil {
			return models.Log{}, err
		}
		entry.ID = id
	} else {
		entry.ID = strings.TrimSpace(entry.ID)
		if len(entry.ID) > 128 {
			return models.Log{}, fmt.Errorf("log id exceeds maximum length of 128 characters")
		}
	}

	istLoc := config.AsiaKolkataLocation()
	if entry.Timestamp.IsZero() {
		entry.Timestamp = time.Now().In(istLoc)
	} else {
		entry.Timestamp = entry.Timestamp.In(istLoc)
	}

	if entry.Service == "" {
		entry.Service = entry.Source
	}

	return entry, nil
}

func (s *LogService) AddLog(entry models.Log) error {
	_, err := s.AddLogAndReturn(entry)
	return err
}

func (s *LogService) AddLogAndReturn(entry models.Log) (models.Log, error) {
	prepared, err := prepareLog(entry)
	if err != nil {
		return models.Log{}, err
	}

	if err := s.repo.AddLog(prepared); err != nil {
		return models.Log{}, err
	}

	if s.broker != nil {
		s.broker.Publish(prepared)
	}

	return prepared, nil
}

func (s *LogService) AddLogs(logs []models.Log) error {
	_, err := s.AddLogsAndReturn(logs)
	return err
}

func (s *LogService) AddLogsAndReturn(logs []models.Log) ([]models.Log, error) {
	if len(logs) == 0 {
		return nil, fmt.Errorf("at least one log is required")
	}

	preparedLogs := make([]models.Log, 0, len(logs))
	for _, entry := range logs {
		prepared, err := prepareLog(entry)
		if err != nil {
			return nil, err
		}
		preparedLogs = append(preparedLogs, prepared)
	}

	if err := s.repo.AddLogs(preparedLogs); err != nil {
		return nil, err
	}

	if s.broker != nil {
		s.broker.Publish(preparedLogs...)
	}

	return preparedLogs, nil
}

func (s *LogService) GetLogByID(id string) (*models.Log, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return nil, fmt.Errorf("log id cannot be empty")
	}
	return s.repo.GetLogByID(trimmed)
}

func (s *LogService) QueryLogs(filter models.LogFilter) ([]models.Log, int, error) {
	if filter.Level != "" && !IsValidLevel(filter.Level) {
		return nil, 0, fmt.Errorf("invalid log level: use INFO, WARNING, ERROR, or DEBUG")
	}
	if filter.Start != nil && filter.End != nil && !filter.End.After(*filter.Start) {
		return nil, 0, fmt.Errorf("end date must be on or after start date")
	}
	return s.repo.QueryLogs(filter)
}

func (s *LogService) GetAllLogs(limit, offset int) ([]models.Log, error) {
	return s.repo.GetAllLogs(limit, offset)
}

func (s *LogService) CountLogs() (int, error) {
	return s.repo.CountLogs()
}

func (s *LogService) FilterByLevel(level string, limit, offset int) ([]models.Log, error) {
	return s.repo.FilterByLevel(level, limit, offset)
}

func (s *LogService) Search(query string, limit, offset int) ([]models.Log, error) {
	return s.repo.Search(query, limit, offset)
}

func (s *LogService) CountDuplicates() (int, error) {
	return s.repo.CountDuplicates()
}

func (s *LogService) GetDuplicateGroups(limit int) (models.DuplicatesResponse, error) {
	return s.repo.GetDuplicateGroups(limit)
}

func (s *LogService) GetLevelStats() (map[string]int, error) {
	return s.repo.GetLevelStats()
}

func (s *LogService) CountLogsByLevel(level string) (int, error) {
	return s.repo.CountLogsByLevel(level)
}

func (s *LogService) CountSearchResults(query string) (int, error) {
	return s.repo.CountSearchResults(query)
}

func (s *LogService) GetLogsByDateRange(start, end time.Time, limit, offset int) ([]models.Log, error) {
	if !end.After(start) {
		return nil, fmt.Errorf("end date must be after start date")
	}
	return s.repo.GetLogsByDateRange(start, end, limit, offset)
}

func (s *LogService) CountLogsByDateRange(start, end time.Time) (int, error) {
	if !end.After(start) {
		return 0, fmt.Errorf("end date must be after start date")
	}
	return s.repo.CountLogsByDateRange(start, end)
}

func (s *LogService) GetDistinctServices() ([]string, error) {
	return s.repo.GetDistinctServices()
}

func (s *LogService) GetAnalytics(start, end *time.Time, thresholdPercent float64) (models.AnalyticsResponse, error) {
	if start != nil && end != nil && !end.After(*start) {
		return models.AnalyticsResponse{}, fmt.Errorf("end date must be on or after start date")
	}
	return s.repo.GetAnalytics(start, end, thresholdPercent)
}
