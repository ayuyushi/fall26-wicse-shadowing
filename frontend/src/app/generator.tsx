import { router, useLocalSearchParams, type Href } from "expo-router";
import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AuthScreen } from "@/components/auth-screen";
import { useAuth } from "@/components/auth-context";
import { AccessibleText, AccessibleTextInput } from "@/components/accessible-text";
import { useAccessibility, useAccessibilityColors } from "@/components/accessibility-context";
import { COUNTRY_OPTIONS } from "@/components/countries";

const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

type NumericFieldKey =
  | "account_age_months"
  | "credit_history_months"
  | "credit_limit"
  | "current_balance"
  | "on_time_payments"
  | "late_payments"
  | "num_open_accounts"
  | "hard_inquiries_last_12mo"
  | "avg_monthly_spend"
  | "annual_fee"
  | "apr"
  | "rewards_rate"
  | "age"
  | "annual_income"
  | "num_cards"
  | "subscriptions_monthly";

type ProfileForm = Record<NumericFieldKey, string> & {
  user_name: string;
  country: string;
  account_status: string;
  autopay_on: boolean;
  credit_account_types: CreditAccountType[];
  subscription_details: string;
};

type CreditAccountType =
  | "credit_card"
  | "student_loan"
  | "auto_loan"
  | "mortgage"
  | "personal_loan"
  | "other_credit";

type NumericField = {
  key: NumericFieldKey;
  label: string;
  description: string;
  keyboardType: "numeric" | "decimal-pad";
  integer: boolean;
};

type PreviewRow = {
  user_id: string;
  user_name: string;
  credit_score: number;
  risk_tier: string;
  account_status: string;
};

type DropdownOption = {
  label: string;
  value: string;
  description?: string;
};

const ACCOUNT_STATUS_OPTIONS: DropdownOption[] = [
  {
    label: "In good standing",
    value: "good",
    description: "Payments are up to date and within the limit.",
  },
  {
    label: "Behind on payments",
    value: "past_due",
    description: "The last payment due date was missed.",
  },
  {
    label: "Over the credit limit",
    value: "over_limit",
    description: "The balance is higher than the credit limit.",
  },
];



const CREDIT_ACCOUNT_TYPES: { label: string; value: CreditAccountType }[] = [
  { label: "Credit card", value: "credit_card" },
  { label: "Student loan", value: "student_loan" },
  { label: "Auto loan", value: "auto_loan" },
  { label: "Mortgage", value: "mortgage" },
  { label: "Personal loan", value: "personal_loan" },
  { label: "Other credit account", value: "other_credit" },
];

const INITIAL_FORM: Omit<ProfileForm, "user_name"> = {
  account_age_months: "24",
  credit_history_months: "36",
  credit_limit: "3000",
  current_balance: "750",
  on_time_payments: "24",
  late_payments: "1",
  num_open_accounts: "2",
  hard_inquiries_last_12mo: "1",
  avg_monthly_spend: "350",
  annual_fee: "95",
  apr: "19.99",
  rewards_rate: "1.5",
  age: "21",
  country: "US",
  annual_income: "25000",
  num_cards: "1",
  account_status: "good",
  autopay_on: true,
  subscriptions_monthly: "25",
  subscription_details: "",
  credit_account_types: ["credit_card", "student_loan"],
};

const NUMERIC_FIELDS: NumericField[] = [
  {
    key: "account_age_months",
    label: "Account age (months)",
    description: "How many months has the account been open?",
    keyboardType: "numeric",
    integer: true,
  },
  {
    key: "credit_limit",
    label: "Credit limit ($)",
    description: "The maximum amount of credit available on this account.",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "current_balance",
    label: "Current balance ($)",
    description: "The amount currently owed on this account.",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "on_time_payments",
    label: "On-time payments",
    description: "The number of payments made by their due dates.",
    keyboardType: "numeric",
    integer: true,
  },
  {
    key: "late_payments",
    label: "Late payments",
    description: "The number of payments made after their due dates.",
    keyboardType: "numeric",
    integer: true,
  },
  {
    key: "num_open_accounts",
    label: "Open credit accounts",
    description: "How many credit accounts do you currently have open?",
    keyboardType: "numeric",
    integer: true,
  },
  {
    key: "hard_inquiries_last_12mo",
    label: "Hard inquiries (last 12 months)",
    description: "Credit checks from applications made in the past year.",
    keyboardType: "numeric",
    integer: true,
  },
  {
    key: "avg_monthly_spend",
    label: "Average monthly spend ($)",
    description: "The average amount charged to the account each month.",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "annual_fee",
    label: "Annual fee ($)",
    description: "The yearly fee charged for holding this card.",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "apr",
    label: "APR (%)",
    description: "The card's annual percentage rate for borrowing.",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "rewards_rate",
    label: "Rewards rate",
    description: "The rewards earned per dollar spent (for example, 1.5 points).",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "age",
    label: "Age (years)",
    description: "Enter your age.",
    keyboardType: "numeric",
    integer: true,
  },
  {
    key: "annual_income",
    label: "Annual income ($)",
    description: "Enter your estimated annual income.",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "num_cards",
    label: "Number of cards",
    description: "How many credit cards you have?",
    keyboardType: "numeric",
    integer: true,
  },
  {
    key: "subscriptions_monthly",
    label: "Monthly subscriptions ($)",
    description: "The total cost of subscriptions in a typical month.",
    keyboardType: "decimal-pad",
    integer: false,
  },
  {
    key: "credit_history_months",
    label: "Oldest credit account age (months)",
    description: "How many months ago was your first credit account opened?",
    keyboardType: "numeric",
    integer: true,
  },
];

function isPreviewRow(value: unknown): value is PreviewRow {
  if (typeof value !== "object" || value === null) return false;
  return (
    "user_id" in value &&
    typeof value.user_id === "string" &&
    "user_name" in value &&
    typeof value.user_name === "string" &&
    "credit_score" in value &&
    typeof value.credit_score === "number" &&
    "risk_tier" in value &&
    typeof value.risk_tier === "string" &&
    "account_status" in value &&
    typeof value.account_status === "string"
  );
}

function getValidationMessage(data: unknown): string {
  if (typeof data !== "object" || data === null || !("detail" in data)) {
    return "Check the entered values and try again.";
  }
  const detail = data.detail;
  if (typeof detail === "string") return detail;
  if (!Array.isArray(detail)) return "Check the entered values and try again.";

  const messages = detail.map((item) => {
    if (typeof item !== "object" || item === null || !("msg" in item)) return "";
    const message = typeof item.msg === "string" ? item.msg : "";
    const field =
      "loc" in item && Array.isArray(item.loc) && typeof item.loc[item.loc.length - 1] === "string"
        ? item.loc[item.loc.length - 1]
        : "";
    const label = field
      ? field.replace(/_/g, " ").replace(/^\w/, (letter: string) => letter.toUpperCase())
      : "";
    return [label, message].filter(Boolean).join(": ");
  });
  return messages.filter(Boolean).join(" ") || "Check the entered values and try again.";
}

function DropdownField({
  label,
  description,
  value,
  options,
  onChange,
}: {
  label: string;
  description: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const colors = useAccessibilityColors();
  const selectedOption = options.find((option) => option.value === value);
  const searchable = options.length > 10;
  const visibleOptions = options.filter((option) =>
    option.label.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <View style={styles.fieldGroup}>
      <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
        {label}
      </AccessibleText>
      <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
        {description}
      </AccessibleText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((open) => !open)}
        style={[
          styles.input,
          styles.dropdownButton,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}>
        <AccessibleText style={{ color: colors.text }}>
          {selectedOption?.label ?? "Choose an option"}  ▾
        </AccessibleText>
      </Pressable>
      {expanded && searchable ? (
        <AccessibleTextInput
          accessibilityLabel={`Search ${label}`}
          onChangeText={setSearch}
          placeholder="Type to search"
          placeholderTextColor={colors.secondaryText}
          style={[
            styles.input,
            { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text },
          ]}
          value={search}
        />
      ) : null}
      {expanded ? (
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          accessibilityRole="radiogroup"
          style={[
            styles.dropdownOptions,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}>
          {visibleOptions.map((option) => {
            const selected = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => {
                  onChange(option.value);
                  setExpanded(false);
                  setSearch("");
                }}
                style={[
                  styles.dropdownOption,
                  selected && { backgroundColor: colors.accent },
                ]}>
                <AccessibleText
                  style={{
                    color: selected ? colors.accentText : colors.text,
                    fontWeight: selected ? "700" : "500",
                  }}>
                  {option.label}
                </AccessibleText>
                {option.description ? (
                  <AccessibleText
                    style={{
                      color: selected ? colors.accentText : colors.secondaryText,
                    }}>
                    {option.description}
                  </AccessibleText>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

export default function DataGenerator() {
  const { email, token, role, signIn } = useAuth();
  const { adminEmail } = useLocalSearchParams<{ adminEmail?: string }>();
  if (email === null || token === null) {
    return (
      <AuthScreen
        onAuthenticated={(signedInEmail, accessToken, signedInRole, isNewGoogleUser) => {
          signIn(signedInEmail, accessToken, signedInRole);
          router.replace(
            signedInRole === "admin"
              ? "/admin"
              : isNewGoogleUser
                ? "/generator"
                : "/",
          );
        }}
      />
    );
  }
  const isAdminEditing = role === "admin" && typeof adminEmail === "string";
  return (
    <ProfileEditor
      key={`${isAdminEditing ? "admin" : "user"}:${isAdminEditing ? adminEmail : email}`}
      email={isAdminEditing ? adminEmail : email}
      token={token}
      isAdminEditing={isAdminEditing}
    />
  );
}

function ProfileEditor({
  email,
  token,
  isAdminEditing,
}: {
  email: string;
  token: string;
  isAdminEditing: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { highContrast } = useAccessibility();
  const colors = useAccessibilityColors();
  const [form, setForm] = useState<ProfileForm>(() => ({
    ...INITIAL_FORM,
    user_name: email,
  }));
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const path = isAdminEditing
      ? `/admin/users/${encodeURIComponent(email)}/profile`
      : "/profile";
    fetch(`${API_BASE_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) {
          throw new Error(`Could not load profile (HTTP ${response.status}).`);
        }
        return data;
      })
      .then((data: unknown) => {
        if (
          !active ||
          typeof data !== "object" ||
          data === null ||
          !("profile" in data) ||
          data.profile === null
        ) {
          return;
        }
        if (typeof data.profile !== "object" || Array.isArray(data.profile)) {
          throw new Error("Backend returned an invalid saved profile.");
        }
        const saved = data.profile as Record<string, unknown>;
        setForm((current) => {
          const next = { ...current, user_name: email };
          for (const field of NUMERIC_FIELDS) {
            const value = saved[field.key];
            if (typeof value === "number" || typeof value === "string") {
              next[field.key] = String(value);
            }
          }
          if (typeof saved.user_name === "string") next.user_name = saved.user_name;
          if (typeof saved.country === "string") next.country = saved.country;
          if (typeof saved.account_status === "string") {
            next.account_status = saved.account_status;
          }
          if (typeof saved.autopay_on === "boolean") {
            next.autopay_on = saved.autopay_on;
          }
          if (typeof saved.subscription_details === "string") {
            next.subscription_details = saved.subscription_details;
          }
          if (Array.isArray(saved.credit_account_types)) {
            next.credit_account_types = saved.credit_account_types.filter(
              (value): value is CreditAccountType =>
                typeof value === "string" &&
                CREDIT_ACCOUNT_TYPES.some((option) => option.value === value),
            );
          }
          return next;
        });
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        console.error("Could not load profile:", requestError);
        setProfileLoadFailed(true);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Could not load the saved profile.",
        );
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [email, isAdminEditing, token]);

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timeout);
  }, [toast]);

  function updateField(key: NumericFieldKey, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function parseNumber(key: NumericFieldKey): number {
    const field = NUMERIC_FIELDS.find((item) => item.key === key);
    const rawValue = form[key].trim();
    const value = Number(rawValue);
    if (!rawValue || !Number.isFinite(value)) {
      throw new Error(`${field?.label ?? key} must be a number.`);
    }
    if (field?.integer && !Number.isInteger(value)) {
      throw new Error(`${field.label} must be a whole number.`);
    }
    return value;
  }

  async function generate() {
    setError("");
    setPreview([]);

    let profile: Record<string, number | string | boolean | string[]>;
    try {
      const country = form.country.trim();
      const accountStatus = form.account_status.trim();
      const userName = form.user_name.trim();
      if (!userName) throw new Error("Name is required.");
      if (!country) throw new Error("Country is required.");
      if (!["good", "past_due", "over_limit"].includes(accountStatus)) {
        throw new Error("Account status must be good, past_due, or over_limit.");
      }

      profile = {
        user_name: userName,
        account_age_months: parseNumber("account_age_months"),
        credit_history_months: parseNumber("credit_history_months"),
        credit_account_types: form.credit_account_types,
        credit_limit: parseNumber("credit_limit"),
        current_balance: parseNumber("current_balance"),
        on_time_payments: parseNumber("on_time_payments"),
        late_payments: parseNumber("late_payments"),
        num_open_accounts: parseNumber("num_open_accounts"),
        hard_inquiries_last_12mo: parseNumber("hard_inquiries_last_12mo"),
        avg_monthly_spend: parseNumber("avg_monthly_spend"),
        annual_fee: parseNumber("annual_fee"),
        apr: parseNumber("apr"),
        rewards_rate: parseNumber("rewards_rate"),
        age: parseNumber("age"),
        country,
        annual_income: parseNumber("annual_income"),
        num_cards: parseNumber("num_cards"),
        account_status: accountStatus,
        autopay_on: form.autopay_on,
        subscriptions_monthly: form.subscriptions_monthly.trim()
          ? parseNumber("subscriptions_monthly")
          : 0,
        subscription_details: form.subscription_details.trim(),
      };
    } catch (validationError) {
      setToast(
        `Invalid input: ${
          validationError instanceof Error
            ? validationError.message
            : "Check the entered values and try again."
        }`,
      );
      return;
    }

    setBusy(true);
    try {
      const path = isAdminEditing
        ? `/admin/users/${encodeURIComponent(email)}/profile`
        : "/generate-data";
      const response = await fetch(`${API_BASE_URL}${path}`, {
        method: isAdminEditing ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(profile),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        if (response.status === 422) {
          setToast(`Invalid input: ${getValidationMessage(data)}`);
          return;
        }
        const detail =
          typeof data === "object" && data !== null && "detail" in data
            ? JSON.stringify(data.detail)
            : `HTTP ${response.status}`;
        throw new Error(detail);
      }
      if (
        typeof data !== "object" ||
        data === null ||
        !("preview" in data) ||
        !Array.isArray(data.preview) ||
        !data.preview.every(isPreviewRow)
      ) {
        throw new Error("Updating profile returned an unexpected response.");
      }
      setPreview(data.preview);
    } catch (requestError) {
      console.error("Updating profile failed:", requestError);
      setError(
        `Could not update profile from ${API_BASE_URL}. ${
          requestError instanceof Error ? requestError.message : "Unknown error."
        }`,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.content}>
        <View style={[styles.header, isAdminEditing && { paddingTop: insets.top + 60 }]}>
          {isAdminEditing ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace("/admin/users")}
              style={styles.backButton}>
              <AccessibleText style={[styles.backText, { color: colors.accent }]}>
                Back to user list
              </AccessibleText>
            </Pressable>
          ) : null}
          <AccessibleText
            accessibilityRole="header"
            style={[styles.title, { color: colors.text }]}>
            {isAdminEditing ? `Edit ${email}'s account` : "Update Account"}
          </AccessibleText>
          <AccessibleText style={[styles.subtitle, { color: colors.secondaryText }]}>
            Enter credit account and personal details, then save at the bottom of the page.
          </AccessibleText>
          <AccessibleText style={[styles.headerHint, { color: colors.secondaryText }]}>
            Example values are prefilled but can be changed. Subscription details and monthly subscription costs are optional. Select the credit account types that apply.
          </AccessibleText>
        </View>
        {profileLoading ? (
          <AccessibleText style={[styles.headerHint, { color: colors.secondaryText }]}>
            Loading saved profile...
          </AccessibleText>
        ) : null}
        {error ? (
          <AccessibleText accessibilityLiveRegion="polite" style={{ color: colors.error }}>
            {error}
          </AccessibleText>
        ) : null}
        <AccessibleText
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: colors.text }]}>
          Account and credit details
        </AccessibleText>
        {NUMERIC_FIELDS.slice(0, 11).map((field) => (
          <View key={field.key} style={styles.fieldGroup}>
            <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
              {field.label}
            </AccessibleText>
            <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
              {field.description}
            </AccessibleText>
            <AccessibleTextInput
              accessibilityLabel={field.label}
              keyboardType={field.keyboardType}
              onChangeText={(value) => updateField(field.key, value)}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={form[field.key]}
            />
          </View>
        ))}

        <AccessibleText
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: colors.text }]}>
          Credit history and mix
        </AccessibleText>
        <View style={styles.fieldGroup}>
          <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
            Oldest credit account age (months)
          </AccessibleText>
          <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
            How many months ago was your first credit account opened? This may differ from the age of the account above.
          </AccessibleText>
          <AccessibleTextInput
            accessibilityLabel="Oldest credit account age in months"
            keyboardType="numeric"
            onChangeText={(value) => updateField("credit_history_months", value)}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={form.credit_history_months}
          />
        </View>
        <View style={styles.fieldGroup}>
          <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
            Credit account types
          </AccessibleText>
          <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
            Select all types that apply so LUCI can describe your credit mix.
          </AccessibleText>
          {CREDIT_ACCOUNT_TYPES.map((option) => {
            const checked = form.credit_account_types.includes(option.value);
            return (
              <Pressable
                key={option.value}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                onPress={() =>
                  setForm((current) => ({
                    ...current,
                    credit_account_types: checked
                      ? current.credit_account_types.filter(
                          (value) => value !== option.value,
                        )
                      : [...current.credit_account_types, option.value],
                  }))
                }
                style={[
                  styles.accountTypeOption,
                  {
                    backgroundColor: checked ? colors.accent : colors.surface,
                    borderColor: colors.border,
                  },
                ]}>
                <AccessibleText
                  style={{
                    color: checked ? colors.accentText : colors.text,
                    fontWeight: checked ? "700" : "500",
                  }}>
                  {checked ? "[Selected] " : ""}{option.label}
                </AccessibleText>
              </Pressable>
            );
          })}
        </View>

        <AccessibleText
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: colors.text }]}>
          Account holder and preferences
        </AccessibleText>
        <View style={styles.fieldGroup}>
          <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
            Name
          </AccessibleText>
          <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
            Prefilled with your sign-in email; edit this if you want a different profile name.
          </AccessibleText>
          <AccessibleTextInput
            accessibilityLabel="Profile name"
            autoCapitalize="words"
            onChangeText={(value) =>
              setForm((current) => ({ ...current, user_name: value }))
            }
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={form.user_name}
          />
        </View>
        {NUMERIC_FIELDS.slice(11, 14).map((field) => (
          <View key={field.key} style={styles.fieldGroup}>
            <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
              {field.label}
            </AccessibleText>
            <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
              {field.description}
            </AccessibleText>
            <AccessibleTextInput
              accessibilityLabel={field.label}
              keyboardType={field.keyboardType}
              onChangeText={(value) => updateField(field.key, value)}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={form[field.key]}
            />
          </View>
        ))}
        <DropdownField
          label="Country"
          description="Select the country associated with your account."
          value={form.country}
          options={COUNTRY_OPTIONS}
          onChange={(value) => setForm((current) => ({ ...current, country: value }))}
        />
        <DropdownField
          label="Account status"
          description="Choose the current standing of your credit card."
          value={form.account_status}
          options={ACCOUNT_STATUS_OPTIONS}
          onChange={(value) =>
            setForm((current) => ({ ...current, account_status: value }))
          }
        />
        <View style={styles.fieldGroup}>
          <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
            Autopay
          </AccessibleText>
          <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
            Whether payments are automatically made from a linked account.
          </AccessibleText>
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: form.autopay_on }}
            onPress={() =>
              setForm((current) => ({ ...current, autopay_on: !current.autopay_on }))
            }
            style={[
              styles.toggle,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
              form.autopay_on && { backgroundColor: colors.accent, borderColor: colors.border },
            ]}>
            <AccessibleText
              style={[
                styles.toggleText,
                { color: form.autopay_on ? colors.accentText : colors.text },
              ]}>
              {form.autopay_on ? "On" : "Off"}
            </AccessibleText>
          </Pressable>
        </View>
        <View style={styles.fieldGroup}>
          <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
            Monthly subscriptions ($)
          </AccessibleText>
          <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
            The total cost of subscriptions in a typical month. Leave blank if none.
          </AccessibleText>
          <AccessibleTextInput
            accessibilityLabel="Monthly subscriptions"
            keyboardType="decimal-pad"
            onChangeText={(value) => updateField("subscriptions_monthly", value)}
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={form.subscriptions_monthly}
          />
        </View>
        <View style={styles.fieldGroup}>
          <AccessibleText style={[styles.fieldLabel, { color: colors.text }]}>
            Subscription details (optional)
          </AccessibleText>
          <AccessibleText style={[styles.fieldDescription, { color: colors.secondaryText }]}>
            List each service and its monthly cost, for example: Video service $12.99; Music service $10.99.
          </AccessibleText>
          <AccessibleTextInput
            accessibilityLabel="Subscription details and monthly costs"
            multiline
            onChangeText={(value) =>
              setForm((current) => ({ ...current, subscription_details: value }))
            }
            placeholder="Video service $12.99; Music service $10.99"
            placeholderTextColor={colors.secondaryText}
            style={[
              styles.input,
              styles.multilineInput,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={form.subscription_details}
          />
        </View>

        {error ? (
          <AccessibleText accessibilityLiveRegion="polite" style={[styles.error, { color: colors.error }]}>
            {error}
          </AccessibleText>
        ) : null}
        {preview.length > 0 ? (
          <View
            style={[
              styles.resultCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: highContrast ? 1 : 0,
              },
            ]}>
            <AccessibleText
              accessibilityRole="header"
              style={[styles.resultTitle, { color: colors.text }]}>
              Account updated.
            </AccessibleText>
            {preview.map((row) => (
              <View key={row.user_id} style={styles.previewRow}>
                <AccessibleText style={[styles.rowTitle, { color: colors.text }]}>
                  {row.user_name} · credit score {row.credit_score}
                </AccessibleText>
                <AccessibleText style={[styles.rowDetail, { color: colors.secondaryText }]}>
                  {row.risk_tier} · {row.account_status}
                </AccessibleText>
              </View>
            ))}
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || profileLoading || profileLoadFailed }}
          disabled={busy || profileLoading || profileLoadFailed}
          onPress={() => void generate()}
          style={[
            styles.saveButton,
            { backgroundColor: colors.accent },
            (busy || profileLoading || profileLoadFailed) && styles.disabled,
          ]}>
          <AccessibleText style={[styles.saveButtonText, { color: colors.accentText }]}>
            {profileLoading
              ? "Loading account..."
              : busy
                ? "Saving..."
                : profileLoadFailed
                  ? "Account unavailable"
                  : "Save changes"}
          </AccessibleText>
        </Pressable>
        {preview.length > 0 && !isAdminEditing ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.replace("/score" as Href)}
            style={styles.backButton}>
            <AccessibleText style={[styles.backText, { color: colors.accent }]}>
              View my credit score →
            </AccessibleText>
          </Pressable>
        ) : null}
        </View>
      </ScrollView>
      {toast ? (
        <View
          pointerEvents="none"
          style={[
            styles.toast,
            { backgroundColor: highContrast ? colors.accent : "#B00020" },
          ]}>
          <AccessibleText
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
            style={[
              styles.toastText,
              { color: highContrast ? colors.accentText : "#FFFFFF" },
            ]}>
            {toast}
          </AccessibleText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { alignItems: "center", padding: 20, paddingBottom: 40 },
  header: { gap: 8, paddingBottom: 8 },
  backButton: { alignSelf: "flex-start", minHeight: 40, justifyContent: "center" },
  saveButton: { minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: 26 },
  saveButtonText: { fontSize: 16, fontWeight: "700" },
  backText: { color: "#3158D4", fontSize: 14, fontWeight: "600" },
  title: { color: "#22277A", fontSize: 25, fontWeight: "700" },
  subtitle: { color: "#59627A", fontSize: 14, lineHeight: 20 },
  headerHint: { color: "#59627A", fontSize: 13, lineHeight: 19 },
  content: { width: "100%", maxWidth: 820, gap: 14 },
  sectionTitle: { color: "#22277A", fontSize: 18, fontWeight: "700", marginTop: 8 },
  fieldGroup: { gap: 5 },
  fieldLabel: { color: "#22277A", fontSize: 15, fontWeight: "600" },
  fieldDescription: { color: "#59627A", fontSize: 13, lineHeight: 18 },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD6EA",
    paddingHorizontal: 12,
    backgroundColor: "#FFFFFF",
    color: "#22277A",
    fontSize: 15,
  },
  multilineInput: { minHeight: 88, paddingTop: 12, textAlignVertical: "top" },
  accountTypeOption: {
    minHeight: 42,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  dropdownButton: { justifyContent: "center" },
  dropdownOptions: { maxHeight: 280, borderWidth: 1, borderRadius: 12 },
  dropdownOption: {
    minHeight: 44,
    gap: 3,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#E1E7F1",
  },
  toggle: {
    minHeight: 44,
    minWidth: 90,
    alignSelf: "flex-start",
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD6EA",
    paddingHorizontal: 18,
    backgroundColor: "#FFFFFF",
  },
  toggleText: { color: "#22277A", fontSize: 14, fontWeight: "600" },
  error: { color: "#B00020", fontSize: 14, lineHeight: 20 },
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 20,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    elevation: 8,
  },
  toastText: { fontSize: 14, fontWeight: "600", lineHeight: 20 },
  disabled: { opacity: 0.55 },
  resultCard: { gap: 10, padding: 16, borderRadius: 16, backgroundColor: "#FFFFFF" },
  resultTitle: { color: "#22277A", fontSize: 17, fontWeight: "700" },
  previewRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#E1E7F1" },
  rowTitle: { color: "#22277A", fontSize: 14, fontWeight: "600" },
  rowDetail: { color: "#59627A", fontSize: 13, marginTop: 3 },
});