package repository

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"logcleaner/internal/config"
	"logcleaner/internal/models"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type LogRepository struct {
	db *pgxpool.Pool
}

func NewLogRepository(db *pgxpool.Pool) *LogRepository {
	return &LogRepository{db: db}
}

func queryContext() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), 10*time.Second)
}

func scanLogs(rows pgx.Rows) ([]models.Log, error) {
	logs := make([]models.Log, 0)
	for rows.Next() {
		var entry models.Log
		if err := rows.Scan(
			&entry.ID,
			&entry.Timestamp,
			&entry.Level,
			&entry.Source,
			&entry.Message,
			&entry.Service,
		); err != nil {
			return nil, err
		}
		logs = append(logs, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return logs, nil
}

// AddLog saves one log.
func (r *LogRepository) AddLog(entry models.Log) error {
	ctx, cancel := queryContext()
	defer cancel()

	query := `
		INSERT INTO logs (id, timestamp, level, source, message, service)
		VALUES ($1, $2, $3, $4, $5, $6)
	`

	_, err := r.db.Exec(
		ctx,
		query,
		entry.ID,
		entry.Timestamp,
		entry.Level,
		entry.Source,
		entry.Message,
		entry.Service,
	)
	return err
}

// AddLogs saves multiple logs in one transaction.
func (r *LogRepository) AddLogs(logs []models.Log) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	tx, err := r.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	query := `
		INSERT INTO logs (id, timestamp, level, source, message, service)
		VALUES ($1, $2, $3, $4, $5, $6)
	`

	for _, entry := range logs {
		if _, err := tx.Exec(
			ctx,
			query,
			entry.ID,
			entry.Timestamp,
			entry.Level,
			entry.Source,
			entry.Message,
			entry.Service,
		); err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}

// GetLogByID fetches a single log entry by its ID.
func (r *LogRepository) GetLogByID(id string) (*models.Log, error) {
	ctx, cancel := queryContext()
	defer cancel()

	var entry models.Log
	err := r.db.QueryRow(
		ctx,
		`SELECT id, timestamp, level, COALESCE(source, ''), message, COALESCE(service, '') FROM logs WHERE id = $1`,
		id,
	).Scan(
		&entry.ID,
		&entry.Timestamp,
		&entry.Level,
		&entry.Source,
		&entry.Message,
		&entry.Service,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &entry, nil
}

// buildWhereClause constructs a parameterized WHERE clause for LogFilter.
func buildWhereClause(filter models.LogFilter) (string, []interface{}) {
	var conditions []string
	var args []interface{}

	addArg := func(val interface{}) string {
		args = append(args, val)
		return fmt.Sprintf("$%d", len(args))
	}

	if search := strings.TrimSpace(filter.Search); search != "" {
		p := addArg("%" + search + "%")
		conditions = append(conditions, fmt.Sprintf("(message ILIKE %s OR source ILIKE %s OR service ILIKE %s OR id ILIKE %s)", p, p, p, p))
	}

	if level := strings.ToUpper(strings.TrimSpace(filter.Level)); level != "" {
		p := addArg(level)
		conditions = append(conditions, fmt.Sprintf("UPPER(level) = %s", p))
	}

	if service := strings.TrimSpace(filter.Service); service != "" {
		p := addArg(service)
		conditions = append(conditions, fmt.Sprintf("service = %s", p))
	}

	if filter.Start != nil {
		p := addArg(*filter.Start)
		conditions = append(conditions, fmt.Sprintf("timestamp >= %s", p))
	}

	if filter.End != nil {
		p := addArg(*filter.End)
		conditions = append(conditions, fmt.Sprintf("timestamp < %s", p))
	}

	if len(conditions) == 0 {
		return "", args
	}
	return "WHERE " + strings.Join(conditions, " AND "), args
}

// QueryLogs retrieves logs matching combined filters along with total matching count.
func (r *LogRepository) QueryLogs(filter models.LogFilter) ([]models.Log, int, error) {
	ctx, cancel := queryContext()
	defer cancel()

	whereSQL, args := buildWhereClause(filter)

	var total int
	countSQL := "SELECT COUNT(*) FROM logs " + whereSQL
	if err := r.db.QueryRow(ctx, countSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	limitArg := fmt.Sprintf("$%d", len(args)+1)
	offsetArg := fmt.Sprintf("$%d", len(args)+2)
	queryArgs := append(append([]interface{}{}, args...), filter.Limit, filter.Offset)

	selectSQL := fmt.Sprintf(
		`SELECT id, timestamp, level, COALESCE(source, ''), message, COALESCE(service, '')
		 FROM logs
		 %s
		 ORDER BY timestamp DESC, id DESC
		 LIMIT %s OFFSET %s`,
		whereSQL,
		limitArg,
		offsetArg,
	)

	rows, err := r.db.Query(ctx, selectSQL, queryArgs...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	logs, err := scanLogs(rows)
	if err != nil {
		return nil, 0, err
	}

	return logs, total, nil
}

// GetAllLogs retrieves logs using pagination.
func (r *LogRepository) GetAllLogs(limit, offset int) ([]models.Log, error) {
	logs, _, err := r.QueryLogs(models.LogFilter{Limit: limit, Offset: offset})
	return logs, err
}

func (r *LogRepository) FilterByLevel(level string, limit, offset int) ([]models.Log, error) {
	logs, _, err := r.QueryLogs(models.LogFilter{Level: level, Limit: limit, Offset: offset})
	return logs, err
}

func (r *LogRepository) Search(queryText string, limit, offset int) ([]models.Log, error) {
	logs, _, err := r.QueryLogs(models.LogFilter{Search: queryText, Limit: limit, Offset: offset})
	return logs, err
}

// CountDuplicates counts repeated messages beyond the first occurrence.
func (r *LogRepository) CountDuplicates() (int, error) {
	ctx, cancel := queryContext()
	defer cancel()

	query := `
		SELECT COALESCE(SUM(duplicate_count), 0)::int
		FROM (
			SELECT COUNT(*) - 1 AS duplicate_count
			FROM logs
			GROUP BY BTRIM(message)
			HAVING COUNT(*) > 1
		) AS duplicates
	`

	var count int
	err := r.db.QueryRow(ctx, query).Scan(&count)
	return count, err
}

// GetDuplicateGroups returns duplicate summary metrics and grouped duplicate log messages.
func (r *LogRepository) GetDuplicateGroups(limit int) (models.DuplicatesResponse, error) {
	ctx, cancel := queryContext()
	defer cancel()

	if limit <= 0 || limit > 200 {
		limit = 50
	}

	var resp models.DuplicatesResponse
	resp.Groups = make([]models.DuplicateGroup, 0)

	err := r.db.QueryRow(
		ctx,
		`SELECT COUNT(*)::int, COUNT(DISTINCT BTRIM(message))::int FROM logs`,
	).Scan(&resp.TotalLogs, &resp.UniqueMessages)
	if err != nil {
		return resp, err
	}

	resp.DuplicateCount = resp.TotalLogs - resp.UniqueMessages
	if resp.DuplicateCount < 0 {
		resp.DuplicateCount = 0
	}
	if resp.TotalLogs > 0 {
		resp.DeduplicationRate = float64(resp.DuplicateCount) / float64(resp.TotalLogs) * 100
	}

	rows, err := r.db.Query(
		ctx,
		`SELECT
			BTRIM(message) AS norm_msg,
			MAX(UPPER(level)) AS level,
			COUNT(*)::int AS total_count,
			(COUNT(*) - 1)::int AS duplicate_count,
			ARRAY_AGG(DISTINCT COALESCE(service, '') ORDER BY COALESCE(service, '')) AS services,
			MIN(timestamp) AS first_seen,
			MAX(timestamp) AS last_seen,
			(ARRAY_AGG(id ORDER BY timestamp DESC, id DESC))[1] AS sample_id
		FROM logs
		GROUP BY BTRIM(message)
		HAVING COUNT(*) > 1
		ORDER BY COUNT(*) DESC, MAX(timestamp) DESC
		LIMIT $1`,
		limit,
	)
	if err != nil {
		return resp, err
	}
	defer rows.Close()

	for rows.Next() {
		var grp models.DuplicateGroup
		if err := rows.Scan(
			&grp.Message,
			&grp.Level,
			&grp.Count,
			&grp.DuplicateCount,
			&grp.Services,
			&grp.FirstSeen,
			&grp.LastSeen,
			&grp.SampleID,
		); err != nil {
			return resp, err
		}
		if grp.Services == nil {
			grp.Services = make([]string, 0)
		}
		resp.Groups = append(resp.Groups, grp)
	}

	return resp, rows.Err()
}

// GetLevelStats returns counts for each log level.
func (r *LogRepository) GetLevelStats() (map[string]int, error) {
	ctx, cancel := queryContext()
	defer cancel()

	query := `
		SELECT UPPER(level), COUNT(*)::int
		FROM logs
		GROUP BY UPPER(level)
	`

	rows, err := r.db.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	stats := map[string]int{
		"INFO":    0,
		"WARNING": 0,
		"ERROR":   0,
		"DEBUG":   0,
	}

	for rows.Next() {
		var level string
		var count int
		if err := rows.Scan(&level, &count); err != nil {
			return nil, err
		}
		stats[level] = count
	}

	return stats, rows.Err()
}

func (r *LogRepository) CountLogs() (int, error) {
	ctx, cancel := queryContext()
	defer cancel()

	var total int
	err := r.db.QueryRow(ctx, "SELECT COUNT(*) FROM logs").Scan(&total)
	return total, err
}

func (r *LogRepository) CountLogsByLevel(level string) (int, error) {
	ctx, cancel := queryContext()
	defer cancel()

	var total int
	err := r.db.QueryRow(
		ctx,
		`SELECT COUNT(*) FROM logs WHERE UPPER(level) = $1`,
		strings.ToUpper(strings.TrimSpace(level)),
	).Scan(&total)
	return total, err
}

func (r *LogRepository) CountSearchResults(queryText string) (int, error) {
	ctx, cancel := queryContext()
	defer cancel()

	var total int
	err := r.db.QueryRow(
		ctx,
		`SELECT COUNT(*) FROM logs
		 WHERE message ILIKE $1
		    OR source ILIKE $1
		    OR service ILIKE $1
		    OR id ILIKE $1`,
		"%"+strings.TrimSpace(queryText)+"%",
	).Scan(&total)
	return total, err
}

func (r *LogRepository) GetLogsByDateRange(start, end time.Time, limit, offset int) ([]models.Log, error) {
	logs, _, err := r.QueryLogs(models.LogFilter{Start: &start, End: &end, Limit: limit, Offset: offset})
	return logs, err
}

func (r *LogRepository) CountLogsByDateRange(start, end time.Time) (int, error) {
	ctx, cancel := queryContext()
	defer cancel()

	var total int
	err := r.db.QueryRow(
		ctx,
		`SELECT COUNT(*) FROM logs WHERE timestamp >= $1 AND timestamp < $2`,
		start,
		end,
	).Scan(&total)
	return total, err
}

// GetDistinctServices returns all unique services sorted alphabetically.
func (r *LogRepository) GetDistinctServices() ([]string, error) {
	ctx, cancel := queryContext()
	defer cancel()

	rows, err := r.db.Query(ctx, `SELECT DISTINCT COALESCE(service, '') FROM logs WHERE COALESCE(service, '') <> '' ORDER BY 1 ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	services := make([]string, 0)
	for rows.Next() {
		var svc string
		if err := rows.Scan(&svc); err != nil {
			return nil, err
		}
		services = append(services, svc)
	}
	return services, rows.Err()
}

// GetAnalytics returns aggregated level counts, service breakdown, time series in Asia/Kolkata, and error trends.
func (r *LogRepository) GetAnalytics(start, end *time.Time, thresholdPercent float64) (models.AnalyticsResponse, error) {
	ctx, cancel := queryContext()
	defer cancel()

	if thresholdPercent <= 0 {
		thresholdPercent = 20
	}

	resp := models.AnalyticsResponse{
		LevelCounts: map[string]int{
			"INFO":    0,
			"WARNING": 0,
			"ERROR":   0,
			"DEBUG":   0,
		},
		Services:   make([]models.ServiceStat, 0),
		TimeSeries: make([]models.TimeBucket, 0),
		ErrorTrend: models.ErrorTrend{
			Direction:        "stable",
			ThresholdPercent: thresholdPercent,
		},
	}

	whereSQL, args := buildWhereClause(models.LogFilter{Start: start, End: end})

	// 1. Level counts + total logs within date range.
	levelQuery := fmt.Sprintf(`SELECT UPPER(level), COUNT(*)::int FROM logs %s GROUP BY UPPER(level)`, whereSQL)
	levelRows, err := r.db.Query(ctx, levelQuery, args...)
	if err != nil {
		return resp, err
	}
	for levelRows.Next() {
		var lvl string
		var cnt int
		if err := levelRows.Scan(&lvl, &cnt); err != nil {
			levelRows.Close()
			return resp, err
		}
		resp.LevelCounts[lvl] = cnt
		resp.TotalLogs += cnt
	}
	if err := levelRows.Err(); err != nil {
		levelRows.Close()
		return resp, err
	}
	levelRows.Close()

	// 2. Duplicate count within filter.
	dupQuery := fmt.Sprintf(
		`SELECT COALESCE(SUM(dup_cnt), 0)::int FROM (
			SELECT COUNT(*) - 1 AS dup_cnt FROM logs %s GROUP BY BTRIM(message) HAVING COUNT(*) > 1
		) d`,
		whereSQL,
	)
	if err := r.db.QueryRow(ctx, dupQuery, args...).Scan(&resp.DuplicateCount); err != nil {
		return resp, err
	}

	// 3. Service distribution.
	svcQuery := fmt.Sprintf(
		`SELECT
			COALESCE(service, 'unknown') AS service,
			COUNT(*)::int AS total,
			COUNT(*) FILTER (WHERE UPPER(level) = 'INFO')::int AS info_cnt,
			COUNT(*) FILTER (WHERE UPPER(level) = 'WARNING')::int AS warn_cnt,
			COUNT(*) FILTER (WHERE UPPER(level) = 'ERROR')::int AS err_cnt,
			COUNT(*) FILTER (WHERE UPPER(level) = 'DEBUG')::int AS dbg_cnt
		FROM logs
		%s
		GROUP BY COALESCE(service, 'unknown')
		ORDER BY total DESC, service ASC
		LIMIT 20`,
		whereSQL,
	)
	svcRows, err := r.db.Query(ctx, svcQuery, args...)
	if err != nil {
		return resp, err
	}
	for svcRows.Next() {
		var st models.ServiceStat
		if err := svcRows.Scan(&st.Service, &st.Total, &st.Info, &st.Warning, &st.Error, &st.Debug); err != nil {
			svcRows.Close()
			return resp, err
		}
		resp.Services = append(resp.Services, st)
	}
	if err := svcRows.Err(); err != nil {
		svcRows.Close()
		return resp, err
	}
	svcRows.Close()

	// 4. Determine appropriate time bucket granularity in Asia/Kolkata.
	var minTs, maxTs *time.Time
	spanQuery := fmt.Sprintf(`SELECT MIN(timestamp), MAX(timestamp) FROM logs %s`, whereSQL)
	if err := r.db.QueryRow(ctx, spanQuery, args...).Scan(&minTs, &maxTs); err != nil {
		return resp, err
	}

	if minTs != nil && maxTs != nil {
		span := maxTs.Sub(*minTs)
		bucketExpr := "date_trunc('hour', timestamp AT TIME ZONE 'Asia/Kolkata')"
		labelLayout := "02 Jan 15:00"

		if span <= 3*time.Hour {
			// 5-minute buckets in IST.
			bucketExpr = "to_timestamp(floor(extract(epoch from (timestamp AT TIME ZONE 'Asia/Kolkata')) / 300) * 300) AT TIME ZONE 'UTC'"
			labelLayout = "15:04"
		} else if span > 72*time.Hour {
			bucketExpr = "date_trunc('day', timestamp AT TIME ZONE 'Asia/Kolkata')"
			labelLayout = "02 Jan"
		}

		tsQuery := fmt.Sprintf(
			`SELECT
				%s AS bucket_ts,
				COUNT(*)::int AS total,
				COUNT(*) FILTER (WHERE UPPER(level) = 'INFO')::int,
				COUNT(*) FILTER (WHERE UPPER(level) = 'WARNING')::int,
				COUNT(*) FILTER (WHERE UPPER(level) = 'ERROR')::int,
				COUNT(*) FILTER (WHERE UPPER(level) = 'DEBUG')::int
			FROM logs
			%s
			GROUP BY bucket_ts
			ORDER BY bucket_ts ASC
			LIMIT 96`,
			bucketExpr,
			whereSQL,
		)

		tsRows, err := r.db.Query(ctx, tsQuery, args...)
		if err != nil {
			return resp, err
		}
		istLoc := config.AsiaKolkataLocation()
		for tsRows.Next() {
			var b models.TimeBucket
			var rawTS time.Time
			if err := tsRows.Scan(&rawTS, &b.Total, &b.Info, &b.Warning, &b.Error, &b.Debug); err != nil {
				tsRows.Close()
				return resp, err
			}
			// Reconstruct timestamp in IST wall-clock time.
			istTS := time.Date(rawTS.Year(), rawTS.Month(), rawTS.Day(), rawTS.Hour(), rawTS.Minute(), rawTS.Second(), 0, istLoc)
			b.Timestamp = istTS
			b.Bucket = istTS.Format(labelLayout)
			resp.TimeSeries = append(resp.TimeSeries, b)
		}
		if err := tsRows.Err(); err != nil {
			tsRows.Close()
			return resp, err
		}
		tsRows.Close()
	}

	// 5. Error trend detection: compare latest 1h window vs preceding 1h window (or overall if no recent hour logs).
	var recentTotal, recentErrors, prevErrors int
	refTime := time.Now()
	if maxTs != nil && maxTs.Before(refTime) {
		// Anchor to latest log if dataset is historical so demo/seeded logs show meaningful trends.
		if refTime.Sub(*maxTs) > 2*time.Hour {
			refTime = *maxTs
		}
	}
	recentStart := refTime.Add(-1 * time.Hour)
	prevStart := refTime.Add(-2 * time.Hour)

	err = r.db.QueryRow(
		ctx,
		`SELECT
			COUNT(*) FILTER (WHERE timestamp >= $1 AND timestamp <= $3)::int,
			COUNT(*) FILTER (WHERE timestamp >= $1 AND timestamp <= $3 AND UPPER(level) = 'ERROR')::int,
			COUNT(*) FILTER (WHERE timestamp >= $2 AND timestamp < $1 AND UPPER(level) = 'ERROR')::int
		FROM logs`,
		recentStart,
		prevStart,
		refTime.Add(time.Minute),
	).Scan(&recentTotal, &recentErrors, &prevErrors)
	if err != nil {
		return resp, err
	}

	resp.ErrorTrend.RecentTotal = recentTotal
	resp.ErrorTrend.RecentErrors = recentErrors
	resp.ErrorTrend.PreviousErrors = prevErrors
	if recentTotal > 0 {
		resp.ErrorTrend.RecentErrorRate = float64(recentErrors) / float64(recentTotal) * 100
	} else if resp.TotalLogs > 0 {
		resp.ErrorTrend.RecentErrorRate = float64(resp.LevelCounts["ERROR"]) / float64(resp.TotalLogs) * 100
	}

	if prevErrors > 0 {
		resp.ErrorTrend.ChangePercent = (float64(recentErrors-prevErrors) / float64(prevErrors)) * 100
	} else if recentErrors > 0 {
		resp.ErrorTrend.ChangePercent = 100
	}

	if recentErrors > prevErrors {
		resp.ErrorTrend.Direction = "increasing"
	} else if recentErrors < prevErrors {
		resp.ErrorTrend.Direction = "decreasing"
	} else {
		resp.ErrorTrend.Direction = "stable"
	}

	resp.ErrorTrend.AlertTriggered = resp.ErrorTrend.RecentErrorRate >= thresholdPercent && (recentErrors > 0 || resp.LevelCounts["ERROR"] > 0)

	return resp, nil
}
