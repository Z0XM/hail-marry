import { Fragment } from "react";

const URL_RE = /(https?:\/\/[^\s)]+)/g;

function Linkify({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_RE).map((part, i) =>
        URL_RE.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
            {part.replace(/^https?:\/\//, "").slice(0, 40)}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/** Tiny markdown subset: bullets, [ ] / [x] checkboxes, **bold**, links. */
export function NoteBody({ body, className }: { body: string; className?: string }) {
  return (
    <div className={className}>
      {body.split("\n").map((line, i) => {
        const box = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
        if (box)
          return (
            <div key={i} className="flex items-start gap-2">
              <span className={box[1] === " " ? "text-muted-foreground" : "text-success"}>{box[1] === " " ? "☐" : "☑"}</span>
              <span className={box[1] === " " ? "" : "text-muted-foreground line-through"}>
                <Inline text={box[2]} />
              </span>
            </div>
          );
        const bullet = line.match(/^\s*[-*]\s+(.*)$/);
        if (bullet)
          return (
            <div key={i} className="flex gap-2">
              <span className="text-primary">›</span>
              <span>
                <Inline text={bullet[1]} />
              </span>
            </div>
          );
        return line.trim() ? (
          <p key={i}>
            <Inline text={line} />
          </p>
        ) : (
          <div key={i} className="h-2" />
        );
      })}
    </div>
  );
}

function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
        p.startsWith("**") && p.endsWith("**") ? (
          <strong key={i} className="font-semibold text-foreground">
            {p.slice(2, -2)}
          </strong>
        ) : (
          <Linkify key={i} text={p} />
        ),
      )}
    </>
  );
}
