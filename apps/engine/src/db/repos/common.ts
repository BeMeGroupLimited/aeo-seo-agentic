export const iso = (d: Date) => d.toISOString();
export const isoOrNull = (d: Date | null) => (d ? d.toISOString() : null);
export const microsToUsd = (micros: number) => Math.round(micros) / 1_000_000;
