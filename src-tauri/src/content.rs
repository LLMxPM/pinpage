// 功能：校验网页来源并为隔离的本地工具页安全提供静态资源。
use crate::{
    errors::AppMessage,
    i18n,
    models::PageSource,
    state::{self, AppState},
};
use percent_encoding::percent_decode_str;
use std::path::{Component, Path, PathBuf};
use tauri::{
    http::{Request, Response, StatusCode},
    AppHandle, Manager,
};
use url::Url;

/// 返回导入页在本地协议下的伪主机名（`{id}.localhost`），满足 RFC 6761 安全上下文。
pub fn bundled_host(id: &str) -> String {
    format!("{id}.localhost")
}

/// 判断主机名是否属于 PinPage 本地导入页的 HTTP 映射或保留冲突域，避免误伤公网域名。
pub fn is_bundled_http_host(host: &str) -> bool {
    let lower = host.to_ascii_lowercase();
    lower == "pinpage.localhost" || (lower.starts_with("pinpage.") && lower.ends_with(".localhost"))
}

/// 判断导航目标是否属于指定页面 ID 的本地隔离来源（含跨平台自定义协议与 Windows 映射）。
pub fn is_page_origin(id: &str, url: &Url) -> bool {
    let host = bundled_host(id);
    (url.scheme() == "pinpage" && url.host_str() == Some(host.as_str()))
        || (url.scheme() == "http" && url.host_str() == Some(format!("pinpage.{host}").as_str()))
}

/// 构造随包数据恢复引导页的自定义协议地址。
pub fn restore_url(id: &str, entry: &str) -> Result<Url, AppMessage> {
    let mut target = Url::parse(&format!(
        "pinpage://{}{}",
        bundled_host(id),
        crate::data::RESTORE_PAGE
    ))
    .map_err(|error| AppMessage::new("errors.localUrlInvalid").detail(error))?;
    target.query_pairs_mut().append_pair("entry", entry);
    Ok(target)
}

/// 补全常见网址，只接受 HTTP/HTTPS，禁止内嵌凭据、文件协议及本地导入页冲突域。
pub fn normalize_url(input: &str) -> Result<String, AppMessage> {
    let input = input.trim();
    if input.is_empty() || input.chars().any(char::is_whitespace) {
        return Err(AppMessage::new("errors.invalidUrl"));
    }
    let candidate = if input.contains("://") {
        input.to_string()
    } else if input.starts_with("localhost")
        || input.starts_with("127.0.0.1")
        || input.starts_with("[::1]")
    {
        format!("http://{input}")
    } else {
        format!("https://{input}")
    };
    let url = Url::parse(&candidate).map_err(|_| AppMessage::new("errors.urlInvalid"))?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || url.host_str().is_some_and(is_bundled_http_host)
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(AppMessage::new("errors.urlUnsupported"));
    }
    Ok(url.to_string())
}

/// 从编码路径解析资源，拒绝目录穿越、盘符、ADS 和越界链接。
/// 边界校验与文件夹能力共用 pathguard，此处只做解码与文件类型判定。
pub fn resolve_path(root: &Path, encoded: &str) -> Result<PathBuf, AppMessage> {
    let decoded = percent_decode_str(encoded)
        .decode_utf8()
        .map_err(|_| AppMessage::new("errors.resourceEncoding"))?;
    let path = crate::pathguard::resolve(root, &decoded).map_err(|error| match error {
        crate::pathguard::GuardError::Chars => AppMessage::new("errors.resourceChars"),
        crate::pathguard::GuardError::Outside => AppMessage::new("errors.resourceOutside"),
        crate::pathguard::GuardError::RootMissing => AppMessage::new("errors.resourceRootMissing"),
        crate::pathguard::GuardError::NotFound => AppMessage::new("errors.resourceNotFound"),
    })?;
    if !path.is_file() {
        return Err(AppMessage::new("errors.resourceNotAuthorized"));
    }
    Ok(path)
}

/// 为每个窗口生成独立主机名，导入页面使用独立来源与持久化存储。
pub fn source_url(id: &str, source: &PageSource) -> Result<Url, AppMessage> {
    match source {
        PageSource::Url { url } => Url::parse(&normalize_url(url)?)
            .map_err(|error| AppMessage::new("errors.urlInvalid").detail(error)),
        PageSource::Bundled { entry } => entry_url(id, Path::new(entry)),
    }
}

/// 把入口相对路径拼成以 `{id}.localhost` 为主机的本地地址，中文与空格由 URL 层编码。
fn entry_url(id: &str, relative: &Path) -> Result<Url, AppMessage> {
    if relative.as_os_str().is_empty()
        || relative.to_string_lossy().contains(['\\', ':', '\0'])
        || relative
            .components()
            .any(|part| !matches!(part, Component::Normal(_) | Component::CurDir))
    {
        return Err(AppMessage::new("errors.entryInvalid"));
    }
    let mut url = Url::parse(&format!("pinpage://{}/", bundled_host(id)))
        .map_err(|error| AppMessage::new("errors.localUrlInvalid").detail(error))?;
    url.path_segments_mut()
        .map_err(|_| AppMessage::new("errors.localUrlInvalid"))?
        .extend(relative.iter().map(|value| value.to_string_lossy()));
    Ok(url)
}

/// 只允许外部网络来源，或当前窗口所属的本地协议主机。
pub fn navigation_allowed(id: &str, source: &PageSource, url: &Url) -> bool {
    match source {
        PageSource::Url { .. } => {
            matches!(url.scheme(), "http" | "https")
                && !url.host_str().is_some_and(is_bundled_http_host)
        }
        PageSource::Bundled { .. } => is_page_origin(id, url),
    }
}

/// 所有本地文档共用严格脚本策略，包括宿主生成的恢复引导页。
fn content_csp() -> &'static str {
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost https:; object-src 'none'; base-uri 'self'; frame-src 'none'"
}

/// 按请求所属 WebView 再次校验来源，禁止远程窗口读取本地资源。
pub fn respond(app: &AppHandle, label: &str, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let result = (|| {
        if request.method() != "GET" && request.method() != "HEAD" {
            return Err(AppMessage::new("errors.methodNotAllowed"));
        }
        let url = Url::parse(&request.uri().to_string())
            .map_err(|error| AppMessage::new("errors.resourceUrlInvalid").detail(error))?;
        let state = app.state::<AppState>();
        let pin = state
            .settings
            .lock()
            .unwrap()
            .pins
            .iter()
            .find(|pin| pin.id == label)
            .cloned()
            .ok_or_else(|| AppMessage::new("errors.windowNotAuthorized"))?;
        if !matches!(pin.source, PageSource::Bundled { .. })
            || url.host_str() != Some(bundled_host(label).as_str())
        {
            return Err(AppMessage::new("errors.sourceNotAuthorized"));
        }
        // 引导页与随包数据由应用直接生成，不属于站点副本内的文件。
        match url.path() {
            crate::data::RESTORE_PAGE => {
                return Ok((
                    "text/html; charset=utf-8".into(),
                    crate::data::restore_page(state::locale(app))
                        .as_bytes()
                        .to_vec(),
                    content_csp(),
                ))
            }
            "/__pinpage__/restore.js" => {
                return Ok((
                    "text/javascript; charset=utf-8".into(),
                    include_bytes!("./restore.js").to_vec(),
                    content_csp(),
                ))
            }
            crate::data::RESTORE_DATA => {
                let (mime, bytes) = crate::data::take_pending(app, label)?;
                return Ok((mime, bytes, content_csp()));
            }
            _ => {}
        }
        // 导入页只读取站点副本，原始目录已不再参与加载。
        let root = crate::import::site_root(app, label)?;
        let (mime, bytes) = read_static(&root, url.path())?;
        Ok((mime, bytes, content_csp()))
    })();
    match result {
        Ok((mime, bytes, csp)) => Response::builder()
            .status(StatusCode::OK)
            .header("Content-Type", mime)
            .header("X-Content-Type-Options", "nosniff")
            .header("Cache-Control", "no-cache")
            .header("Content-Security-Policy", csp)
            .body(if request.method() == "HEAD" {
                Vec::new()
            } else {
                bytes
            })
            .unwrap(),
        Err(message) => {
            // 内容页属于不受信任来源：只返回当前语言的简短说明，诊断细节留在日志。
            eprintln!("{}", i18n::log_text(&message));
            let body = i18n::render(state::locale(app), &message).into_bytes();
            Response::builder()
                .status(StatusCode::NOT_FOUND)
                .header("Content-Type", "text/plain; charset=utf-8")
                .header("X-PinPage-Error", &message.code)
                .body(body)
                .unwrap()
        }
    }
}

/// 在已授权的站点根目录内读取静态资源，路径校验与 MIME 判定只保留一处实现。
fn read_static(root: &Path, request_path: &str) -> Result<(String, Vec<u8>), AppMessage> {
    let path = resolve_path(root, request_path)?;
    let bytes = std::fs::read(&path)
        .map_err(|error| AppMessage::new("errors.resourceRead").detail(error))?;
    let mime = mime_guess::from_path(&path)
        .first_or_octet_stream()
        .to_string();
    Ok((mime, bytes))
}

#[cfg(test)]
#[path = "content_tests.rs"]
mod tests;
