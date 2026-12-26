import type { UnitSystem } from "@/types/domain";

export const METERS_PER_KILOMETER = 1_000;
export const METERS_PER_MILE = 1_609.344;
export const METERS_PER_FOOT = 0.3048;
export const DEFAULT_PRESENTATION_LOCALE = "en-GB";

export type NumberPrecision = {
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
};

export type FormattedMeasurement = {
  value: string;
  unit: string;
  longUnit: string;
  text: string;
};

export type FormattedPace = {
  value: string;
  unit: "min/km" | "min/mi";
  text: string;
};

export type GuidanceReasonInput = {
  status: "unknown" | "on_route" | "checking" | "off_route" | "recovering";
  distanceToRouteMeters: number | null;
  horizontalAccuracyMeters: number | null;
  reason: string;
};

export type UnitFormatter = ReturnType<typeof createUnitFormatter>;

export function normalizeUnitSystem(value: unknown): UnitSystem {
  return value === "imperial" ? "imperial" : "metric";
}

export function resolvePresentationLocale(): string {
  try {
    const locale = Intl.NumberFormat().resolvedOptions().locale;
    return typeof locale === "string" && locale.trim().length > 0
      ? locale
      : DEFAULT_PRESENTATION_LOCALE;
  } catch {
    return DEFAULT_PRESENTATION_LOCALE;
  }
}

function normalizedLocale(locale: string): string {
  try {
    return Intl.NumberFormat.supportedLocalesOf([locale]).length > 0
      ? locale
      : DEFAULT_PRESENTATION_LOCALE;
  } catch {
    return DEFAULT_PRESENTATION_LOCALE;
  }
}

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function finiteNonNegative(value: number | null | undefined): number | null {
  const normalized = finite(value);
  return normalized !== null && normalized >= 0 ? normalized : null;
}

export function createUnitFormatter({
  unitSystem,
  locale,
}: {
  unitSystem: UnitSystem;
  locale: string;
}) {
  const resolvedUnitSystem = normalizeUnitSystem(unitSystem);
  const resolvedLocale = normalizedLocale(locale);

  const number = (value: number, precision: NumberPrecision = {}): string => (
    new Intl.NumberFormat(resolvedLocale, {
      useGrouping: true,
      minimumFractionDigits: precision.minimumFractionDigits,
      maximumFractionDigits: precision.maximumFractionDigits,
    }).format(value)
  );

  const integerSegment = (value: number, minimumIntegerDigits = 1): string => (
    new Intl.NumberFormat(resolvedLocale, {
      useGrouping: false,
      maximumFractionDigits: 0,
      minimumIntegerDigits,
    }).format(value)
  );

  const unavailableMeasurement = (
    unit: string,
    longUnit: string
  ): FormattedMeasurement => ({ value: "N/A", unit, longUnit, text: "N/A" });

  const distanceMeters = (
    meters: number | null | undefined,
    precision: NumberPrecision = { maximumFractionDigits: 2 }
  ): FormattedMeasurement => {
    const normalized = finiteNonNegative(meters);
    const imperial = resolvedUnitSystem === "imperial";
    const unit = imperial ? "mi" : "km";
    const longUnit = imperial ? "miles" : "kilometres";
    if (normalized === null) return unavailableMeasurement(unit, longUnit);
    const converted = normalized / (imperial ? METERS_PER_MILE : METERS_PER_KILOMETER);
    const value = number(converted, precision);
    return { value, unit, longUnit, text: `${value} ${unit}` };
  };

  const distanceKilometers = (
    kilometers: number | null | undefined,
    precision?: NumberPrecision
  ): FormattedMeasurement => {
    const normalized = finiteNonNegative(kilometers);
    return distanceMeters(
      normalized === null ? null : normalized * METERS_PER_KILOMETER,
      precision
    );
  };

  const distanceMiles = (
    miles: number | null | undefined,
    precision?: NumberPrecision
  ): FormattedMeasurement => {
    const normalized = finiteNonNegative(miles);
    return distanceMeters(
      normalized === null ? null : normalized * METERS_PER_MILE,
      precision
    );
  };

  const shortDistanceMeters = (
    meters: number | null | undefined,
    precision: NumberPrecision = { maximumFractionDigits: 0 }
  ): FormattedMeasurement => {
    const normalized = finiteNonNegative(meters);
    const imperial = resolvedUnitSystem === "imperial";
    const unit = imperial ? "ft" : "m";
    const longUnit = imperial ? "feet" : "metres";
    if (normalized === null) return unavailableMeasurement(unit, longUnit);
    const converted = imperial ? normalized / METERS_PER_FOOT : normalized;
    const value = number(converted, precision);
    return { value, unit, longUnit, text: `${value} ${unit}` };
  };

  const elevationMeters = (
    meters: number | null | undefined,
    precision: NumberPrecision = { maximumFractionDigits: 0 }
  ): FormattedMeasurement => {
    const normalized = finite(meters);
    const imperial = resolvedUnitSystem === "imperial";
    const unit = imperial ? "ft" : "m";
    const longUnit = imperial ? "feet" : "metres";
    if (normalized === null) return unavailableMeasurement(unit, longUnit);
    const converted = imperial ? normalized / METERS_PER_FOOT : normalized;
    const value = number(converted, precision);
    return { value, unit, longUnit, text: `${value} ${unit}` };
  };

  const durationSeconds = (seconds: number | null | undefined): string => {
    const normalized = finiteNonNegative(seconds);
    if (normalized === null) return "N/A";
    const totalMinutes = Math.round(normalized / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours <= 0) return `${number(minutes, { maximumFractionDigits: 0 })} min`;
    if (minutes === 0) return `${number(hours, { maximumFractionDigits: 0 })} hr`;
    return `${number(hours, { maximumFractionDigits: 0 })} hr ${number(minutes, { maximumFractionDigits: 0 })} min`;
  };

  const durationMinutes = (minutes: number | null | undefined): string => {
    const normalized = finiteNonNegative(minutes);
    return durationSeconds(normalized === null ? null : normalized * 60);
  };

  const elapsedTime = (seconds: number | null | undefined): string => {
    const normalized = finiteNonNegative(seconds);
    if (normalized === null) return "N/A";
    const totalSeconds = Math.floor(normalized);
    const hours = Math.floor(totalSeconds / 3_600);
    const minutes = Math.floor((totalSeconds % 3_600) / 60);
    const remainingSeconds = totalSeconds % 60;
    return hours > 0
      ? `${integerSegment(hours)}:${integerSegment(minutes, 2)}:${integerSegment(remainingSeconds, 2)}`
      : `${integerSegment(minutes)}:${integerSegment(remainingSeconds, 2)}`;
  };

  const pace = (
    meters: number | null | undefined,
    seconds: number | null | undefined
  ): FormattedPace => {
    const normalizedMeters = finiteNonNegative(meters);
    const normalizedSeconds = finiteNonNegative(seconds);
    const unit = resolvedUnitSystem === "imperial" ? "min/mi" : "min/km";
    if (
      normalizedMeters === null
      || normalizedSeconds === null
      || normalizedMeters <= 0
      || normalizedSeconds <= 0
    ) {
      return { value: "N/A", unit, text: "N/A" };
    }
    const unitDistance = resolvedUnitSystem === "imperial"
      ? METERS_PER_MILE
      : METERS_PER_KILOMETER;
    const roundedPaceSeconds = Math.round(normalizedSeconds / (normalizedMeters / unitDistance));
    if (!Number.isFinite(roundedPaceSeconds) || roundedPaceSeconds < 0) {
      return { value: "N/A", unit, text: "N/A" };
    }
    const minutes = Math.floor(roundedPaceSeconds / 60);
    const remainingSeconds = roundedPaceSeconds % 60;
    const value = `${integerSegment(minutes)}:${integerSegment(remainingSeconds, 2)}`;
    return { value, unit, text: `${value} ${unit}` };
  };

  const date = (value: string | null | undefined, includeTime = true): string => {
    if (!value) return "Date unavailable";
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime())) return "Date unavailable";
    return new Intl.DateTimeFormat(resolvedLocale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    }).format(parsed);
  };

  const guidanceReason = (state: GuidanceReasonInput): string => {
    if (
      state.status === "off_route"
      && finiteNonNegative(state.distanceToRouteMeters) !== null
    ) {
      return `About ${shortDistanceMeters(state.distanceToRouteMeters).text} from the expected trail corridor. No reroute has been calculated.`;
    }
    if (
      state.status === "unknown"
      && state.reason.includes("GPS accuracy")
      && finiteNonNegative(state.horizontalAccuracyMeters) !== null
    ) {
      return `Trail position is unknown because GPS accuracy is about ${shortDistanceMeters(state.horizontalAccuracyMeters).text}.`;
    }
    return state.reason;
  };

  return {
    unitSystem: resolvedUnitSystem,
    locale: resolvedLocale,
    number,
    distanceMeters,
    distanceKilometers,
    distanceMiles,
    shortDistanceMeters,
    elevationMeters,
    durationSeconds,
    durationMinutes,
    elapsedTime,
    pace,
    date,
    guidanceReason,
  };
}
