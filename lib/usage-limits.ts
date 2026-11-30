export const voiceSessionLimits = { hourly: 24, globalHourly: 240 } as const;

export const workflowRunLimits = {
  hourly: 8,
  daily: 30,
  globalHourly: 60,
} as const;
