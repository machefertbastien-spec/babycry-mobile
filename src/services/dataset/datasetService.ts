import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import {
  DATASET_DIR_NAME,
  DATASET_METADATA_JSONL_FILE,
  DATASET_README_FILE,
  DATASET_README_TEXT,
  DATASET_SAMPLES_DIR_NAME,
  EMPTY_DATASET_STATS,
} from '../../constants/dataset';
import { computeAudioQualityMetricsFromCaf } from '../audio/audioQuality';
import type {
  DatasetPaths,
  DatasetSampleMetadata,
  DatasetStats,
  GateLabel,
  SaveSampleInput,
} from '../../types/dataset';

function requireDocumentDirectory(): string {
  if (!FileSystem.documentDirectory) {
    throw new Error('FileSystem.documentDirectory is unavailable on this platform.');
  }

  return FileSystem.documentDirectory;
}

export function getDatasetPaths(): DatasetPaths {
  const documentDirectory = requireDocumentDirectory();
  const rootDirUri = `${documentDirectory}${DATASET_DIR_NAME}/`;
  const samplesDirUri = `${rootDirUri}${DATASET_SAMPLES_DIR_NAME}/`;
  const metadataJsonlUri = `${rootDirUri}${DATASET_METADATA_JSONL_FILE}`;
  const readmeUri = `${rootDirUri}${DATASET_README_FILE}`;

  return {
    rootDirUri,
    samplesDirUri,
    metadataJsonlUri,
    readmeUri,
  };
}

async function ensureDirectoryExists(dirUri: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(dirUri);
  if (info.exists) {
    return;
  }

  await FileSystem.makeDirectoryAsync(dirUri, { intermediates: true });
}

async function ensureTextFileExists(fileUri: string, contents: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(fileUri);
  if (info.exists) {
    return;
  }

  await FileSystem.writeAsStringAsync(fileUri, contents, {
    encoding: FileSystem.EncodingType.UTF8,
  });
}

export async function ensureDatasetStructure(): Promise<DatasetPaths> {
  const paths = getDatasetPaths();

  await ensureDirectoryExists(paths.rootDirUri);
  await ensureDirectoryExists(paths.samplesDirUri);
  await ensureTextFileExists(paths.metadataJsonlUri, '');
  await ensureTextFileExists(paths.readmeUri, DATASET_README_TEXT);

  return paths;
}

export async function appendJsonlLine<T extends object>(
  fileUri: string,
  record: T
): Promise<void> {
  const jsonlLine = `${JSON.stringify(record)}\n`;

  await FileSystem.writeAsStringAsync(fileUri, jsonlLine, {
    encoding: FileSystem.EncodingType.UTF8,
    append: true,
  });
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGateLabel(value: unknown): value is GateLabel {
  return value === 'cry' || value === 'not_cry';
}

export function isDatasetSampleMetadata(value: unknown): value is DatasetSampleMetadata {
  if (!isObjectRecord(value)) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    typeof value.file === 'string' &&
    typeof value.ts === 'string' &&
    isGateLabel(value.gate_label) &&
    typeof value.use_for_training_gate === 'boolean' &&
    typeof value.use_for_training_cause === 'boolean'
  );
}

export async function readMetadataJsonl(): Promise<DatasetSampleMetadata[]> {
  const { metadataJsonlUri } = await ensureDatasetStructure();
  const raw = await FileSystem.readAsStringAsync(metadataJsonlUri, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  if (!raw.trim()) {
    return [];
  }

  const lines = raw.split('\n');
  const parsed: DatasetSampleMetadata[] = [];

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }

    try {
      const value = JSON.parse(trimmed) as unknown;
      if (isDatasetSampleMetadata(value)) {
        parsed.push(value);
        return;
      }

      console.warn(
        `[dataset] metadata.jsonl line ${index + 1} ignored: invalid schema (minimal fields missing)`
      );
    } catch (error) {
      console.warn(
        `[dataset] metadata.jsonl line ${index + 1} ignored: JSON parse error`,
        error
      );
    }
  });

  return parsed;
}

export async function getDatasetStats(): Promise<DatasetStats> {
  const records = await readMetadataJsonl();

  if (records.length === 0) {
    return { ...EMPTY_DATASET_STATS };
  }

  let trainableCauseSamples = 0;
  for (const record of records) {
    if (record.use_for_training_cause) {
      trainableCauseSamples += 1;
    }
  }

  return {
    totalSamples: records.length,
    trainableCauseSamples,
  };
}

export async function purgeDataset(): Promise<DatasetPaths> {
  const paths = getDatasetPaths();
  await FileSystem.deleteAsync(paths.rootDirUri, { idempotent: true });
  return ensureDatasetStructure();
}

function normalizeSaveSampleInput(input: SaveSampleInput): SaveSampleInput {
  if (input.gate_label === 'not_cry') {
    return {
      ...input,
      cause_label: null,
      resolved: null,
      resolved_in: null,
      actions_count: null,
    };
  }

  return input;
}

function deriveTrainingFlags(
  fileLooksValid: boolean,
  metadata: Pick<
    DatasetSampleMetadata,
    | 'gate_label'
    | 'cause_label'
    | 'resolved'
    | 'actions_count'
    | 'quality_ok'
    | 'label_conf'
  >
) {
  const useForTrainingGate = fileLooksValid;
  const useForTrainingCause =
    useForTrainingGate &&
    metadata.gate_label === 'cry' &&
    metadata.cause_label != null &&
    metadata.actions_count === 1 &&
    metadata.resolved === true &&
    metadata.quality_ok === true &&
    metadata.label_conf === 'high';

  return {
    use_for_training_gate: useForTrainingGate,
    use_for_training_cause: useForTrainingCause,
  };
}

export async function saveSample(
  sourceUri: string,
  input: SaveSampleInput
): Promise<DatasetSampleMetadata> {
  const normalized = normalizeSaveSampleInput(input);
  const paths = await ensureDatasetStructure();

  const id = Crypto.randomUUID();
  const fileRelativePath = `samples/${id}.caf`;
  const destinationUri = `${paths.samplesDirUri}${id}.caf`;
  const ts = new Date().toISOString();

  await FileSystem.copyAsync({
    from: sourceUri,
    to: destinationUri,
  });

  try {
    const copiedInfo = await FileSystem.getInfoAsync(destinationUri);
    const fileLooksValid =
      copiedInfo.exists &&
      !copiedInfo.isDirectory &&
      typeof copiedInfo.size === 'number' &&
      copiedInfo.size > 0;

    if (!fileLooksValid) {
      throw new Error('Copied sample file is invalid or empty.');
    }

    const quality =
      normalized.qualityMetrics ?? (await computeAudioQualityMetricsFromCaf(destinationUri));

    const draftMetadata = {
      id,
      file: fileRelativePath,
      ts,
      age_months: normalized.age_months,
      gate_label: normalized.gate_label,
      cause_label: normalized.cause_label,
      resolved: normalized.resolved,
      resolved_in: normalized.resolved_in,
      actions_count: normalized.actions_count,
      quality_ok: quality.quality_ok,
      rms: quality.rms,
      silence_ratio: quality.silence_ratio,
      clipping_ratio: quality.clipping_ratio,
      label_conf: normalized.label_conf,
      notes: normalized.notes,
    } satisfies Omit<
      DatasetSampleMetadata,
      'use_for_training_gate' | 'use_for_training_cause'
    >;

    const flags = deriveTrainingFlags(fileLooksValid, {
      gate_label: draftMetadata.gate_label,
      cause_label: draftMetadata.cause_label,
      resolved: draftMetadata.resolved,
      actions_count: draftMetadata.actions_count,
      quality_ok: draftMetadata.quality_ok,
      label_conf: draftMetadata.label_conf,
    });

    const metadataRecord: DatasetSampleMetadata = {
      ...draftMetadata,
      ...flags,
    };

    await appendJsonlLine(paths.metadataJsonlUri, metadataRecord);
    return metadataRecord;
  } catch (error) {
    await FileSystem.deleteAsync(destinationUri, { idempotent: true }).catch(
      (cleanupError) => {
        console.warn(
          '[dataset] Failed to rollback copied sample after save error',
          cleanupError
        );
      }
    );
    throw error;
  }
}
