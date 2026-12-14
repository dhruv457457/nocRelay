package main

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
	_ "time/tzdata"
)

type AlarmColumns struct {
	ID, Device, Symptom, State, ObservedAt string
}
type AlarmExport struct {
	Source                       string
	AsOf                         time.Time
	WindowSeconds, MaxAgeSeconds int
	Services                     []Service
	CSV                          string
	Columns                      AlarmColumns
	StateValues                  map[string]string
	TimestampLayout              string
	TimestampZone                string
}

func exportClock(layout, zone string) (func(string) (time.Time, error), error) {
	if layout == "" && zone == "" {
		return func(value string) (time.Time, error) { return time.Parse(time.RFC3339, value) }, nil
	}
	switch layout {
	case "2006-01-02 15:04:05", "1/2/2006 3:04:05 PM", "2/1/2006 15:04:05":
	default:
		return nil, errors.New("select a supported export timestamp format")
	}
	if zone == "" || zone == "Local" {
		return nil, errors.New("select the export's explicit time zone")
	}
	location, err := time.LoadLocation(zone)
	if err != nil {
		return nil, errors.New("unknown export time zone")
	}
	return func(value string) (time.Time, error) {
		if at, err := time.Parse(time.RFC3339, value); err == nil {
			return at, nil
		}
		wall, err := time.Parse(layout, value)
		if err != nil {
			return time.Time{}, err
		}
		at, err := time.ParseInLocation(layout, value, location)
		if err != nil {
			return time.Time{}, err
		}
		sameWall := func(local time.Time) bool {
			_, offset := local.Zone()
			return local.Add(time.Duration(offset) * time.Second).Equal(wall)
		}
		if !sameWall(at) {
			return time.Time{}, errors.New("nonexistent local time")
		}
		_, offset := at.Zone()
		for _, shift := range []time.Duration{-26 * time.Hour, 26 * time.Hour} {
			_, nearby := at.Add(shift).Zone()
			if offset != nearby && sameWall(at.Add(time.Duration(offset-nearby)*time.Second)) {
				return time.Time{}, errors.New("ambiguous local time")
			}
		}
		return at, nil
	}, nil
}

func correlateExport(input AlarmExport) (Result, error) {
	batch, review, err := normalizeAlarmExport(input)
	if err != nil {
		return Result{}, err
	}
	if err := validateRemoteInventory(batch.Services); err != nil {
		return Result{}, err
	}
	result, err := Correlate(batch)
	if err != nil {
		return Result{}, err
	}
	result.Review = append(result.Review, review...)
	return result, nil
}

func normalizeAlarmExport(input AlarmExport) (Batch, []Review, error) {
	parseTime, err := exportClock(input.TimestampLayout, input.TimestampZone)
	if err != nil {
		return Batch{}, nil, err
	}
	columns := input.Columns
	required := []string{columns.ID, columns.Device, columns.Symptom, columns.State, columns.ObservedAt}
	missing := map[string]bool{}
	for _, name := range required {
		if strings.TrimSpace(name) == "" || missing[name] {
			return Batch{}, nil, errors.New("select five distinct column names")
		}
		missing[name] = true
	}
	for _, value := range input.StateValues {
		if value != "DOWN" && value != "CLEAR" {
			return Batch{}, nil, errors.New("map state values to DOWN or CLEAR")
		}
	}
	reader := csv.NewReader(strings.NewReader(strings.TrimPrefix(input.CSV, "\ufeff")))
	header, err := reader.Read()
	if err != nil {
		return Batch{}, nil, errors.New("read an export with column headers")
	}
	indices := map[string]int{}
	for i, name := range header {
		name = strings.TrimSpace(name)
		if !missing[name] {
			continue
		}
		if _, ok := indices[name]; ok {
			return Batch{}, nil, errors.New("duplicate export column")
		}
		indices[name] = i
	}
	if len(indices) != len(required) {
		return Batch{}, nil, errors.New("mapped export column is missing")
	}
	batch := Batch{Source: input.Source, AsOf: input.AsOf, WindowSeconds: input.WindowSeconds, MaxAgeSeconds: input.MaxAgeSeconds, Services: input.Services}
	if err := Validate(batch); err != nil {
		return Batch{}, nil, err
	}
	review := []Review{}
	for row := 2; ; row++ {
		fields, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return Batch{}, nil, fmt.Errorf("malformed export record %d", row)
		}
		if row > 10001 {
			return Batch{}, nil, errors.New("export exceeds 10000 events")
		}
		value := func(column string) string { return strings.TrimSpace(fields[indices[column]]) }
		id, device, symptom := value(columns.ID), value(columns.Device), value(columns.Symptom)
		state := input.StateValues[value(columns.State)]
		at, err := parseTime(value(columns.ObservedAt))
		if len(id) > 100 || len(device) > 100 || len(symptom) > 100 || id == "" || device == "" || symptom == "" || state == "" || err != nil {
			review = append(review, Review{Event: fmt.Sprintf("CSV record %d", row), Reason: "Unmapped, oversized or invalid event fields"})
			continue
		}
		batch.Alarms = append(batch.Alarms, Alarm{ID: id, Device: device, Symptom: symptom, State: state, At: at.UTC()})
	}
	return batch, review, nil
}
