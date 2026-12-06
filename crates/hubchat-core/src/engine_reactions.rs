//! Reacting to a message (reactions.rs, docs/reactions.md): an ordinary
//! one-line message `👍 to: <its first line>` with `reply_to` set to it. The
//! core builds the line from its own row: the UI names a message and an emoji.
use super::*;

impl Engine {
    /// Send reaction `emoji` (1-3 emoji) to message `target` of chat `peer`, as the new message `id`. `of`:
    /// the thread's conversation as the window held it (see `send_from`).
    pub async fn react(&self, id: &str, peer: &str, target: &str, emoji: &str, of: Option<&str>) -> Result<()> {
        if crate::chat::contact(peer) == self.me.address() {
            return Err(Error::Invalid("that's you".into()));
        }
        let emoji = emoji.trim();
        if crate::reactions::emoji_count(emoji).is_none() {
            return Err(Error::Invalid("A reaction is one to three emoji.".into()));
        }
        let m = self.store.message(target)?.ok_or_else(|| Error::Invalid("This message is no longer here.".into()))?;
        if m.peer != peer {
            return Err(Error::Invalid("A reaction can only be on a message in this chat.".into()));
        }
        if m.qa.react.is_some() {
            return Err(Error::Invalid("A reaction can't be reacted to.".into()));
        }
        let admitted = self.admission(peer)?;
        if let (Some(a), Some(of)) = (admitted.as_ref(), of) {
            if a.of != of {
                return Err(Error::Invalid(crate::chat::THREAD_CHANGED.into()));
            }
        }
        let body = crate::reactions::body(emoji, &m.body);
        let react = crate::reactions::parse(&body, None).map(|r| crate::reactions::React { on: Some(target.to_owned()), ..r });
        let meta = crate::questions::Meta { react, ..Default::default() }.stored();
        let msg = NewOutgoing { id: id.into(), peer: peer.into(), body, kind: None, reply_to: Some(target.to_owned()), attachments: vec![] };
        self.admit_for(msg, meta, &[], admitted).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ALICE: &str = "alice.1a2b3c";
    const HUB: &str = "http://127.0.0.1:9";

    struct Quiet;
    impl Host for Quiet {
        fn event(&self, _: Event) {}
        fn open_source(&self, source: &str) -> std::io::Result<std::fs::File> {
            std::fs::File::open(source)
        }
        fn download_dir(&self) -> PathBuf {
            std::env::temp_dir()
        }
    }

    fn engine() -> Arc<Engine> {
        let store = Arc::new(Store::open_in_memory().unwrap());
        let me = Identity::generate("me").unwrap();
        store.set_meta("identity.address", &me.address()).unwrap();
        store.add_hub(HUB, "t0").unwrap();
        Engine::new(store, me, Profile::default(), Arc::new(Quiet))
    }

    fn incoming(e: &Engine, id: &str, body: &str, at: &str) -> bool {
        let env: crate::hub::Envelope = serde_json::from_value(json!({ "id": id, "from": ALICE, "to": e.me.address(), "body": body,
            "sent_at": at, "received_at": at }))
        .unwrap();
        e.store.insert_incoming(HUB, &env, at).unwrap()
    }

    #[tokio::test]
    async fn a_reaction_goes_as_one_line_with_reply_to() {
        let e = engine();
        incoming(&e, "in1", "Shall I ship it?\nIt is ready.", "2026-12-06T10:00:00.000Z");
        e.react("r1", ALICE, "in1", "👍", None).await.unwrap();
        let m = e.store.message("r1").unwrap().unwrap();
        assert_eq!((m.body.as_str(), m.reply_to.as_deref(), m.outgoing), ("👍 to: Shall I ship it?", Some("in1"), true));
        let r = m.qa.react.unwrap();
        assert_eq!((r.emoji.as_str(), r.on.as_deref()), ("👍", Some("in1")));
        // not an emoji, another chat's message, a reaction: refused, nothing queued
        assert!(e.react("r2", ALICE, "in1", "ok", None).await.is_err());
        assert!(e.react("r3", "bob.222222", "in1", "👍", None).await.is_err());
        assert!(e.react("r4", ALICE, "r1", "👍", None).await.is_err());
        for id in ["r2", "r3", "r4"] {
            assert!(e.store.message(id).unwrap().is_none());
        }
    }

    #[tokio::test]
    async fn a_received_reaction_is_read_already_and_on_its_message() {
        let e = engine();
        e.send(NewOutgoing { id: "o1".into(), peer: ALICE.into(), body: "Deploy done\nall green".into(), kind: None, reply_to: None, attachments: vec![] })
            .await
            .unwrap();
        incoming(&e, "in1", "Deploy done too", "2026-12-06T10:00:01.000Z");
        // an agent's reaction by preview (no reply_to): on OUR message, the one it received
        assert!(incoming(&e, "x1", "✅ to: Deploy done", "2099-01-01T00:00:00.000Z"));
        let m = e.store.message("x1").unwrap().unwrap();
        assert!(m.seen, "no unread");
        assert_eq!(m.qa.react.as_ref().and_then(|r| r.on.as_deref()), Some("o1"));
        // just an emoji: the newest message they received
        assert!(incoming(&e, "x2", "👀", "2099-01-01T00:00:01.000Z"));
        assert_eq!(e.store.message("x2").unwrap().unwrap().qa.react.and_then(|r| r.on).as_deref(), Some("o1"));
        // ordinary text is no reaction and stays unread
        assert!(incoming(&e, "x3", "👍 great work", "2099-01-01T00:00:02.000Z"));
        let m = e.store.message("x3").unwrap().unwrap();
        assert!(!m.seen && m.qa.react.is_none());
    }

    #[tokio::test]
    async fn a_reaction_goes_out_as_its_line_and_one_typed_is_one_too() {
        let e = engine();
        // (before any clock this runs on: what is typed now is newer)
        incoming(&e, "in1", "Shall I ship it?", "2020-01-01T10:00:00.000Z");
        e.react("r1", ALICE, "in1", "👍", None).await.unwrap();
        // no quote line and no meta on the wire: reply_to alone names the message
        let (body, meta) = e.wire_body(&e.store.message("r1").unwrap().unwrap(), true).unwrap();
        assert_eq!((body.as_str(), meta), ("👍 to: Shall I ship it?", None));
        // "👀" typed in the box: a reaction here too, on what we received
        e.send(NewOutgoing { id: "t1".into(), peer: ALICE.into(), body: "👀".into(), kind: None, reply_to: None, attachments: vec![] }).await.unwrap();
        assert_eq!(e.store.message("t1").unwrap().unwrap().qa.react.and_then(|r| r.on).as_deref(), Some("in1"));
        // ordinary text stays a message, and a reply keeps its quote
        e.send(NewOutgoing { id: "t2".into(), peer: ALICE.into(), body: "👀 soon".into(), kind: None, reply_to: Some("in1".into()), attachments: vec![] }).await.unwrap();
        let m = e.store.message("t2").unwrap().unwrap();
        assert!(m.qa.react.is_none());
        assert_eq!(e.wire_body(&m, true).unwrap().0, "> Shall I ship it?\n👀 soon");
    }

    #[test]
    fn a_synced_reaction_is_no_new_mail() {
        let e = engine();
        let me = e.me.address();
        let synced = |id: &str, from: &str, to: &str, body: &str, at: &str, reply_to: Option<&str>| -> crate::hub_v2::SyncedMessage {
            serde_json::from_value(json!({ "id": id, "from": from, "to": to, "body": body, "sent_at": at, "received_at": at, "reply_to": reply_to }))
                .unwrap()
        };
        assert!(e.store.upsert_live_synced_at(HUB, &me, &synced("a1", ALICE, &me, "Lunch at 1?", "2026-12-06T10:00:00.000Z", None), 0).unwrap());
        assert!(!e.store.upsert_live_synced_at(HUB, &me, &synced("o1", &me, ALICE, "Sure", "2026-12-06T10:00:05.000Z", None), 0).unwrap());
        // theirs, by reply_to: not new mail, read already, on the message named
        let r = synced("r1", ALICE, &me, "❤️ to: Sure", "2026-12-06T10:00:09.000Z", Some("o1"));
        assert!(!e.store.upsert_live_synced_at(HUB, &me, &r, 0).unwrap(), "no notification");
        let m = e.store.message("r1").unwrap().unwrap();
        assert!(m.seen);
        assert_eq!(m.qa.react.and_then(|r| r.on).as_deref(), Some("o1"));
        // ours from another device, by preview: on what we received
        let r = synced("r2", &me, ALICE, "👍 to: Lunch", "2026-12-06T10:00:10.000Z", None);
        e.store.upsert_live_synced_at(HUB, &me, &r, 0).unwrap();
        assert_eq!(e.store.message("r2").unwrap().unwrap().qa.react.and_then(|r| r.on).as_deref(), Some("a1"));
    }
}
