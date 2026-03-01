import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/AppNavigator';
import { saveSample } from '../../services/dataset/datasetService';
import {
  CAUSE_LABELS,
  LABEL_CONFIDENCE_LEVELS,
  RESOLVED_IN_BUCKETS,
  type CauseLabel,
  type GateLabel,
  type LabelConfidence,
  type ResolvedInBucket,
} from '../../types/dataset';

type Props = NativeStackScreenProps<RootStackParamList, 'Label'>;

type ActionCountChoice = 1 | 2;

function formatMs(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function ChoiceChip({
  label,
  selected,
  onPress,
  tone = 'default',
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  tone?: 'default' | 'danger' | 'success';
}) {
  const selectedStyle =
    tone === 'danger'
      ? styles.choiceChipSelectedDanger
      : tone === 'success'
        ? styles.choiceChipSelectedSuccess
        : styles.choiceChipSelected;

  return (
    <Pressable
      style={[styles.choiceChip, selected && selectedStyle]}
      onPress={onPress}
    >
      <Text style={[styles.choiceChipText, selected && styles.choiceChipTextSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.sectionCard}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <Text style={styles.fieldLabel}>{children}</Text>;
}

export function LabelScreen({ navigation, route }: Props) {
  const { recordedUri, durationMs, stopReason } = route.params;

  const [gateLabel, setGateLabel] = useState<GateLabel | null>(null);
  const [causeLabel, setCauseLabel] = useState<CauseLabel | null>(null);
  const [resolved, setResolved] = useState<boolean | null>(null);
  const [resolvedIn, setResolvedIn] = useState<ResolvedInBucket | null>(null);
  const [actionsCount, setActionsCount] = useState<ActionCountChoice | null>(null);
  const [labelConf, setLabelConf] = useState<LabelConfidence>('high');
  const [ageMonthsText, setAgeMonthsText] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isCry = gateLabel === 'cry';

  const parsedAgeMonths = useMemo(() => {
    const trimmed = ageMonthsText.trim();
    if (!trimmed) {
      return { value: null as number | null, isValid: true };
    }

    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { value: null as number | null, isValid: false };
    }

    return { value: parsed, isValid: true };
  }, [ageMonthsText]);

  const handleGateChange = (next: GateLabel) => {
    setGateLabel(next);
    setErrorMessage(null);

    if (next === 'not_cry') {
      setCauseLabel(null);
      setResolved(null);
      setResolvedIn(null);
      setActionsCount(null);
    }
  };

  const validateBeforeSave = (): string | null => {
    if (!gateLabel) {
      return 'Choisis d abord si ce sample contient des pleurs ou non.';
    }

    if (!parsedAgeMonths.isValid) {
      return 'Age (mois) invalide. Entre un entier positif ou laisse vide.';
    }

    if (gateLabel === 'cry') {
      if (!causeLabel) {
        return 'Choisis une cause (ce qui a marche).';
      }
      if (resolved == null) {
        return 'Indique si le bebe s est calme.';
      }
      if (!resolvedIn) {
        return 'Choisis un temps de resolution.';
      }
      if (actionsCount == null) {
        return 'Choisis le nombre d actions tentees.';
      }
    }

    return null;
  };

  const handleSave = async () => {
    if (isSaving) {
      return;
    }

    const validationError = validateBeforeSave();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    if (!gateLabel) {
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);

    try {
      await saveSample(recordedUri, {
        age_months: parsedAgeMonths.value,
        gate_label: gateLabel,
        cause_label: gateLabel === 'cry' ? causeLabel : null,
        resolved: gateLabel === 'cry' ? resolved : null,
        resolved_in: gateLabel === 'cry' ? resolvedIn : null,
        actions_count: gateLabel === 'cry' ? actionsCount : null,
        label_conf: labelConf,
        notes: notes.trim(),
      });

      navigation.popToTop();
    } catch (error) {
      console.error('[label] Failed to save sample', error);
      setErrorMessage('Echec de sauvegarde du sample (fichier + metadata).');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.heading}>Label du sample</Text>
      <Text style={styles.subheading}>
        Etape suivante: on sauve le fichier .caf + 1 ligne JSONL dans `metadata.jsonl`.
      </Text>

      <Section title="Resume enregistrement">
        <Text style={styles.summaryLine}>Duree: {formatMs(durationMs)}</Text>
        <Text style={styles.summaryLine}>Stop: {stopReason}</Text>
        <Text style={styles.summaryLine} numberOfLines={3}>
          URI: {recordedUri}
        </Text>
      </Section>

      <Section title="1) Pleurs detectes ?">
        <View style={styles.choiceRow}>
          <ChoiceChip
            label="cry"
            selected={gateLabel === 'cry'}
            onPress={() => handleGateChange('cry')}
            tone="danger"
          />
          <ChoiceChip
            label="not_cry"
            selected={gateLabel === 'not_cry'}
            onPress={() => handleGateChange('not_cry')}
            tone="success"
          />
        </View>
      </Section>

      {isCry ? (
        <Section
          title="2) Label cause (si cry)"
          subtitle="Pour le modele cause, on vise des labels propres et une seule action claire."
        >
          <FieldLabel>Qu est-ce qui a marche ?</FieldLabel>
          <View style={styles.choiceWrap}>
            {CAUSE_LABELS.map((label) => (
              <ChoiceChip
                key={label}
                label={label}
                selected={causeLabel === label}
                onPress={() => setCauseLabel(label)}
              />
            ))}
          </View>

          <FieldLabel>Calme ?</FieldLabel>
          <View style={styles.choiceRow}>
            <ChoiceChip
              label="oui"
              selected={resolved === true}
              onPress={() => setResolved(true)}
              tone="success"
            />
            <ChoiceChip
              label="non"
              selected={resolved === false}
              onPress={() => setResolved(false)}
              tone="danger"
            />
          </View>

          <FieldLabel>Temps de resolution</FieldLabel>
          <View style={styles.choiceWrap}>
            {RESOLVED_IN_BUCKETS.map((bucket) => (
              <ChoiceChip
                key={bucket}
                label={bucket}
                selected={resolvedIn === bucket}
                onPress={() => setResolvedIn(bucket)}
              />
            ))}
          </View>

          <FieldLabel>Combien d actions ?</FieldLabel>
          <View style={styles.choiceRow}>
            <ChoiceChip
              label="1"
              selected={actionsCount === 1}
              onPress={() => setActionsCount(1)}
            />
            <ChoiceChip
              label="2+"
              selected={actionsCount === 2}
              onPress={() => setActionsCount(2)}
            />
          </View>

          {actionsCount === 2 ? (
            <Text style={styles.helperWarning}>
              Ce sample restera utile pour le gate. Il sera probablement exclu du training cause.
            </Text>
          ) : null}
        </Section>
      ) : null}

      <Section title="3) Metadata">
        <FieldLabel>Confiance du label</FieldLabel>
        <View style={styles.choiceWrap}>
          {LABEL_CONFIDENCE_LEVELS.map((level) => (
            <ChoiceChip
              key={level}
              label={level}
              selected={labelConf === level}
              onPress={() => setLabelConf(level)}
            />
          ))}
        </View>
        {labelConf !== 'high' && gateLabel === 'cry' ? (
          <Text style={styles.helperWarning}>
            `label_conf != high` exclura ce sample du training cause (mais pas du gate).
          </Text>
        ) : null}

        <FieldLabel>Age (mois) - optionnel</FieldLabel>
        <TextInput
          value={ageMonthsText}
          onChangeText={setAgeMonthsText}
          keyboardType="number-pad"
          placeholder="ex: 3"
          placeholderTextColor="#94a3b8"
          style={styles.input}
        />

        <FieldLabel>Notes - optionnel</FieldLabel>
        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="Contexte, bruit de fond, etc."
          placeholderTextColor="#94a3b8"
          style={[styles.input, styles.notesInput]}
          multiline
          textAlignVertical="top"
        />
      </Section>

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      <View style={styles.actions}>
        <Pressable
          style={[styles.button, styles.primaryButton, isSaving && styles.buttonDisabled]}
          onPress={() => void handleSave()}
          disabled={isSaving}
        >
          <Text style={styles.primaryButtonText}>
            {isSaving ? 'Enregistrement...' : 'Enregistrer le sample'}
          </Text>
        </Pressable>

        <Pressable
          style={[styles.button, styles.secondaryButton]}
          onPress={() => navigation.popToTop()}
          disabled={isSaving}
        >
          <Text style={styles.secondaryButtonText}>Retour dataset</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f6f8fb',
  },
  container: {
    padding: 20,
    gap: 16,
    paddingBottom: 28,
  },
  heading: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0f172a',
  },
  subheading: {
    fontSize: 14,
    color: '#475569',
    lineHeight: 20,
  },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 16,
    gap: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  sectionSubtitle: {
    fontSize: 12,
    color: '#64748b',
    lineHeight: 18,
  },
  sectionBody: {
    gap: 10,
  },
  summaryLine: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 18,
  },
  fieldLabel: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
    marginTop: 2,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  choiceWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  choiceChip: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  choiceChipSelected: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  choiceChipSelectedDanger: {
    backgroundColor: '#b91c1c',
    borderColor: '#b91c1c',
  },
  choiceChipSelectedSuccess: {
    backgroundColor: '#166534',
    borderColor: '#166534',
  },
  choiceChipText: {
    color: '#0f172a',
    fontSize: 13,
    fontWeight: '600',
  },
  choiceChipTextSelected: {
    color: '#ffffff',
  },
  helperWarning: {
    fontSize: 12,
    lineHeight: 17,
    color: '#9a3412',
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
  },
  notesInput: {
    minHeight: 88,
  },
  errorText: {
    fontSize: 13,
    color: '#b91c1c',
    lineHeight: 18,
  },
  actions: {
    gap: 12,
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
    opacity: 0.65,
  },
});

