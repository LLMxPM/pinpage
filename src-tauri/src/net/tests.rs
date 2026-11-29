// 功能：回归网络授权、每跳地址分类、流式边界、撤销与配置隔离。
use super::{policy, runtime::Runtime, *};
use crate::models::PageSource;
use std::{collections::BTreeMap, net::SocketAddr};

#[test]
/// 授权主机按标签匹配，公共及私有租户后缀都不能整体授权。
fn normalizes_and_bounds_host_patterns() {
    assert_eq!(
        policy::pattern("*.QWeatherAPI.COM.").unwrap(),
        "*.qweatherapi.com"
    );
    assert_eq!(policy::pattern("例子.com").unwrap(), "xn--fsqu00a.com");
    for value in [
        "*",
        "*.com",
        "*.co.uk",
        "*.github.io",
        "localhost",
        "a.local",
        "127.1",
        "x.com:443",
        "api..com",
        "a.com/x",
        "a.com@x.com",
        "foo%2ecom",
    ] {
        assert!(policy::pattern(value).is_err(), "{value}");
    }
    assert!(policy::matches("*.example.com", "a.b.example.com"));
    for h in ["example.com", "notexample.com", "a.example.com.other"] {
        assert!(!policy::matches("*.example.com", h));
    }
}

#[test]
/// 私网服务只有协议、IP、有效端口均一致才授权；域名授权不能代替服务授权。
fn exact_lan_service_grants() {
    for input in [
        "http://192.168.1.20:8080",
        "https://10.1.0.2:443",
        "http://[fd00::1]:80",
    ] {
        let grant = policy::grant_scope(input).unwrap();
        let target = policy::target(url::Url::parse(input).unwrap()).unwrap();
        assert_eq!(grant, policy::scope(&target));
    }
    for invalid in [
        "http://192.168.1.20",
        "http://192.168.1.20:0",
        "http://192.168.1.20:8080/private",
        "https://*.example.com:443",
        "http://127.0.0.1:8080",
        "http://169.254.1.1:80",
        "https://198.18.0.1:443",
        "http://[::1]:80",
        "http://[fd00::1%3]:80",
        "http://[::ffff:10.0.0.1]:80",
        "http://192.168.1.0/24",
        "file://10.0.0.1:80",
        "http://printer.local:8080",
    ] {
        assert!(policy::grant_scope(invalid).is_err(), "{invalid}");
    }
    let scope = "http://192.168.1.20:8080";
    for other in [
        "http://192.168.1.20:80",
        "https://192.168.1.20:8080",
        "http://192.168.1.21:8080",
        "*.example.com",
    ] {
        assert!(!policy::matches(other, scope));
    }
}

#[test]
/// 任一非公网 DNS 答案都使整个候选列表失效，IPv6 映射地址同样拒绝。
fn denies_mixed_dns_and_special_addresses() {
    let public: SocketAddr = "8.8.8.8:443".parse().unwrap();
    for ip in [
        "0.0.0.0",
        "10.2.3.4",
        "127.1.2.3",
        "100.64.1.2",
        "169.254.1.1",
        "172.31.0.1",
        "192.168.3.1",
        "224.0.1.1",
        "255.255.255.255",
        "::",
        "::1",
        "fc00::3",
        "fe80::2",
        "ff02::1",
        "::ffff:127.0.0.1",
        "64:ff9b::1",
        "2002::123",
        "2001:db8::1",
    ] {
        let addr = SocketAddr::new(ip.parse().unwrap(), 443);
        assert_eq!(
            policy::checked_addrs([public, addr].into_iter())
                .unwrap_err()
                .code,
            "errors.netSsrfBlocked",
            "{ip}"
        );
    }
    let public6 = "[2606:4700:4700::1111]:443".parse().unwrap();
    assert_eq!(
        policy::checked_addrs([public, public6].into_iter()).unwrap(),
        [public, public6]
    );
}

#[test]
/// 请求和重定向共用目标规则，调用方不能设置环境凭据或路由控制头。
fn validates_target_and_headers() {
    for raw in [
        "http://example.com",
        "file:///file",
        "https://example.com:8443",
        "https://name@example.com",
        "https://127.0.0.1",
        "https://[::1]",
        "https://pinpage.a.localhost",
    ] {
        assert!(policy::target(url::Url::parse(raw).unwrap()).is_err());
    }
    for key in [
        "Host",
        "Cookie",
        "Origin",
        "Proxy-Authorization",
        "X-Forwarded-Host",
        "Referer",
    ] {
        assert!(policy::headers(BTreeMap::from([(key.into(), "x".into())])).is_err());
    }
    assert!(policy::headers(BTreeMap::from([("X-Api-Key".into(), "ok".into())])).is_ok());
    assert!(policy::headers(BTreeMap::from([("Accept".into(), "a\r\nb".into())])).is_err());
}

#[test]
/// 无授权、其他域、远程来源和换源均不能使用原授权。
fn grants_bound_to_page_and_source() {
    let mut pin = crate::services::pages::new_pin(
        "p-one".into(),
        "one",
        PageSource::Bundled {
            entry: "index.html".into(),
        },
    );
    let grant = Grant {
        grant_id: "id".into(),
        host_pattern: "api.example.com".into(),
    };
    assert_eq!(
        authorize(&pin.net_grants, "api.example.com")
            .unwrap_err()
            .code,
        "errors.netNoGrant"
    );
    pin.net_grants.push(grant);
    assert!(authorize(&pin.net_grants, "api.example.com").is_ok());
    assert_eq!(
        authorize(&pin.net_grants, "other.example.com")
            .unwrap_err()
            .code,
        "errors.netHostBlocked"
    );
    pin.clear_source_grants();
    assert!(authorize(&pin.net_grants, "api.example.com").is_err());
    pin.source = PageSource::Url {
        url: "https://api.example.com".into(),
    };
    assert!(bundled(&pin).is_err());
}

#[test]
/// 速率记录独立于活动连接，释放名额或撤销均不能重置每分钟配额。
fn limits_concurrency_rate_and_cancels() {
    let rt = Runtime::default();
    let first = rt.acquire("one", false).unwrap();
    let second = rt.acquire("one", false).unwrap();
    assert!(rt.acquire("one", false).is_err());
    let other = rt.acquire("two", false).unwrap();
    rt.cancel("one");
    assert!(first.cancellation.has_changed().unwrap());
    assert!(!other.cancellation.has_changed().unwrap());
    drop((first, second));
    for _ in 2..30 {
        drop(rt.acquire("one", false).unwrap());
    }
    assert!(rt.acquire("one", false).is_err());
    let _prompt = rt.acquire("one", true).unwrap();
    assert!(rt.acquire("one", true).is_err());
}

#[test]
/// 跨页面合计并发不能超出八个连接。
fn enforces_process_limit() {
    let rt = Runtime::default();
    let slots: Vec<_> = (0..8)
        .map(|idx| rt.acquire(&idx.to_string(), false).unwrap())
        .collect();
    assert!(rt.acquire("nine", false).is_err());
    drop(slots);
    assert!(rt.acquire("nine", false).is_ok());
}

#[tokio::test]
/// 超时和撤销各自返回固定消息码，撤销优先于同一轮完成的工作。
async fn times_out_or_discards_cancelled_result() {
    use std::time::Duration;
    let rt = Runtime::default();
    let mut slot = rt.acquire("one", false).unwrap();
    assert_eq!(
        slot.run(
            Duration::from_millis(1),
            std::future::pending::<Result<(), AppMessage>>()
        )
        .await
        .unwrap_err()
        .code,
        "errors.netTimeout"
    );
    rt.cancel("one");
    assert_eq!(
        slot.run(Duration::from_secs(1), async { Ok(()) })
            .await
            .unwrap_err()
            .code,
        "errors.netNoGrant"
    );
}

#[test]
/// 旧配置无 netGrants 时默认拒绝；落盘、重新加载、撤销按页面隔离。
fn persists_revokes_and_rolls_back() {
    let path = std::env::temp_dir().join(format!("pinpage-net-{}.json", uuid::Uuid::new_v4()));
    let make_pin = |id: &str| {
        crate::services::pages::new_pin(
            id.into(),
            id,
            PageSource::Bundled {
                entry: "index.html".into(),
            },
        )
    };
    let mut old = serde_json::to_value(make_pin("one")).unwrap();
    old.as_object_mut().unwrap().remove("netGrants");
    std::fs::write(
        &path,
        serde_json::json!({"schemaVersion":3,"pins":[old,make_pin("two")]}).to_string(),
    )
    .unwrap();
    let state = AppState::load(path.clone());
    let grant = Grant {
        grant_id: "id".into(),
        host_pattern: "api.example.com".into(),
    };
    save(&state, "one", vec![grant.clone()]).unwrap();
    let reopened = AppState::load(path.clone());
    let pins = reopened.snapshot().settings.pins;
    assert_eq!(pins[0].net_grants.as_slice(), std::slice::from_ref(&grant));
    assert!(pins[1].net_grants.is_empty());
    save(&reopened, "one", vec![]).unwrap();
    assert!(AppState::load(path.clone()).snapshot().settings.pins[0]
        .net_grants
        .is_empty());
    let broken = AppState::load(path.join("bad"));
    broken.settings.lock().unwrap().pins.push(make_pin("one"));
    assert!(save(&broken, "one", vec![grant])
        .unwrap_err()
        .detail
        .is_none());
    assert!(broken.snapshot().settings.pins[0].net_grants.is_empty());
    std::fs::remove_file(path).unwrap();
}
