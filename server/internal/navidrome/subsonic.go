package navidrome

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Credentials holds the Navidrome API key credentials used for Subsonic requests.
type Credentials struct {
	Username string
	APIKey   string
}

// SubsonicError is returned when a Subsonic request cannot be completed.
type SubsonicError struct {
	Kind    string // "unreachable" or "failed"
	Code    *int
	Message string
}

func (e *SubsonicError) Error() string { return e.Message }

// ClientOptions configures a Subsonic Client.
type ClientOptions struct {
	BaseURL    string
	HTTPClient *http.Client
	Timeout    time.Duration
	APIVersion string
	ClientName string
}

// Client talks to a Navidrome Subsonic endpoint.
type Client struct {
	baseURL    string
	httpClient *http.Client
	timeout    time.Duration
	apiVersion string
	clientName string
}

const (
	defaultTimeout    = 10 * time.Second
	defaultAPIVersion = "1.16.1"
	defaultClientName = "shiyin"
)

// authParams are reserved for authentication/formatting and cannot be overridden by callers.
// Navidrome API key auth must not be combined with the username parameter u (Subsonic code 43).
var authParams = map[string]bool{
	"u":      true,
	"apiKey": true,
	"v":      true,
	"c":      true,
	"f":      true,
}

// NewClient creates a Subsonic client with defaults applied.
func NewClient(opts ClientOptions) *Client {
	c := &Client{
		baseURL:    opts.BaseURL,
		httpClient: opts.HTTPClient,
		timeout:    opts.Timeout,
		apiVersion: opts.APIVersion,
		clientName: opts.ClientName,
	}
	if c.httpClient == nil {
		c.httpClient = http.DefaultClient
	}
	if c.timeout <= 0 {
		c.timeout = defaultTimeout
	}
	if c.apiVersion == "" {
		c.apiVersion = defaultAPIVersion
	}
	if c.clientName == "" {
		c.clientName = defaultClientName
	}
	return c
}

// BuildURL builds the Subsonic REST URL for method, preserving any base subpath.
func (c *Client) BuildURL(method string, params map[string]any, creds Credentials) string {
	base := c.baseURL
	if !strings.HasSuffix(base, "/") {
		base += "/"
	}

	var u *url.URL
	if parsedBase, err := url.Parse(base); err == nil {
		if ref, err := url.Parse("rest/" + method); err == nil {
			u = parsedBase.ResolveReference(ref)
		}
	}
	if u == nil {
		u = &url.URL{Path: "rest/" + method}
	}

	q := u.Query()
	for key, value := range params {
		if value == nil || authParams[key] {
			continue
		}
		if formatted, ok := formatParam(value); ok {
			q.Set(key, formatted)
		}
	}
	q.Set("apiKey", creds.APIKey)
	q.Set("v", c.apiVersion)
	q.Set("c", c.clientName)
	q.Set("f", "json")
	u.RawQuery = q.Encode()
	return u.String()
}

func formatParam(value any) (string, bool) {
	switch v := value.(type) {
	case nil:
		return "", false
	case string:
		return v, true
	case bool:
		return strconv.FormatBool(v), true
	case int:
		return strconv.Itoa(v), true
	case int8:
		return strconv.FormatInt(int64(v), 10), true
	case int16:
		return strconv.FormatInt(int64(v), 10), true
	case int32:
		return strconv.FormatInt(int64(v), 10), true
	case int64:
		return strconv.FormatInt(v, 10), true
	case uint:
		return strconv.FormatUint(uint64(v), 10), true
	case uint8:
		return strconv.FormatUint(uint64(v), 10), true
	case uint16:
		return strconv.FormatUint(uint64(v), 10), true
	case uint32:
		return strconv.FormatUint(uint64(v), 10), true
	case uint64:
		return strconv.FormatUint(v, 10), true
	case float32:
		return strconv.FormatFloat(float64(v), 'f', -1, 32), true
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64), true
	default:
		return fmt.Sprintf("%v", v), true
	}
}

// Request performs a Subsonic JSON request and returns the subsonic-response object.
func (c *Client) Request(ctx context.Context, method string, params map[string]any, creds Credentials) (map[string]any, error) {
	target := c.BuildURL(method, params, creds)
	return fetchSubsonic(ctx, c.httpClient, target, c.timeout, "Navidrome 请求失败")
}

// Raw performs a Subsonic request without parsing the response body. It does not
// apply the client's timeout; the caller's context controls cancellation.
func (c *Client) Raw(ctx context.Context, method string, params map[string]any, creds Credentials, headers http.Header) (*http.Response, error) {
	target := c.BuildURL(method, params, creds)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, &SubsonicError{Kind: "unreachable", Message: "无法连接 Navidrome 服务"}
	}
	for key, values := range headers {
		for _, value := range values {
			req.Header.Add(key, value)
		}
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, &SubsonicError{Kind: "unreachable", Message: "无法连接 Navidrome 服务"}
	}
	return resp, nil
}

// fetchSubsonic performs the request, parses the Subsonic envelope and maps
// errors to *SubsonicError. Error messages never include the request URL.
func fetchSubsonic(ctx context.Context, httpClient *http.Client, target string, timeout time.Duration, failedDefault string) (map[string]any, error) {
	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, target, nil)
	if err != nil {
		return nil, &SubsonicError{Kind: "unreachable", Message: "无法连接 Navidrome 服务"}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, &SubsonicError{Kind: "unreachable", Message: "无法连接 Navidrome 服务"}
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, &SubsonicError{Kind: "unreachable", Message: "Navidrome 服务返回异常状态"}
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, &SubsonicError{Kind: "unreachable", Message: "无法连接 Navidrome 服务"}
	}

	var payload any
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, &SubsonicError{Kind: "unreachable", Message: "Navidrome 响应不是合法 JSON"}
	}

	root, ok := payload.(map[string]any)
	if !ok {
		return nil, &SubsonicError{Kind: "unreachable", Message: "Navidrome 响应格式不正确"}
	}
	subsonic, ok := root["subsonic-response"].(map[string]any)
	if !ok {
		return nil, &SubsonicError{Kind: "unreachable", Message: "Navidrome 响应格式不正确"}
	}

	if status, _ := subsonic["status"].(string); status == "ok" {
		return subsonic, nil
	}

	var code *int
	message := failedDefault
	if errObj, ok := subsonic["error"].(map[string]any); ok {
		if num, ok := errObj["code"].(float64); ok {
			n := int(num)
			code = &n
		}
		if msg, ok := errObj["message"].(string); ok && msg != "" {
			message = msg
		}
	}
	return nil, &SubsonicError{Kind: "failed", Code: code, Message: message}
}
