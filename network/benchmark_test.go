package main

import (
	"strconv"
	"testing"
	"time"
)

// Timing covers the in-memory correlation only, not JSON, HTTP, Forge, or any human actions.
func BenchmarkCorrelateCampus(b *testing.B) {
	stamp := time.Date(2026, 12, 14, 2, 20, 0, 0, time.UTC)
	x := Batch{Source: "synthetic-benchmark", AsOf: stamp.Add(time.Minute), WindowSeconds: 60, MaxAgeSeconds: 120}
	for district := 0; district < 100; district++ {
		router := "R" + strconv.Itoa(district)
		x.Alarms = append(x.Alarms, Alarm{router, router, "reachability", "DOWN", stamp})
		for n := 0; n < 100; n++ {
			device := router + "-" + strconv.Itoa(n)
			x.Services = append(x.Services, Service{device, router + "-org-" + strconv.Itoa(n/5), "standard", "transport", []string{device, router}})
			x.Alarms = append(x.Alarms, Alarm{device, device, "reachability", "DOWN", stamp.Add(time.Second)})
		}
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		result, err := Correlate(x)
		if err != nil || len(result.Incidents) != 100 || len(result.Review) != 0 {
			b.Fatal(err, "wrong incident count")
		}
		for _, group := range result.Incidents {
			if len(group.Events) != 101 || len(group.Sites) != 100 || len(group.Customers) != 20 {
				b.Fatal("incorrect grouping")
			}
		}
	}
}
