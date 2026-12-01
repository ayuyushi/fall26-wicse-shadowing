import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { AccessibleText } from "@/components/accessible-text";
import { useAuth } from "@/components/auth-context";
import { useAccessibilityColors } from "@/components/accessibility-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

type HistoryMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
};

function parseHistory(data: unknown): HistoryMessage[] {
  if (
    typeof data !== "object" ||
    data === null ||
    !("messages" in data) ||
    !Array.isArray(data.messages)
  ) {
    throw new Error("Backend response did not contain chat history.");
  }
  return data.messages.map((message, index) => {
    if (
      typeof message !== "object" ||
      message === null ||
      !("role" in message) ||
      (message.role !== "user" && message.role !== "assistant") ||
      !("text" in message) ||
      typeof message.text !== "string" ||
      !("created_at" in message) ||
      typeof message.created_at !== "string" ||
      !Number.isFinite(Date.parse(message.created_at))
    ) {
      throw new Error("Backend returned an invalid chat history message.");
    }
    return {
      id: `admin-history-${index}`,
      role: message.role,
      text: message.text,
      createdAt: message.created_at,
    };
  });
}

export default function AdminUserHistory() {
  const { token, role } = useAuth();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const colors = useAccessibilityColors();
  const isValidRequest = Boolean(token && role === "admin" && typeof email === "string");
  const [messages, setMessages] = useState<HistoryMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token || role !== "admin" || typeof email !== "string") return;
    let active = true;
    fetch(`${API_BASE_URL}/admin/users/${encodeURIComponent(email)}/history`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          throw new Error(`Could not load user history (HTTP ${response.status}).`);
        }
        return parseHistory(data);
      })
      .then((history) => {
        if (active) setMessages(history);
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        console.error("Could not load user chat history:", requestError);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Could not load the user's history.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [email, role, token]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AccessibleText
        accessibilityRole="button"
        onPress={() => router.replace("/admin/users")}
        style={{ color: colors.accent }}>
        Back to users
      </AccessibleText>
      <AccessibleText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Chat history: {email ?? "Unknown user"}
      </AccessibleText>
      {isValidRequest && loading ? (
        <AccessibleText style={{ color: colors.secondaryText }}>
          Loading chat history...
        </AccessibleText>
      ) : null}
      {!isValidRequest || error ? (
        <AccessibleText accessibilityLiveRegion="polite" style={{ color: colors.error }}>
          {isValidRequest ? error : "Administrator access and a valid user are required."}
        </AccessibleText>
      ) : null}
      {isValidRequest && !loading && !error && messages.length === 0 ? (
        <AccessibleText style={{ color: colors.secondaryText }}>
          No chat history for this user.
        </AccessibleText>
      ) : null}
      <ScrollView contentContainerStyle={styles.messages}>
        {messages.map((message) => (
          <View
            key={message.id}
            style={[
              styles.bubble,
              {
                alignSelf: message.role === "user" ? "flex-end" : "flex-start",
                backgroundColor: message.role === "user" ? colors.accent : colors.surface,
                borderColor: colors.border,
              },
            ]}>
            <AccessibleText
              style={{
                color: message.role === "user" ? colors.accentText : colors.text,
              }}>
              {message.text}
            </AccessibleText>
            <AccessibleText
              style={[
                styles.timestamp,
                {
                  color: message.role === "user"
                    ? colors.accentText
                    : colors.secondaryText,
                },
              ]}>
              {new Date(message.createdAt).toLocaleString()}
            </AccessibleText>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: 12, padding: 20 },
  title: { fontSize: 24, fontWeight: "700" },
  messages: { gap: 10, paddingVertical: 8 },
  bubble: { maxWidth: "85%", gap: 6, padding: 12, borderRadius: 14, borderWidth: 1 },
  timestamp: { fontSize: 11, textAlign: "right" },
});
