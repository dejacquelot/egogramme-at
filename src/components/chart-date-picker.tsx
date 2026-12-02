import { useState } from "react";
import { addDays, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { TZDate } from "react-day-picker";
import { CalendarDays } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const zone = "Europe/Paris";
const parisDate = (time: number) => new TZDate(time, zone);

export function ChartDatePicker({
  multiple,
  since,
  until,
  from,
  to,
  onSelect,
}: {
  multiple?: boolean;
  since: number;
  until: number;
  from: number;
  to: number;
  onSelect: (from: number, to: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState<Date>();
  const start = startOfDay(parisDate(from));
  const end = startOfDay(parisDate(to - 1));
  const min = startOfDay(parisDate(since));
  const max = startOfDay(parisDate(until - 1));
  const label = multiple ? "Plage de dates" : "Choisir une journée";
  const pick = (date: Date) => {
    const day = startOfDay(parisDate(+date));
    if (multiple && !first) {
      setFirst(day);
      return;
    }
    const a = first && first < day ? first : day;
    const b = first && first > day ? first : day;
    onSelect(Math.max(since, +a), Math.min(until, +addDays(b, 1)));
    setOpen(false);
  };
  const shared = {
    locale: fr,
    timeZone: zone,
    autoFocus: true,
    startMonth: min,
    endMonth: max,
    defaultMonth: end,
    disabled: [{ before: min }, { after: max }],
  };
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setFirst(undefined);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={
            multiple
              ? "rounded border px-3 py-2"
              : "inline-flex items-center gap-2 rounded bg-primary px-3 py-2 text-primary-foreground"
          }
        >
          {!multiple && <CalendarDays size={16} aria-hidden="true" />}
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label} className="w-auto p-1">
        {multiple ? (
          <>
            <p role="status" className="px-3 pt-2 text-sm">
              {first ? "Choisissez le dernier jour." : "Choisissez le premier jour."}
            </p>
            <Calendar
              {...shared}
              mode="range"
              selected={first ? { from: first, to: undefined } : { from: start, to: end }}
              onSelect={(_, d) => pick(d)}
            />
          </>
        ) : (
          <Calendar
            {...shared}
            mode="single"
            required
            selected={+start === +end ? start : undefined}
            onSelect={pick}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}
