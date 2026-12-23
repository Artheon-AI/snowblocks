//! Serves the built web client next to the API.

use std::path::Path;

use axum::Router;
use axum::extract::Request;
use axum::middleware::{self, Next};
use axum::response::Response;
use axum::routing::any;
use http::{HeaderValue, StatusCode, header};
use tower_http::services::{ServeDir, ServeFile};

pub(crate) const INDEX: &str = "index.html";

/// Every address inside the app loads the same page. Missing assets and unknown
/// API operations stay errors, so they never look like a working response.
pub(crate) fn client<S: Clone + Send + Sync + 'static>(dir: &Path) -> Router<S> {
    let page = ServeFile::new(dir.join(INDEX));
    Router::new()
        .route("/api/{*operation}", any(|| async { StatusCode::NOT_FOUND }))
        .nest_service("/assets", ServeDir::new(dir.join("assets")))
        .fallback_service(ServeDir::new(dir).fallback(page))
        .layer(middleware::from_fn(describe))
}

async fn describe(request: Request, next: Next) -> Response {
    let asset = request.uri().path().starts_with("/assets/");
    let mut response = next.run(request).await;
    // Asset names change with their content. The page must be checked each time
    // so it never points at files from an earlier build.
    let cache = if asset && response.status().is_success() {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    let headers = response.headers_mut();
    for (name, value) in [
        (header::CACHE_CONTROL, cache),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::REFERRER_POLICY, "same-origin"),
        // Another site must not frame sign-in or app approval.
        (header::CONTENT_SECURITY_POLICY, "frame-ancestors 'none'"),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}
