import { Redirect, router, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AccessibleText } from "@/components/accessible-text";
import { useAccessibilityColors } from "@/components/accessibility-context";
import { useAuth } from "@/components/auth-context";
import { Card, Page } from "@/components/page";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

type Profile = Record<string, unknown>;

// data.py currently scores one profile at a time, so these three factors are
// always 0.5. Remove `neutral` from each one after fixing the backend.
const FACTORS = [
  {
    key: "payment_history_score",
    label: "Payment history",
    weight: 0.35,
    neutral: false,
    detail: (p: Profile) => `On-time payments: ${p.on_time_payments}. Late payments: ${p.late_payments}.`,
  },
  {
    key: "utilization_score",
    label: "Credit utilization",
    weight: 0.3,
    neutral: false,
    detail: (p: Profile) =>
      `You're using ${Math.round(Number(p.utilization_ratio) * 100)}% of your credit limit. Lower use raises this factor.`,
  },
  {
    key: "history_length_score",
    label: "Length of credit history",
    weight: 0.15,
    neutral: true,
    detail: (p: Profile) => `Account age: ${p.account_age_months} months.`,
  },
  {
    key: "credit_mix_score",
    label: "Credit mix",
    weight: 0.1,
    neutral: true,
    detail: (p: Profile) => `Open accounts: ${p.num_open_accounts}.`,
  },
  {
    key: "inquiries_score",
    label: "New credit inquiries",
    weight: 0.1,
    neutral: true,
    detail: (p: Profile) => `Hard inquiries in the last 12 months: ${p.hard_inquiries_last_12mo}.`,
  },
];

const TIERS = [
  { name: "Poor", range: "300–579" },
  { name: "Fair", range: "580–669" },
  { name: "Good", range: "670–739" },
  { name: "Very Good", range: "740–799" },
  { name: "Excellent", range: "800–850" },
];

function isScored(profile: unknown): profile is Profile {
  if (typeof profile !== "object" || profile === null) return false;
  const p = profile as Profile;
  return (
    typeof p.risk_score === "number" &&
    FACTORS.every((factor) => typeof p[factor.key] === "number")
  );
}

export default function CreditScore() {
  const { token } = useAuth();
  if (!token) return <Redirect href="/" />;
  return <ScoreDetails token={token} />;
}

function ScoreDetails({ token }: { token: string }) {
  const colors = useAccessibilityColors();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/profile`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Could not load your score (HTTP ${response.status}).`);
        }
        return (await response.json()) as { profile?: unknown };
      })
      .then((data) => {
        if (!active || data.profile === null || data.profile === undefined) return;
        if (!isScored(data.profile)) {
          throw new Error("Your saved score is incomplete. Please update your account.");
        }
        setProfile(data.profile);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Could not load your score.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const score = Number(profile?.risk_score);
  const body = { color: colors.text, fontSize: 15 };
  const muted = { color: colors.secondaryText, fontSize: 14 };
  const heading = [styles.heading, { color: colors.text }];

  return (
    <Page title="My Credit Score" subtitle="See how LUCI calculates your score.">
      {loading ? <AccessibleText style={muted}>Loading your score...</AccessibleText> : null}
      {error ? (
        <AccessibleText accessibilityLiveRegion="polite" style={{ color: colors.error }}>
          {error}
        </AccessibleText>
      ) : null}
      {!loading && !error && !profile ? (
        <Card>
          <AccessibleText style={body}>
            Add your account details to see your score.
          </AccessibleText>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace("/generator" as Href)}
            style={[styles.button, { backgroundColor: colors.accent }]}>
            <AccessibleText style={{ color: colors.accentText, fontWeight: "700" }}>
              Update Account
            </AccessibleText>
          </Pressable>
        </Card>
      ) : null}

      {profile ? (
        <>
          <Card>
            <View style={styles.center}>
              <AccessibleText style={[styles.score, { color: colors.accent }]}>{score}</AccessibleText>
              <AccessibleText style={heading}>{String(profile.risk_tier)}</AccessibleText>
              <AccessibleText style={[muted, styles.centerText]}>
                This is a LUCI estimate. It is not an official FICO or credit bureau score.
              </AccessibleText>
            </View>
            <View
              accessible
              accessibilityLabel={`Score ${score} on a scale from 300 to 850`}
              style={[styles.track, { backgroundColor: colors.soft, borderColor: colors.border }]}>
              <View
                style={[
                  styles.fill,
                  {
                    backgroundColor: colors.accent,
                    width: `${Math.max(0, Math.min(100, ((score - 300) / 550) * 100))}%`,
                  },
                ]}
              />
            </View>
            <View style={styles.between}>
              <AccessibleText style={muted}>300</AccessibleText>
              <AccessibleText style={muted}>850</AccessibleText>
            </View>
          </Card>

          <Card>
            <AccessibleText accessibilityRole="header" style={heading}>
              How it is calculated
            </AccessibleText>
            <AccessibleText style={body}>
              Everyone starts at 300. Five factors can add up to 550 more points.
            </AccessibleText>
            <AccessibleText style={body}>Score = 300 + the points from each factor</AccessibleText>
            <AccessibleText style={muted}>
              Each factor’s points = its rating × its weight × 550. Rounded points may differ
              from the total by a point or two.
            </AccessibleText>
          </Card>

          {FACTORS.map((factor) => {
            const rating = Number(profile[factor.key]);
            const points = Math.round(rating * factor.weight * 550);
            const max = Math.round(factor.weight * 550 * 10) / 10;
            return (
              <Card key={factor.key}>
                <View style={styles.between}>
                  <AccessibleText accessibilityRole="header" style={heading}>
                    {factor.label}
                  </AccessibleText>
                  <AccessibleText style={[styles.points, { color: colors.accentStrong }]}>
                    {points} of {max} points
                  </AccessibleText>
                </View>
                <View style={[styles.track, { backgroundColor: colors.soft, borderColor: colors.border }]}>
                  <View
                    style={[
                      styles.fill,
                      { backgroundColor: colors.accentStrong, width: `${Math.round(rating * 100)}%` },
                    ]}
                  />
                </View>
                <AccessibleText style={body}>
                  Rating {Math.round(rating * 100)}% · Weight {Math.round(factor.weight * 100)}%
                </AccessibleText>
                <AccessibleText style={muted}>{factor.detail(profile)}</AccessibleText>
                {factor.neutral ? (
                  <AccessibleText style={muted}>
                    Demo limitation: this factor currently uses a fixed 50% rating, so your entry
                    does not change your score yet.
                  </AccessibleText>
                ) : null}
              </Card>
            );
          })}

          <Card>
            <AccessibleText accessibilityRole="header" style={heading}>Score ranges</AccessibleText>
            {TIERS.map((tier) => {
              const current = tier.name === profile.risk_tier;
              return (
                <View
                  key={tier.name}
                  style={[styles.tier, current && { backgroundColor: colors.soft, borderColor: colors.border }]}>
                  <AccessibleText style={[body, current && { fontWeight: "700" }]}>
                    {tier.name}{current ? " (you)" : ""}
                  </AccessibleText>
                  <AccessibleText style={body}>{tier.range}</AccessibleText>
                </View>
              );
            })}
          </Card>
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", gap: 6 },
  centerText: { textAlign: "center" },
  score: { fontSize: 56, fontWeight: "800" },
  heading: { fontSize: 18, fontWeight: "700" },
  points: { fontSize: 14, fontWeight: "700" },
  track: { height: 14, borderRadius: 7, borderWidth: 1, overflow: "hidden" },
  fill: { height: "100%" },
  between: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  tier: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "transparent",
  },
  button: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 24 },
});