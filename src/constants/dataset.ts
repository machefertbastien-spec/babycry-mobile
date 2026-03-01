export const DATASET_DIR_NAME = 'cry_dataset';
export const DATASET_SAMPLES_DIR_NAME = 'samples';
export const DATASET_METADATA_JSONL_FILE = 'metadata.jsonl';
export const DATASET_README_FILE = 'README.txt';

export const DATASET_README_TEXT = [
  'BabyCry dataset (local export format)',
  '',
  'Structure:',
  'cry_dataset/',
  '  samples/<uuid>.caf',
  '  metadata.jsonl',
  '  README.txt',
  '',
  'One audio file per metadata.jsonl line.',
  'JSONL rows are appended locally and exported later as zip.',
].join('\n');

export const EMPTY_DATASET_STATS = {
  totalSamples: 0,
  trainableCauseSamples: 0,
} as const;

