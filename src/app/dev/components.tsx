import { Redirect } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Divider,
  DownloadingState,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  ICONS,
  ListRow,
  LoadingState,
  OfflineState,
  OptionButton,
  ProgressBar,
  ProgressRing,
  Screen,
  Text,
  type IconName,
} from '@/components';
import { devStrings } from '@/strings';
import { typeScale, useTheme, type TextVariant } from '@/theme';

const g = devStrings.gallery;
const noop = () => undefined;

/**
 * Developer-only component gallery (PROMPT 009). Shows every shared component in every state, for
 * checking against the Stitch designs on a phone. Redirects home in production builds.
 */
export default function ComponentGalleryRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <ComponentGallery />;
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.md }}>
      <Text variant="headlineMd" color="primary" accessibilityRole="header">
        {title}
      </Text>
      {children}
      <Divider />
    </View>
  );
}

function Row({ children }: { readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
      {children}
    </View>
  );
}

function ComponentGallery() {
  const theme = useTheme();
  const [selected, setSelected] = useState(1);
  const letters = ['A', 'B', 'C', 'D'];
  return (
    <Screen scroll>
      <Text variant="displayLgMobile" color="primary" accessibilityRole="header">
        {g.title}
      </Text>
      <Text variant="bodyMd" color="onSurfaceVariant">
        {g.intro}
      </Text>

      <Section title={g.sections.text}>
        {(Object.keys(typeScale) as TextVariant[]).map((variant) => (
          <View key={variant}>
            <Text variant="labelSm" color="onSurfaceVariant">
              {variant}
            </Text>
            <Text variant={variant}>{variant.startsWith('mono') ? g.mono : g.sample}</Text>
          </View>
        ))}
      </Section>

      <Section title={g.sections.icons}>
        <Row>
          {(Object.keys(ICONS) as IconName[]).map((name) => (
            <View key={name} style={{ width: 96, alignItems: 'center', gap: theme.spacing.xs }}>
              <Icon name={name} color="primary" />
              <Text variant="labelSm" color="onSurfaceVariant" align="center">
                {name}
              </Text>
            </View>
          ))}
        </Row>
      </Section>

      <Section title={g.sections.buttons}>
        <Button label={g.buttonPrimary} onPress={noop} fullWidth />
        <Button
          label={g.buttonSecondary}
          onPress={noop}
          variant="secondary"
          icon="retry"
          fullWidth
        />
        <Button
          label={g.buttonOutline}
          onPress={noop}
          variant="outline"
          icon="flashcards"
          fullWidth
        />
        <Button label={g.buttonText} onPress={noop} variant="text" icon="flag" />
        <Row>
          <Button label={g.buttonWithIcon} onPress={noop} trailingIcon="chevron-right" />
          <Button label={g.buttonSmall} onPress={noop} size="sm" />
        </Row>
        <Row>
          <Button label={g.buttonDisabled} onPress={noop} disabled />
          <Button label={g.buttonDisabled} onPress={noop} variant="secondary" disabled />
        </Row>
        <Row>
          <Button label={g.buttonLoading} onPress={noop} loading />
          <Button label={g.buttonLoading} onPress={noop} variant="outline" loading />
        </Row>
      </Section>

      <Section title={g.sections.iconButtons}>
        <Row>
          <IconButton icon="close" label={g.iconClose} onPress={noop} />
          <IconButton icon="back" label={g.iconBack} onPress={noop} variant="surface" />
          <IconButton icon="close" label={g.iconDisabled} onPress={noop} disabled />
        </Row>
      </Section>

      <Section title={g.sections.badges}>
        <Row>
          <Badge label={g.badgeNeutral} />
          <Badge label={g.badgeSuccess} tone="success" icon="check" />
          <Badge label={g.badgeWarning} tone="warning" icon="streak" />
          <Badge label={g.badgeError} tone="error" icon="cross" />
          <Badge label={g.badgeAccent} tone="accent" icon="flag-filled" />
        </Row>
      </Section>

      <Section title={g.sections.progress}>
        <ProgressBar value={0.38} label={g.progressBar('primary')} size="sm" square />
        <ProgressBar value={0.38} label={g.progressBar('primary')} size="lg" />
        <ProgressBar
          value={0.38}
          label={g.progressBar('accent')}
          tone="accent"
          valueLabel={g.progressValue}
        />
        <ProgressBar value={0.38} label={g.progressBar('success')} tone="success" />
        <Row>
          <ProgressRing value={0.78} label={g.ringLabel}>
            <Text variant="displayLgMobile" color="primary">
              {g.ringValue}
            </Text>
          </ProgressRing>
          <ProgressRing value={0.48} label={g.ringLabel} tone="accent" size={64} strokeWidth={6}>
            <Text variant="monoSm" color="primary">
              {g.ringSmallValue}
            </Text>
          </ProgressRing>
        </Row>
      </Section>

      <Section title={g.sections.cards}>
        <Card>
          <Text variant="titleLg" color="primary">
            {g.cardTitle}
          </Text>
          <Text variant="bodyMd">{g.cardBody}</Text>
        </Card>
        <Card variant="hero">
          <Text variant="titleLg" color="onPrimary">
            {g.heroTitle}
          </Text>
          <Text variant="bodyMd" color="onPrimary">
            {g.heroBody}
          </Text>
          <Button label={g.heroAction} onPress={noop} trailingIcon="chevron-right" fullWidth />
        </Card>
        <Card onPress={noop} accessibilityLabel={g.pressableCard}>
          <Text variant="titleMd">{g.pressableCard}</Text>
        </Card>
      </Section>

      <Section title={g.sections.listRows}>
        <Card>
          <ListRow
            title={g.rowTitle}
            subtitle={g.rowSubtitle}
            icon="progress"
            trailingValue={g.rowValue}
            onPress={noop}
          />
          <Divider />
          <ListRow title={g.rowStatic} trailingValue={g.rowValue} />
        </Card>
      </Section>

      <Section title={g.sections.options}>
        {letters.map((letter, index) => (
          <OptionButton
            key={letter}
            letter={letter}
            text={g.optionText}
            state={selected === index ? 'selected' : 'default'}
            onPress={() => setSelected(index)}
          />
        ))}
        <OptionButton letter="A" text={g.optionText} state="incorrect" caption={g.optionYour} />
        <OptionButton letter="C" text={g.optionText} state="correct" caption={g.optionCorrect} />
        <OptionButton letter="D" text={g.optionDisabled} onPress={noop} disabled />
      </Section>

      <Section title={g.sections.states}>
        <Card style={{ minHeight: 160 }}>
          <LoadingState />
        </Card>
        <Card>
          <EmptyState message={g.emptyMessage} actionLabel={g.emptyAction} onAction={noop} />
        </Card>
        <Card>
          <ErrorState onRetry={noop} />
        </Card>
        <Card>
          <OfflineState onRetry={noop} />
        </Card>
        <Card>
          <DownloadingState progress={0.45} message={g.downloadMessage} />
        </Card>
      </Section>
    </Screen>
  );
}
