import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AccessibleText, AccessibleTextInput } from "@/components/accessible-text";
import { useAccessibility, useAccessibilityColors } from "@/components/accessibility-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (email: string, token: string) => void;
}) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { highContrast } = useAccessibility();
  const colors = useAccessibilityColors();

  async function submit() {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/auth/${isSignUp ? "signup" : "login"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password }),
        },
      );
      const data: unknown = await response.json();
      if (!response.ok) {
        const detail =
          typeof data === "object" && data !== null && "detail" in data
            ? String(data.detail)
            : `Authentication failed (HTTP ${response.status}).`;
        throw new Error(detail);
      }
      if (
        typeof data !== "object" ||
        data === null ||
        !("email" in data) ||
        typeof data.email !== "string" ||
        !("access_token" in data) ||
        typeof data.access_token !== "string"
      ) {
        throw new Error("The server returned an invalid sign-in response.");
      }
      onAuthenticated(data.email, data.access_token);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not connect to the authentication server.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: highContrast ? 1 : 0,
            },
          ]}>
          <AccessibleText style={[styles.brand, { color: colors.accent }]}>LUCI</AccessibleText>
          <AccessibleText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {isSignUp ? "Create your account" : "Welcome back"}
          </AccessibleText>
          <AccessibleText style={[styles.subtitle, { color: colors.secondaryText }]}>
            Your personal credit and account assistant.
          </AccessibleText>

          <AccessibleText style={[styles.label, { color: colors.text }]}>Email</AccessibleText>
          <AccessibleTextInput
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.secondaryText}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={email}
          />
          <AccessibleText style={[styles.label, { color: colors.text }]}>Password</AccessibleText>
          <AccessibleTextInput
            accessibilityLabel="Password"
            autoCapitalize="none"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            onChangeText={setPassword}
            onSubmitEditing={submit}
            placeholder={isSignUp ? "At least 8 characters" : "Your password"}
            placeholderTextColor={colors.secondaryText}
            secureTextEntry
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={password}
          />
          {error ? (
            <AccessibleText accessibilityLiveRegion="polite" style={[styles.error, { color: colors.error }]}>
              {error}
            </AccessibleText>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={submit}
            style={[
              styles.primaryButton,
              { backgroundColor: colors.accent },
              busy && styles.disabledButton,
            ]}>
            <AccessibleText style={[styles.primaryButtonText, { color: colors.accentText }]}>
              {busy ? "Please wait..." : isSignUp ? "Sign up" : "Log in"}
            </AccessibleText>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => {
              setIsSignUp((value) => !value);
              setError("");
            }}
            style={styles.switchButton}>
            <AccessibleText style={[styles.switchText, { color: colors.accent }]}>
              {isSignUp ? "Already have an account? Log in" : "New to LUCI? Sign up"}
            </AccessibleText>
          </Pressable>
          <AccessibleText style={[styles.demoNote, { color: colors.secondaryText }]}>
            Create an account with a valid email and a password of at least 8 characters.
          </AccessibleText>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F9FF" },
  content: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 20 },
  card: {
    width: "100%",
    maxWidth: 440,
    gap: 12,
    padding: 28,
    borderRadius: 24,
    backgroundColor: "#FFFFFF",
    shadowColor: "#22277A",
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
  },
  brand: { fontSize: 16, fontWeight: "800", letterSpacing: 4 },
  title: { fontSize: 28, fontWeight: "700" },
  subtitle: { fontSize: 15, marginBottom: 8 },
  label: { fontSize: 14, fontWeight: "600" },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: "#CBD6EA",
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: "#FBFCFF",
  },
  primaryButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "#4066E0",
    marginTop: 6,
  },
  primaryButtonText: { fontSize: 16, fontWeight: "700" },
  switchButton: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  switchText: { fontWeight: "600", textAlign: "center" },
  error: { fontSize: 14 },
  demoNote: { fontSize: 12, textAlign: "center", lineHeight: 18 },
  disabledButton: { opacity: 0.6 },
});
