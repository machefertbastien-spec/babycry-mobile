export const GATE_LABELS = ['cry', 'not_cry'] as const;
export type GateLabel = (typeof GATE_LABELS)[number];

export const CAUSE_LABELS = [
  'faim',
  'sommeil',
  'inconfort',
  'contact',
  'surstimulation',
  'gaz',
] as const;
export type CauseLabel = (typeof CAUSE_LABELS)[number];

export const LABEL_CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export type LabelConfidence = (typeof LABEL_CONFIDENCE_LEVELS)[number];

export const RESOLVED_IN_BUCKETS = ['<1', '1-5', '5-10', '>10'] as const;
export type ResolvedInBucket = (typeof RESOLVED_IN_BUCKETS)[number];

export type DatasetSampleMetadata = {
  id: string;
  file: string;
  ts: string;
  age_months: number | null;
  gate_label: GateLabel;
  cause_label: CauseLabel | null;
  resolved: boolean | null;
  resolved_in: ResolvedInBucket | null;
  actions_count: number | null;
  quality_ok: boolean;
  rms: number;
  silence_ratio: number;
  clipping_ratio: number;
  label_conf: LabelConfidence;
  use_for_training_gate: boolean;
  use_for_training_cause: boolean;
  notes: string;
};

export type AudioQualityMetrics = {
  quality_ok: boolean;
  rms: number;
  silence_ratio: number;
  clipping_ratio: number;
};

export type SaveSampleInput = {
  age_months: number | null;
  gate_label: GateLabel;
  cause_label: CauseLabel | null;
  resolved: boolean | null;
  resolved_in: ResolvedInBucket | null;
  actions_count: number | null;
  label_conf: LabelConfidence;
  notes: string;
  qualityMetrics?: AudioQualityMetrics;
};

export type DatasetStats = {
  totalSamples: number;
  trainableCauseSamples: number;
};

export type DatasetPaths = {
  rootDirUri: string;
  samplesDirUri: string;
  metadataJsonlUri: string;
  readmeUri: string;
};
