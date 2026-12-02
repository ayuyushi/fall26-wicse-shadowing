import { Redirect } from "expo-router";
import { StyleSheet } from "react-native";
import { AccessibleText } from "@/components/accessible-text";
import { useAccessibilityColors } from "@/components/accessibility-context";
import { useAuth } from "@/components/auth-context";
import { Card, Page } from "@/components/page";

const SECTIONS = [
  {
    title: "What is LUCI?",
    text: "LUCI is an accessible, user-friendly financial credit assistant designed for college students.",
  },
  {
    title: "What you can do",
    text: "Ask questions by typing or speaking, see how your estimated score is calculated, and keep your account details up to date.",
  },
  {
    title: "Built for accessibility",
    text: "Use the gear button to choose a dyslexia-friendly font, turn on high contrast, adjust text size and line spacing, or pause the orb animation.",
  },
  {
    title: "Good to know",
    text: "LUCI is a demo project. Its score is an estimate, not an official credit score, and its answers may contain mistakes. It is not a substitute for professional financial advice.",
  },
];

export default function About() {
  const { token } = useAuth();
  const colors = useAccessibilityColors();
  if (!token) return <Redirect href="/" />;

  return (
    <Page title="About LUCI">
      {SECTIONS.map((section) => (
        <Card key={section.title}>
          <AccessibleText accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
            {section.title}
          </AccessibleText>
          <AccessibleText style={[styles.text, { color: colors.secondaryText }]}>
            {section.text}
          </AccessibleText>
        </Card>
      ))}
    </Page>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: "700" },
  text: { fontSize: 15 },
});