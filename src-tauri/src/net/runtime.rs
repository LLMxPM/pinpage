// 功能：限制每页授权弹窗、并发和一分钟内的请求数，广播撤销与换源取消信号。
use super::policy::error;
use crate::errors::AppMessage;
use std::{
    collections::{HashMap, VecDeque},
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::sync::watch;

#[derive(Default)]
pub struct Runtime(Mutex<HashMap<String, Page>>);
#[derive(Default)]
struct Page {
    active: usize,
    prompt: bool,
    starts: VecDeque<Instant>,
    cancel: watch::Sender<()>,
}

pub struct Lease<'a> {
    runtime: &'a Runtime,
    id: String,
    prompt: bool,
    pub cancellation: watch::Receiver<()>,
}

impl Runtime {
    /// 满额时立即拒绝，避免不受信任页面堆积等待队列。空闲的速率记录按需过期。
    pub fn acquire(&self, id: &str, prompt: bool) -> Result<Lease<'_>, AppMessage> {
        let mut pages = self.0.lock().unwrap();
        pages.retain(|_, p| {
            while p
                .starts
                .front()
                .is_some_and(|t| t.elapsed() >= Duration::from_secs(60))
            {
                p.starts.pop_front();
            }
            p.prompt || p.active > 0 || !p.starts.is_empty()
        });
        if !prompt && pages.values().map(|p| p.active).sum::<usize>() >= 8 {
            return Err(error("netRateLimited"));
        }
        let page = pages.entry(id.into()).or_default();
        if prompt {
            if page.prompt {
                return Err(error("netRateLimited"));
            }
            page.prompt = true;
        } else {
            if page.active >= 2 || page.starts.len() >= 30 {
                return Err(error("netRateLimited"));
            }
            page.active += 1;
            page.starts.push_back(Instant::now());
        }
        Ok(Lease {
            runtime: self,
            id: id.into(),
            prompt,
            cancellation: page.cancel.subscribe(),
        })
    }
    /// 使已有接收者立即结束；之后的新请求订阅新的版本。
    pub fn cancel(&self, id: &str) {
        if let Some(p) = self.0.lock().unwrap().get(id) {
            p.cancel.send_replace(());
        }
    }
}
impl Lease<'_> {
    /// 同一个截止时间覆盖解析、重定向和读体，收到撤销信号时优先丢弃结果。
    pub async fn run<T>(
        &mut self,
        limit: Duration,
        work: impl std::future::Future<Output = Result<T, AppMessage>>,
    ) -> Result<T, AppMessage> {
        tokio::select! {
            biased;
            _ = self.cancellation.changed() => Err(error("netNoGrant")),
            result = tokio::time::timeout(limit,work) => result.map_err(|_|error("netTimeout"))?,
        }
    }
}
impl Drop for Lease<'_> {
    /// 在取消、超时及正常完成时统一归还名额。
    fn drop(&mut self) {
        let mut pages = self.runtime.0.lock().unwrap();
        let page = pages.get_mut(&self.id).unwrap();
        if self.prompt {
            page.prompt = false;
        } else {
            page.active -= 1;
        }
    }
}
