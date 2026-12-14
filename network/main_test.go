package main

import (
	"encoding/json"
	"os"
	"testing"
	"time"
)

func TestSnapshot(t *testing.T) {
	raw, err := os.ReadFile("sample.json")
	if err != nil {
		t.Fatal(err)
	}
	var b Batch
	if err = json.Unmarshal(raw, &b); err != nil {
		t.Fatal(err)
	}
	b.Alarms = append(b.Alarms, b.Alarms[0])
	r, err := Correlate(b)
	if err != nil || len(r.Incidents) != 2 || r.DuplicateEvents != 1 || len(r.Review) != 1 {
		t.Fatal(err, r)
	}
	x := r.Incidents[1]
	if x.Equipment != "R7" || len(x.ObservedSites) != 4 || len(x.Customers) != 2 || len(x.Events) != 5 || x.Severity != "MAJOR" {
		t.Fatal(x)
	}
	clear := b.Alarms[0]
	clear.ID = "recovered"
	clear.State = "CLEAR"
	clear.At = b.AsOf
	b.Alarms = append([]Alarm{clear}, b.Alarms...)
	r, err = Correlate(b)
	if err != nil || r.ClearedDevices != 1 || len(r.Incidents) != 5 {
		t.Fatal(err, r)
	}
	b.AsOf = b.AsOf.Add(5 * time.Minute)
	r, err = Correlate(b)
	if err != nil || len(r.Incidents) > 0 || len(r.Review) != 7 {
		t.Fatal(err, r)
	}
}
func TestConflictingStateRegardlessOfOrder(t *testing.T) {
	stamp := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := Batch{Source: "demo", AsOf: stamp.Add(time.Minute), WindowSeconds: 30, MaxAgeSeconds: 120, Services: []Service{{"s", "c", "standard", "transport", []string{"a", "r"}}}}
	b.Alarms = []Alarm{{"1", "a", "down", "DOWN", b.AsOf}, {"2", "a", "down", "DOWN", stamp}, {"3", "a", "down", "CLEAR", stamp}}
	if _, err := Correlate(b); err == nil {
		t.Fatal("accepted contradictory observations")
	}
	b.Alarms[2] = Alarm{"3", "r", "down", "DOWN", stamp}
	r, err := Correlate(b)
	if err != nil || len(r.Incidents) != 2 {
		t.Fatal("grouped out-of-window alarm", r, err)
	}
	b.Alarms[2].At = b.AsOf
	b.Alarms[2].Symptom = "power"
	r, err = Correlate(b)
	if err != nil || len(r.Incidents) != 2 {
		t.Fatal("grouped distinct symptoms", r, err)
	}
}

func TestUpstreamMustFollowEquipmentOnEveryPath(t *testing.T) {
	stamp := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	b := Batch{
		Source: "demo", AsOf: stamp.Add(time.Minute), WindowSeconds: 60, MaxAgeSeconds: 120,
		Services: []Service{
			{"A", "C1", "standard", "transport", []string{"a", "edge", "r"}},
			{"B", "C2", "standard", "transport", []string{"b", "r", "edge"}},
		},
		Alarms: []Alarm{{"1", "edge", "loss", "DOWN", stamp}, {"2", "r", "loss", "DOWN", stamp}},
	}
	out, err := Correlate(b)
	if err != nil || len(out.Incidents) != 2 {
		t.Fatalf("inconsistent path direction was grouped: %+v %v", out, err)
	}
	b.Services[1].Path = []string{"b", "edge", "r"}
	out, err = Correlate(b)
	if err != nil || len(out.Incidents) != 1 || out.Incidents[0].Equipment != "r" || len(out.Incidents[0].Sites) != 2 {
		t.Fatalf("common upstream dependency was missed: %+v %v", out, err)
	}
}
