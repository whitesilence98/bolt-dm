pub mod category;
pub mod downloader;
pub mod probe;
pub mod stream;
pub mod tools;
pub mod ytdlp;

use crate::models::{AppSettings, DownloadStatus, DownloadTask};
use crate::storage;
use reqwest::Client;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

pub struct DownloadManager {
    pub tasks: Arc<Mutex<Vec<DownloadTask>>>,
    pub tokens: Arc<Mutex<HashMap<String, CancellationToken>>>,
    pub settings: Arc<Mutex<AppSettings>>,
    pub client: Client,
}

impl DownloadManager {
    pub fn new() -> Self {
        let settings = storage::load_settings();
        if settings.auto_categorize {
            category::ensure_category_tree(&settings.default_save_dir);
        }
        let mut tasks = storage::load_tasks();

        // Any task that was mid-download when the app closed becomes Paused
        for t in &mut tasks {
            if t.category.is_empty() && !t.filename.is_empty() {
                t.category = category::classify_filename(&t.filename).0.to_string();
            }
            if matches!(
                t.status,
                DownloadStatus::Downloading | DownloadStatus::Probing | DownloadStatus::Merging
            ) {
                t.status = DownloadStatus::Paused;
                t.speed_bps = 0;
            }
        }

        let client = Client::builder()
            .http1_only()
            .tcp_nodelay(true)
            .pool_max_idle_per_host(64)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("Failed to build HTTP client");

        Self {
            tasks: Arc::new(Mutex::new(tasks)),
            tokens: Arc::new(Mutex::new(HashMap::new())),
            settings: Arc::new(Mutex::new(settings)),
            client,
        }
    }

    pub async fn persist(&self) {
        let guard = self.tasks.lock().await;
        storage::save_tasks(&guard);
    }
}
