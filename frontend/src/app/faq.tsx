import { Redirect } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AccessibleText } from "@/components/accessible-text";
import { useAccessibilityColors } from "@/components/accessibility-context";
import { useAuth } from "@/components/auth-context";
import { Page } from "@/components/page";

const FAQS = [
  {
    question: "What can I ask LUCI?",
    answer: "You can ask about your credit score, balance, spending, subscriptions, fees, APR, payments, credit utilization, and ways to improve your credit.",
  },
  {
    question: "Is my LUCI score my official credit score?",
    answer: "No. It is an estimate based on the details in your LUCI account. It is not an official FICO or credit bureau score.",
  },
  {
    question: "How do I change my account details?",
    answer: "Open Update Account, edit your details, then save. Your score is calculated again when you save.",
  },
  {
    question: "How do I use voice input?",
    answer: "On Home, select Use voice and allow microphone access. Speak your question, then select Stop & send. The recording is sent to the LUCI server to be turned into text.",
  },
  {
    question: "Can anyone else see my information?",
    answer: "Your chat history is saved to your account. LUCI administrators can view user chat history and can view and edit account details.",
  },
  {
    question: "Can LUCI make payments or change my bank account?",
    answer: "No. LUCI cannot move money or change your financial accounts.",
  },
  {
    question: "Can LUCI make mistakes?",
    answer: "Yes. Check important numbers against your official account statements. LUCI does not replace advice from a qualified financial professional.",
  },
  {
    question: "How do I change how the app looks?",
    answer: "Select the gear button to use a dyslexia-friendly font or high contrast, change text size and line spacing, or pause the orb.",
  },
];

export default function Faqs() {
  const { token } = useAuth();
  const colors = useAccessibilityColors();
  const [open, setOpen] = useState<string | null>(null);
  if (!token) return <Redirect href="/" />;

  return (
    <Page title="FAQs" subtitle="Select a question to read the answer.">
      {FAQS.map((item) => {
        const expanded = open === item.question;
        return (
          <View
            key={item.question}
            style={[styles.item, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              onPress={() => setOpen(expanded ? null : item.question)}
              style={styles.question}>
              <AccessibleText style={[styles.questionText, { color: colors.text }]}>
                {item.question}
              </AccessibleText>
              <AccessibleText style={[styles.symbol, { color: colors.accent }]}>
                {expanded ? "−" : "+"}
              </AccessibleText>
            </Pressable>
            {expanded ? (
              <AccessibleText style={[styles.answer, { color: colors.secondaryText }]}>
                {item.answer}
              </AccessibleText>
            ) : null}
          </View>
        );
      })}
    </Page>
  );
}

const styles = StyleSheet.create({
  item: { borderRadius: 16, borderWidth: 1 },
  question: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, padding: 16 },
  questionText: { flex: 1, fontSize: 16, fontWeight: "600" },
  symbol: { fontSize: 22, fontWeight: "700" },
  answer: { fontSize: 15, paddingHorizontal: 16, paddingBottom: 16 },
});