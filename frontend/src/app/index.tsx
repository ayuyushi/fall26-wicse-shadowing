import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Animated, Easing, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from "react-native";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { AuthScreen } from "@/components/auth-screen";
import { useAuth } from "@/components/auth-context";
import { useAccessibility, useAccessibilityColors } from "@/components/accessibility-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");
const API_URL = `${API_BASE_URL}/chat`;

type Msg = { role: "user" | "assistant"; text: string };
type OrbState = "idle" | "thinking";

async function askAgent(userId: string, text: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: userId, text }),
    signal,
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
  const { email, signIn, signOut } = useAuth();
  if (email === null) {
    return <AuthScreen onAuthenticated={signIn} />;
  }
  return <ChatScreen userId={email} onSignOut={signOut} />;
}

function ChatScreen({
  userId,
  onSignOut,
}: {
  userId: string;
  onSignOut: () => void;
}) {
  const { width } = useWindowDimensions();
  const isWideScreen = width >= 900;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const {
    dyslexiaFriendly,
    highContrast,
    fontScale,
    lineSpacing,
    orbPaused,
    setOrbPaused,
  } = useAccessibility();
  const colors = useAccessibilityColors();
  const [showFaq, setShowFaq] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const finalVoiceTranscript = useRef("");
  const submitVoiceOnStop = useRef(false);

  useSpeechRecognitionEvent("start", () => {
    setListening(true);
    setVoiceError("");
  });
  useSpeechRecognitionEvent("end", () => {
    setListening(false);
    if (submitVoiceOnStop.current) {
      submitVoiceOnStop.current = false;
      const transcript = finalVoiceTranscript.current.trim();
      finalVoiceTranscript.current = "";
      if (transcript) {
        void send(transcript);
      } else {
        setVoiceError("I didn't catch that. Please try speaking again.");
      }
    }
  });
  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results.map((result) => result.transcript).join(" ").trim();
    if (!transcript) return;
    if (event.isFinal) {
      const previous = finalVoiceTranscript.current;
      const normalizedPrevious = previous.toLowerCase();
      const normalizedTranscript = transcript.toLowerCase();
      const combined = !previous
        ? transcript
        : normalizedTranscript.startsWith(normalizedPrevious)
          ? transcript
          : normalizedPrevious.endsWith(normalizedTranscript)
            ? previous
            : `${previous} ${transcript}`;
      finalVoiceTranscript.current = combined;
      setInput(combined);
    } else {
      setInput([finalVoiceTranscript.current, transcript].filter(Boolean).join(" "));
    }
  });
  useSpeechRecognitionEvent("error", (event) => {
    setListening(false);
    submitVoiceOnStop.current = false;
    setVoiceError(`Speech recognition error (${event.error}): ${event.message}`);
  });
  useSpeechRecognitionEvent("nomatch", () => {
    setListening(false);
    submitVoiceOnStop.current = false;
    setVoiceError("I didn't catch that. Please try speaking again.");
  });

  const readableFontFamily = dyslexiaFriendly
    ? Platform.select({
        ios: "Verdana",
        web: "Verdana, Arial, sans-serif",
        default: "sans-serif",
      })
    : undefined;

  async function send(text: string) {
    const question = text.trim();
    if (!question || activeRequest.current) return;
    setMessages((m) => [...m, { role: "user", text: question }]);
    setShowFaq(false);
    setInput("");
    setThinking(true);
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      const reply = await askAgent(userId, question, controller.signal);
      setMessages((m) => [...m, { role: "assistant", text: reply }]);
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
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
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setThinking(false);
      }
    }
  }

  function cancelRequest() {
    if (!activeRequest.current) return;
    activeRequest.current.abort();
    activeRequest.current = null;
    setThinking(false);
    setMessages((current) => [...current, { role: "assistant", text: "Request cancelled." }]);
  }

  async function toggleVoiceInput() {
    if (listening) {
      submitVoiceOnStop.current = true;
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
      setInput("");
      finalVoiceTranscript.current = "";
      submitVoiceOnStop.current = false;
      ExpoSpeechRecognitionModule.start({
        lang: "en-US",
        interimResults: true,
        continuous: true,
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
  return (
    <KeyboardAvoidingView
      style={[
        styles.screen,
        { backgroundColor: colors.background },
        isWideScreen && styles.screenWide,
      ]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Text
        accessibilityRole="header"
        style={[
          styles.greeting,
          isWideScreen && styles.greetingWide,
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
        <View style={styles.topActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/generator")}
            style={[
              styles.topActionButton,
              {
                backgroundColor: highContrast ? colors.surface : "#DDEBFF",
                borderColor: colors.border,
                borderWidth: highContrast ? 1 : 0,
              },
            ]}>
            <Text style={[controlTextStyle, styles.topActionText, { color: colors.text }]}>
              Update Profile
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onSignOut}
            style={[
              styles.topActionButton,
              {
                backgroundColor: highContrast ? colors.surface : "#DDEBFF",
                borderColor: colors.border,
                borderWidth: highContrast ? 1 : 0,
              },
            ]}>
            <Text style={[controlTextStyle, styles.topActionText, { color: colors.text }]}>
              Log out
            </Text>
          </Pressable>
        </View>

      <View style={[styles.mainContent, isWideScreen && styles.mainContentWide]}>
        <View
          style={[
            styles.leftColumn,
            isWideScreen && styles.leftColumnWide,
          ]}>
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
                  { color: colors.accentText, fontWeight: "600" },
                ]}>
                {orbPaused ? "Resume orb animation" : "Pause orb animation"}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={[styles.conversation, isWideScreen && styles.conversationWide]}>
          <ScrollView
            accessibilityLabel="Chat messages and suggested questions"
            style={styles.chat}
            contentContainerStyle={[
              styles.chatContent,
              isWideScreen && styles.chatContentWide,
            ]}>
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
              <View style={styles.pendingRow}>
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    controlTextStyle,
                    { color: colors.secondaryText, textAlign: "center" },
                  ]}>
                  Thinking...
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={cancelRequest}
                  style={[styles.cancelButton, { borderColor: colors.border }]}>
                  <Text style={[controlTextStyle, { color: colors.text }]}>
                    Cancel question
                  </Text>
                </Pressable>
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showFaq }}
              onPress={() => setShowFaq((visible) => !visible)}
              style={[
                styles.chip,
                {
                  backgroundColor: highContrast ? colors.surface : "#DDEBFF",
                  borderColor: colors.border,
                },
              ]}>
              <Text style={[controlTextStyle, { color: colors.text, fontWeight: "600" }]}>
                {showFaq ? "Hide frequently asked questions" : "See frequently asked questions"}
              </Text>
            </Pressable>
            {showFaq &&
              suggestions.map((suggestion) => (
                <Pressable
                  key={suggestion}
                  accessibilityRole="button"
                  onPress={() => void send(suggestion)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: highContrast ? colors.surface : "#DDEBFF",
                      borderColor: colors.border,
                    },
                  ]}>
                  <Text style={[controlTextStyle, { color: colors.text }]}>
                    {suggestion}
                  </Text>
                </Pressable>
              ))}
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
              {listening
                ? "Listening... Speak naturally, then tap Stop & send."
                : voiceError}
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
              disabled={thinking || !input.trim()}
              onPress={() => void send(input)}
              style={[
                styles.send,
                { backgroundColor: colors.accent },
                (thinking || !input.trim()) && styles.disabledButton,
              ]}>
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
              accessibilityLabel={listening ? "Stop voice input and send" : "Use voice"}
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
                {listening ? "Stop & send" : "Use voice"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16 },
  screenWide: { width: "100%", paddingHorizontal: 32 },
  greeting: { textAlign: "center", marginTop: 24, marginBottom: 12, paddingHorizontal: 12, paddingVertical: 12 },
  greetingWide: { marginTop: 28, marginBottom: 20 },
  topActions: { flexDirection: "row", justifyContent: "center", gap: 8, marginBottom: 8 },
  topActionButton: { minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: 16, backgroundColor: "#DDEBFF" },
  topActionText: { color: "#3158D4", fontSize: 13, fontWeight: "600" },
  mainContent: { flex: 1, minHeight: 0 },
  mainContentWide: { flexDirection: "row", gap: 32 },
  leftColumn: { gap: 8 },
  leftColumnWide: { flex: 1, justifyContent: "space-between", paddingBottom: 20 },
  conversation: { flex: 1, minHeight: 0 },
  conversationWide: { flex: 1.15 },
  orbWrap: { alignItems: "center", marginVertical: 8, gap: 12 },
  orb: { width: 190, height: 190, borderRadius: 95, backgroundColor: "#4066E0", shadowColor: "#8B93FF", shadowRadius: 30, shadowOpacity: 0.9, shadowOffset: { width: 0, height: 0 } },
  chat: { flex: 1 },
  chatContent: { gap: 8, padding: 12 },
  chatContentWide: { alignItems: "flex-end", justifyContent: "center", flexGrow: 1, paddingHorizontal: 24 },
  chip: { padding: 12, borderRadius: 16, borderWidth: 1, alignSelf: "center", minHeight: 44, justifyContent: "center" },
  bubble: { padding: 12, borderRadius: 16, maxWidth: "85%" },
  pendingRow: { alignItems: "center", gap: 8 },
  cancelButton: { minHeight: 40, justifyContent: "center", borderWidth: 1, borderRadius: 14, paddingHorizontal: 14 },
  orbButton: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, justifyContent: "center", alignItems: "center" },
  inputRow: { flexDirection: "row", paddingVertical: 12, gap: 8, alignItems: "stretch" },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, minHeight: 44 },
  send: { borderRadius: 20, paddingHorizontal: 18, justifyContent: "center", alignItems: "center", minHeight: 44 },
  disabledButton: { opacity: 0.5 },
});