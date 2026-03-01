import {
  AudioQuality,
  IOSOutputFormat,
  type RecordingOptions,
} from 'expo-audio';

export const PCM_SAMPLE_RATE_HZ = 16_000;
export const PCM_CHANNELS = 1;
export const PCM_BIT_DEPTH = 16;
export const PCM_MAX_DURATION_MS = 10_000;
export const QUALITY_WINDOW_SAMPLES = 15_600;
export const QUALITY_HOP_SAMPLES = 15_600;

export const QUALITY_THRESHOLDS = {
  minRms: 0.01,
  maxSilenceRatio: 0.6,
  maxClippingRatio: 0.02,
  minValidWindows: 3,
} as const;

const PCM_BITRATE_BPS = PCM_SAMPLE_RATE_HZ * PCM_CHANNELS * PCM_BIT_DEPTH;

export const PCM_RECORDING_OPTIONS: RecordingOptions = {
  extension: '.caf',
  sampleRate: PCM_SAMPLE_RATE_HZ,
  numberOfChannels: PCM_CHANNELS,
  bitRate: PCM_BITRATE_BPS,
  isMeteringEnabled: true,
  android: {
    extension: '.caf',
    sampleRate: PCM_SAMPLE_RATE_HZ,
    outputFormat: 'default',
    audioEncoder: 'default',
  },
  ios: {
    extension: '.caf',
    sampleRate: PCM_SAMPLE_RATE_HZ,
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.MAX,
    linearPCMBitDepth: PCM_BIT_DEPTH,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: PCM_BITRATE_BPS,
  },
};
