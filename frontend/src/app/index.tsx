import { useEffect, useRef, useState } from "react";
import {
  Animated, Easing, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");
const API_URL = `${API_BASE_URL}/chat`;
const USER_ID = "user_001";

type Msg = { role: "user" | "assistant"; text: string };
type OrbState = "idle" | "thinking";

async function askAgent(text: string): Promise<string> {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: USER_ID, text }),
  });
  if (!res.ok) {
    throw new Error(`Backend returned HTTP ${res.status}.`);
  }
  const data: unknown = await res.json();
  if (
    typeof data !== "object" ||
    data === null ||
    !("reply" in data) ||
    typeof data.reply !== "string"
  ) {
    throw new Error("Backend response did not contain a reply.");
  }
  return data.reply;
}

function Orb({ state }: { state: OrbState }) {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const duration = state === "thinking" ? 500 : 2200;
    const amount = state === "thinking" ? 1.12 : 1.05;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: amount, duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [state]);
  return <Animated.View style={[styles.orb, { transform: [{ scale }] }]} />;
}

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);

  async function send(text: string) {
    const question = text.trim();
    if (!question || thinking) return;
    setMessages((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setThinking(true);
    try {
      const reply = await askAgent(question);
      setMessages((m) => [...m, { role: "assistant", text: reply }]);
    } catch (e) {
      console.error("Chat request failed:", e);
      const detail = e instanceof Error ? e.message : "Unknown network error.";
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text: `I couldn't get a response from the backend at ${API_BASE_URL}. Check that the backend and Ollama are running. (${detail})`,
        },
      ]);
    } finally {
      setThinking(false);
    }
  }

  const suggestions = ["What's my credit score?", "What fees am I paying?", "How can I improve my score?", "What is my monthly subscription cost?", "What is my credit utilization?", "What is my credit history length?", "What is my credit mix?", "What are recent inquiries on my account?"];

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Text style={styles.greeting}>Hi, how can I help you?</Text>
      <View style={styles.orbWrap}>
        <Orb state={thinking ? "thinking" : "idle"} />
      </View>

      <ScrollView style={styles.chat} contentContainerStyle={{ gap: 8, padding: 16 }}>
        {messages.length === 0 &&
          suggestions.map((s) => (
            <Pressable key={s} style={styles.chip} onPress={() => send(s)}>
              <Text style={styles.chipText}>{s}</Text>
            </Pressable>
          ))}
        {messages.map((m, i) => (
          <View key={i} style={[styles.bubble, m.role === "user" ? styles.user : styles.bot]}>
            <Text style={m.role === "user" ? styles.userText : styles.botText}>{m.text}</Text>
          </View>
        ))}
        {thinking && <Text style={styles.hint}>Thinking...</Text>}
      </ScrollView>

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder="Ask about your credit..."
          onSubmitEditing={() => send(input)}
          returnKeyType="send"
        />
        <Pressable style={styles.send} onPress={() => send(input)}>
          <Text style={{ color: "white", fontWeight: "600" }}>Send</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F9FF" },
  greeting: { fontSize: 22, color: "#22277A", textAlign: "center", marginTop: 56 },
  orbWrap: { alignItems: "center", marginVertical: 20 },
  orb: { width: 160, height: 160, borderRadius: 80, backgroundColor: "#4066E0", shadowColor: "#8B93FF", shadowRadius: 30, shadowOpacity: 0.9, shadowOffset: { width: 0, height: 0 } },
  chat: { flex: 1 },
  chip: { backgroundColor: "#DDEBFF", padding: 12, borderRadius: 16, alignSelf: "center" },
  chipText: { color: "#22277A" },
  bubble: { padding: 12, borderRadius: 16, maxWidth: "85%" },
  user: { backgroundColor: "#4066E0", alignSelf: "flex-end" },
  bot: { backgroundColor: "#FFFFFF", alignSelf: "flex-start" },
  userText: { color: "white" },
  botText: { color: "#22277A" },
  hint: { color: "#8B93FF", textAlign: "center" },
  inputRow: { flexDirection: "row", padding: 12, gap: 8 },
  input: { flex: 1, backgroundColor: "white", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10 },
  send: { backgroundColor: "#8B93FF", borderRadius: 20, paddingHorizontal: 18, justifyContent: "center" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, },
});






































/**

import * as Device from 'expo-device';
import { Platform, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AnimatedIcon } from '@/components/animated-icon';
import { HintRow } from '@/components/hint-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { WebBadge } from '@/components/web-badge';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';

function getDevMenuHint() {
  if (Platform.OS === 'web') {
    return <ThemedText type="small">use browser devtools</ThemedText>;
  }
  if (Device.isDevice) {
    return (
      <ThemedText type="small">
        shake device or press <ThemedText type="code">m</ThemedText> in terminal
      </ThemedText>
    );
  }
  const shortcut = Platform.OS === 'android' ? 'cmd+m (or ctrl+m)' : 'cmd+d';
  return (
    <ThemedText type="small">
      press <ThemedText type="code">{shortcut}</ThemedText>
    </ThemedText>
  );
}

export default function HomeScreen() {
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ThemedView style={styles.heroSection}>
          <AnimatedIcon />
          <ThemedText type="title" style={styles.title}>
            Welcome to&nbsp;Expo
          </ThemedText>
        </ThemedView>

        <ThemedText type="code" style={styles.code}>
          get started
        </ThemedText>

        <ThemedView type="backgroundElement" style={styles.stepContainer}>
          <HintRow
            title="Try editing"
            hint={<ThemedText type="code">src/app/index.tsx</ThemedText>}
          />
          <HintRow title="Dev tools" hint={getDevMenuHint()} />
          <HintRow
            title="Fresh start"
            hint={<ThemedText type="code">npm run reset-project</ThemedText>}
          />
        </ThemedView>

        {Platform.OS === 'web' && <WebBadge />}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    flexDirection: 'row',
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    gap: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.three,
    maxWidth: MaxContentWidth,
  },
  heroSection: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: Spacing.four,
    gap: Spacing.four,
  },
  title: {
    textAlign: 'center',
  },
  code: {
    textTransform: 'uppercase',
  },
  stepContainer: {
    gap: Spacing.three,
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
    borderRadius: Spacing.four,
  },
});

**/
