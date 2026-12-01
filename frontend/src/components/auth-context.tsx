import { createContext, useContext, useState, type ReactNode } from "react";

export type AuthRole = "user" | "admin";

type AuthContextValue = {
  email: string | null;
  token: string | null;
  role: AuthRole | null;
  signIn: (email: string, token: string, role: AuthRole) => void;
  signOut: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [email, setEmail] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [role, setRole] = useState<AuthRole | null>(null);

  const value: AuthContextValue = {
    email,
    token,
    role,
    signIn: (signedInEmail, accessToken, signedInRole) => {
      setEmail(signedInEmail);
      setToken(accessToken);
      setRole(signedInRole);
    },
    signOut: () => {
      setEmail(null);
      setToken(null);
      setRole(null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return context;
}
