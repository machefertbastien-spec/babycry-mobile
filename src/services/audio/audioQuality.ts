import * as FileSystem from 'expo-file-system/legacy';
import { toByteArray } from 'base64-js';
import {
  PCM_CHANNELS,
  PCM_SAMPLE_RATE_HZ,
  QUALITY_HOP_SAMPLES,
  QUALITY_THRESHOLDS,
  QUALITY_WINDOW_SAMPLES,
} from '../../constants/audio';
import type { AudioQualityMetrics } from '../../types/dataset';

type CafChunk = {
  type: string;
  dataOffset: number;
  size: number; // payload size in bytes, -1 if unknown (streaming data chunk)
};

type CafDesc = {
  sampleRate: number;
  formatId: string;
  formatFlags: number;
  bytesPerPacket: number;
  framesPerPacket: number;
  channelsPerFrame: number;
  bitsPerChannel: number;
};

type ComputedAudioQualityMetrics = AudioQualityMetrics & {
  valid_windows_count: number;
  total_windows_count: number;
  sample_count: number;
};

const CAF_HEADER_SIZE = 8;
const CAF_CHUNK_HEADER_SIZE = 12;
const CAF_DESC_CHUNK_PAYLOAD_SIZE = 32;

// CAF linear PCM format flags from Apple's CAF specification.
const CAF_LPCM_FLAG_IS_FLOAT = 1 << 0;
const CAF_LPCM_FLAG_IS_LITTLE_ENDIAN = 1 << 1;

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

function readUint64BE(view: DataView, offset: number): number {
  const high = view.getUint32(offset, false);
  const low = view.getUint32(offset + 4, false);

  // CAF uses SInt64 for chunk size. We only need positive sizes and -1 sentinel.
  if (high === 0xffffffff && low === 0xffffffff) {
    return -1;
  }

  return high * 2 ** 32 + low;
}

function parseCafChunks(view: DataView): CafChunk[] {
  const fileType = readAscii(view, 0, 4);
  if (fileType !== 'caff') {
    throw new Error(`Unsupported audio container: expected 'caff', got '${fileType}'.`);
  }

  const chunks: CafChunk[] = [];
  let offset = CAF_HEADER_SIZE;

  while (offset + CAF_CHUNK_HEADER_SIZE <= view.byteLength) {
    const type = readAscii(view, offset, 4);
    const size = readUint64BE(view, offset + 4);
    const dataOffset = offset + CAF_CHUNK_HEADER_SIZE;

    chunks.push({ type, size, dataOffset });

    if (size === -1) {
      // Unknown size is expected only for a trailing data chunk in streaming scenarios.
      break;
    }

    offset = dataOffset + size;
  }

  return chunks;
}

function parseDescChunk(view: DataView, chunk: CafChunk): CafDesc {
  if (chunk.size !== -1 && chunk.size < CAF_DESC_CHUNK_PAYLOAD_SIZE) {
    throw new Error(`CAF desc chunk too small (${chunk.size} bytes).`);
  }

  const offset = chunk.dataOffset;
  return {
    sampleRate: view.getFloat64(offset, false),
    formatId: readAscii(view, offset + 8, 4),
    formatFlags: view.getUint32(offset + 12, false),
    bytesPerPacket: view.getUint32(offset + 16, false),
    framesPerPacket: view.getUint32(offset + 20, false),
    channelsPerFrame: view.getUint32(offset + 24, false),
    bitsPerChannel: view.getUint32(offset + 28, false),
  };
}

function extractCafPcmSamples(bytes: Uint8Array): Float32Array {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const view = new DataView(buffer);
  const chunks = parseCafChunks(view);

  const descChunk = chunks.find((chunk) => chunk.type === 'desc');
  const dataChunk = chunks.find((chunk) => chunk.type === 'data');

  if (!descChunk) {
    throw new Error('CAF desc chunk not found.');
  }
  if (!dataChunk) {
    throw new Error('CAF data chunk not found.');
  }

  const desc = parseDescChunk(view, descChunk);

  if (desc.formatId !== 'lpcm') {
    throw new Error(`Unsupported CAF formatId '${desc.formatId}'. Expected 'lpcm'.`);
  }

  if (!Number.isFinite(desc.sampleRate) || desc.sampleRate <= 0) {
    throw new Error('Invalid CAF sample rate in desc chunk.');
  }

  if (Math.round(desc.sampleRate) !== PCM_SAMPLE_RATE_HZ) {
    console.warn(
      `[audio-quality] Unexpected sample rate ${desc.sampleRate} Hz (expected ${PCM_SAMPLE_RATE_HZ} Hz).`
    );
  }

  if (desc.channelsPerFrame !== PCM_CHANNELS) {
    throw new Error(
      `Unsupported channel count ${desc.channelsPerFrame}. Expected mono (${PCM_CHANNELS}).`
    );
  }

  const dataPayloadOffset = dataChunk.dataOffset;
  const editCountSize = 4;
  const audioStart = dataPayloadOffset + editCountSize;

  let audioByteLength: number;
  if (dataChunk.size === -1) {
    audioByteLength = view.byteLength - audioStart;
  } else {
    audioByteLength = Math.max(0, dataChunk.size - editCountSize);
  }

  if (audioByteLength <= 0) {
    throw new Error('CAF data chunk contains no audio bytes.');
  }

  const isFloat = (desc.formatFlags & CAF_LPCM_FLAG_IS_FLOAT) !== 0;
  const isLittleEndian = (desc.formatFlags & CAF_LPCM_FLAG_IS_LITTLE_ENDIAN) !== 0;

  if (desc.bytesPerPacket <= 0 || desc.framesPerPacket <= 0) {
    throw new Error(
      `Unsupported CAF packet layout for PCM (bytesPerPacket=${desc.bytesPerPacket}, framesPerPacket=${desc.framesPerPacket}).`
    );
  }

  const bytesPerFrame = desc.bytesPerPacket / desc.framesPerPacket;
  if (!Number.isFinite(bytesPerFrame) || bytesPerFrame <= 0) {
    throw new Error('Invalid derived CAF bytesPerFrame.');
  }

  const frameCount = Math.floor(audioByteLength / bytesPerFrame);
  if (frameCount <= 0) {
    throw new Error('CAF audio frame count is zero after parsing.');
  }

  const samples = new Float32Array(frameCount);

  if (isFloat && desc.bitsPerChannel === 32) {
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      const sampleOffset = audioStart + frameIndex * bytesPerFrame;
      samples[frameIndex] = view.getFloat32(sampleOffset, isLittleEndian);
    }
    return samples;
  }

  if (!isFloat && desc.bitsPerChannel === 16) {
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      const sampleOffset = audioStart + frameIndex * bytesPerFrame;
      const intSample = view.getInt16(sampleOffset, isLittleEndian);
      samples[frameIndex] = intSample / 32768;
    }
    return samples;
  }

  throw new Error(
    `Unsupported CAF LPCM layout: bits=${desc.bitsPerChannel}, float=${isFloat}, littleEndian=${isLittleEndian}`
  );
}

function computeCoreMetrics(samples: Float32Array): {
  rms: number;
  silenceRatio: number;
  clippingRatio: number;
} {
  if (samples.length === 0) {
    return {
      rms: 0,
      silenceRatio: 1,
      clippingRatio: 0,
    };
  }

  let sumSquares = 0;
  let silentCount = 0;
  let clippedCount = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    const absX = Math.abs(x);
    sumSquares += x * x;
    if (absX < 0.01) {
      silentCount += 1;
    }
    if (absX > 0.98) {
      clippedCount += 1;
    }
  }

  return {
    rms: Math.sqrt(sumSquares / samples.length),
    silenceRatio: silentCount / samples.length,
    clippingRatio: clippedCount / samples.length,
  };
}

function countValidWindows(samples: Float32Array): {
  validWindowsCount: number;
  totalWindowsCount: number;
} {
  if (samples.length === 0) {
    return { validWindowsCount: 0, totalWindowsCount: 0 };
  }

  const windowSize = QUALITY_WINDOW_SAMPLES;
  const hopSize = QUALITY_HOP_SAMPLES;
  let validWindowsCount = 0;
  let totalWindowsCount = 0;

  for (let start = 0; start < samples.length; start += hopSize) {
    const end = Math.min(start + windowSize, samples.length);
    if (end <= start) {
      break;
    }

    totalWindowsCount += 1;
    const window = samples.subarray(start, end);
    const metrics = computeCoreMetrics(window);
    const isWindowValid =
      metrics.rms >= QUALITY_THRESHOLDS.minRms &&
      metrics.silenceRatio <= QUALITY_THRESHOLDS.maxSilenceRatio &&
      metrics.clippingRatio <= QUALITY_THRESHOLDS.maxClippingRatio;

    if (isWindowValid) {
      validWindowsCount += 1;
    }

    if (end === samples.length) {
      break;
    }
  }

  return { validWindowsCount, totalWindowsCount };
}

export function computeAudioQualityMetricsFromSamples(
  samples: Float32Array
): ComputedAudioQualityMetrics {
  const core = computeCoreMetrics(samples);
  const windows = countValidWindows(samples);

  const qualityOk =
    core.rms >= QUALITY_THRESHOLDS.minRms &&
    core.silenceRatio <= QUALITY_THRESHOLDS.maxSilenceRatio &&
    core.clippingRatio <= QUALITY_THRESHOLDS.maxClippingRatio &&
    windows.validWindowsCount >= QUALITY_THRESHOLDS.minValidWindows;

  return {
    quality_ok: qualityOk,
    rms: core.rms,
    silence_ratio: core.silenceRatio,
    clipping_ratio: core.clippingRatio,
    valid_windows_count: windows.validWindowsCount,
    total_windows_count: windows.totalWindowsCount,
    sample_count: samples.length,
  };
}

export async function computeAudioQualityMetricsFromCaf(
  fileUri: string
): Promise<AudioQualityMetrics> {
  const base64 = await FileSystem.readAsStringAsync(fileUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  if (!base64) {
    throw new Error('Empty audio file or failed base64 read.');
  }

  const bytes = toByteArray(base64);
  const samples = extractCafPcmSamples(bytes);
  const metrics = computeAudioQualityMetricsFromSamples(samples);

  console.log('[audio-quality] computed', {
    rms: metrics.rms,
    silence_ratio: metrics.silence_ratio,
    clipping_ratio: metrics.clipping_ratio,
    quality_ok: metrics.quality_ok,
    valid_windows_count: metrics.valid_windows_count,
    total_windows_count: metrics.total_windows_count,
    sample_count: metrics.sample_count,
  });

  return {
    quality_ok: metrics.quality_ok,
    rms: metrics.rms,
    silence_ratio: metrics.silence_ratio,
    clipping_ratio: metrics.clipping_ratio,
  };
}
