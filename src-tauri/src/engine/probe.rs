use reqwest::header::{
    HeaderMap, HeaderName, HeaderValue, ACCEPT_RANGES, CONTENT_DISPOSITION, CONTENT_LENGTH,
    CONTENT_RANGE, LOCATION, RANGE,
};
use reqwest::{Client, Method, Response};
use std::collections::HashMap;
use url::Url;

const MAX_REDIRECTS: usize = 8;

#[derive(Debug, Clone)]
pub struct ProbeResult {
    pub total_size: Option<u64>,
    pub supports_range: bool,
    pub suggested_filename: String,
}

const STRIPPED_HEADERS: &[&str] = &[
    "host",
    "content-length",
    "connection",
    "transfer-encoding",
    "accept-encoding",
    "range",
];

pub fn build_clean_headers(custom: &HashMap<String, String>) -> HeaderMap {
    let mut map = HeaderMap::new();
    for (k, v) in custom {
        let key = k.trim();
        if key.is_empty() || key.starts_with(':') {
            continue;
        }
        let lower = key.to_ascii_lowercase();
        if STRIPPED_HEADERS.contains(&lower.as_str()) {
            continue;
        }
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(key.as_bytes()),
            HeaderValue::from_str(v),
        ) {
            map.insert(name, val);
        }
    }
    map
}

pub fn build_headers(custom: &HashMap<String, String>) -> HeaderMap {
    build_clean_headers(custom)
}

pub async fn send_with_redirects(
    client: &Client,
    method: Method,
    url: &str,
    headers: HeaderMap,
) -> Result<Response, String> {
    let mut current_url = Url::parse(url).map_err(|e| format!("Invalid URL: {e}"))?;
    let mut current_method = method;

    for _ in 0..=MAX_REDIRECTS {
        let resp = client
            .request(current_method.clone(), current_url.clone())
            .headers(headers.clone())
            .send()
            .await
            .map_err(|e| format!("Network request failed: {e}"))?;

        let status = resp.status().as_u16();
        if matches!(status, 301 | 302 | 303 | 307 | 308) {
            let Some(loc) = resp.headers().get(LOCATION).and_then(|v| v.to_str().ok()) else {
                return Ok(resp);
            };
            current_url = current_url
                .join(loc.trim())
                .map_err(|e| format!("Invalid redirect location '{loc}': {e}"))?;
            if status == 303 && current_method != Method::HEAD {
                current_method = Method::GET;
            }
            continue;
        }

        return Ok(resp);
    }

    Err(format!("Too many redirects (>{MAX_REDIRECTS})"))
}

pub async fn probe_url(
    client: &Client,
    url: &str,
    custom_headers: &HashMap<String, String>,
) -> Result<ProbeResult, String> {
    let headers = build_clean_headers(custom_headers);

    // 1. Try HEAD first
    if let Ok(resp) = send_with_redirects(client, Method::HEAD, url, headers.clone()).await {
        if resp.status().is_success() {
            let total_size = resp
                .headers()
                .get(CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
                .filter(|&n| n > 0);

            let supports_range = resp
                .headers()
                .get(ACCEPT_RANGES)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.eq_ignore_ascii_case("bytes"))
                .unwrap_or(false);

            let suggested_filename = extract_filename(resp.headers(), url);

            if total_size.is_some() {
                return Ok(ProbeResult {
                    total_size,
                    supports_range,
                    suggested_filename,
                });
            }
        }
    }

    // 2. Fallback: GET with Range: bytes=0-0 (works on servers that block HEAD)
    let mut range_headers = headers;
    range_headers.insert(RANGE, HeaderValue::from_static("bytes=0-0"));

    let resp = send_with_redirects(client, Method::GET, url, range_headers)
        .await
        .map_err(|e| format!("Network error probing URL: {e}"))?;

    if !resp.status().is_success() && resp.status().as_u16() != 206 {
        return Err(format!("Server returned HTTP {}", resp.status()));
    }

    let suggested_filename = extract_filename(resp.headers(), url);

    if resp.status().as_u16() == 206 {
        // Content-Range: bytes 0-0/123456
        let total_size = resp
            .headers()
            .get(CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split('/').nth(1))
            .and_then(|s| s.parse::<u64>().ok());

        return Ok(ProbeResult {
            total_size,
            supports_range: total_size.is_some(),
            suggested_filename,
        });
    }

    let total_size = resp
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|&n| n > 0);

    Ok(ProbeResult {
        total_size,
        supports_range: false,
        suggested_filename,
    })
}

fn extract_filename(headers: &HeaderMap, url: &str) -> String {
    if let Some(cd) = headers.get(CONTENT_DISPOSITION).and_then(|v| v.to_str().ok()) {
        for part in cd.split(';') {
            let trimmed = part.trim();
            if let Some(rest) = trimmed.strip_prefix("filename*=") {
                if let Some(name) = rest.split("''").nth(1) {
                    let clean = sanitize_filename(name);
                    if !clean.is_empty() {
                        return clean;
                    }
                }
            } else if let Some(rest) = trimmed.strip_prefix("filename=") {
                let clean = sanitize_filename(rest.trim_matches('"'));
                if !clean.is_empty() {
                    return clean;
                }
            }
        }
    }

    if let Ok(parsed) = Url::parse(url) {
        if let Some(seg) = parsed.path_segments().and_then(|s| s.last()) {
            let clean = sanitize_filename(seg);
            if !clean.is_empty() {
                return clean;
            }
        }
    }

    "download.bin".to_string()
}

pub fn sanitize_filename(raw: &str) -> String {
    raw.chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect::<String>()
        .trim()
        .to_string()
}
