import { useState } from "react";
import { Dices } from "lucide-react";
import { Face } from "./Face";
import {
  ACCESSORIES,
  EYES,
  INKS,
  MOUTHS,
  SHAPES,
  partnerInk,
  randomFace,
  type FaceSpec,
  type FaceState,
} from "./core";

interface FaceDesignerProps {
  value: FaceSpec;
  onChange: (next: FaceSpec) => void;
  name?: string;
}

type PartKey = "shape" | "eyes" | "mouth" | "acc";

const PARTS: Array<{ key: PartKey; label: string; names: readonly string[] }> = [
  { key: "shape", label: "Body", names: SHAPES },
  { key: "eyes", label: "Eyes", names: EYES },
  { key: "mouth", label: "Mouth", names: MOUTHS },
  { key: "acc", label: "Extra", names: ACCESSORIES },
];

const PREVIEW_STATES: Array<{ id: FaceState; label: string }> = [
  { id: "idle", label: "Idle" },
  { id: "thinking", label: "Thinking" },
  { id: "working", label: "Working" },
  { id: "talking", label: "Talking" },
  { id: "happy", label: "Done" },
  { id: "failed", label: "Failed" },
];

/** Avatar picker: live preview, shuffle, and a picker per part. */
export function FaceDesigner({ value, onChange, name }: FaceDesignerProps) {
  const [part, setPart] = useState<PartKey>("shape");
  const [preview, setPreview] = useState<FaceState>("idle");
  const active = PARTS.find((p) => p.key === part) ?? PARTS[0];

  const reroll = () => {
    onChange(randomFace());
    setPreview("happy");
    window.setTimeout(() => setPreview("idle"), 700);
  };

  return (
    <div className="face-designer grid grid-cols-1 sm:grid-cols-[176px_1fr] gap-4">
      <div className="flex flex-col items-center gap-2.5">
        <div className="designer-stage">
          <Face spec={value} size={132} state={preview} />
        </div>
        <button type="button" onClick={reroll} className="designer-reroll" title="Random avatar">
          <Dices size={14} strokeWidth={1.9} />
          <span>Shuffle</span>
        </button>
        <div className="flex flex-wrap justify-center gap-1 max-w-[176px]">
          {PREVIEW_STATES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setPreview(s.id)}
              className={`designer-state ${preview === s.id ? "is-on" : ""}`}
              aria-pressed={preview === s.id}
            >
              {s.label}
            </button>
          ))}
        </div>
        {name && <span className="sr-only">Preview of {name}</span>}
      </div>

      <div className="min-w-0 flex flex-col gap-3">
        <div className="flex items-center gap-1 p-0.5 rounded-[9px] bg-elevated w-fit" role="tablist">
          {PARTS.map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={part === p.key}
              onClick={() => setPart(p.key)}
              className={`px-2.5 h-7 rounded-[7px] text-[12px] font-medium transition-colors ${
                part === p.key ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {active.names.map((label, i) => {
            const spec = { ...value, [part]: i };
            const selected = value[part] === i;
            return (
              <button
                key={label}
                type="button"
                onClick={() => onChange(spec)}
                aria-pressed={selected}
                title={label}
                className={`designer-option ${selected ? "is-on" : ""}`}
              >
                <Face spec={spec} size={44} look={false} />
                <span className="text-[10.5px] text-fg-muted leading-none">{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11.5px] font-medium text-fg-secondary">Ink</span>
          <div className="flex flex-wrap gap-1.5">
            {INKS.map((ink, i) => (
              <button
                key={ink.name}
                type="button"
                title={ink.name}
                aria-label={`Body ink ${ink.name}`}
                aria-pressed={value.ink === i}
                onClick={() => onChange({ ...value, ink: i, inkB: value.inkB === i ? partnerInk(i, 0.5) : value.inkB })}
                className={`ink-chip ${value.ink === i ? "is-on" : ""}`}
                style={{ background: ink.hex }}
              />
            ))}
          </div>
          <span className="text-[11.5px] font-medium text-fg-secondary mt-1">Shadow</span>
          <div className="flex flex-wrap gap-1.5">
            {INKS.map((ink, i) =>
              i === value.ink ? null : (
                <button
                  key={ink.name}
                  type="button"
                  title={ink.name}
                  aria-label={`Shadow ink ${ink.name}`}
                  aria-pressed={value.inkB === i}
                  onClick={() => onChange({ ...value, inkB: i })}
                  className={`ink-chip ink-chip-sm ${value.inkB === i ? "is-on" : ""}`}
                  style={{ background: ink.hex }}
                />
              ),
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
