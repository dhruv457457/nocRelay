package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func TestInvocationTenantAndAudience(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	app := "ari:cloud:ecosystem::app/example"
	installation := "ari:cloud:ecosystem::installation/install-1"
	other := "ari:cloud:ecosystem::installation/install-2"
	verifier, err := newInvocationVerifier(app, installation)
	if err != nil {
		t.Fatal(err)
	}
	verifier.keys = map[string]*rsa.PublicKey{"atlassian": &key.PublicKey}
	verifier.expires = time.Now().Add(time.Minute)
	for _, tc := range []struct {
		name, audience, appID, installID, nestedID string
		expires                                    time.Duration
		valid                                      bool
	}{
		{"valid", app, app, installation, installation, time.Minute, true},
		{"legacy install claim", app, app, installation, "", time.Minute, true},
		{"other installation", app, app, other, other, time.Minute, false},
		{"conflicting installation", app, app, installation, other, time.Minute, false},
		{"other audience", "ari:cloud:ecosystem::app/another", app, installation, installation, time.Minute, false},
		{"other app claim", app, "ari:cloud:ecosystem::app/another", installation, installation, time.Minute, false},
		{"expired", app, app, installation, installation, -time.Minute, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			claims := invocationClaims{RegisteredClaims: jwt.RegisteredClaims{Issuer: forgeIssuer, Audience: jwt.ClaimStrings{tc.audience}, ExpiresAt: jwt.NewNumericDate(time.Now().Add(tc.expires))}}
			claims.App.ID = tc.appID
			claims.App.InstallationID = tc.installID
			claims.App.Installation.ID = tc.nestedID
			token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
			token.Header["kid"] = "atlassian"
			signed, err := token.SignedString(key)
			if err != nil {
				t.Fatal(err)
			}
			if err = verifier.Verify(context.Background(), signed); (err == nil) != tc.valid {
				t.Fatalf("got %v", err)
			}
		})
	}
}
func TestRemoteCorrelationAndImpact(t *testing.T) {
	raw, err := os.ReadFile("sample.json")
	if err != nil {
		t.Fatal(err)
	}
	var batch Batch
	if err = json.Unmarshal(raw, &batch); err != nil {
		t.Fatal(err)
	}
	handler := remoteHandler(func(_ context.Context, token string) error {
		if token == "fixture" {
			return nil
		}
		return errors.New("invalid fixture")
	})
	post := func(path, token string, body []byte) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		return response
	}
	if r := post("/v1/correlate", "wrong", raw); r.Code != 401 {
		t.Fatal(r.Code)
	}
	if r := post("/v1/correlate", "fixture", append(bytes.Clone(raw), '{', '}')); r.Code != 400 {
		t.Fatal(r.Code)
	}
	response := post("/v1/correlate", "fixture", raw)
	var result Result
	if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &result) != nil || len(result.Incidents) != 2 || len(result.Review) != 1 {
		t.Fatal(response.Code, response.Body.String())
	}
	impactRaw, err := json.Marshal(DependencyRequest{Equipment: "R7", Services: batch.Services})
	if err != nil {
		t.Fatal(err)
	}
	var impact DependencyResponse
	response = post("/v1/topology", "fixture", impactRaw)
	if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &impact) != nil || len(impact.PotentialSites) != 4 || len(impact.PotentialCustomers) != 2 || len(impact.Edges) == 0 {
		t.Fatal(response.Code, response.Body.String())
	}
}

func TestConfiguredAlarmExport(t *testing.T) {
	input := AlarmExport{
		Source: "synthetic-nsp-export", AsOf: time.Date(2026, 12, 14, 2, 0, 0, 0, time.UTC),
		WindowSeconds: 60, MaxAgeSeconds: 300,
		Columns:     AlarmColumns{ID: "Alarm ID", Device: "Object", Symptom: "Condition", State: "Status", ObservedAt: "Last changed"},
		StateValues: map[string]string{"Active": "DOWN", "Cleared": "CLEAR"},
		CSV:         "\ufeffAlarm ID,Object,Condition,Status,Last changed\r\nEV-1,R7,\"loss, transport\",Active,2026-12-14T01:59:35Z\r\nEV-2,R7,loss,Unknown,2026-12-14T01:59:38Z\r\n",
		Services:    []Service{{Site: "Site-1", Customer: "Example", Skill: "transport", Path: []string{"Site-1", "R7"}}},
	}
	batch, review, err := normalizeAlarmExport(input)
	if err != nil || len(batch.Alarms) != 1 || len(review) != 1 || batch.Alarms[0].Symptom != "loss, transport" {
		t.Fatalf("batch %#v review %#v error %v", batch, review, err)
	}
	result, err := Correlate(batch)
	if err != nil || len(result.Incidents) != 1 || result.Incidents[0].Equipment != "R7" {
		t.Fatalf("result %#v error %v", result, err)
	}
	input.Columns.ID = "Object"
	if _, _, err := normalizeAlarmExport(input); err == nil {
		t.Fatal("duplicate column mapping accepted")
	}
}

func TestExportTimezone(t *testing.T) {
	parse, err := exportClock("2006-01-02 15:04:05", "America/Toronto")
	if err != nil {
		t.Fatal(err)
	}
	at, err := parse("2026-12-14 10:14:04")
	if err != nil || at.UTC().Format(time.RFC3339) != "2026-12-14T15:14:04Z" {
		t.Fatal(at, err)
	}
	for _, input := range []string{"2026-03-08 02:30:00", "2026-11-01 01:30:00"} {
		if _, err := parse(input); err == nil {
			t.Fatalf("accepted invalid or ambiguous civil time %s", input)
		}
	}
	if at, err := parse("2026-11-01T01:30:00-05:00"); err != nil || at.UTC().Hour() != 6 {
		t.Fatal(at, err)
	}
}

func TestOfflineAndHTTPExportMatch(t *testing.T) {
	input, err := os.ReadFile("sample-export.json")
	if err != nil {
		t.Fatal(err)
	}
	var offline bytes.Buffer
	var request AlarmExport
	if err := runInput(bytes.NewReader(input), &offline, &request, correlateExport); err != nil {
		t.Fatal(err)
	}
	handler := remoteHandler(func(context.Context, string) error { return nil })
	req := httptest.NewRequest(http.MethodPost, "/v1/correlate/export", bytes.NewReader(input))
	req.Header.Set("Authorization", "Bearer fixture")
	req.Header.Set("Content-Type", "application/json")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	var result Result
	if err := json.Unmarshal(res.Body.Bytes(), &result); res.Code != 200 || err != nil {
		t.Fatal(res.Code, err)
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, offline.Bytes()); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(compact.Bytes(), bytes.TrimSpace(res.Body.Bytes())) {
		t.Fatal("offline and HTTP results differ")
	}
	if result.AsOf.Format(time.RFC3339) != "2026-12-14T15:15:00Z" || len(result.Incidents) != 1 ||
		result.Incidents[0].Equipment != "R7" || len(result.Incidents[0].Sites) != 2 || len(result.Review) != 2 {
		t.Fatalf("unexpected export result: %+v", result)
	}
}
