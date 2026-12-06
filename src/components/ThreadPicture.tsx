// A thread's own picture (fork, docs/thread-pictures.md): its uploaded one, else the procedural picture of its
// style card. In the chat list it takes the place of the thread mark; in a conversation's header it sits before
// the thread's name. Its tooltip is the card's personality line.
import { useThreadPic } from "../lib/threadpicui";

export function ThreadPicture({ chat, className }: { chat: string; className: string }) {
  const p = useThreadPic(chat);
  return <span className={className + " tpic"} title={p.custom && !p.card ? undefined : p.card.personality}><img src={p.src} alt="" draggable={false} /></span>;
}
