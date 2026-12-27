/** @typedef {{ key: string, label: string, pct: number, resetsAt: number | null }} QuotaWindow */

/** @typedef {{ windows: QuotaWindow[], status: string, at: number, asOf?: number }} Quota */

/** @typedef {{ id: string, name: string, mascot: string, tracked: boolean, quota: Quota | null }} ToolUsage */

export {};
