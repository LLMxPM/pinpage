// 功能：在受控响应与解析器下验证逐跳网络与凭据隔离。
use super::*;
use std::{cell::RefCell, collections::VecDeque};
use tauri::http::Response as HttpResponse;

/// 使用可替换的 DNS 答案与固定响应；只有校验通过的跳才会进入 send。
struct Script {
    answers: RefCell<VecDeque<SocketAddr>>,
    sent: RefCell<Vec<(String, Vec<SocketAddr>, header::HeaderMap)>>,
    responses: RefCell<VecDeque<reqwest::Response>>,
}

impl Network for Script {
    /// 每次解析只取本次预置结果，复用旧解析会使测试失败。
    async fn resolve(&self, _host: &str) -> Result<Vec<SocketAddr>, AppMessage> {
        Ok(vec![self.answers.borrow_mut().pop_front().unwrap()])
    }
    /// 记录连接器实际接收的候选及转发头，返回内存中的上游响应。
    async fn send(
        &self,
        url: &Url,
        ips: &[SocketAddr],
        _: &Method,
        headers: &header::HeaderMap,
        _: Option<&str>,
    ) -> Result<reqwest::Response, AppMessage> {
        self.sent
            .borrow_mut()
            .push((url.to_string(), ips.to_owned(), headers.clone()));
        Ok(self.responses.borrow_mut().pop_front().unwrap())
    }
}

/// 固定两个跳转目标，用同一套生产状态机验证成功、回绝和重新解析。
fn fixture(second: &str, location: &str) -> (Script, Request) {
    let responses = VecDeque::from([
        HttpResponse::builder()
            .status(302)
            .header("location", location)
            .body("")
            .unwrap()
            .into(),
        HttpResponse::builder()
            .status(404)
            .header("set-cookie", "private=1")
            .header("content-type", "text/plain")
            .body("upstream")
            .unwrap()
            .into(),
    ]);
    let request = serde_json::from_value(serde_json::json!({
        "url": "https://a.example.com/data",
        "headers": { "Authorization": "fixture", "X-Api-Key": "fixture" },
        "responseType": "base64"
    }))
    .unwrap();
    (
        Script {
            answers: RefCell::new(VecDeque::from([
                "8.8.8.8:443".parse().unwrap(),
                second.parse().unwrap(),
            ])),
            responses: RefCell::new(responses),
            sent: Default::default(),
        },
        request,
    )
}

#[tokio::test]
/// 拒绝非法方法、过量正文和头；这些条件均在 DNS 和任何传输前检查。
async fn invalid_requests_never_reach_dns() {
    for extra in [
        serde_json::json!({"method":"DELETE"}),
        serde_json::json!({"bodyText":"x"}),
        serde_json::json!({"method":"POST","bodyText":"x".repeat(256*1024+1)}),
        serde_json::json!({"headers":{"Accept":"x".repeat(16385)}}),
        serde_json::json!({"responseType":"json"}),
    ] {
        let (net, _) = fixture("1.1.1.1:443", "/next");
        let mut input = extra;
        input["url"] = serde_json::json!("https://a.example.com/");
        let request = serde_json::from_value(input).unwrap();
        assert_eq!(
            execute(&net, request, |_| Ok(())).await.err().unwrap().code,
            "errors.netInvalidRequest"
        );
        assert_eq!(net.answers.borrow().len(), 2);
        assert!(net.sent.borrow().is_empty());
    }
}

#[tokio::test]
/// 同域重定向仍重新解析，地址变为非公网或者下一跳无授权时均不发生第二次传输。
async fn each_hop_requires_a_current_grant_and_public_dns() {
    let (net, request) = fixture("127.0.0.1:443", "/next");
    assert_eq!(
        execute(&net, request, |_| Ok(())).await.err().unwrap().code,
        "errors.netSsrfBlocked"
    );
    assert_eq!(net.sent.borrow().len(), 1);
    let (net, request) = fixture("1.1.1.1:443", "https://b.example.com");
    let grants = [crate::net::Grant {
        grant_id: "one".into(),
        host_pattern: "a.example.com".into(),
    }];
    assert_eq!(
        execute(&net, request, |host| crate::net::authorize(&grants, host))
            .await
            .err()
            .unwrap()
            .code,
        "errors.netHostBlocked"
    );
    assert_eq!(net.sent.borrow().len(), 1);
    assert_eq!(net.answers.borrow().len(), 1);
}

#[tokio::test]
/// 验证实际传输参数、跨源头清理、HTTP 错误状态、二进制响应与 Cookie 过滤。
async fn pinned_answers_and_credentials_flow_to_the_right_hop() {
    let (net, request) = fixture("1.1.1.1:443", "https://b.example.com/end");
    let result = execute(&net, request, |_| Ok(())).await.unwrap();
    let sent = net.sent.borrow();
    assert_eq!(sent[0].1[0].ip().to_string(), "8.8.8.8");
    assert_eq!(sent[1].1[0].ip().to_string(), "1.1.1.1");
    assert!(sent[0].2.contains_key("authorization"));
    assert!(sent[1].2.is_empty());
    assert_eq!(result.final_url, "https://b.example.com/end");
    assert_eq!(result.status, 404);
    assert_eq!(result.body_base64.as_deref(), Some("dXBzdHJlYW0="));
    assert!(result.body_text.is_none());
    assert!(!result.headers.contains_key("set-cookie"));
}

#[tokio::test]
/// 独立 TLS 服务验证真实套接字使用固定地址，同时仍按域名校验证书与 SNI。
async fn connector_pins_socket_and_preserves_tls_identity() {
    use rustls::pki_types::PrivatePkcs8KeyDer;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let _ = rustls::crypto::ring::default_provider().install_default();
    let hostname = "pinpage-socket.invalid";
    let rcgen::CertifiedKey { cert, signing_key } =
        rcgen::generate_simple_self_signed(vec![hostname.into()]).unwrap();
    let private = PrivatePkcs8KeyDer::from(signing_key.serialize_der());
    let config = rustls::ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(vec![cert.der().clone()], private.into())
        .unwrap();
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let (socket, _) = listener.accept().await.unwrap();
        let mut tls = tokio_rustls::TlsAcceptor::from(std::sync::Arc::new(config))
            .accept(socket)
            .await
            .unwrap();
        assert_eq!(tls.get_ref().1.server_name(), Some(hostname));
        let mut data = [0; 1024];
        let n = tls.read(&mut data).await.unwrap();
        assert!(std::str::from_utf8(&data[..n]).unwrap().contains(hostname));
        tls.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
            .await
            .unwrap();
        tls.shutdown().await.unwrap();
    });
    // 只在连接器单测内提供一次性信任根和回环地址，不修改系统信任或生产地址校验。
    let client = pinned_client(hostname, &[addr])
        .tls_certs_merge([reqwest::Certificate::from_der(cert.der()).unwrap()])
        .timeout(std::time::Duration::from_secs(3))
        .build()
        .unwrap();
    let response = client
        .get(format!("https://{hostname}:{}", addr.port()))
        .send()
        .await
        .unwrap();
    assert_eq!(response.text().await.unwrap(), "ok");
    server.await.unwrap();
}

#[test]
/// 同源保留认证，跨源丢弃所有自定义头，同时禁止 POST 重放和超长跳转链。
fn redirects_revalidate_and_strip_credentials() {
    let url = Url::parse("https://a.example.com/data").unwrap();
    let mut h = policy::headers(BTreeMap::from([
        ("Authorization".into(), "test".into()),
        ("X-Api-Key".into(), "test".into()),
    ]))
    .unwrap();
    redirect(&url, "/next", &Method::GET, 0, &mut h).unwrap();
    assert_eq!(h.len(), 2);
    redirect(&url, "https://b.example.com/", &Method::HEAD, 1, &mut h).unwrap();
    assert!(h.is_empty());
    for (loc, method, hop) in [
        ("/next", Method::GET, 5),
        ("/next", Method::POST, 0),
        ("http://example.com", Method::GET, 0),
        ("https://127.0.0.1", Method::GET, 0),
    ] {
        assert!(redirect(&url, loc, &method, hop, &mut h).is_err());
    }
}

#[test]
/// 流式累加刚好达上限可返回，再多一个字节整次拒绝。
fn body_limit_is_inclusive() {
    let mut body = vec![0; LIMIT - 1];
    append(&mut body, &[0]).unwrap();
    assert_eq!(
        append(&mut body, &[0]).unwrap_err().code,
        "errors.netBodyTooLarge"
    );
}
