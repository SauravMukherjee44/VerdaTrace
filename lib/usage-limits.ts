export const publicAnalysisHourlyLimit = 10;

export const voiceSessionLimits = { hourly: 24, globalHourly: 240 } as const;

export const workflowRunLimits = {
  hourly: 10,
  daily: 30,
  globalHourly: 60,
} as const;
