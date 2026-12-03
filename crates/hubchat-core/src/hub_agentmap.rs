//! Fork feature (MrRaaja): an agent session's Agent map, from hubs that offer `agent_map`.
use super::*;

#[cfg(not(target_arch = "wasm32"))]
fn http()-> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(||crate::tls::http().redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5)).timeout(Duration::from_secs(10)).build().expect("agent map HTTP"))
}
#[cfg(target_arch = "wasm32")]
fn http()-> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(reqwest::Client::new)
}
const MAX_MAP_BYTES: usize = 1024 * 1024;

impl HubClient {
    pub async fn agent_map(&self, me:&Identity, peer:&str)->Result<Option<serde_json::Value>> {
        self.session_work(async {
        let asked=self.addr.join("/api/x/agent-map");
        let response=http().get(&asked).query(&[("slug",peer)])
            .header("X-Org-Auth",me.auth_header()).timeout(Duration::from_secs(10)).send().await?;
        let status=response.status();
        if !status.is_success() { return Err(Error::Hub{status:status.as_u16(),detail:"Agent map request failed".into()}); }
        if response.content_length().is_some_and(|n|n>MAX_MAP_BYTES as u64) { return Err(Error::Invalid("Agent map exceeds limit".into())); }
        let body=response.bytes().await?;
        if body.len()>MAX_MAP_BYTES { return Err(Error::Invalid("Agent map exceeds limit".into())); }
        #[derive(Deserialize)] struct Answer { #[serde(default)] map: serde_json::Value }
        let answer:Answer=serde_json::from_slice(&body).map_err(|_|Error::Invalid("Invalid agent map response".into()))?;
        Ok(if answer.map.is_null() { None } else { Some(answer.map) })
        }).await
    }
}
