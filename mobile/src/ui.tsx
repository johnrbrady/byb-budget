import { type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { type Palette } from './theme';

export function Screen({ colors, children }: { colors: Palette; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.flex, { backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

export function Title({ children, colors }: { children: string; colors: Palette }) {
  return <Text style={[styles.title, { color: colors.text }]}>{children}</Text>;
}

export function Body({ children, colors }: { children: string; colors: Palette }) {
  return <Text style={[styles.body, { color: colors.muted }]}>{children}</Text>;
}

export function Field({
  colors,
  value,
  onChangeText,
  onSubmit,
  testID,
}: {
  colors: Palette;
  value: string;
  onChangeText: (value: string) => void;
  onSubmit: () => void;
  testID: string;
}) {
  return (
    <TextInput
      testID={testID}
      value={value}
      onChangeText={onChangeText}
      onSubmitEditing={onSubmit}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      keyboardType="url"
      inputMode="url"
      textContentType="URL"
      returnKeyType="go"
      placeholder="https://byb.your-tailnet.ts.net"
      placeholderTextColor={colors.muted}
      accessibilityLabel="BYB server address"
      style={[styles.input, { color: colors.text, backgroundColor: colors.card, borderColor: colors.border }]}
    />
  );
}

export function PrimaryButton({
  label,
  onPress,
  colors,
  testID,
  disabled,
}: {
  label: string;
  onPress: () => void;
  colors: Palette;
  testID: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.green, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.buttonText, { color: colors.onGreen }]}>{label}</Text>
    </Pressable>
  );
}

export function SecondaryButton({
  label,
  onPress,
  colors,
  testID,
}: {
  label: string;
  onPress: () => void;
  colors: Palette;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.secondary, { borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={[styles.secondaryText, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

export function AlertText({ children, colors }: { children: string; colors: Palette }) {
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.alert, { color: colors.danger }]}>
      {children}
    </Text>
  );
}

export function Opening({ colors, label }: { colors: Palette; label: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.flex,
        styles.center,
        { backgroundColor: colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom, gap: 12 },
      ]}
    >
      <ActivityIndicator color={colors.green} />
      <Text style={[styles.body, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 24, gap: 16 },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  title: { fontSize: 28, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 22 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  button: { alignItems: 'center', borderRadius: 12, minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  secondary: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryText: { fontSize: 16, fontWeight: '600' },
  alert: { fontSize: 15, lineHeight: 21 },
});
