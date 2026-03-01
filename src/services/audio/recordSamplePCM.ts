import {
  AudioModule,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import type { AudioRecorder } from 'expo-audio';
import { PCM_MAX_DURATION_MS, PCM_RECORDING_OPTIONS } from '../../constants/audio';

export type RecordStopReason = 'manual' | 'auto';

export type RecordSamplePCMResult = {
  uri: string;
  durationMs: number;
  startedAt: string;
  endedAt: string;
  stopReason: RecordStopReason;
};

export type RecordSamplePCMSession = {
  stop: () => Promise<RecordSamplePCMResult>;
  result: Promise<RecordSamplePCMResult>;
  recording: AudioRecorder;
};

export async function ensureMicrophonePermission(): Promise<void> {
  const current = await getRecordingPermissionsAsync();
  if (current.granted) {
    return;
  }

  const requested = await requestRecordingPermissionsAsync();
  if (!requested.granted) {
    throw new Error('Microphone permission was not granted.');
  }
}

async function enableRecordingAudioMode(): Promise<void> {
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
    shouldPlayInBackground: false,
    shouldRouteThroughEarpiece: false,
    interruptionMode: 'mixWithOthers',
  });
}

async function disableRecordingAudioMode(): Promise<void> {
  await setAudioModeAsync({
    allowsRecording: false,
    playsInSilentMode: false,
    shouldPlayInBackground: false,
    shouldRouteThroughEarpiece: false,
    interruptionMode: 'mixWithOthers',
  });
}

function getRecordingUri(recording: AudioRecorder, statusUrl?: string | null): string {
  return recording.uri ?? statusUrl ?? '';
}

export async function startRecordSamplePCMSession(
  maxDurationMs: number = PCM_MAX_DURATION_MS
): Promise<RecordSamplePCMSession> {
  await ensureMicrophonePermission();
  await enableRecordingAudioMode();

  const recording = new AudioModule.AudioRecorder(PCM_RECORDING_OPTIONS);
  await recording.prepareToRecordAsync(PCM_RECORDING_OPTIONS);
  recording.record();

  const startedAt = new Date().toISOString();

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let stopPromise: Promise<RecordSamplePCMResult> | null = null;

  let resolveResult!: (value: RecordSamplePCMResult) => void;
  let rejectResult!: (reason?: unknown) => void;
  const result = new Promise<RecordSamplePCMResult>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });

  const stopInternal = (stopReason: RecordStopReason): Promise<RecordSamplePCMResult> => {
    if (stopPromise) {
      return stopPromise;
    }

    stopPromise = (async () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }

      try {
        await recording.stop();
        const status = recording.getStatus();
        const uri = getRecordingUri(recording, status.url);
        if (!uri) {
          throw new Error('Recording completed but no local file URI was returned.');
        }

        return {
          uri,
          durationMs: status.durationMillis ?? 0,
          startedAt,
          endedAt: new Date().toISOString(),
          stopReason,
        };
      } finally {
        try {
          await disableRecordingAudioMode();
        } catch (audioModeError) {
          console.warn('[audio] Failed to reset audio mode after recording', audioModeError);
        }
      }
    })();

    stopPromise.then(resolveResult).catch(rejectResult);
    return stopPromise;
  };

  timeoutId = setTimeout(() => {
    void stopInternal('auto');
  }, maxDurationMs);

  return {
    stop: () => stopInternal('manual'),
    result,
    recording,
  };
}

export async function recordSamplePCM(
  maxDurationMs: number = PCM_MAX_DURATION_MS
): Promise<RecordSamplePCMResult> {
  const session = await startRecordSamplePCMSession(maxDurationMs);
  return session.result;
}
