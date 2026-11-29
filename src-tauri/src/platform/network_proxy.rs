// 功能：按当前 Windows 用户对每跳 URL 的路由选择获取系统代理，保留系统绕过规则。
use crate::{errors::AppMessage, net::policy::error};
use url::Url;
use windows::{core::HSTRING, Foundation::Uri, Networking::Connectivity::NetworkInformation};

/// 采用系统首选代理；配置读取或代理连接失败时不私自回退到直连。
pub async fn for_url(url: &Url) -> Result<Option<Url>, AppMessage> {
    let failed = |_| error("netProxyUnavailable");
    let uri = Uri::CreateUri(&HSTRING::from(url.as_str())).map_err(failed)?;
    let config = NetworkInformation::GetProxyConfigurationAsync(&uri)
        .map_err(failed)?
        .await
        .map_err(failed)?;
    let proxies = config.ProxyUris().map_err(failed)?;
    if proxies.Size().map_err(failed)? == 0 {
        return if config.CanConnectDirectly().map_err(failed)? {
            Ok(None)
        } else {
            Err(error("netProxyUnavailable"))
        };
    }
    let first = proxies
        .GetAt(0)
        .map_err(failed)?
        .AbsoluteUri()
        .map_err(failed)?;
    let proxy = Url::parse(&first.to_string()).map_err(|_| error("netProxyUnavailable"))?;
    if !matches!(proxy.scheme(), "http" | "https") || proxy.host().is_none() {
        return Err(error("netProxyUnavailable"));
    }
    Ok(Some(proxy))
}
