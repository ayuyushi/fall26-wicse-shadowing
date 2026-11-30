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

type Msg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
};
type OrbState = "idle" | "thinking";

function parseHistory(data: unknown): Msg[] {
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
      id: `history-${index}`,
      role: message.role,
      text: message.text,
      createdAt: message.created_at,
    };
  });
}

async function askAgent(token: string, text: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text }),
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
  const { email, token, signIn, signOut } = useAuth();
  if (email === null || token === null) {
    return (
      <AuthScreen
        onAuthenticated={(signedInEmail, accessToken) => {
          signIn(signedInEmail, accessToken);
          router.replace("/generator");
        }}
      />
    );
  }
  async function handleSignOut() {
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
    } finally {
      signOut();
    }
  }
  return <ChatScreen userId={email} token={token} onSignOut={handleSignOut} />;
}

function ChatScreen({
  userId,
  token,
  onSignOut,
}: {
  userId: string;
  token: string;
  onSignOut: () => void;
}) {
  const { width } = useWindowDimensions();
  const isWideScreen = width >= 900;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [typingMessageId, setTypingMessageId] = useState<string | null>(null);
  const [typingWordCount, setTypingWordCount] = useState(0);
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
  const [showChatHistory, setShowChatHistory] = useState(true);
  const activeRequest = useRef<AbortController | null>(null);
  const chatScroll = useRef<ScrollView | null>(null);
  const finalVoiceTranscript = useRef("");
  const submitVoiceOnStop = useRef(false);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/history`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          throw new Error(`Could not load chat history (HTTP ${response.status}).`);
        }
        return parseHistory(data);
      })
      .then((history) => {
        if (active) setMessages(history);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Could not load chat history:", error);
        const detail = error instanceof Error ? error.message : "Unknown network error.";
        setMessages([{
          id: `history-error-${Date.now()}`,
          role: "assistant",
          text: `I couldn't load your saved chat history. (${detail})`,
          createdAt: new Date().toISOString(),
        }]);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, userId]);

  const typingMessage = messages.find((message) => message.id === typingMessageId);
  const typingTokens = typingMessage?.text.match(/\S+\s*/g) ?? [];
  useEffect(() => {
    if (!typingMessageId) return;
    if (typingWordCount >= typingTokens.length) {
      const timer = setTimeout(() => setTypingMessageId(null), 45);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      setTypingWordCount((count) => count + 1);
    }, 45);
    return () => clearTimeout(timer);
  }, [typingMessageId, typingTokens.length, typingWordCount]);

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
    if (!question || activeRequest.current || historyLoading || typingMessageId) return;
    setMessages((m) => [
      ...m,
      {
        id: `user-${Date.now()}`,
        role: "user",
        text: question,
        createdAt: new Date().toISOString(),
      },
    ]);
    setShowFaq(false);
    setInput("");
    setThinking(true);
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      const reply = await askAgent(token, question, controller.signal);
      const id = `assistant-${Date.now()}`;
      setTypingWordCount(0);
      setTypingMessageId(id);
      setMessages((m) => [
        ...m,
        { id, role: "assistant", text: reply, createdAt: new Date().toISOString() },
      ]);
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      console.error("Chat request failed:", e);
      const detail = e instanceof Error ? e.message : "Unknown network error.";
      setMessages((m) => [
        ...m,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          text: `I couldn't get a response from the backend at ${API_BASE_URL}. Check that the backend and Ollama are running. (${detail})`,
          createdAt: new Date().toISOString(),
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
    setMessages((current) => [
      ...current,
      {
        id: `cancelled-${Date.now()}`,
        role: "assistant",
        text: "Request cancelled.",
        createdAt: new Date().toISOString(),
      },
    ]);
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
        <Text style={[controlTextStyle, { color: colors.secondaryText, textAlign: "center" }]}>
          Your chat history is saved to your account and will be here when you return.
        </Text>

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
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showChatHistory }}
            onPress={() => setShowChatHistory((visible) => !visible)}
            style={[
              styles.historyToggle,
              {
                backgroundColor: highContrast ? colors.surface : "#DDEBFF",
                borderColor: colors.border,
              },
            ]}>
            <Text style={[controlTextStyle, { color: colors.text, fontWeight: "600" }]}>
              {showChatHistory ? "Hide chat history" : "Show chat history"}
            </Text>
          </Pressable>
          <ScrollView
            ref={chatScroll}
            accessibilityLabel="Chat messages and suggested questions"
            onContentSizeChange={() => chatScroll.current?.scrollToEnd({ animated: false })}
            style={styles.chat}
            contentContainerStyle={[
              styles.chatContent,
              isWideScreen && styles.chatContentWide,
            ]}>
            {historyLoading && (
              <Text
                accessibilityLiveRegion="polite"
                style={[controlTextStyle, { color: colors.secondaryText, textAlign: "center" }]}>
                Loading your saved history...
              </Text>
            )}
            {showChatHistory && messages.map((m) => (
              <View
                key={m.id}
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
                  {m.id === typingMessageId
                    ? typingTokens.slice(0, typingWordCount).join("")
                    : m.text}
                </Text>
                <Text
                  style={[
                    controlTextStyle,
                    styles.messageTimestamp,
                    {
                      color: m.role === "user"
                        ? colors.accentText
                        : colors.secondaryText,
                    },
                  ]}>
                  {new Date(m.createdAt).toLocaleString()}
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
              disabled={thinking || historyLoading || typingMessageId !== null || !input.trim()}
              onPress={() => void send(input)}
              style={[
                styles.send,
                { backgroundColor: colors.accent },
                (thinking || historyLoading || typingMessageId !== null || !input.trim()) && styles.disabledButton,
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
  historyToggle: { alignSelf: "center", minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: 16, borderWidth: 1 },
  chip: { padding: 12, borderRadius: 16, borderWidth: 1, alignSelf: "center", minHeight: 44, justifyContent: "center" },
  bubble: { padding: 12, borderRadius: 16, maxWidth: "85%", gap: 4 },
  messageTimestamp: { fontSize: 11, lineHeight: 14, textAlign: "right" },
  pendingRow: { alignItems: "center", gap: 8 },
  cancelButton: { minHeight: 40, justifyContent: "center", borderWidth: 1, borderRadius: 14, paddingHorizontal: 14 },
  orbButton: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, justifyContent: "center", alignItems: "center" },
  inputRow: { flexDirection: "row", paddingVertical: 12, gap: 8, alignItems: "stretch" },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, minHeight: 44 },
  send: { borderRadius: 20, paddingHorizontal: 18, justifyContent: "center", alignItems: "center", minHeight: 44 },
  disabledButton: { opacity: 0.5 },
});