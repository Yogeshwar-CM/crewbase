import { createElement, memo, useEffect, useId, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { blinkDelay, faceVars, renderFace, type FaceNode, type FaceSpec, type FaceState } from "./core";
import { trackLook } from "./look";

function toReactProp(key: string): string {
  if (key === "class") return "className";
  if (key.startsWith("data-") || key.startsWith("aria-")) return key;
  return key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

function toReact(node: FaceNode, key?: number): ReactNode {
  const [tag, attrs, ...children] = node;
  const props: Record<string, unknown> = { key };
  for (const [k, v] of Object.entries(attrs)) props[toReactProp(k)] = v;
  return createElement(tag, props, ...children.map((child, i) => toReact(child, i)));
}

export interface FaceProps {
  spec: FaceSpec;
  size?: number;
  state?: FaceState;
  unread?: boolean;
  /** Follow the pointer with the eyes. Defaults on for faces 32px and up. */
  look?: boolean;
  className?: string;
  title?: string;
  style?: CSSProperties;
}

export const Face = memo(function Face({
  spec,
  size = 16,
  state = "idle",
  unread = false,
  look,
  className = "",
  title,
  style,
}: FaceProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ref = useRef<HTMLSpanElement>(null);
  const follow = look ?? size >= 32;
  const tree = useMemo(
    () => toReact(renderFace(spec, { size, uid })),
    [spec.shape, spec.ink, spec.inkB, spec.eyes, spec.mouth, spec.acc, size, uid],
  );

  useEffect(() => {
    if (!follow || !ref.current) return;
    return trackLook(ref.current);
  }, [follow]);

  const hostStyle = {
    width: size,
    height: size,
    "--blink-delay": blinkDelay(spec),
    ...faceVars(spec),
    ...style,
  } as CSSProperties;

  return (
    <span
      ref={ref}
      className={`face-host ${className}`}
      style={hostStyle}
      data-state={state}
      data-unread={unread ? "true" : undefined}
      title={title}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {tree}
    </span>
  );
});
