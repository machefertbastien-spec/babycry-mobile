import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/AppNavigator';
import { exportDatasetZip } from '../../services/export/datasetExportService';
import {
  ensureDatasetStructure,
  getDatasetStats,
  purgeDataset,
} from '../../services/dataset/datasetService';
import type { DatasetStats } from '../../types/dataset';

type Props = NativeStackScreenProps<RootStackParamList, 'DatasetHome'>;

function PlaceholderButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[styles.button, disabled && styles.buttonDisabled]}
      onPress={onPress ?? (() => {})}
      disabled={disabled}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function DatasetHomeScreen({ navigation }: Props) {
  const [stats, setStats] = useState<DatasetStats>({
    totalSamples: 0,
    trainableCauseSamples: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isPurging, setIsPurging] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadDatasetState() {
      setIsLoading(true);
      setErrorMessage(null);

      try {
        await ensureDatasetStructure();
        const nextStats = await getDatasetStats();
        if (!cancelled) {
          setStats(nextStats);
        }
      } catch (error) {
        console.error('[dataset] Failed to initialize dataset storage', error);
        if (!cancelled) {
          setErrorMessage('Impossible d initialiser le stockage local du dataset.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadDatasetState();
    const unsubscribe = navigation.addListener('focus', () => {
      void loadDatasetState();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [navigation]);

  const handleExport = async () => {
    if (isExporting || isPurging) {
      return;
    }

    setActionMessage(null);
    setErrorMessage(null);
    setIsExporting(true);

    try {
      const result = await exportDatasetZip();
      setActionMessage(`Dataset exporte: ${result.zipFileName}`);
    } catch (error) {
      console.error('[dataset] Export zip failed', error);
      setErrorMessage('Echec export dataset (.zip). Verifie le dev build iPhone et reessaie.');
    } finally {
      setIsExporting(false);
    }
  };

  const confirmAndPurge = () => {
    if (isPurging || isExporting) {
      return;
    }

    Alert.alert(
      'Purger le dataset ?',
      'Cette action supprimera tous les samples et metadata locaux.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Purger',
          style: 'destructive',
          onPress: () => {
            void handlePurge();
          },
        },
      ]
    );
  };

  const handlePurge = async () => {
    if (isPurging || isExporting) {
      return;
    }

    setActionMessage(null);
    setErrorMessage(null);
    setIsPurging(true);

    try {
      await purgeDataset();
      const nextStats = await getDatasetStats();
      setStats(nextStats);
      setActionMessage('Dataset purge. Structure recréée.');
    } catch (error) {
      console.error('[dataset] Purge failed', error);
      setErrorMessage('Echec de purge du dataset.');
    } finally {
      setIsPurging(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Dataset Mode</Text>
      <Text style={styles.subheading}>
        Collecte locale pour le dataset BabyCry (MVP)
      </Text>

      <View style={styles.statsCard}>
        <Text style={styles.statLine}>
          #samples: {isLoading ? '...' : stats.totalSamples}
        </Text>
        <Text style={styles.statLine}>
          #trainable cause: {isLoading ? '...' : stats.trainableCauseSamples}
        </Text>
        {actionMessage ? <Text style={styles.successText}>{actionMessage}</Text> : null}
        {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
      </View>

      <View style={styles.actions}>
        <PlaceholderButton
          label="Capturer un sample"
          onPress={() => navigation.navigate('Record')}
          disabled={isExporting || isPurging}
        />
        <PlaceholderButton
          label={isExporting ? 'Export en cours...' : 'Exporter dataset (.zip)'}
          onPress={() => void handleExport()}
          disabled={isLoading || isExporting || isPurging}
        />
        <PlaceholderButton
          label={isPurging ? 'Purge en cours...' : 'Purger dataset'}
          onPress={confirmAndPurge}
          disabled={isLoading || isPurging || isExporting}
        />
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
  statsCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  statLine: {
    fontSize: 15,
    color: '#0f172a',
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
    color: '#b91c1c',
    lineHeight: 18,
    marginTop: 4,
  },
  successText: {
    fontSize: 13,
    color: '#166534',
    lineHeight: 18,
    marginTop: 4,
  },
  actions: {
    gap: 12,
    marginTop: 8,
  },
  button: {
    backgroundColor: '#0f172a',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
