use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{LogicalSize, Size, WebviewWindow};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDiskConfig {
    #[serde(default = "default_provider")]
    pub provider: String,
    #[serde(default)]
    pub repo: String,
    #[serde(default = "default_branch")]
    pub branch: String,
    #[serde(default)]
    pub base_path: String,
    #[serde(default = "default_author_name")]
    pub author_name: String,
    #[serde(default = "default_author_email")]
    pub author_email: String,
    #[serde(default)]
    pub token_encrypted: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskConfig {
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    #[serde(default)]
    pub remote: RemoteDiskConfig,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientRemoteConfig {
    pub provider: String,
    pub repo: String,
    pub branch: String,
    pub base_path: String,
    pub has_token: bool,
    pub encrypted: bool,
    pub author_name: String,
    pub author_email: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientConfig {
    pub always_on_top: bool,
    pub opacity: f64,
    pub remote: ClientRemoteConfig,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemotePatch {
    pub provider: Option<String>,
    pub repo: Option<String>,
    pub branch: Option<String>,
    pub base_path: Option<String>,
    pub token: Option<String>,
    pub clear_token: Option<bool>,
    pub author_name: Option<String>,
    pub author_email: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigPatch {
    pub always_on_top: Option<bool>,
    pub opacity: Option<f64>,
    pub remote: Option<RemotePatch>,
}

fn default_provider() -> String {
    "cnb".to_string()
}
fn default_branch() -> String {
    "main".to_string()
}
fn default_author_name() -> String {
    "MdPin User".to_string()
}
fn default_author_email() -> String {
    "mdpin@local".to_string()
}
fn default_opacity() -> f64 {
    1.0
}

impl Default for RemoteDiskConfig {
    fn default() -> Self {
        Self {
            provider: default_provider(),
            repo: String::new(),
            branch: default_branch(),
            base_path: String::new(),
            author_name: default_author_name(),
            author_email: default_author_email(),
            token_encrypted: String::new(),
        }
    }
}

impl Default for DiskConfig {
    fn default() -> Self {
        Self {
            always_on_top: false,
            opacity: 1.0,
            remote: RemoteDiskConfig::default(),
        }
    }
}

fn config_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "无法获取用户主目录".to_string())?;
    Ok(home.join(".mdpin"))
}

fn get_or_create_key() -> Result<[u8; 32], String> {
    let dir = config_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let key_path = dir.join(".key");
    if let Ok(content) = fs::read_to_string(&key_path) {
        let trimmed = content.trim();
        if let Ok(bytes) = hex::decode(trimmed) {
            if bytes.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&bytes);
                return Ok(key);
            }
        }
    }
    let mut key = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut key);
    fs::write(&key_path, hex::encode(key)).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&key_path, fs::Permissions::from_mode(0o600));
    }
    Ok(key)
}

fn encrypt_secret(plain: &str) -> Result<String, String> {
    if plain.is_empty() {
        return Ok(String::new());
    }
    let key = get_or_create_key()?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let mut iv = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut iv);
    let nonce = Nonce::from_slice(&iv);
    let ct_with_tag = cipher
        .encrypt(nonce, plain.as_bytes())
        .map_err(|e| e.to_string())?;
    let split = ct_with_tag.len().saturating_sub(16);
    let (ct, tag) = ct_with_tag.split_at(split);
    Ok(format!(
        "enc:v1:{}:{}:{}",
        hex::encode(iv),
        hex::encode(tag),
        hex::encode(ct)
    ))
}

fn load_disk_config() -> DiskConfig {
    let Ok(dir) = config_dir() else {
        return DiskConfig::default();
    };
    let path = dir.join("config.json");
    let Ok(raw) = fs::read_to_string(path) else {
        return DiskConfig::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_disk_config(cfg: &DiskConfig) -> Result<(), String> {
    let dir = config_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("config.json");
    let raw = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&path, raw).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn sanitize(cfg: &DiskConfig) -> ClientConfig {
    ClientConfig {
        always_on_top: cfg.always_on_top,
        opacity: cfg.opacity,
        remote: ClientRemoteConfig {
            provider: cfg.remote.provider.clone(),
            repo: cfg.remote.repo.clone(),
            branch: cfg.remote.branch.clone(),
            base_path: cfg.remote.base_path.clone(),
            has_token: !cfg.remote.token_encrypted.is_empty(),
            encrypted: true,
            author_name: cfg.remote.author_name.clone(),
            author_email: cfg.remote.author_email.clone(),
        },
    }
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn set_always_on_top(window: WebviewWindow, value: bool) -> Result<bool, String> {
    window
        .set_always_on_top(value)
        .map_err(|e| e.to_string())?;
    let mut cfg = load_disk_config();
    cfg.always_on_top = value;
    save_disk_config(&cfg)?;
    Ok(value)
}

#[tauri::command]
fn set_compact(window: WebviewWindow, value: bool) -> Result<bool, String> {
    let size = if value {
        LogicalSize::new(400.0, 640.0)
    } else {
        LogicalSize::new(1200.0, 780.0)
    };
    window
        .set_size(Size::Logical(size))
        .map_err(|e| e.to_string())?;
    Ok(value)
}

#[tauri::command]
fn get_config() -> ClientConfig {
    sanitize(&load_disk_config())
}

#[tauri::command]
fn save_config(patch: ConfigPatch) -> Result<ClientConfig, String> {
    let mut cfg = load_disk_config();
    if let Some(v) = patch.always_on_top {
        cfg.always_on_top = v;
    }
    if let Some(v) = patch.opacity {
        cfg.opacity = v.clamp(0.45, 1.0);
    }
    if let Some(r) = patch.remote {
        if let Some(p) = r.provider {
            cfg.remote.provider = if p == "github" {
                "github".to_string()
            } else {
                "cnb".to_string()
            };
        }
        if let Some(repo) = r.repo {
            cfg.remote.repo = repo.trim().to_string();
        }
        if let Some(branch) = r.branch {
            if !branch.trim().is_empty() {
                cfg.remote.branch = branch.trim().to_string();
            }
        }
        if let Some(bp) = r.base_path {
            cfg.remote.base_path = bp.trim_matches('/').to_string();
        }
        if let Some(name) = r.author_name {
            if !name.trim().is_empty() {
                cfg.remote.author_name = name.trim().to_string();
            }
        }
        if let Some(email) = r.author_email {
            if !email.trim().is_empty() {
                cfg.remote.author_email = email.trim().to_string();
            }
        }
        if r.clear_token.unwrap_or(false) {
            cfg.remote.token_encrypted = String::new();
        } else if let Some(tok) = r.token {
            if !tok.trim().is_empty() {
                cfg.remote.token_encrypted = encrypt_secret(tok.trim())?;
            }
        }
    }
    save_disk_config(&cfg)?;
    Ok(sanitize(&cfg))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            set_always_on_top,
            set_compact,
            get_config,
            save_config
        ])
        .run(tauri::generate_context!())
        .expect("error while running MdPin Tauri application");
}
