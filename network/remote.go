package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net/http"
	"os"
	osSignal "os/signal"
	"sort"
	"strings"
	"time"
)

const maxRequest = 2 << 20
const maxPathEntries = 75000

type DependencyRequest struct {
	Equipment string
	Services  []Service
}

type DependencyEdge struct{ Downstream, Upstream string }
type DependencyResponse struct {
	Equipment                                            string
	PotentialSites, PotentialCustomers, EquipmentInScope []string
	Edges                                                []DependencyEdge
}

func dependencyImpact(req DependencyRequest, includeEdges bool) (DependencyResponse, error) {
	req.Equipment = strings.TrimSpace(req.Equipment)
	if req.Equipment == "" || len(req.Equipment) > 128 {
		return DependencyResponse{}, errors.New("equipment is required")
	}
	if err := validateRemoteInventory(req.Services); err != nil {
		return DependencyResponse{}, err
	}
	sites, customers, devices := values{}, values{}, values{}
	edges := map[DependencyEdge]struct{}{}
	for _, service := range req.Services {
		match := false
		for _, node := range service.Path {
			if node == req.Equipment {
				match = true
				break
			}
		}
		if !match {
			continue
		}
		sites[service.Site] = true
		customers[service.Customer] = true
		for i, node := range service.Path {
			devices[node] = true
			if includeEdges && i > 0 {
				edges[DependencyEdge{Downstream: service.Path[i-1], Upstream: node}] = struct{}{}
			}
		}
	}
	result := DependencyResponse{req.Equipment, sites.sorted(), customers.sorted(), devices.sorted(), make([]DependencyEdge, 0, len(edges))}
	for edge := range edges {
		result.Edges = append(result.Edges, edge)
	}
	sort.Slice(result.Edges, func(i, j int) bool {
		a, b := result.Edges[i], result.Edges[j]
		if a.Downstream == b.Downstream {
			return a.Upstream < b.Upstream
		}
		return a.Downstream < b.Downstream
	})
	return result, nil
}
func validateRemoteInventory(services []Service) error {
	total := 0
	for _, service := range services {
		total += len(service.Path)
	}
	if len(services) > 10000 || total > maxPathEntries {
		return errors.New("inventory exceeds remote limits")
	}
	return Validate(Batch{Source: "inventory", AsOf: time.Unix(1, 0), WindowSeconds: 1, MaxAgeSeconds: 1, Services: services})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dest any) bool {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		http.Error(w, "Expected application/json", http.StatusUnsupportedMediaType)
		return false
	}
	body := http.MaxBytesReader(w, r.Body, maxRequest)
	defer body.Close()
	decoder := json.NewDecoder(body)
	decoder.DisallowUnknownFields()
	err = decoder.Decode(dest)
	if err == nil {
		if trailing := decoder.Decode(&struct{}{}); trailing == io.EOF {
			return true
		} else {
			err = trailing
		}
	}
	var limit *http.MaxBytesError
	if errors.As(err, &limit) {
		http.Error(w, "Batch too large", http.StatusRequestEntityTooLarge)
	} else {
		http.Error(w, "Expected one valid JSON object", http.StatusBadRequest)
	}
	return false
}

func writeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(value)
}

type VerifyInvocation func(context.Context, string) error

func remoteHandler(verify VerifyInvocation) http.Handler {
	mux := http.NewServeMux()
	slots := make(chan struct{}, 4)
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]string{"service": "nocrelay-network", "api": "v1"})
	})
	authenticated := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			header := r.Header.Get("Authorization")
			token, ok := strings.CutPrefix(header, "Bearer ")
			if !ok || len(token) > 16384 || verify(r.Context(), token) != nil {
				w.Header().Set("WWW-Authenticate", "Bearer")
				http.Error(w, "Unauthorized", http.StatusUnauthorized)
				return
			}
			select {
			case slots <- struct{}{}:
				defer func() { <-slots }()
			default:
				w.Header().Set("Retry-After", "1")
				http.Error(w, "Service busy", http.StatusServiceUnavailable)
				return
			}
			next(w, r)
		}
	}
	mux.HandleFunc("POST /v1/correlate", authenticated(func(w http.ResponseWriter, r *http.Request) {
		var batch Batch
		if !decodeJSON(w, r, &batch) {
			return
		}
		if len(batch.Alarms) > 10000 || validateRemoteInventory(batch.Services) != nil {
			http.Error(w, "Invalid or oversized snapshot", http.StatusUnprocessableEntity)
			return
		}
		result, err := Correlate(batch)
		if err != nil {
			http.Error(w, "Invalid snapshot", http.StatusUnprocessableEntity)
			return
		}
		writeJSON(w, result)
	}))
	mux.HandleFunc("POST /v1/correlate/export", authenticated(func(w http.ResponseWriter, r *http.Request) {
		var request AlarmExport
		if !decodeJSON(w, r, &request) {
			return
		}
		result, err := correlateExport(request)
		if err != nil {
			http.Error(w, "Check the export mapping, timestamp format and inventory", http.StatusUnprocessableEntity)
			return
		}
		writeJSON(w, result)
	}))
	for _, route := range []string{"impact", "topology"} {
		mux.HandleFunc("POST /v1/"+route, authenticated(func(w http.ResponseWriter, r *http.Request) {
			var input DependencyRequest
			if !decodeJSON(w, r, &input) {
				return
			}
			result, err := dependencyImpact(input, route == "topology")
			if err != nil {
				http.Error(w, "Invalid inventory or equipment", http.StatusUnprocessableEntity)
				return
			}
			writeJSON(w, result)
		}))
	}
	return mux
}

func serve() error {
	verifier, err := newInvocationVerifier(os.Getenv("NOCRELAY_APP_ID"), os.Getenv("NOCRELAY_INSTALLATION_ID"))
	if err != nil {
		return err
	}
	addr := os.Getenv("PORT")
	if addr == "" {
		addr = "8080"
	}
	server := &http.Server{Addr: ":" + addr, Handler: remoteHandler(verifier.Verify), ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 32 << 10}
	ctx, stop := osSignal.NotifyContext(context.Background(), shutdownSignals()...)
	defer stop()
	go func() {
		<-ctx.Done()
		timeout, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := server.Shutdown(timeout); err != nil {
			log.Print("shutdown timed out")
		}
	}()
	log.Print("NOCRelay network service listening on ", server.Addr)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("http service: %w", err)
	}
	return nil
}
