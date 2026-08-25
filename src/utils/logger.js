function serializeError(error) {
  return {
    name: error?.name,
    message: error?.message,
    stack: process.env.NODE_ENV === 'production' ? undefined : error?.stack,
  };
}

function write(level, message, meta = {}) {
  const safeMeta = { ...meta };
  if (safeMeta.error instanceof Error) safeMeta.error = serializeError(safeMeta.error);
  const line = JSON.stringify({ timestamp: new Date().toISOString(), level, message, ...safeMeta });
  (level === 'error' ? console.error : console.log)(line);
}

export const logger = {
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),
};

