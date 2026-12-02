import { router } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Animated, Easing, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from "react-native";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { File } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";
import { AuthScreen } from "@/components/auth-screen";
import { useAuth } from "@/components/auth-context";
import { useAccessibility, useAccessibilityColors } from "@/components/accessibility-context";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");
const API_URL = `${API_BASE_URL}/chat/stream`;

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

async function askAgent(
  token: string,
  text: string,
  signal: AbortSignal,
  onText: (text: string, replace: boolean) => void,
): Promise<string> {
  const res = await expoFetch(API_URL, {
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
  if (!res.body) {
    throw new Error("Backend response did not include a readable stream.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let reply: string | null = null;
  const handleEvent = (block: string) => {
    const dataLine = block.split(/\r?\n/).find((line) => line.startsWith("data: "));
    if (!dataLine) return;
    const event: unknown = JSON.parse(dataLine.slice(6));
    if (typeof event !== "object" || event === null || !("type" in event)) {
      throw new Error("Backend returned an invalid chat stream event.");
    }
    if (
      (event.type === "chunk" || event.type === "replace") &&
      "text" in event &&
      typeof event.text === "string"
    ) {
      onText(event.text, event.type === "replace");
    } else if (event.type === "done" && "reply" in event && typeof event.reply === "string") {
      reply = event.reply;
    } else {
      throw new Error("Backend returned an invalid chat stream event.");
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      handleEvent(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
    }
    if (done) {
      if (buffer.trim()) handleEvent(buffer);
      break;
    }
  }

  if (reply === null) {
    throw new Error("Backend stream ended without a final reply.");
  }
  return reply;
}

async function transcribeAudio(token: string, uri: string): Promise<string> {
  const form = new FormData();
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    form.append("file", blob, "question.webm");
  } else {
    form.append("file", new File(uri) as unknown as Blob);
  }
  const res = await expoFetch(`${API_BASE_URL}/transcribe`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Transcription returned HTTP ${res.status}.`);
  }
  const data = (await res.json()) as { text?: unknown };
  if (typeof data.text !== "string") {
    throw new Error("Backend response did not contain a transcript.");
  }
  return data.text.trim();
}

function Orb({ state, paused, size }: { state: OrbState; paused: boolean; size: number }) {
  const colors = useAccessibilityColors();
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
      style={[
        {
          // Keep all shadow settings together so the web glow stays purple.
          shadowColor: "#8B93FF",
          shadowOpacity: 0.9,
          shadowOffset: { width: 0, height: 0 },
          width: size,
          height: size,
          borderRadius: size / 2,
          shadowRadius: (size * 30) / 190,
          backgroundColor: colors.accent,
          transform: [{ scale }],
        },
      ]}
    />
  );
}

export default function Home() {
  const { email, token, role, signIn, signOut } = useAuth();
  if (email === null || token === null) {
    return (
      <AuthScreen
        onAuthenticated={(signedInEmail, accessToken, role, isNewGoogleUser) => {
          signIn(signedInEmail, accessToken, role);
          router.replace(
            role === "admin"
              ? "/admin"
              : isNewGoogleUser
                ? "/generator"
                : "/",
          );
        }}
      />
    );
  }
  return <ChatScreen userId={email} token={token} />;
}

function ChatScreen({ userId, token }: { userId: string; token: string }) {
  const { width, height } = useWindowDimensions();
  const orbSize = Math.min(190, Math.max(120, height * 0.23));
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
  const [showChat, setShowChat] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [displayName, setDisplayName] = useState(userId.split("@")[0]);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/profile`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { profile?: { user_name?: unknown } | null };
        const saved = data.profile?.user_name;
        // The profile name defaults to the email, so only use a real name.
        if (active && typeof saved === "string" && saved.trim() && !saved.includes("@")) {
          setDisplayName(saved.trim().split(/\s+/)[0]);
        }
      })
      .catch((error: unknown) => console.error("Could not load your name:", error));
    return () => {
      active = false;
    };
  }, [token]);
  const activeRequest = useRef<AbortController | null>(null);
  const chatScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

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
      if (thinking) return;
      const timer = setTimeout(() => setTypingMessageId(null), 45);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      setTypingWordCount((count) => count + 1);
    }, 45);
    return () => clearTimeout(timer);
  }, [thinking, typingMessageId, typingTokens.length, typingWordCount]);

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
    const assistantId = `assistant-${Date.now()}`;
    const createdAt = new Date().toISOString();
    setMessages((m) => [
      ...m,
      {
        id: `user-${Date.now()}`,
        role: "user",
        text: question,
        createdAt,
      },
      {
        id: assistantId,
        role: "assistant",
        text: "",
        createdAt,
      },
    ]);
    setShowChat(true);
    setShowSuggestions(false);
    setInput("");
    setThinking(true);
    setTypingMessageId(assistantId);
    setTypingWordCount(0);
    const controller = new AbortController();
    activeRequest.current = controller;
    let latestReply = "";
    const updateReply = (replyText: string, replace: boolean) => {
      latestReply = replace ? replyText : latestReply + replyText;
      if (replace) setTypingWordCount(0);
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantId
            ? { ...message, text: replace ? replyText : message.text + replyText }
            : message,
        ),
      );
    };
    try {
      const reply = await askAgent(token, question, controller.signal, updateReply);
      if (latestReply !== reply) updateReply(reply, true);
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        setTypingMessageId(null);
        setMessages((current) => current.filter((message) => message.id !== assistantId));
        return;
      }
      console.error("Chat request failed:", e);
      const detail = e instanceof Error ? e.message : "Unknown network error.";
      updateReply(
        `I couldn't get a response from the backend at ${API_BASE_URL}. Check that the backend and Ollama are running. (${detail})`,
        true,
      );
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
    setTypingMessageId(null);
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

  async function startRecording() {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setVoiceError("Allow microphone access to use voice input.");
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setInput("");
    setListening(true);
  }

  async function stopRecordingAndSend() {
    await recorder.stop();
    setListening(false);
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    if (!recorder.uri) {
      throw new Error("No recording was saved.");
    }
    const transcript = await transcribeAudio(token, recorder.uri);
    if (!transcript) {
      setVoiceError("I didn't catch that. Please try speaking again.");
      return;
    }
    setInput(transcript);
    void send(transcript);
  }

  async function toggleVoiceInput() {
    if (voiceBusy) return;
    setVoiceBusy(true);
    setVoiceError("");
    try {
      if (listening) {
        await stopRecordingAndSend();
      } else {
        await startRecording();
      }
    } catch (error) {
      console.error("Voice input failed:", error);
      setListening(false);
      const detail = error instanceof Error ? error.message : "Unknown error.";
      setVoiceError(`Voice input failed. (${detail})`);
    } finally {
      setVoiceBusy(false);
    }
  }

  const suggestions = [
    "What's my credit score?",
    "How can I improve my score?",
    "What fees am I paying?",
    "What is my monthly subscription cost?",
    "What is my credit utilization?",
    "What is my credit history length?",
    "What is my credit mix?",
    "What are recent inquiries on my account?",
  ];
  // The welcome screen stays short. The chat button lists every question.
  const welcomeSuggestions = [
    "What's my credit score?",
    "How can I improve my score?",
    "What fees am I paying?",
    "What is my credit utilization?",
  ];
  const controlTextStyle = {
    color: colors.text,
    fontFamily: readableFontFamily,
    fontSize: 14 * fontScale,
    letterSpacing: dyslexiaFriendly ? 0.5 : 0,
    lineHeight: 18 * fontScale * lineSpacing,
  };
  const titleStyle = [
    controlTextStyle,
    styles.heroTitle,
    {
      fontSize: (width >= 700 ? 34 : 25) * fontScale,
      lineHeight: (width >= 700 ? 38 : 29) * fontScale * lineSpacing,
    },
  ];
  const sendDisabled = thinking || historyLoading || typingMessageId !== null || !input.trim();
  const outline = { backgroundColor: colors.surface, borderColor: colors.border };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.column}>
        {showChat ? (
          <>
            <View style={styles.chatHeader}>
              <Orb state={thinking ? "thinking" : "idle"} paused={orbPaused} size={64} />
              <Text
                accessibilityRole="header"
                style={[controlTextStyle, styles.chatHeaderText]}>
                Chat with LUCI
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showSuggestions }}
                onPress={() => setShowSuggestions((visible) => !visible)}
                style={[styles.pill, outline]}>
                <Text style={controlTextStyle}>
                  {showSuggestions ? "Hide suggested questions" : "See suggested questions"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowChat(false)}
                style={[styles.pill, outline]}>
                <Text style={controlTextStyle}>Back to welcome</Text>
              </Pressable>
            </View>
            {showSuggestions ? (
              <ScrollView
                style={styles.suggestionPanel}
                contentContainerStyle={[styles.suggestions, styles.suggestionPanelContent]}>
                {suggestions.map((suggestion) => (
                  <Pressable
                    key={suggestion}
                    accessibilityRole="button"
                    disabled={thinking || historyLoading || typingMessageId !== null}
                    onPress={() => void send(suggestion)}
                    style={[
                      styles.pill,
                      outline,
                      (thinking || historyLoading || typingMessageId !== null) && styles.disabledButton,
                    ]}>
                    <Text style={controlTextStyle}>{suggestion}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <ScrollView
              ref={chatScroll}
              accessibilityLabel="Chat messages"
              onContentSizeChange={() => chatScroll.current?.scrollToEnd({ animated: false })}
              style={styles.chat}
              contentContainerStyle={styles.chatContent}>
              {historyLoading && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[controlTextStyle, { color: colors.secondaryText, textAlign: "center" }]}>
                  Loading your saved history...
                </Text>
              )}
              {messages.map((m) => (
                <View
                  key={m.id}
                  style={[
                    styles.bubble,
                    m.role === "user"
                      ? { backgroundColor: colors.accent, alignSelf: "flex-end" }
                      : {
                          backgroundColor: colors.surface,
                          alignSelf: "flex-start",
                          borderColor: colors.border,
                          borderWidth: 1,
                        },
                  ]}>
                  <Text
                    style={[
                      controlTextStyle,
                      { color: m.role === "user" ? colors.accentText : colors.surfaceText },
                    ]}>
                    {m.id === typingMessageId
                      ? typingTokens.slice(0, typingWordCount).join("")
                      : m.text}
                  </Text>
                  <Text
                    style={[
                      controlTextStyle,
                      styles.messageTimestamp,
                      { color: m.role === "user" ? colors.accentText : colors.secondaryText },
                    ]}>
                    {new Date(m.createdAt).toLocaleString()}
                  </Text>
                </View>
              ))}
              {thinking && (
                <View style={styles.pendingRow}>
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[controlTextStyle, { color: colors.secondaryText }]}>
                    Thinking...
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={cancelRequest}
                    style={[styles.pill, outline]}>
                    <Text style={controlTextStyle}>Cancel question</Text>
                  </Pressable>
                </View>
              )}
            </ScrollView>
          </>
        ) : (
          <ScrollView style={styles.chat} contentContainerStyle={styles.hero}>
            <Orb state={thinking ? "thinking" : "idle"} paused={orbPaused} size={orbSize} />
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ checked: orbPaused }}
              onPress={() => setOrbPaused((paused) => !paused)}
              style={styles.textButton}>
              <Text style={[controlTextStyle, { color: colors.secondaryText, fontSize: 12 * fontScale }]}>
                {orbPaused ? "Resume orb animation" : "Pause orb animation"}
              </Text>
            </Pressable>
            <View accessible accessibilityRole="header">
              <Text style={titleStyle}>Welcome to LUCI, {displayName}.</Text>
              <Text style={[titleStyle, { color: colors.accent }]}>How can I help you?</Text>
            </View>
            <View style={styles.suggestions}>
              {welcomeSuggestions.map((suggestion) => (
                <Pressable
                  key={suggestion}
                  accessibilityRole="button"
                  disabled={thinking || historyLoading || typingMessageId !== null}
                  onPress={() => void send(suggestion)}
                  style={[styles.pill, outline]}>
                  <Text style={controlTextStyle}>{suggestion}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowChat(true)}
              style={styles.textButton}>
              <Text style={[controlTextStyle, { color: colors.accent, fontWeight: "700" }]}>
                View chat history
              </Text>
            </Pressable>
          </ScrollView>
        )}

        {(listening || voiceBusy || voiceError.length > 0) && (
          <Text
            accessibilityLiveRegion="polite"
            style={[
              controlTextStyle,
              {
                color: voiceError ? colors.error : colors.secondaryText,
                textAlign: "center",
                paddingHorizontal: 12,
              },
            ]}>
            {listening
              ? "Listening... Speak naturally, then tap Stop & send."
              : voiceError || "Processing voice..."}
          </Text>
        )}

        <View style={[styles.composer, outline, { shadowColor: colors.orb }]}>
          <TextInput
            accessibilityLabel="Ask about your credit"
            placeholderTextColor={colors.secondaryText}
            style={[styles.input, controlTextStyle, { color: colors.surfaceText }]}
            value={input}
            onChangeText={setInput}
            placeholder="Ask about your credit..."
            onSubmitEditing={() => send(input)}
            returnKeyType="send"
          />
          <View style={styles.composerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={listening ? "Stop voice input and send" : "Use voice"}
              accessibilityState={{ disabled: thinking || voiceBusy, checked: listening }}
              disabled={thinking || voiceBusy}
              onPress={() => void toggleVoiceInput()}
              style={[
                styles.pill,
                { backgroundColor: colors.soft, borderColor: colors.border },
                listening && { backgroundColor: colors.error },
                (thinking || voiceBusy) && styles.disabledButton,
              ]}>
              <Text
                style={[
                  controlTextStyle,
                  { fontWeight: "600" },
                  listening && { color: highContrast ? "#000000" : "#FFFFFF" },
                ]}>
                {listening ? "Stop & send" : "🎙 Use voice"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              disabled={sendDisabled}
              onPress={() => void send(input)}
              style={[
                styles.pill,
                { backgroundColor: colors.accent, borderColor: colors.accent },
                sendDisabled && styles.disabledButton,
              ]}>
              <Text style={[controlTextStyle, { color: colors.accentText, fontWeight: "700" }]}>
                Send ↑
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", paddingHorizontal: 16 },
  column: { flex: 1, width: "100%", maxWidth: 820, minHeight: 0 },
  hero: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingVertical: 16 },
  heroTitle: { textAlign: "center", fontWeight: "700" },
  suggestions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
  textButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  pill: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 22,
    borderWidth: 1,
  },
  chatHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingVertical: 8 },
  chatHeaderText: { flex: 1, minWidth: 130, fontWeight: "700" },
  suggestionPanel: { flexGrow: 0, maxHeight: 220 },
  suggestionPanelContent: { paddingVertical: 8 },
  chat: { flex: 1 },
  chatContent: { gap: 10, paddingVertical: 12 },
  bubble: { padding: 14, borderRadius: 18, maxWidth: "85%", gap: 4 },
  messageTimestamp: { fontSize: 11, lineHeight: 14, textAlign: "right" },
  pendingRow: { alignItems: "center", gap: 8 },
  composer: {
    marginVertical: 12,
    padding: 12,
    gap: 8,
    borderRadius: 24,
    borderWidth: 1,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  input: { minHeight: 48, paddingHorizontal: 8 },
  composerActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  disabledButton: { opacity: 0.5 },
});