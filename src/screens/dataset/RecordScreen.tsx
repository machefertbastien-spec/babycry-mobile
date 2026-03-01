import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { PCM_MAX_DURATION_MS } from '../../constants/audio';
import type { RootStackParamList } from '../../navigation/AppNavigator';
import {
  startRecordSamplePCMSession,
  type RecordSamplePCMSession,
} from '../../services/audio/recordSamplePCM';

type Props = NativeStackScreenProps<RootStackParamList, 'Record'>;
type RecordPhase = 'idle' | 'starting' | 'recording' | 'stopping';

function formatTimer(ms: number): string {
  const clamped = Math.max(0, Math.min(ms, PCM_MAX_DURATION_MS));
  const totalTenths = Math.floor(clamped / 100);
  const seconds = Math.floor(totalTenths / 10);
  const tenths = totalTenths % 10;
  return `00:${String(seconds).padStart(2, '0')}.${tenths}`;
}

export function RecordScreen({ navigation }: Props) {
  const [phase, setPhase] = useState<RecordPhase>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const sessionRef = useRef<RecordSamplePCMSession | null>(null);
  const startedAtMsRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const discardResultRef = useRef(false);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      discardResultRef.current = true;

      if (sessionRef.current) {
        void sessionRef.current.stop().catch((error) => {
          console.warn('[record] Failed to stop recording during cleanup', error);
        });
        sessionRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (phase !== 'recording' || startedAtMsRef.current == null) {
      return;
    }

    const timerId = setInterval(() => {
      const startedAtMs = startedAtMsRef.current;
      if (startedAtMs == null) {
        return;
      }

      setElapsedMs(Math.min(Date.now() - startedAtMs, PCM_MAX_DURATION_MS));
    }, 100);

    return () => {
      clearInterval(timerId);
    };
  }, [phase]);

  const handleRecordingResult = (
    session: RecordSamplePCMSession,
    result: Awaited<ReturnType<RecordSamplePCMSession['stop']>>
  ) => {
    if (sessionRef.current === session) {
      sessionRef.current = null;
    }
    startedAtMsRef.current = null;

    if (!mountedRef.current || discardResultRef.current) {
      return;
    }

    setElapsedMs(Math.min(result.durationMs, PCM_MAX_DURATION_MS));
    setPhase('idle');

    navigation.replace('Label', {
      recordedUri: result.uri,
      durationMs: result.durationMs,
      stopReason: result.stopReason,
      startedAt: result.startedAt,
      endedAt: result.endedAt,
    });
  };

  const handleRecordingError = (session: RecordSamplePCMSession, error: unknown) => {
    if (sessionRef.current === session) {
      sessionRef.current = null;
    }
    startedAtMsRef.current = null;

    if (!mountedRef.current) {
      return;
    }

    console.error('[record] Recording failed', error);
    setPhase('idle');
    setErrorMessage('Echec de l enregistrement audio. Reessaie.');
  };

  const handleStart = async () => {
    if (phase !== 'idle') {
      return;
    }

    setErrorMessage(null);
    setElapsedMs(0);
    discardResultRef.current = false;
    setPhase('starting');

    try {
      const session = await startRecordSamplePCMSession();

      if (!mountedRef.current || discardResultRef.current) {
        discardResultRef.current = true;
        await session.stop().catch(() => {});
        return;
      }

      sessionRef.current = session;
      startedAtMsRef.current = Date.now();
      setPhase('recording');

      void session.result
        .then((result) => handleRecordingResult(session, result))
        .catch((error) => handleRecordingError(session, error));
    } catch (error) {
      console.error('[record] Failed to start recording', error);
      if (!mountedRef.current) {
        return;
      }
      setPhase('idle');
      setErrorMessage(
        'Impossible de demarrer le micro. Verifie la permission microphone sur iPhone.'
      );
    }
  };

  const handleStop = async () => {
    const session = sessionRef.current;
    if (!session || phase !== 'recording') {
      return;
    }

    setPhase('stopping');
    try {
      await session.stop();
    } catch (error) {
      handleRecordingError(session, error);
    }
  };

  const handleCancelAndBack = async () => {
    discardResultRef.current = true;
    setErrorMessage(null);

    const session = sessionRef.current;
    if (session) {
      setPhase('stopping');
      try {
        await session.stop();
      } catch (error) {
        console.warn('[record] Failed to discard recording cleanly', error);
      } finally {
        sessionRef.current = null;
        startedAtMsRef.current = null;
      }
    }

    if (mountedRef.current) {
      navigation.goBack();
    }
  };

  const progress = Math.min(elapsedMs / PCM_MAX_DURATION_MS, 1);
  const isBusy = phase === 'starting' || phase === 'stopping';
  const isRecording = phase === 'recording';

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Enregistrement sample</Text>
      <Text style={styles.subheading}>
        Format cible: .caf PCM 16 kHz mono (10s max)
      </Text>

      <View style={styles.timerCard}>
        <Text style={styles.timerLabel}>Timer</Text>
        <Text style={styles.timerValue}>{formatTimer(elapsedMs)}</Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
        </View>
        <Text style={styles.statusText}>
          {phase === 'idle' && 'Pret a enregistrer'}
          {phase === 'starting' && 'Demarrage du micro...'}
          {phase === 'recording' && 'Enregistrement en cours'}
          {phase === 'stopping' && 'Arret et sauvegarde temporaire...'}
        </Text>
      </View>

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      <View style={styles.actions}>
        {!isRecording ? (
          <Pressable
            style={[styles.button, styles.primaryButton, isBusy && styles.buttonDisabled]}
            onPress={() => void handleStart()}
            disabled={isBusy}
          >
            <Text style={styles.primaryButtonText}>Demarrer</Text>
          </Pressable>
        ) : (
          <Pressable
            style={[styles.button, styles.stopButton]}
            onPress={() => void handleStop()}
          >
            <Text style={styles.stopButtonText}>Stop</Text>
          </Pressable>
        )}

        <Pressable
          style={[styles.button, styles.secondaryButton]}
          onPress={() => void handleCancelAndBack()}
          disabled={phase === 'starting'}
        >
          <Text style={styles.secondaryButtonText}>
            {isRecording || phase === 'stopping'
              ? 'Annuler et jeter'
              : 'Retour dataset'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f6f8fb',
    padding: 20,
    gap: 16,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0f172a',
  },
  subheading: {
    fontSize: 14,
    color: '#475569',
    lineHeight: 20,
  },
  timerCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 16,
    gap: 10,
  },
  timerLabel: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '600',
  },
  timerValue: {
    fontSize: 34,
    lineHeight: 40,
    color: '#0f172a',
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 10,
    width: '100%',
    backgroundColor: '#e2e8f0',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#ef4444',
    borderRadius: 999,
  },
  statusText: {
    fontSize: 13,
    color: '#334155',
  },
  errorText: {
    fontSize: 13,
    color: '#b91c1c',
    lineHeight: 18,
  },
  actions: {
    gap: 12,
    marginTop: 4,
  },
  button: {
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  primaryButton: {
    backgroundColor: '#0f172a',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  stopButton: {
    backgroundColor: '#b91c1c',
  },
  stopButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  secondaryButtonText: {
    color: '#0f172a',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});

