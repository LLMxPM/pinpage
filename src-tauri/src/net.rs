// 功能：定义逐页网络授权、持久化事务及对应的运行态。
pub mod policy;
pub mod runtime;
#[cfg(test)]
mod tests;
pub mod transport;
use crate::{
    errors::AppMessage,
    models::{PageSource, PinConfig},
    state::AppState,
};
use policy::error;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Grant {
    pub grant_id: String,
    pub host_pattern: String,
}

/// 移除路径、Cookie 和正文等敏感信息，工作台只需授权范围与不透明 ID。
#[derive(Serialize)]
pub struct Grants {
    pub grants: Vec<Grant>,
}

/// 授权限于当前页的导入副本。
pub fn bundled(pin: &PinConfig) -> Result<(), AppMessage> {
    if matches!(pin.source, PageSource::Bundled { .. }) {
        Ok(())
    } else {
        Err(error("windowNotAuthorized"))
    }
}

/// 对缺少授权和已授权其他域名分别返回稳定的错误。
pub fn authorize(grants: &[Grant], scope: &str) -> Result<(), AppMessage> {
    if grants.is_empty() {
        return Err(error("netNoGrant"));
    }
    if grants
        .iter()
        .any(|g| policy::matches(&g.host_pattern, scope))
    {
        Ok(())
    } else {
        Err(error("netHostBlocked"))
    }
}

/// 调用方持有 operation 锁，仅提交当前页候选授权，写盘失败恢复原值。
pub fn save(state: &AppState, id: &str, next: Vec<Grant>) -> Result<(), AppMessage> {
    state.ensure_mutable()?;
    let previous = {
        let mut settings = state.settings.lock().unwrap();
        let pin = settings
            .pins
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| error("windowNotAuthorized"))?;
        bundled(pin)?;
        std::mem::replace(&mut pin.net_grants, next)
    };
    if let Err(err) = state.save() {
        if let Some(pin) = state
            .settings
            .lock()
            .unwrap()
            .pins
            .iter_mut()
            .find(|p| p.id == id)
        {
            pin.net_grants = previous;
        }
        return Err(AppMessage::new(&err.code));
    }
    Ok(())
}
