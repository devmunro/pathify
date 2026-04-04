import type { LogDetails, LogLevel } from "@/types/app";

const isDevLoggingEnabled = __DEV__ && process.env.NODE_ENV !== "test";

function write(level: LogLevel, message: string, ...details: LogDetails) {
  if (!isDevLoggingEnabled) {
    return;
  }

  const prefix = `[Pathify:${level.toUpperCase()}] ${message}`;

  if (level === "debug") {
    console.log(prefix, ...details);
    return;
  }

  if (level === "info") {
    console.info(prefix, ...details);
    return;
  }

  if (level === "warn") {
    console.warn(prefix, ...details);
    return;
  }

  console.error(prefix, ...details);
}

export const logger = {
  debug(message: string, ...details: LogDetails) {
    write("debug", message, ...details);
  },
  info(message: string, ...details: LogDetails) {
    write("info", message, ...details);
  },
  warn(message: string, ...details: LogDetails) {
    write("warn", message, ...details);
  },
  error(message: string, ...details: LogDetails) {
    write("error", message, ...details);
  },
};
