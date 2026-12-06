//! Reactions (docs/reactions.md): an ordinary one-line message
//! `👍 to: <first line of the message it reacts to>`, or just `👀`. Older
//! clients and agents read and write it as plain text; Hubchat shows it as a
//! badge on the message it names. Nothing new travels: when Hubchat reacts it
//! also sets `reply_to` to that message, which the receiver uses first.
use serde::{Deserialize, Serialize};

/// Characters of the reacted-to message's first line a reaction carries.
pub const PREVIEW_CHARS: usize = 120;
/// Emoji (counted as the user sees them) one reaction may be.
const MAX_EMOJI: usize = 3;
/// Characters (code points) the emoji part may take, modifiers and joiners included.
const MAX_EMOJI_CHARS: usize = 32;
/// What separates the emoji from the preview.
const TO: &str = " to: ";
/// The newest messages of a chat a reaction without `reply_to` is matched against.
pub const SCAN: usize = 500;

/// A message that is a reaction: its emoji, the preview it names (none: the
/// last message the reactor received) and the message it was found to be on.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct React {
    pub emoji: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    /// The id of the message it reacts to, once found (store.rs at insert).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<String>,
}

/// A character that starts an emoji (a pictograph or a symbol people react with).
fn base(c: char) -> bool {
    matches!(c as u32,
        0x1F000..=0x1FAFF | 0x2600..=0x27BF | 0x2B00..=0x2BFF | 0x2300..=0x23FF
        | 0x203C | 0x2049 | 0x3030 | 0x303D | 0x3297 | 0x3299)
}

/// A character that only changes or joins the emoji before it: variation
/// selector, skin tones, keycap, tags.
fn modifier(c: char) -> bool {
    matches!(c as u32, 0xFE0E | 0xFE0F | 0x1F3FB..=0x1F3FF | 0x20E3 | 0xE0020..=0xE007F)
}

const ZWJ: char = '\u{200D}';

fn regional(c: char) -> bool {
    (0x1F1E6..=0x1F1FF).contains(&(c as u32))
}

/// How many emoji `s` is, as a person counts them; None when it is anything else.
pub fn emoji_count(s: &str) -> Option<usize> {
    if s.is_empty() || s.chars().count() > MAX_EMOJI_CHARS {
        return None;
    }
    let mut n = 0;
    let mut prev: Option<char> = None;
    // a flag is two regional indicators: the second one starts nothing
    let mut open_flag = false;
    for c in s.chars() {
        if modifier(c) {
            prev?;
        } else if c == ZWJ {
            prev.filter(|&p| p != ZWJ)?;
        } else if base(c) {
            let joined = prev == Some(ZWJ);
            if regional(c) && open_flag {
                open_flag = false;
            } else if !joined {
                n += 1;
                open_flag = regional(c);
            }
        } else {
            return None;
        }
        prev = Some(c);
    }
    (prev != Some(ZWJ) && (1..=MAX_EMOJI).contains(&n)).then_some(n)
}

/// The reaction a received body is, in its strict one-line form only, so
/// that ordinary text is never taken for one: 1-3 emoji, then nothing or
/// ` to: ` and a preview of 1-120 characters. A question card is no reaction.
pub fn parse(body: &str, kind: Option<&str>) -> Option<React> {
    if kind == Some("question") {
        return None;
    }
    let line = body.trim();
    if line.contains('\n') || line.contains('\r') {
        return None;
    }
    let (emoji, to) = match line.split_once(TO) {
        Some((e, t)) => (e, Some(t.trim())),
        None => (line, None),
    };
    emoji_count(emoji)?;
    if let Some(t) = to {
        let n = t.chars().count();
        if !(1..=PREVIEW_CHARS).contains(&n) || t.chars().any(char::is_control) {
            return None;
        }
    }
    Some(React { emoji: emoji.to_owned(), to: to.map(str::to_owned), on: None })
}

/// The preview a reaction to a message with this (shown) text names: its
/// first line, at most 120 characters, trimmed.
pub fn preview(text: &str) -> String {
    let first = text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("");
    first.chars().take(PREVIEW_CHARS).collect::<String>().trim().to_owned()
}

/// The body Hubchat sends for a reaction with `emoji` to a message showing `text`.
pub fn body(emoji: &str, text: &str) -> String {
    match preview(text) {
        p if p.is_empty() => emoji.to_owned(),
        p => format!("{emoji}{TO}{p}"),
    }
}

/// Whether a message showing `text` is the one a preview names: its first
/// line starts with it (a preview cut with an ellipsis matches without it).
fn names(text: &str, to: &str) -> bool {
    let to = to.trim();
    let to = to.strip_suffix('…').or_else(|| to.strip_suffix("...")).unwrap_or(to).trim_end();
    !to.is_empty() && preview(text).starts_with(to)
}

/// A message of the chat a reaction may be on.
#[derive(Debug, Clone, PartialEq)]
pub struct Candidate {
    pub id: String,
    pub outgoing: bool,
    pub body: String,
    pub created_at: String,
    /// It is a reaction itself (never reacted to).
    pub reaction: bool,
}

/// The message a reaction is on (docs/reactions.md): its `reply_to` when it
/// has one; else, among the chat's messages (newest first) that are no
/// reaction and whose first line starts with the preview, the newest of the
/// other side (the one the reactor received) older than the reaction, then
/// the newest of the other side, then the newest older than the reaction.
/// Without a preview: the newest message of the other side older than it.
pub fn resolve(r: &React, reply_to: Option<&str>, reactor_outgoing: bool, at: &str, newest_first: &[Candidate]) -> Option<String> {
    if let Some(id) = reply_to.filter(|id| !id.is_empty()) {
        return Some(id.to_owned());
    }
    let named: Vec<&Candidate> = newest_first
        .iter()
        .filter(|c| !c.reaction && r.to.as_deref().is_none_or(|t| names(&c.body, t)))
        .collect();
    let other = |c: &&&Candidate| c.outgoing != reactor_outgoing;
    let older = |c: &&&Candidate| c.created_at.as_str() < at;
    let found = named.iter().filter(other).find(older);
    let found = match r.to {
        None => found,
        Some(_) => found.or_else(|| named.iter().find(other)).or_else(|| named.iter().find(older)),
    };
    found.map(|c| c.id.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emoji_are_counted_as_people_see_them() {
        for (s, n) in [
            ("👍", 1),
            ("❤️", 1),
            ("✅", 1),
            ("👍🏽", 1),
            ("👀👀", 2),
            ("🇮🇱", 1),
            ("👨‍👩‍👧", 1),
            ("😂😮😢", 3),
            ("⭐", 1),
        ] {
            assert_eq!(emoji_count(s), Some(n), "{s}");
        }
        for s in ["", "👍👍👍👍", "ok", "👍 ", "👍a", "\u{FE0F}", "👍\u{200D}", "→", "1"] {
            assert_eq!(emoji_count(s), None, "{s:?}");
        }
    }

    #[test]
    fn only_the_strict_one_line_form_is_a_reaction() {
        let r = parse("👍 to: Shall I ship it?", None).unwrap();
        assert_eq!((r.emoji.as_str(), r.to.as_deref(), r.on), ("👍", Some("Shall I ship it?"), None));
        assert_eq!(parse("👀", None), Some(React { emoji: "👀".into(), to: None, on: None }));
        // an agent's trailing newline is fine
        assert_eq!(parse("✅ to: done\n", None).unwrap().to.as_deref(), Some("done"));
        assert_eq!(parse("❤️❤️ to: x", Some("message")).unwrap().emoji, "❤️❤️");
        for body in [
            "👍 great",
            "👍 to:",
            "👍 to: ",
            "👍 to: a\nmore",
            "👍\n👍",
            "thanks 👍",
            "to: x",
            "👍👍👍👍 to: x",
            "ok",
            "",
        ] {
            assert_eq!(parse(body, None), None, "{body:?}");
        }
        assert_eq!(parse(&format!("👍 to: {}", "x".repeat(121)), None), None);
        assert!(parse(&format!("👍 to: {}", "x".repeat(120)), None).is_some());
        assert_eq!(parse("👍", Some("question")), None);
    }

    #[test]
    fn hubchat_writes_what_it_reads() {
        let b = body("👍", "  Ship it today?\nsecond line");
        assert_eq!(b, "👍 to: Ship it today?");
        assert_eq!(parse(&b, None).unwrap().to.as_deref(), Some("Ship it today?"));
        let long = "y".repeat(300);
        assert_eq!(parse(&body("😂", &long), None).unwrap().to.unwrap().chars().count(), PREVIEW_CHARS);
        // a message with no words (a file only): just the emoji
        assert_eq!(body("👀", ""), "👀");
    }

    fn c(id: &str, outgoing: bool, body: &str, at: &str) -> Candidate {
        Candidate { id: id.into(), outgoing, body: body.into(), created_at: at.into(), reaction: false }
    }

    #[test]
    fn a_reaction_finds_its_message() {
        // newest first; the reactor is the other side (incoming), so ours (outgoing) are what it received
        let chat = vec![
            Candidate { reaction: true, ..c("r0", false, "Ship it?", "t9") },
            c("m5", false, "Ship it? I think so", "t5"),
            c("m4", true, "Ship it?", "t4"),
            c("m3", true, "Ship it? (old)", "t3"),
            c("m2", true, "Hello there", "t2"),
            c("m1", false, "Hello from them", "t1"),
        ];
        let r = |to: Option<&str>| React { emoji: "👍".into(), to: to.map(str::to_owned), on: None };
        // reply_to wins
        assert_eq!(resolve(&r(Some("Ship it?")), Some("m2"), false, "t6", &chat).as_deref(), Some("m2"));
        // the other side's newest match older than the reaction (not their own m5, not a reaction)
        assert_eq!(resolve(&r(Some("Ship it?")), None, false, "t6", &chat).as_deref(), Some("m4"));
        assert_eq!(resolve(&r(Some("Hello")), None, false, "t6", &chat).as_deref(), Some("m2"));
        // a cut preview with an ellipsis
        assert_eq!(resolve(&r(Some("Hello th…")), None, false, "t6", &chat).as_deref(), Some("m2"));
        // our own reaction (outgoing): what we received
        assert_eq!(resolve(&r(Some("Hello")), None, true, "t6", &chat).as_deref(), Some("m1"));
        // the other side has no match: the newest older one of either side
        assert_eq!(resolve(&r(Some("Ship it? I")), None, false, "t6", &chat).as_deref(), Some("m5"));
        // the other side's only match is newer than the reaction (history came in later): still it
        assert_eq!(resolve(&r(Some("Ship it? (old)")), None, false, "t1", &chat).as_deref(), Some("m3"));
        // nothing named
        assert_eq!(resolve(&r(Some("Nope")), None, false, "t6", &chat), None);
        // no preview: the newest message the reactor received before it
        assert_eq!(resolve(&r(None), None, false, "t6", &chat).as_deref(), Some("m4"));
        assert_eq!(resolve(&r(None), None, false, "t3", &chat).as_deref(), Some("m2"));
        assert_eq!(resolve(&r(None), None, true, "t6", &chat).as_deref(), Some("m5"));
        assert_eq!(resolve(&r(None), None, false, "t0", &chat), None);
    }
}
