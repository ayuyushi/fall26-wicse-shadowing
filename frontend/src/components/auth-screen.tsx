import { useCallback, useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AccessibleText, AccessibleTextInput } from "@/components/accessible-text";
import type { AuthRole } from "@/components/auth-context";
import { useAccessibility, useAccessibilityColors } from "@/components/accessibility-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");
const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? "";

type GoogleCredentialResponse = { credential: string };
type GoogleIdentity = {
  accounts: {
    id: {
      initialize: (options: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
      }) => void;
      renderButton: (
        element: HTMLElement,
        options: { theme: string; size: string; text: string; width: number },
      ) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
    luciGoogleClientId?: string;
    luciGoogleCredentialHandler?: (response: GoogleCredentialResponse) => void;
  }
}

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (
    email: string,
    token: string,
    role: AuthRole,
    isNewGoogleUser: boolean,
  ) => void;
}) {
  const [adminMode, setAdminMode] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { highContrast } = useAccessibility();
  const colors = useAccessibilityColors();

  const submitGoogleToken = useCallback(async (idToken: string) => {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_token: idToken }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const detail =
          typeof data === "object" && data !== null && "detail" in data
            ? String(data.detail)
            : `Google sign-in failed (HTTP ${response.status}).`;
        throw new Error(detail);
      }
      if (
        typeof data !== "object" ||
        data === null ||
        !("email" in data) ||
        typeof data.email !== "string" ||
        !("access_token" in data) ||
        typeof data.access_token !== "string" ||
        !("role" in data) ||
        data.role !== "user" ||
        !("is_new_user" in data) ||
        typeof data.is_new_user !== "boolean"
      ) {
        throw new Error("The server returned an invalid Google sign-in response.");
      }
      onAuthenticated(data.email, data.access_token, "user", data.is_new_user);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not connect to the authentication server.",
      );
    } finally {
      setBusy(false);
    }
  }, [onAuthenticated]);

  useEffect(() => {
    if (Platform.OS !== "web" || adminMode || !GOOGLE_WEB_CLIENT_ID) return;
    let active = true;
    const handleCredential = (response: GoogleCredentialResponse) => {
      if (response.credential) void submitGoogleToken(response.credential);
      else setError("Google did not return an ID token.");
    };
    const renderGoogleButton = () => {
      if (!active || !window.google) return;
      const container = document.getElementById("luci-google-sign-in");
      if (!container) return;
      if (
        window.luciGoogleClientId &&
        window.luciGoogleClientId !== GOOGLE_WEB_CLIENT_ID
      ) {
        setError("Google sign-in configuration changed. Reload the page to continue.");
        return;
      }

      window.luciGoogleCredentialHandler = handleCredential;
      container.replaceChildren();
      if (!window.luciGoogleClientId) {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_WEB_CLIENT_ID,
          callback: (response) => window.luciGoogleCredentialHandler?.(response),
        });
        window.luciGoogleClientId = GOOGLE_WEB_CLIENT_ID;
      }
      window.google.accounts.id.renderButton(container, {
        theme: highContrast ? "filled_black" : "outline",
        size: "large",
        text: "continue_with",
        width: 320,
      });
    };
    const scriptUrl = "https://accounts.google.com/gsi/client";
    let script = document.querySelector<HTMLScriptElement>(`script[src="${scriptUrl}"]`);
    const onError = () => {
      if (active) setError("Could not load Google sign-in. Check your connection.");
    };
    if (window.google) {
      renderGoogleButton();
    } else if (script) {
      script.addEventListener("load", renderGoogleButton, { once: true });
      script.addEventListener("error", onError, { once: true });
    } else {
      script = document.createElement("script");
      script.src = scriptUrl;
      script.async = true;
      script.defer = true;
      script.addEventListener("load", renderGoogleButton, { once: true });
      script.addEventListener("error", onError, { once: true });
      document.head.appendChild(script);
    }
    return () => {
      active = false;
      if (window.luciGoogleCredentialHandler === handleCredential) {
        window.luciGoogleCredentialHandler = undefined;
      }
      script?.removeEventListener("load", renderGoogleButton);
      script?.removeEventListener("error", onError);
    };
  }, [adminMode, highContrast, submitGoogleToken]);

  async function submit() {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/auth/${isSignUp ? "signup" : "login"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            password,
            account_type: adminMode ? "admin" : "standard",
          }),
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
        typeof data.access_token !== "string" ||
        !("role" in data) ||
        (data.role !== "user" && data.role !== "admin")
      ) {
        throw new Error("The server returned an invalid sign-in response.");
      }
      onAuthenticated(data.email, data.access_token, data.role, false);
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
            {adminMode ? (isSignUp ? "Create admin account" : "Admin sign in") : "Welcome to LUCI"}
          </AccessibleText>
          <AccessibleText style={[styles.subtitle, { color: colors.secondaryText }]}>
            {adminMode
              ? "Enter admin email and password to continue."
              : "Your accessible financial credit assistant."}
          </AccessibleText>

          {adminMode ? (
            <>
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
            </>
          ) : (
            <>
              <AccessibleText style={[styles.demoNote, { color: colors.secondaryText }]}>
                Sign in with Google to continue as a standard user.
              </AccessibleText>
              {Platform.OS === "web" && GOOGLE_WEB_CLIENT_ID ? (
                <View nativeID="luci-google-sign-in" style={styles.googleButton} />
              ) : (
                <AccessibleText style={[styles.demoNote, { color: colors.secondaryText }]}>
                  {Platform.OS === "web"
                    ? "Google sign-in needs EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID."
                    : "Google sign-in is currently configured for web only."}
                </AccessibleText>
              )}
              <AccessibleText style={[styles.divider, { color: colors.secondaryText }]}>
                Administrator?
              </AccessibleText>
            </>
          )}
          {error ? (
            <AccessibleText accessibilityLiveRegion="polite" style={[styles.error, { color: colors.error }]}>
              {error}
            </AccessibleText>
          ) : null}
          {adminMode ? (
            <>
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
                  {isSignUp ? "Already have an account? Log in" : "Create admin account"}
                </AccessibleText>
              </Pressable>
              <AccessibleText style={[styles.demoNote, { color: colors.secondaryText }]}>
                Admin access is limited to addresses configured by the server.
              </AccessibleText>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => {
                  setAdminMode(false);
                  setError("");
                }}
                style={styles.switchButton}>
                <AccessibleText style={[styles.switchText, { color: colors.accent }]}>
                  Back to sign-in choices
                </AccessibleText>
              </Pressable>
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setAdminMode(true)}
              style={[styles.primaryButton, { backgroundColor: colors.accent }]}>
              <AccessibleText style={[styles.primaryButtonText, { color: colors.accentText }]}>
                Continue as admin
              </AccessibleText>
            </Pressable>
          )}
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
  googleButton: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  divider: { textAlign: "center", fontSize: 13, marginTop: 4 },
  error: { fontSize: 14 },
  demoNote: { fontSize: 12, textAlign: "center", lineHeight: 18 },
  disabledButton: { opacity: 0.6 },
});