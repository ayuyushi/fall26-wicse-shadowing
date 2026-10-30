import { useEffect, useState } from "react";
import {
  Animated, Easing, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";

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

function Orb({
  state,
  paused,
  color,
}: {
  state: OrbState;
  paused: boolean;
  color: string;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (paused) {
      scale.stopAnimation();
      scale.setValue(1);
      return;
    }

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
  }, [paused, scale, state]);
  return (
    <Animated.View
      accessible={false}
      style={[styles.orb, { backgroundColor: color, transform: [{ scale }] }]}
    />
  );
}

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [orbPaused, setOrbPaused] = useState(false);
  const [dyslexiaFriendly, setDyslexiaFriendly] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [lineSpacing, setLineSpacing] = useState(1.4);

  useSpeechRecognitionEvent("start", () => {
    setListening(true);
    setVoiceError("");
  });
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript.trim();
    if (!transcript) return;
    setInput(transcript);
    if (event.isFinal) {
      setListening(false);
      setVoiceError("");
      void send(transcript);
    }
  });
  useSpeechRecognitionEvent("error", (event) => {
    setListening(false);
    setVoiceError(`Speech recognition error (${event.error}): ${event.message}`);
  });
  useSpeechRecognitionEvent("nomatch", () => {
    setListening(false);
    setVoiceError("I didn't catch that. Please try speaking again.");
  });

  const colors = highContrast
    ? {
        background: "#000000",
        text: "#FFFFFF",
        secondaryText: "#FFFFFF",
        surface: "#1A1A1A",
        surfaceText: "#FFFFFF",
        accent: "#FFFF00",
        accentText: "#000000",
        border: "#FFFFFF",
        orb: "#FFFF00",
      }
    : {
        background: "#F5F9FF",
        text: "#22277A",
        secondaryText: "#22277A",
        surface: "#FFFFFF",
        surfaceText: "#22277A",
        accent: "#4066E0",
        accentText: "#FFFFFF",
        border: "#4066E0",
        orb: "#4066E0",
      };
  const readableFontFamily = dyslexiaFriendly
    ? Platform.select({
        ios: "Verdana",
        web: "Verdana, Arial, sans-serif",
        default: "sans-serif",
      })
    : undefined;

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

  async function toggleVoiceInput() {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
      setVoiceError("Speech recognition isn't available in this browser or on this device.");
      return;
    }

    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setVoiceError("Allow microphone and speech-recognition access to use voice input.");
        return;
      }

      setVoiceError("");
      ExpoSpeechRecognitionModule.start({
        lang: "en-US",
        interimResults: true,
        continuous: false,
        addsPunctuation: true,
        contextualStrings: ["credit score", "APR", "credit utilization"],
      });
    } catch (error) {
      console.error("Could not start speech recognition:", error);
      const detail = error instanceof Error ? error.message : "Unknown error.";
      setVoiceError(`Could not start speech recognition. (${detail})`);
    }
  }

  const suggestions = ["What's my credit score?", "What fees am I paying?", "How can I improve my score?", "What is my monthly subscription cost?", "What is my credit utilization?", "What is my credit history length?", "What is my credit mix?", "What are recent inquiries on my account?"];
  const controlTextStyle = {
    color: colors.text,
    fontFamily: readableFontFamily,
    fontSize: 13 * fontScale,
    letterSpacing: dyslexiaFriendly ? 0.5 : 0,
    lineHeight: 18 * fontScale * lineSpacing,
  };
  const controlButtonStyle = [
    styles.controlButton,
    {
      backgroundColor: highContrast ? colors.surface : "#DDEBFF",
      borderColor: colors.border,
    },
  ];
  const activeControlButtonStyle = [
    styles.controlButton,
    {
      backgroundColor: colors.accent,
      borderColor: colors.border,
    },
  ];
  const controlButtonTextStyle = [
    styles.controlButtonText,
    controlTextStyle,
    { color: colors.text },
  ];

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Text
        accessibilityRole="header"
        style={[
          styles.greeting,
          {
            color: colors.text,
            fontFamily: readableFontFamily,
            fontSize: 22 * fontScale,
            lineHeight: 28 * fontScale * lineSpacing,
            letterSpacing: dyslexiaFriendly ? 0.5 : 0,
          },
        ]}>
        Welcome to LUCI! How can I help you today?
      </Text>

      <View style={styles.accessibilitySettings}>
        <Text
          accessibilityRole="header"
          style={[
            controlTextStyle,
            { color: colors.text, fontWeight: "600", textAlign: "center" },
          ]}>
          Accessibility settings
        </Text>
        <View style={styles.settingsRow}>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Dyslexia-friendly font"
            accessibilityState={{ checked: dyslexiaFriendly }}
            onPress={() => setDyslexiaFriendly((enabled) => !enabled)}
            style={dyslexiaFriendly ? activeControlButtonStyle : controlButtonStyle}>
            <Text style={[
              controlButtonTextStyle,
              dyslexiaFriendly && { color: colors.accentText },
            ]}>
              Dyslexia-friendly font {dyslexiaFriendly ? "On" : "Off"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="High contrast"
            accessibilityState={{ checked: highContrast }}
            onPress={() => setHighContrast((enabled) => !enabled)}
            style={highContrast ? activeControlButtonStyle : controlButtonStyle}>
            <Text style={[
              controlButtonTextStyle,
              highContrast && { color: colors.accentText },
            ]}>High contrast {highContrast ? "On" : "Off"}</Text>
          </Pressable>
        </View>
        <View style={styles.settingsRow}>
          <Text
            accessibilityRole="text"
            style={[controlTextStyle, { color: colors.text }]}>
            Text size {Math.round(fontScale * 100)}%
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out text"
            accessibilityState={{ disabled: fontScale <= 0.9 }}
            disabled={fontScale <= 0.9}
            onPress={() => setFontScale((size) => Math.max(0.9, +(size - 0.1).toFixed(1)))}
            style={controlButtonStyle}>
            <Text style={controlButtonTextStyle}>A−</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in text"
            accessibilityState={{ disabled: fontScale >= 1.5 }}
            disabled={fontScale >= 1.5}
            onPress={() => setFontScale((size) => Math.min(1.5, +(size + 0.1).toFixed(1)))}
            style={controlButtonStyle}>
            <Text style={controlButtonTextStyle}>A+</Text>
          </Pressable>
          <Text style={[controlTextStyle, { color: colors.text }]}>
            Line spacing {lineSpacing.toFixed(1)}x
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease line spacing"
            accessibilityState={{ disabled: lineSpacing <= 1.2 }}
            disabled={lineSpacing <= 1.2}
            onPress={() => setLineSpacing((spacing) => Math.max(1.2, +(spacing - 0.2).toFixed(1)))}
            style={controlButtonStyle}>
            <Text style={controlButtonTextStyle}>−</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase line spacing"
            accessibilityState={{ disabled: lineSpacing >= 2 }}
            disabled={lineSpacing >= 2}
            onPress={() => setLineSpacing((spacing) => Math.min(2, +(spacing + 0.2).toFixed(1)))}
            style={controlButtonStyle}>
            <Text style={controlButtonTextStyle}>+</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.orbWrap}>
        <Orb
          state={thinking ? "thinking" : "idle"}
          paused={orbPaused}
          color={colors.orb}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={orbPaused ? "Resume orb animation" : "Pause orb animation"}
          accessibilityState={{ checked: orbPaused }}
          onPress={() => setOrbPaused((paused) => !paused)}
          style={[
            styles.orbButton,
            { backgroundColor: colors.accent },
          ]}>
          <Text
            style={[
              controlTextStyle,
              { color: highContrast ? colors.accentText : "#FFFFFF", fontWeight: "600" },
            ]}>
            {orbPaused ? "Resume orb animation" : "Pause orb animation"}
          </Text>
        </Pressable>
      </View>

      <ScrollView
        accessibilityLabel="Chat messages and suggested questions"
        style={styles.chat}
        contentContainerStyle={{ gap: 8, padding: 16 }}>
        {messages.length === 0 &&
          suggestions.map((s) => (
            <Pressable
              key={s}
              accessibilityRole="button"
              onPress={() => send(s)}
              style={[
                styles.chip,
                {
                  backgroundColor: highContrast ? colors.surface : "#DDEBFF",
                  borderColor: colors.border,
                },
              ]}>
              <Text
                style={[
                  controlTextStyle,
                  { color: colors.text },
                ]}>
                {s}
              </Text>
            </Pressable>
          ))}
        {messages.map((m, i) => (
          <View
            key={i}
            style={[
              styles.bubble,
              m.role === "user"
                ? {
                    backgroundColor: colors.accent,
                    alignSelf: "flex-end",
                  }
                : {
                    backgroundColor: colors.surface,
                    alignSelf: "flex-start",
                    borderColor: colors.border,
                    borderWidth: highContrast ? 1 : 0,
                  },
            ]}>
            <Text
              style={[
                controlTextStyle,
                {
                  color: m.role === "user" ? colors.accentText : colors.surfaceText,
                },
              ]}>
              {m.text}
            </Text>
          </View>
        ))}
        {thinking && (
          <Text
            accessibilityLiveRegion="polite"
            style={[
              controlTextStyle,
              { color: colors.secondaryText, textAlign: "center" },
            ]}>
            Thinking...
          </Text>
        )}
      </ScrollView>

      {(listening || voiceError.length > 0) && (
        <Text
          accessibilityLiveRegion="polite"
          style={[
            controlTextStyle,
            {
              color: voiceError
                ? (highContrast ? colors.accent : "#B00020")
                : colors.secondaryText,
              textAlign: "center",
              paddingHorizontal: 12,
            },
          ]}>
          {listening ? "Listening... Speak your question." : voiceError}
        </Text>
      )}
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel="Ask about your credit"
          placeholderTextColor={highContrast ? "#FFFFFF" : "#60646C"}
          style={[
            styles.input,
            controlTextStyle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: highContrast ? 1 : 0,
              color: colors.surfaceText,
            },
          ]}
          value={input}
          onChangeText={setInput}
          placeholder="Ask about your credit..."
          onSubmitEditing={() => send(input)}
          returnKeyType="send"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          onPress={() => send(input)}
          style={[styles.send, { backgroundColor: colors.accent }]}>
          <Text
            style={[
              controlTextStyle,
              { color: colors.accentText, fontWeight: "600" },
            ]}>
            Send
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listening ? "Stop voice input" : "Use voice"}
          accessibilityState={{ disabled: thinking, checked: listening }}
          disabled={thinking}
          onPress={() => void toggleVoiceInput()}
          style={[
            styles.send,
            {
              backgroundColor: listening && !highContrast
                ? "#B00020"
                : colors.accent,
            },
            thinking && styles.disabledButton,
          ]}>
          <Text
            style={[
              controlTextStyle,
              { color: colors.accentText, fontWeight: "600" },
            ]}>
            {listening ? "Stop" : "Use voice"}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  greeting: { textAlign: "center", marginTop: 24, marginBottom: 12, paddingHorizontal: 12 },
  accessibilitySettings: { gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  settingsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "center" },
  controlButton: { minHeight: 44, minWidth: 44, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  controlButtonText: { textAlign: "center" },
  orbWrap: { alignItems: "center", marginVertical: 8, gap: 8 },
  orb: { width: 160, height: 160, borderRadius: 80, backgroundColor: "#4066E0", shadowColor: "#8B93FF", shadowRadius: 30, shadowOpacity: 0.9, shadowOffset: { width: 0, height: 0 } },
  chat: { flex: 1 },
  chip: { padding: 12, borderRadius: 16, borderWidth: 1, alignSelf: "center", minHeight: 44, justifyContent: "center" },
  bubble: { padding: 12, borderRadius: 16, maxWidth: "85%" },
  orbButton: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, justifyContent: "center", alignItems: "center" },
  inputRow: { flexDirection: "row", padding: 12, gap: 8, alignItems: "stretch" },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, minHeight: 44 },
  send: { borderRadius: 20, paddingHorizontal: 18, justifyContent: "center", alignItems: "center", minHeight: 44 },
  disabledButton: { opacity: 0.5 },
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
