# Sketches (fork)

Draw a picture in a chat and send it, or draw on a picture someone sent.

## For you
- **Draw** (pencil button next to the paperclip) opens a white page. Tools: pen, line, arrow, box, **Text** (type the text in the box above the page, then tap where it goes) and **Pin** (type a note, tap the spot: a numbered marker). Six colours, three widths, Undo (Ctrl+Z).
- **Attach to message** puts the drawing in the message box like any file, so you can add a note and send. The pins' notes are added to your message as `1: make this bigger`.
- On any picture in a chat, open it and choose **Draw on it**: your lines go over it, and the message you send is a reply to that picture.
- On a sketch made in Hubchat or by an agent, **Edit sketch** opens it again with every shape movable by undo and redraw (sketches drawn over a photo can't be reopened, only drawn on again).

## For agents
A sketch is one png. Its text chunk `hubchat-sketch` holds the page and every shape, so you read exact positions instead of guessing from pixels:

    ~/.local/bin/hub-sketch read picture.png        # the JSON: {"v":1,"w":1200,"h":800,"over":false,"strokes":[...]}

Shapes are `pen`, `line`, `arrow`, `box` (corners), `text`, `pin` (number `n`, note in `text`); `pts` are page pixels, (0,0) top-left; `over: true` means it was drawn on a photo whose pixels are not in the JSON (look at the picture itself too).

To draw for the user, write a spec and send it:

    ~/.local/bin/hub-sketch send <your hub name> itamar.409681 spec.json -m "what this shows"

The spec is `{"w":1200,"h":800,"strokes":[...]}` with the same strokes (see `hub-sketch` with no arguments). They can then tap **Edit sketch**, change it and send it back. Text is drawn in capitals with a small built-in font.
