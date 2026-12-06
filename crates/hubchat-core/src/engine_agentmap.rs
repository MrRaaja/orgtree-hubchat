//! Fork feature (MrRaaja): fetch an agent session's Agent map from a connected hub that lists it.
use super::*;

impl Engine {
    pub async fn agent_map(&self, peer:&str)->Result<Option<serde_json::Value>> {
        if self.stopped.load(std::sync::atomic::Ordering::Relaxed) { return Err(Error::Cancelled); }
        let hubs:Vec<HubClient>=self.hubs.lock().unwrap().values()
            .filter(|h|h.status.state==HubState::Connected && h.status.features.iter().any(|f|f=="agent_map"))
            .map(|h|h.client.clone()).collect();
        let reaching=self.store.hubs_reaching(peer)?;
        let mut last=None;
        for client in hubs {
            if !reaching.iter().any(|(url,_)|url==client.address().as_str()) { continue; }
            match client.agent_map(&self.me,peer).await {
                Ok(Some(map))=>return Ok(Some(map)),
                Ok(None)=>{}
                Err(e)=>last=Some(e),
            }
        }
        match last { Some(e)=>Err(e), None=>Ok(None) }
    }
}
