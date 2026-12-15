const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60_000;
const DIGITS = 2;

export interface TimeUnit {
  name: "seconds" | "minutes";
  suffix: "s" | "min";
  millis: number;
}

const SECONDS: TimeUnit = { name: "seconds", suffix: "s", millis: MS_PER_SECOND };
const MINUTES: TimeUnit = { name: "minutes", suffix: "min", millis: MS_PER_MINUTE };

/** Seconds while the longest time is under a minute, minutes from there on. */
export const timeUnitOf = (longestMillis: number): TimeUnit => (longestMillis < MS_PER_MINUTE ? SECONDS : MINUTES);

export const formatTime = (value: number, unit: TimeUnit): string => `${Number(value.toPrecision(DIGITS))} ${unit.suffix}`;
