// 功能：逐跳校验授权，通过系统代理或受控直连执行有界网络请求。
use super::policy::{self, error};
use crate::errors::AppMessage;
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{header, Client, Method};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, net::SocketAddr};
use url::Url;

#[cfg(test)]
#[path = "transport_tests.rs"]
mod tests;

const LIMIT: usize = 2 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    url: String,
    method: Option<String>,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    body_text: Option<String>,
    response_type: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Response {
    status: u16,
    headers: BTreeMap<String, String>,
    final_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    body_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    body_base64: Option<String>,
}

/// 保留错误类别但不传递含 URL 的客户端诊断。
fn failed(err: reqwest::Error) -> AppMessage {
    error(if err.is_timeout() {
        "netTimeout"
    } else {
        "netRequestFailed"
    })
}

/// 只跟随读请求，跨源时丢弃所有调用者提供的头。
fn redirect(
    url: &Url,
    location: &str,
    method: &Method,
    hops: usize,
    headers: &mut header::HeaderMap,
) -> Result<Url, AppMessage> {
    if method == Method::POST || hops >= 5 {
        return Err(error("netRedirectBlocked"));
    }
    let next = policy::target(
        url.join(location)
            .map_err(|_| error("netRedirectBlocked"))?,
    )?;
    if next.origin() != url.origin() {
        if policy::lan_socket(url).is_some() || policy::lan_socket(&next).is_some() {
            return Err(error("netRedirectBlocked"));
        }
        headers.clear();
    }
    Ok(next)
}

/// 对流分块计数，长度未知或虚报也不影响上限。
fn append(bytes: &mut Vec<u8>, chunk: &[u8]) -> Result<(), AppMessage> {
    if chunk.len() > LIMIT - bytes.len() {
        return Err(error("netBodyTooLarge"));
    }
    bytes.extend_from_slice(chunk);
    Ok(())
}

/// 每一跳只使用一种经校验的路由；私有服务直接使用字面 IP 构成的 URL。
enum Route {
    Direct(Vec<SocketAddr>),
    Proxy(Url),
}

/// 每跳新建连接池。只有被选中的系统代理才会收到已授权的公网域名。
fn client_for(url: &Url, route: &Route) -> Result<reqwest::ClientBuilder, AppMessage> {
    let builder = Client::builder()
        .no_proxy()
        .https_only(policy::lan_socket(url).is_none())
        .http1_only()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .no_gzip()
        .no_brotli()
        .no_zstd()
        .no_deflate();
    match route {
        Route::Direct(ips) => Ok(builder.resolve_to_addrs(url.host_str().unwrap(), ips)),
        Route::Proxy(proxy) => Ok(builder.proxy(
            reqwest::Proxy::https(proxy.clone()).map_err(|_| error("netProxyUnavailable"))?,
        )),
    }
}

/// 将系统解析与实际传输集中，测试可控制 DNS 答案和上游响应。
trait Network {
    async fn proxy(&self, url: &Url) -> Result<Option<Url>, AppMessage>;
    async fn resolve(&self, host: &str) -> Result<Vec<SocketAddr>, AppMessage>;
    async fn send(
        &self,
        url: &Url,
        route: &Route,
        method: &Method,
        headers: &header::HeaderMap,
        body: Option<&str>,
    ) -> Result<reqwest::Response, AppMessage>;
}
struct SystemNetwork {
    follow_proxy: bool,
}
impl Network for SystemNetwork {
    /// 仅公网请求会查询系统代理；其他平台及手动关闭时使用受控直连。
    async fn proxy(&self, url: &Url) -> Result<Option<Url>, AppMessage> {
        #[cfg(windows)]
        if self.follow_proxy {
            return crate::platform::network_proxy::for_url(url).await;
        }
        #[cfg(not(windows))]
        let _ = (self.follow_proxy, url);
        Ok(None)
    }
    /// 返回完整结果，随后统一拒绝含有非公网地址的候选集。
    async fn resolve(&self, host: &str) -> Result<Vec<SocketAddr>, AppMessage> {
        Ok(tokio::net::lookup_host((host, 443))
            .await
            .map_err(|_| error("netRequestFailed"))?
            .collect())
    }
    /// 使用本跳选定的路由发出请求，保留原 URL 的 TLS 身份与 Host。
    async fn send(
        &self,
        url: &Url,
        route: &Route,
        method: &Method,
        headers: &header::HeaderMap,
        body: Option<&str>,
    ) -> Result<reqwest::Response, AppMessage> {
        let client = client_for(url, route)?.build().map_err(failed)?;
        let mut req = client
            .request(method.clone(), url.clone())
            .headers(headers.clone())
            .header(header::ACCEPT_ENCODING, "identity");
        if let Some(text) = body {
            req = req.body(text.to_owned());
        }
        req.send().await.map_err(failed)
    }
}

/// 宿主 IPC 唯一传输入口；代理偏好只由受信任工作台控制。
pub async fn fetch(
    request: Request,
    follow_proxy: bool,
    authorize: impl FnMut(&str) -> Result<(), AppMessage>,
) -> Result<Response, AppMessage> {
    execute(&SystemNetwork { follow_proxy }, request, authorize).await
}

/// 执行单次请求；DNS 后、读取数据后再复核当前授权与文档代次。
async fn execute(
    network: &impl Network,
    request: Request,
    mut authorize: impl FnMut(&str) -> Result<(), AppMessage>,
) -> Result<Response, AppMessage> {
    let mut url =
        policy::target(Url::parse(&request.url).map_err(|_| error("netInvalidRequest"))?)?;
    let method = match request.method.as_deref().unwrap_or("GET") {
        "GET" => Method::GET,
        "HEAD" => Method::HEAD,
        "POST" => Method::POST,
        _ => return Err(error("netInvalidRequest")),
    };
    let binary = match request.response_type.as_deref().unwrap_or("text") {
        "text" => false,
        "base64" => true,
        _ => return Err(error("netInvalidRequest")),
    };
    if request
        .body_text
        .as_ref()
        .is_some_and(|s| method != Method::POST || s.len() > 256 * 1024)
    {
        return Err(error("netInvalidRequest"));
    }
    let mut headers = policy::headers(request.headers)?;
    for hop in 0..=5 {
        let scope = policy::scope(&url);
        authorize(&scope)?;
        let route = if let Some(addr) = policy::lan_socket(&url) {
            Route::Direct(vec![addr])
        } else if let Some(proxy) = network.proxy(&url).await? {
            Route::Proxy(proxy)
        } else {
            Route::Direct(policy::checked_addrs(
                network.resolve(&scope).await?.into_iter(),
            )?)
        };
        authorize(&scope)?;
        let mut res = network
            .send(
                &url,
                &route,
                &method,
                &headers,
                request.body_text.as_deref(),
            )
            .await?;
        let status = res.status().as_u16();
        if matches!(status, 301 | 302 | 303 | 307 | 308) {
            let location = res
                .headers()
                .get(header::LOCATION)
                .and_then(|s| s.to_str().ok())
                .ok_or_else(|| error("netRedirectBlocked"))?;
            url = redirect(&url, location, &method, hop, &mut headers)?;
            continue;
        }
        if method != Method::HEAD
            && res
                .headers()
                .get(header::CONTENT_ENCODING)
                .is_some_and(|v| v != "identity")
        {
            return Err(error("netRequestFailed"));
        }
        let response_headers = [
            "content-type",
            "cache-control",
            "etag",
            "last-modified",
            "retry-after",
        ]
        .into_iter()
        .filter_map(|k| Some((k.into(), res.headers().get(k)?.to_str().ok()?.to_owned())))
        .collect();
        let mut bytes = Vec::new();
        while let Some(chunk) = res.chunk().await.map_err(failed)? {
            append(&mut bytes, &chunk)?;
        }
        authorize(&scope)?;
        let (body_text, body_base64) = if binary {
            (None, Some(STANDARD.encode(bytes)))
        } else {
            (Some(String::from_utf8_lossy(&bytes).into_owned()), None)
        };
        return Ok(Response {
            status,
            headers: response_headers,
            final_url: url.to_string(),
            body_text,
            body_base64,
        });
    }
    Err(error("netRedirectBlocked"))
}
