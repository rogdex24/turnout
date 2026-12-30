import { MARK, MARK_BOX } from "../../../utils/markShape.js";

/** The mark alone, in the color of the text around it. */
export function Mark({ className, size }: { className: string; size?: number }) {
  return (
    <svg className={className} width={size} height={size} viewBox={MARK_BOX} fill="currentColor" aria-hidden="true" focusable="false">
      {MARK.heads.map((x) => (
        <circle key={x} cx={x} cy={MARK.head.y} r={MARK.head.r} />
      ))}
      <rect x={MARK.body.x} y={MARK.body.y} width={MARK.body.width} height={MARK.body.height} rx={MARK.body.r} />
    </svg>
  );
}

/** The header lockup: the mark and the site's name, both in ink (DESIGN.md, Brand lockup). */
export function Brand({ name }: { name: string }) {
  return (
    <span className="brand" role="img" aria-label={name}>
      <Mark className="brand-mark" size={24} />
      <span className="brand-word" aria-hidden="true">
        {name}
      </span>
    </span>
  );
}
