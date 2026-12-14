// Command network correlates an inventory snapshot and a batch of monitoring events.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"sort"
	"strings"
	"time"
)

type Service struct {
	Site, Customer, Class, Skill string
	Path                         []string // ordered from customer equipment to upstream dependencies
}
type Alarm struct {
	ID, Device, Symptom, State string
	At                         time.Time
}
type Batch struct {
	Source                       string
	AsOf                         time.Time
	WindowSeconds, MaxAgeSeconds int
	Services                     []Service
	Alarms                       []Alarm
}
type Incident struct {
	RootEvent                               string
	Equipment, Skill, Severity, Symptom     string
	Sites, Customers, Events, ObservedSites []string
	Start                                   time.Time
}
type Review struct{ Event, Reason string }
type Result struct {
	Source          string
	AsOf            time.Time
	Incidents       []Incident
	Review          []Review
	DuplicateEvents int
	ClearedDevices  int
}

type values map[string]bool

func (v values) sorted() []string {
	out := make([]string, 0, len(v))
	for s := range v {
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}
func Validate(b Batch) error {
	if len(b.Alarms) > 100000 || len(b.Services) > 50000 {
		return errors.New("snapshot exceeds batch limit")
	}
	if strings.TrimSpace(b.Source) == "" || b.AsOf.IsZero() || b.WindowSeconds < 1 || b.MaxAgeSeconds < 1 {
		return errors.New("source, observation time and positive windows required")
	}
	for _, s := range b.Services {
		if strings.TrimSpace(s.Site) == "" || strings.TrimSpace(s.Customer) == "" || strings.TrimSpace(s.Skill) == "" || len(s.Path) == 0 || len(s.Path) > 64 {
			return errors.New("missing service identity, skill or path")
		}
		seen := map[string]bool{}
		for _, n := range s.Path {
			if strings.TrimSpace(n) == "" || seen[n] {
				return errors.New("empty or looping service path")
			}
			seen[n] = true
		}
	}
	return nil
}

type signal struct{ device, symptom string }

func Correlate(b Batch) (Result, error) {
	r := Result{Source: b.Source, AsOf: b.AsOf.UTC(), Incidents: []Incident{}, Review: []Review{}}
	if err := Validate(b); err != nil {
		return r, err
	}
	// Index pointers into this immutable batch instead of copying each service at every hop.
	paths := make(map[string][]*Service, len(b.Services))
	for i := range b.Services {
		s := &b.Services[i]
		for _, n := range s.Path {
			paths[n] = append(paths[n], s)
		}
	}
	ids := make(map[string]Alarm, len(b.Alarms))
	latest := make(map[signal]Alarm, min(len(b.Alarms), len(paths)))
	type instant struct {
		signal
		at time.Time
	}
	observations := make(map[instant]string, len(b.Alarms))
	clears := map[signal]time.Time{}
	review := func(a Alarm, why string) { r.Review = append(r.Review, Review{a.ID, why}) }
	for _, a := range b.Alarms {
		a.State = strings.ToUpper(strings.TrimSpace(a.State))
		a.Symptom = strings.ToLower(strings.TrimSpace(a.Symptom))
		if a.ID == "" || a.Device == "" || a.Symptom == "" || a.At.IsZero() || a.At.After(b.AsOf) || (a.State != "DOWN" && a.State != "CLEAR") {
			review(a, "Invalid or future event")
			continue
		}
		a.At = a.At.UTC()
		if prev, ok := ids[a.ID]; ok {
			if prev != a {
				return r, fmt.Errorf("conflicting event ID %s", a.ID)
			}
			r.DuplicateEvents++
			continue
		}
		ids[a.ID] = a
		if len(paths[a.Device]) == 0 {
			review(a, "Unmapped equipment")
			continue
		}
		k := signal{a.Device, a.Symptom}
		old, ok := latest[k]
		if a.State == "CLEAR" && a.At.After(clears[k]) {
			clears[k] = a.At
		}
		when := instant{k, a.At}
		if observed, seen := observations[when]; seen && observed != a.State {
			return r, fmt.Errorf("conflicting observations for %s", a.Device)
		}
		observations[when] = a.State
		if !ok || a.At.After(old.At) || (a.At.Equal(old.At) && a.ID < old.ID) {
			latest[k] = a
		}
	}
	active := make(map[signal]Alarm, len(latest))
	for k, a := range latest {
		if b.AsOf.Sub(a.At).Seconds() > float64(b.MaxAgeSeconds) {
			review(a, "Stale observation")
			continue
		}
		if a.State == "CLEAR" {
			r.ClearedDevices++
			continue
		}
		active[k] = a
	}
	// Bound fan-out before constructing the output. Repeated symptoms on a large
	// shared dependency can otherwise expand a small input into millions of rows.
	remaining := 500_000
	for k := range active {
		remaining -= len(paths[k.device])
		if remaining < 0 {
			return r, errors.New("impact expansion too large: split the snapshot by independent topology or symptom")
		}
	}
	// Only group behind a directly observed upstream alarm on every path through this device.
	groups := map[signal]*Incident{}
	observedSites := map[*Incident]values{}
	assigned := make(map[signal]*Incident, len(active))
	roots := make(map[signal]signal, len(active))
	for k, a := range active {
		services := paths[k.device]
		path := services[0].Path
		for _, n := range path[slices.Index(path, k.device)+1:] {
			upstreamSignal := signal{n, k.symptom}
			candidate, ok := active[upstreamSignal]
			if !ok || candidate.At.Sub(a.At).Abs().Seconds() > float64(b.WindowSeconds) {
				continue
			}
			upstream := true
			for _, s := range services[1:] {
				if !slices.Contains(s.Path[slices.Index(s.Path, k.device)+1:], n) {
					upstream = false
					break
				}
			}
			if upstream {
				roots[k] = upstreamSignal
			}
		}
	}
	for k, a := range active {
		key, shared := roots[k]
		// If an intermediate alarm points farther upstream outside this event window, keep this event independent.
		if _, nested := roots[key]; !shared || nested {
			key = k
		}
		g := groups[key]
		if g == nil {
			services := paths[key.device]
			g = &Incident{Equipment: key.device, Symptom: k.symptom, Skill: services[0].Skill, Start: a.At, Severity: "MINOR"}
			groups[key] = g
			sites, customers := make(values, len(services)), values{}
			observedSites[g] = values{}
			for _, s := range services {
				sites[s.Site] = true
				customers[s.Customer] = true
				if s.Skill != g.Skill {
					g.Skill = ""
				}
				if strings.EqualFold(s.Class, "critical") {
					g.Severity = "CRITICAL"
				}
			}
			g.Sites = sites.sorted()
			g.Customers = customers.sorted()
			if len(g.Sites) > 1 && g.Severity == "MINOR" {
				g.Severity = "MAJOR"
			}
		}
		assigned[k] = g
		if a.At.Before(g.Start) {
			g.Start = a.At
		}
		services := paths[k.device]
		if len(services) == 1 && services[0].Path[0] == k.device {
			observedSites[g][services[0].Site] = true
		}
	}
	// Preserve IDs of repeated active notifications since the latest clear.
	for _, a := range ids {
		if a.State != "DOWN" {
			continue
		}
		k := signal{a.Device, a.Symptom}
		if g := assigned[k]; g != nil && a.At.After(clears[k]) {
			if a.Device == g.Equipment && (g.RootEvent == "" || a.At.Before(ids[g.RootEvent].At) || (a.At.Equal(ids[g.RootEvent].At) && a.ID < g.RootEvent)) {
				g.RootEvent = a.ID
			}
			g.Events = append(g.Events, a.ID)
			if a.At.Before(g.Start) {
				g.Start = a.At
			}
		}
	}
	for _, g := range groups {
		sort.Strings(g.Events)
		g.ObservedSites = observedSites[g].sorted()
		r.Incidents = append(r.Incidents, *g)
	}
	sort.Slice(r.Incidents, func(i, j int) bool {
		a, b := r.Incidents[i], r.Incidents[j]
		if a.Equipment == b.Equipment {
			return a.Symptom < b.Symptom
		}
		return a.Equipment < b.Equipment
	})
	sort.Slice(r.Review, func(i, j int) bool {
		if r.Review[i].Event == r.Review[j].Event {
			return r.Review[i].Reason < r.Review[j].Reason
		}
		return r.Review[i].Event < r.Review[j].Event
	})
	return r, nil
}
func run(in io.Reader, out io.Writer) error {
	var batch Batch
	return runInput(in, out, &batch, Correlate)
}
func runInput[T any](in io.Reader, out io.Writer, input *T, process func(T) (Result, error)) error {
	limited := &io.LimitedReader{R: in, N: 32 << 20}
	dec := json.NewDecoder(limited)
	dec.DisallowUnknownFields()
	if err := dec.Decode(input); err != nil {
		return err
	}
	if dec.Decode(&struct{}{}) != io.EOF || limited.N == 0 {
		return errors.New("expected one batch")
	}
	result, err := process(*input)
	if err != nil {
		return err
	}
	enc := json.NewEncoder(out)
	enc.SetIndent("", "  ")
	return enc.Encode(result)
}
func main() {
	execute := func() error { return run(os.Stdin, os.Stdout) }
	if len(os.Args) == 2 && os.Args[1] == "serve" {
		execute = serve
	} else if len(os.Args) == 2 && os.Args[1] == "export" {
		execute = func() error {
			var input AlarmExport
			return runInput(os.Stdin, os.Stdout, &input, correlateExport)
		}
	} else if len(os.Args) != 1 {
		fmt.Fprintln(os.Stderr, "usage: correlate [serve|export]")
		os.Exit(2)
	}
	if err := execute(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
