/** UI adapter. In live mode, the same-origin proxy alone owns the session credentials. */
import {
  getIlmsSession,
  ilmsAuth,
  signOutIlms,
  type FarmSetup,
  type IlmsNotificationPreferences,
  type IlmsSession,
  type PublicRole,
} from "./ilms-auth";
import { live, type LiveActor } from "./ilms-live-client";

export const ilmsLiveEnabled = process.env.NEXT_PUBLIC_ILMS_LIVE === "true";

type Credentials = { phone: string; password: string };
type Registration = Credentials & { fullName: string; role: PublicRole; acceptedPrivacy: boolean };
type Invitation = Credentials & { fullName: string; code: string; acceptedPrivacy: boolean };
type SignedIn = { session: LiveActor } | LiveActor;
type FarmSetupInput = Omit<FarmSetup, "species"> & { species: string[] };

function isAnonymous(cause: unknown) {
  if (!cause || typeof cause !== "object" || !("status" in cause)) return false;
  return cause.status === 401 || cause.status === 403;
}

/** Normalizes API null fields for the existing forms without granting additional roles or scopes. */
export function accountFromLive(actor: LiveActor): IlmsSession {
  return {
    id: actor.id,
    fullName: actor.fullName,
    phone: actor.phone,
    role: actor.role as IlmsSession["role"],
    domainRole: (actor.domainRole ?? undefined) as IlmsSession["domainRole"],
    onboardingComplete: actor.onboardingComplete,
    farmName: actor.farmName ?? undefined,
    lga: actor.lga ?? undefined,
    state: actor.lga ? "Plateau" : undefined,
    community: actor.community ?? undefined,
    species: actor.species as IlmsSession["species"],
    language: "English",
    organization: actor.organization ?? undefined,
    jurisdiction: actor.jurisdiction,
    permissions: actor.permissions,
    notificationPreferences: (actor as LiveActor & { notificationPreferences?: IlmsNotificationPreferences }).notificationPreferences,
  };
}

export const toIlmsSession = accountFromLive;

function signedIn(result: SignedIn) {
  return accountFromLive("session" in result ? result.session : result);
}

export async function getRouteSession(): Promise<IlmsSession | null> {
  if (!ilmsLiveEnabled) return getIlmsSession();
  try {
    const account = await live<LiveActor>("/auth/me");
    return account.active ? accountFromLive(account) : null;
  } catch (error) {
    if (isAnonymous(error)) return null;
    throw error;
  }
}

export async function signOutRoute(): Promise<void> {
  if (!ilmsLiveEnabled) {
    signOutIlms();
    return;
  }
  try {
    await live<void>("/auth/logout", { method: "POST" });
  } catch (error) {
    if (!isAnonymous(error)) throw error;
  }
}

export const ilmsRouteAuth = {
  async register(input: Registration): Promise<IlmsSession> {
    if (!ilmsLiveEnabled) return ilmsAuth.register(input);
    await live<{ accepted: boolean }>("/auth/register", { method: "POST", data: input });
    return ilmsRouteAuth.login({ phone: input.phone, password: input.password });
  },
  async login(input: Credentials): Promise<IlmsSession> {
    if (!ilmsLiveEnabled) return ilmsAuth.login(input);
    return signedIn(await live<SignedIn>("/auth/login", { method: "POST", data: input }));
  },
  async acceptInvite(input: Invitation): Promise<IlmsSession> {
    if (!ilmsLiveEnabled) return ilmsAuth.acceptInvite(input);
    return signedIn(await live<SignedIn>("/auth/invitations/accept", { method: "POST", data: input }));
  },
  async saveFarm(input: FarmSetupInput, activateLivestock = false): Promise<IlmsSession> {
    if (!ilmsLiveEnabled) return ilmsAuth.saveFarm({ ...input, species: input.species as FarmSetup["species"] }, activateLivestock);
    return accountFromLive(await live<LiveActor>("/profile/onboarding", {
      method: "PUT",
      data: { ...input, activateLivestock },
    }));
  },
  async updateProfile(fullName: string): Promise<IlmsSession> {
    if (!ilmsLiveEnabled) return ilmsAuth.updateProfile(fullName);
    return accountFromLive(await live<LiveActor>("/profile", { method: "PATCH", data: { fullName } }));
  },
  async updateNotificationPreferences(preferences: IlmsNotificationPreferences): Promise<IlmsSession> {
    if (!ilmsLiveEnabled) return ilmsAuth.updateNotificationPreferences(preferences);
    return accountFromLive(await live<LiveActor>("/profile/preferences", { method: "PUT", data: preferences }));
  },
  async changePassword(input: { currentPassword: string; password: string }): Promise<void> {
    if (!ilmsLiveEnabled) return ilmsAuth.changePassword(input);
    await live<void>("/auth/password", { method: "POST", data: input });
  },
  async signOutAllSessions(): Promise<void> {
    if (!ilmsLiveEnabled) return ilmsAuth.signOutAllSessions();
    await live<void>("/auth/logout-all", { method: "POST" });
  },
  async isPasswordRecoveryAvailable(): Promise<boolean> {
    if (!ilmsLiveEnabled) return ilmsAuth.isPasswordRecoveryAvailable();
    const status = await live<{ available: boolean; channel: string | null }>("/auth/recovery/availability");
    return status.available && status.channel === "sms";
  },
  async requestPasswordReset(phone: string): Promise<{ retryAt: number }> {
    if (!ilmsLiveEnabled) return ilmsAuth.requestPasswordReset(phone);
    await live<{ accepted: boolean }>("/auth/recovery/request", { method: "POST", data: { phone } });
    // This is a display-only resend timer. The provider result and actual
    // retry rules are enforced server-side; no code or delivery is assumed.
    return { retryAt: Date.now() + 60_000 };
  },
  async completePasswordReset(input: { phone: string; code: string; password: string }): Promise<void> {
    if (!ilmsLiveEnabled) return ilmsAuth.completePasswordReset(input);
    await live<void>("/auth/recovery/complete", { method: "POST", data: input });
  },
};
