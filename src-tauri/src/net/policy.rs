// 功能：规范化网络授权并校验每跳域名、地址及可转发的请求头。
use crate::errors::AppMessage;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use std::{
    collections::BTreeMap,
    net::{IpAddr, SocketAddr},
};
use url::{Host, Url};

/// 内容命令只返回固定消息码，不暴露查询串、请求头或内部 DNS 地址。
pub fn error(code: &str) -> AppMessage {
    AppMessage::new(&format!("errors.{code}"))
}

/// 用 DNS 标签及公共后缀规则限制通配，并把国际化域名统一为 ASCII。
pub fn pattern(input: &str) -> Result<String, AppMessage> {
    let invalid = || error("netInvalidRequest");
    let (wild, raw) = input
        .strip_prefix("*.")
        .map_or((false, input), |s| (true, s));
    let raw = raw.strip_suffix('.').unwrap_or(raw);
    if raw.len() > 1024
        || raw.chars().any(|c| c.is_control() || c.is_whitespace())
        || raw.contains(['%', '/', '\\', ':', '@', '?', '#', '*'])
    {
        return Err(invalid());
    }
    let Host::Domain(domain) = Host::parse(raw).map_err(|_| invalid())? else {
        return Err(invalid());
    };
    if domain.len() > 253
        || !domain.contains('.')
        || domain.split('.').any(|label| {
            label.is_empty()
                || label.len() > 63
                || label.starts_with('-')
                || label.ends_with('-')
                || !label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
        || [
            "localhost",
            "local",
            "internal",
            "test",
            "invalid",
            "onion",
            "home.arpa",
        ]
        .iter()
        .any(|suffix| domain == *suffix || domain.ends_with(&format!(".{suffix}")))
    {
        return Err(invalid());
    }
    if wild
        && (psl::domain(domain.as_bytes()).is_none()
            || !psl::suffix(domain.as_bytes()).is_some_and(|s| s.is_known()))
    {
        return Err(invalid());
    }
    Ok(if wild { format!("*.{domain}") } else { domain })
}

/// 子域匹配必须跨越完整标签，根域需要独立授权。
pub fn matches(pattern: &str, host: &str) -> bool {
    match pattern.strip_prefix("*.") {
        Some(base) => host
            .strip_suffix(base)
            .is_some_and(|prefix| prefix.ends_with('.')),
        None => pattern == host,
    }
}

/// 每一跳都使用规范化主机发起 TLS 和 DNS 请求。
pub fn target(mut url: Url) -> Result<Url, AppMessage> {
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.as_str().len() > 8192
    {
        return Err(error("netInvalidRequest"));
    }
    let Some(Host::Domain(host)) = url.host() else {
        return Err(error("netSsrfBlocked"));
    };
    let domain = pattern(host)?;
    if domain.starts_with("*.") {
        return Err(error("netInvalidRequest"));
    }
    url.set_host(Some(&domain))
        .map_err(|_| error("netInvalidRequest"))?;
    url.set_fragment(None);
    Ok(url)
}

/// 仅接受普通公网单播。IPv6 仅开放全球单播段，排除转换、文档和协议保留段。
fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            !(matches!(a, 0 | 10 | 127 | 224..=255)
                || a == 100 && (64..128).contains(&b)
                || a == 169 && b == 254
                || a == 172 && (16..32).contains(&b)
                || a == 192 && (b == 168 || b == 0 && matches!(c, 0 | 2) || b == 88 && c == 99)
                || a == 198 && (matches!(b, 18 | 19) || b == 51 && c == 100)
                || a == 203 && b == 0 && c == 113)
        }
        IpAddr::V6(v) => {
            let [a, b, ..] = v.segments();
            (0x2000..0x4000).contains(&a)
                && !(a == 0x2001 && (b <= 0x1ff || b == 0xdb8)
                    || a == 0x2002
                    || a == 0x3fff && b < 0x1000)
        }
    }
}

/// 所有 DNS 候选必须通过检查，连接器只能使用本次返回的地址列表。
pub fn checked_addrs(
    addrs: impl Iterator<Item = SocketAddr>,
) -> Result<Vec<SocketAddr>, AppMessage> {
    let addrs: Vec<_> = addrs.collect();
    if addrs.is_empty() {
        return Err(error("netRequestFailed"));
    }
    if addrs.iter().any(|a| a.port() != 443 || !public(a.ip())) {
        return Err(error("netSsrfBlocked"));
    }
    Ok(addrs)
}

/// 只接收明确允许的请求头，限制总大小并拒绝重复的大小写变体。
pub fn headers(input: BTreeMap<String, String>) -> Result<HeaderMap, AppMessage> {
    let mut out = HeaderMap::new();
    if input.iter().map(|(k, v)| k.len() + v.len()).sum::<usize>() > 16384 {
        return Err(error("netInvalidRequest"));
    }
    for (key, value) in input {
        let key = key.to_ascii_lowercase();
        if !matches!(
            key.as_str(),
            "accept" | "content-type" | "authorization" | "x-api-key"
        ) || out.contains_key(&key)
        {
            return Err(error("netInvalidRequest"));
        }
        out.insert(
            HeaderName::from_bytes(key.as_bytes()).map_err(|_| error("netInvalidRequest"))?,
            HeaderValue::from_str(&value).map_err(|_| error("netInvalidRequest"))?,
        );
    }
    Ok(out)
}
