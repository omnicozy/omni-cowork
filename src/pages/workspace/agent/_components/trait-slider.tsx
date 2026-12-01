import { Label } from "@/components/ui/label.tsx";
import { Slider } from "@/components/ui/slider.tsx";

type TraitSliderProps = {
  id: string;
  label: string;
  low: string;
  high: string;
  value: number;
  onChange: (value: number) => void;
};

/** A 0-100 slider with named ends, so the scale is readable without numbers. */
export default function TraitSlider({ id, label, low, high, value, onChange }: TraitSliderProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between">
        <Label htmlFor={id}>{label}</Label>
        <span className="font-mono text-sm tabular-nums">{value}</span>
      </div>
      <Slider
        id={id}
        aria-label={label}
        min={0}
        max={100}
        step={5}
        value={[value]}
        onValueChange={([next]) => next !== undefined && onChange(next)}
      />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  );
}
