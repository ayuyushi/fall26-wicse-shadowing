import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AccessibleText } from "@/components/accessible-text";
import { useAuth } from "@/components/auth-context";
import { useAccessibilityColors } from "@/components/accessibility-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

type AdminUser = { email: string; user_name: string };

function parseUsers(data: unknown): AdminUser[] {
  if (
    typeof data !== "object" ||
    data === null ||
    !("users" in data) ||
    !Array.isArray(data.users)
  ) {
    throw new Error("Backend response did not contain a user list.");
  }
  return data.users.map((user) => {
    if (
      typeof user !== "object" ||
      user === null ||
      !("email" in user) ||
      typeof user.email !== "string" ||
      !("user_name" in user) ||
      typeof user.user_name !== "string"
    ) {
      throw new Error("Backend returned an invalid user.");
    }
    return { email: user.email, user_name: user.user_name };
  });
}

export default function AdminUsers() {
  const { token, role } = useAuth();
  const colors = useAccessibilityColors();
  const isAdminSession = Boolean(token && role === "admin");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token || role !== "admin") return;
    let active = true;
    fetch(`${API_BASE_URL}/admin/users`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          throw new Error(`Could not load users (HTTP ${response.status}).`);
        }
        return parseUsers(data);
      })
      .then((data) => {
        if (active) setUsers(data);
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        console.error("Could not load admin user list:", requestError);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Could not load the user list.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [role, token]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Pressable onPress={() => router.replace("/admin")} style={styles.backButton}>
        <AccessibleText style={{ color: colors.accent }}>Back to admin home</AccessibleText>
      </Pressable>
      <AccessibleText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Users
      </AccessibleText>
      {isAdminSession && loading ? (
        <AccessibleText style={{ color: colors.secondaryText }}>Loading users...</AccessibleText>
      ) : null}
      {!isAdminSession || error ? (
        <AccessibleText accessibilityLiveRegion="polite" style={{ color: colors.error }}>
          {isAdminSession ? error : "Administrator access required."}
        </AccessibleText>
      ) : null}
      {isAdminSession && !loading && !error && users.length === 0 ? (
        <AccessibleText style={{ color: colors.secondaryText }}>No standard users yet.</AccessibleText>
      ) : null}
      <ScrollView style={styles.table} contentContainerStyle={styles.tableContent}>
        {users.map((user) => (
          <View
            key={user.email}
            style={[
              styles.row,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}>
            <View style={styles.identity}>
              <AccessibleText style={[styles.userName, { color: colors.text }]}>
                {user.user_name}
              </AccessibleText>
              <AccessibleText style={{ color: colors.secondaryText }}>
                {user.email}
              </AccessibleText>
            </View>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: "/admin/history",
                    params: { email: user.email },
                  })
                }
                style={[styles.actionButton, { backgroundColor: colors.accent }]}>
                <AccessibleText style={{ color: colors.accentText, fontWeight: "600" }}>
                  Chat history
                </AccessibleText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.push({
                    pathname: "/generator",
                    params: { adminEmail: user.email },
                  })
                }
                style={[
                  styles.actionButton,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}>
                <AccessibleText style={{ color: colors.text, fontWeight: "600" }}>
                  Edit profile
                </AccessibleText>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: 12, padding: 20 },
  backButton: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  title: { fontSize: 28, fontWeight: "700" },
  table: { flex: 1 },
  tableContent: { gap: 10, paddingVertical: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    padding: 16,
    borderWidth: 1,
    borderRadius: 14,
  },
  identity: { flex: 1, gap: 4 },
  userName: { fontSize: 16, fontWeight: "700" },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 },
  actionButton: {
    minHeight: 40,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
});
