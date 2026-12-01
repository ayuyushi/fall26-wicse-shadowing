import { router } from "expo-router";
import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AccessibleText } from "@/components/accessible-text";
import { useAuth } from "@/components/auth-context";
import { useAccessibilityColors } from "@/components/accessibility-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

export default function AdminDashboard() {
  const { email, token, role, signOut } = useAuth();
  const colors = useAccessibilityColors();

  useEffect(() => {
    if (!token || role !== "admin") {
      router.replace("/");
    }
  }, [role, token]);

  async function logOut() {
    if (token) {
      try {
        const response = await fetch(`${API_BASE_URL}/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) {
          console.error(`Could not revoke the login session (HTTP ${response.status}).`);
        }
      } catch (error) {
        console.error("Could not revoke the login session:", error);
      }
    }
    signOut();
    router.replace("/");
  }

  if (!token || role !== "admin") {
    return null;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AccessibleText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        LUCI Admin
      </AccessibleText>
      <AccessibleText style={{ color: colors.secondaryText }}>
        Signed in as {email}
      </AccessibleText>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/admin/users")}
        style={[styles.button, { backgroundColor: colors.accent }]}>
        <AccessibleText style={{ color: colors.accentText, fontWeight: "700" }}>
          View users
        </AccessibleText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace("/")}
        style={[styles.button, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <AccessibleText style={{ color: colors.text, fontWeight: "700" }}>
          Test LUCI
        </AccessibleText>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => void logOut()} style={styles.linkButton}>
        <AccessibleText style={{ color: colors.accent }}>Log out</AccessibleText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  title: { fontSize: 28, fontWeight: "700", textAlign: "center" },
  button: {
    minWidth: 240,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    borderRadius: 14,
    borderWidth: 1,
  },
  linkButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16 },
});
