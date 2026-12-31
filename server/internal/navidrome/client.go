package navidrome

import (
	"context"
	"errors"
	"net/http"
	"time"
)

// BindingError is returned when verifying a Navidrome binding fails.
type BindingError struct {
	Kind    string // "invalid" or "unreachable"
	Code    *int
	Message string
}

func (e *BindingError) Error() string { return e.Message }

const pingTimeout = 5 * time.Second

// Ping verifies that baseURL/apiKey can reach Navidrome with a rest/ping request.
func Ping(ctx context.Context, httpClient *http.Client, baseURL, apiKey string) error {
	c := NewClient(ClientOptions{
		BaseURL:    baseURL,
		HTTPClient: httpClient,
		Timeout:    pingTimeout,
	})
	target := c.BuildURL("ping", nil, Credentials{APIKey: apiKey})
	_, err := fetchSubsonic(ctx, c.httpClient, target, pingTimeout, "Navidrome 校验失败")
	if err == nil {
		return nil
	}

	var se *SubsonicError
	if errors.As(err, &se) {
		if se.Kind == "failed" {
			return &BindingError{Kind: "invalid", Code: se.Code, Message: se.Message}
		}
		return &BindingError{Kind: "unreachable", Message: se.Message}
	}
	return &BindingError{Kind: "unreachable", Message: "无法连接 Navidrome 服务"}
}
