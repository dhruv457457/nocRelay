package main

import (
	"context"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const forgeJWKS = "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json"
const forgeIssuer = "forge/invocation-token"

type invocationClaims struct {
	jwt.RegisteredClaims
	App struct {
		ID             string `json:"id"`
		InstallationID string `json:"installationId"`
		Installation   struct {
			ID string `json:"id"`
		} `json:"installation"`
	} `json:"app"`
}
type invocationVerifier struct {
	appID, installationID string
	client                *http.Client
	mu                    sync.Mutex
	keys                  map[string]*rsa.PublicKey
	lastAttempt, expires  time.Time
}

func newInvocationVerifier(app, install string) (*invocationVerifier, error) {
	if !strings.HasPrefix(app, "ari:cloud:ecosystem::app/") || !strings.HasPrefix(install, "ari:cloud:ecosystem::installation/") {
		return nil, errors.New("set NOCRELAY_APP_ID and NOCRELAY_INSTALLATION_ID")
	}
	return &invocationVerifier{appID: app, installationID: install, client: &http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}
func (v *invocationVerifier) Verify(ctx context.Context, signed string) error {
	claims := new(invocationClaims)
	_, err := jwt.ParseWithClaims(signed, claims, func(t *jwt.Token) (any, error) {
		kid, _ := t.Header["kid"].(string)
		if kid == "" || len(kid) > 128 {
			return nil, errors.New("invalid signing key id")
		}
		return v.key(ctx, kid)
	}, jwt.WithIssuer(forgeIssuer), jwt.WithAudience(v.appID), jwt.WithExpirationRequired(), jwt.WithValidMethods([]string{"RS256"}), jwt.WithLeeway(10*time.Second))
	if err != nil || claims.App.ID != v.appID || claims.App.InstallationID != v.installationID ||
		(claims.App.Installation.ID != "" && claims.App.Installation.ID != v.installationID) {
		return errors.New("invalid invocation")
	}
	return nil
}

func (v *invocationVerifier) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	now := time.Now()
	if key := v.keys[kid]; key != nil && now.Before(v.expires) {
		return key, nil
	}
	if now.Sub(v.lastAttempt) < 30*time.Second {
		return nil, errors.New("signing key unavailable")
	}
	v.lastAttempt = now
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, forgeJWKS, nil)
	if err != nil {
		return nil, err
	}
	response, err := v.client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, errors.New("unable to load signing keys")
	}
	keys, err := decodeKeys(io.LimitReader(response.Body, 64<<10))
	if err != nil {
		return nil, err
	}
	v.keys = keys
	v.expires = now.Add(10 * time.Minute)
	if key := keys[kid]; key != nil {
		return key, nil
	}
	return nil, errors.New("unknown signing key")
}
func decodeKeys(source io.Reader) (map[string]*rsa.PublicKey, error) {
	var jwks struct {
		Keys []struct{ Kid, Kty, N, E, Alg, Use string }
	}
	if err := json.NewDecoder(source).Decode(&jwks); err != nil {
		return nil, err
	}
	keys := map[string]*rsa.PublicKey{}
	for _, entry := range jwks.Keys {
		if entry.Kty != "RSA" || entry.Kid == "" || (entry.Alg != "" && entry.Alg != "RS256") || (entry.Use != "" && entry.Use != "sig") {
			continue
		}
		modulus, err := base64.RawURLEncoding.DecodeString(entry.N)
		if err != nil {
			continue
		}
		exponent, err := base64.RawURLEncoding.DecodeString(entry.E)
		if err != nil {
			continue
		}
		n, e := new(big.Int).SetBytes(modulus), new(big.Int).SetBytes(exponent)
		if n.BitLen() < 2048 || !e.IsInt64() || e.Int64() < 3 || e.Int64() > 1<<30 || e.Bit(0) == 0 {
			continue
		}
		keys[entry.Kid] = &rsa.PublicKey{N: n, E: int(e.Int64())}
	}
	if len(keys) == 0 {
		return nil, errors.New("no signing keys")
	}
	return keys, nil
}
