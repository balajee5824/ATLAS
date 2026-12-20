export interface MatchAttributes {
  nameMatch: boolean;
  phoneMatch: boolean;
  govIdMatch: boolean;
  dobMatch: boolean;
}

export function calculateMatchScore(attrs: MatchAttributes): number {
  let score = 0;
  if (attrs.govIdMatch) score += 45;
  if (attrs.nameMatch) score += 25;
  if (attrs.phoneMatch) score += 20;
  if (attrs.dobMatch) score += 10;
  return Math.min(100, Math.max(0, score));
}

export function formatLatency(ms: number): string {
  if (ms < 0) return '<1ms';
  return `${Math.round(ms)}ms`;
}

export function getRiskClassification(score: number): 'LOW' | 'MEDIUM' | 'HIGH' {
  if (score >= 90) return 'LOW';
  if (score >= 60) return 'MEDIUM';
  return 'HIGH';
}

export function generateAuditRecord(entityId: string, action: string) {
  return {
    entityId: entityId.trim().toLowerCase(),
    action: action.trim().toUpperCase(),
    valid: entityId.trim().length > 0 && action.trim().length > 0,
  };
}
